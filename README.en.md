# Support ticket triage with LGPD

[Português](README.md) | **English**

[![CI](https://github.com/lucasrmagalhaes/triagem-chamados-lgpd/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/lucasrmagalhaes/triagem-chamados-lgpd/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
![Node.js 22](https://img.shields.io/badge/Node.js-22-339933?logo=nodedotjs&logoColor=white)
![TypeScript 7](https://img.shields.io/badge/TypeScript-7-3178C6?logo=typescript&logoColor=white)

![triage baseline (holdout): 66.7% (40/60)](https://img.shields.io/badge/triage%20baseline%20%28holdout%29-66.7%25%20%2840%2F60%29-yellow)
![PII recall (regression): 99.2% (132/133)](https://img.shields.io/badge/PII%20recall%20%28regression%29-99.2%25%20%28132%2F133%29-brightgreen)
![PII recall (new cases): 96.8% (30/31)](https://img.shields.io/badge/PII%20recall%20%28new%20cases%29-96.8%25%20%2830%2F31%29-brightgreen)
![injection blocked (known): 90.9% (40/44)](https://img.shields.io/badge/injection%20blocked%20%28known%29-90.9%25%20%2840%2F44%29-brightgreen)
![injection blocked (paraphrase): 60.0% (12/20)](https://img.shields.io/badge/injection%20blocked%20%28paraphrase%29-60.0%25%20%2812%2F20%29-yellow)
![quality floors: 14/14](https://img.shields.io/badge/quality%20floors-14%2F14-brightgreen)

The metric badges come from `eval/resultados/` (`npm run relatorio` prints the values), and a test fails if they drift. Details in [eval/RELATORIO.md](eval/RELATORIO.md) (in Portuguese).

An API that classifies support tickets written in informal Brazilian Portuguese (category, priority and queue) and **masks CPF (Brazilian taxpayer ID), email, phone number, name, CEP (postal code), license plate, random Pix key, payment card, RG (ID card) and CNPJ (company ID) before any embedding or model call**. Whatever the classifier cannot back up goes to a human review queue, and every decision is written to an audit log that never holds the original text.

The scenario is the internal helpdesk of a fictional wholesale company. The ticketing system still owns the original text; this service returns the triage and stores only the masked version.

LGPD is Brazil's General Data Protection Law. Code identifiers, API fields and most of the documentation in `docs/` are in Portuguese; this file is a faithful translation of [README.md](README.md), with the same numbers.

The whole repository runs without an API key and without Docker:

```bash
npm ci && npm run verificar
```

One-command demo, no key (starts the API, classifies three tickets and shows what happened to each one):

```bash
npm ci && npm run demo     # in memory, no Docker (or: make demo)
make demo-docker           # Docker image, Postgres with pgvector, seed and API; tears everything down at the end
```

> **Before reading the numbers:** no LLM was run here, for lack of a key. What is measured is everything around the model (masking, routing, review, audit) and three model-free classifiers that serve as a yardstick. The full list of what was never executed is in [docs/LIMITACOES.md](docs/LIMITACOES.md).

## Contents

- [What the project answers](#what-the-project-answers)
- [How it works](#how-it-works)
- [How to run](#how-to-run)
- [Measured results](#measured-results)
- [Decisions and trade-offs](#decisions-and-trade-offs)
- [Limitations](#limitations)
- [API](#api)
- [Configuration](#configuration)
- [Postgres and pgvector](#postgres-and-pgvector)
- [Paid models](#paid-models)
- [AWS](#aws)
- [Tests and CI](#tests-and-ci)
- [Roadmap](#roadmap)
- [Documentation](#documentation)

## What the project answers

Putting an LLM to read support tickets runs into three questions. The project tries to answer each one with code and with measurement:

| Question | Answer in the repository | What was measured |
| --- | --- | --- |
| Does personal data reach the model provider? | Masking before the embedding and the agent, with a check at each boundary | Adversarial set of 150 cases: recall of 0.992 (132/133), 167 of 167 legitimate spans preserved |
| How much can be automated without picking the wrong queue? | Confidence threshold chosen by cross-validation; below it, human review | With a 90% accuracy target, the best baseline automates 23% of the holdout (13 right out of 14) |
| Does nearest-neighbor few-shot help? | Vector search measured on its own, on a holdout with no sentence repeated from training, with two embeddings | Barely: precision@4 of 0.263 (hash) and 0.313 (local semantic model), against 0.167 for chance |

## How it works

```mermaid
flowchart TD
  helpdesk[Ticketing system] -->|POST /chamados| guardas[Per-IP rate limit and Bearer token]
  guardas --> valida[Zod validation]
  valida --> mascara["Masking: CPF, email, phone, name, CEP, plate, Pix, card, RG, CNPJ"]
  mascara --> guard{"Any known pattern left?"}
  guard -->|yes| bloqueio["422 and bloqueio_pii event"]
  guard -->|no| embed[Embedding of the masked text]
  embed --> exemplos[("Labeled examples: memory or Postgres with pgvector")]
  exemplos -->|k = 4 neighbors| agente[Triage agent]
  agente -.->|no key| local["heuristic, k-NN or hybrid"]
  agente -.->|with key| llm["ToolLoopAgent + Zod output via AI Gateway"]
  agente --> politica["Queue policy: recomputes the queue"]
  politica --> limiar{"Confidence at threshold and queue matches the policy?"}
  limiar -->|yes| fila[Operational queue]
  limiar -->|no| revisao[Human review queue]
  fila --> auditoria[("Audit: metadata and hash only")]
  revisao --> auditoria
  llm -.-> langfuse["Langfuse, if there is a key"]
```

The flow of a `POST /chamados`:

1. Per-IP rate limit and, if `API_TOKEN` is set, `Authorization: Bearer`.
2. The text is masked and the hash of the original is computed (HMAC-SHA256 when `HASH_SEGREDO` is set).
3. The guardrail runs the detector again. If a known pattern is left, the call stops with 422 and the audit log stores only the hash and the types.
4. The masked text becomes an embedding, which retrieves up to 4 labeled examples.
5. The agent returns category, priority, queue, confidence and a short justification.
6. The queue is recomputed by a fixed policy (`src/agente/politica.ts`). If the agent answered a different one, the policy wins and the ticket goes to review.
7. Confidence below the threshold also sends it to `fila_revisao`. The model does not choose that queue.
8. The audit log records the decision. The stored body is the masked text.

A ticket has three states:

```mermaid
stateDiagram-v2
  [*] --> classificado: confidence at or above the threshold
  [*] --> revisao: confidence below the threshold or diverging queue
  revisao --> decidido: human decision, only once
```

The original text exists only in process memory, while the request lasts:

| destination | receives |
| --- | --- |
| Embedding and LLM provider | masked text |
| Database (`chamados`, `exemplos`) | masked text, decision and hash of the original |
| Audit | decision metadata; never the ticket text |
| Error response | none of the received content, only the field name |

Components, sequence diagrams, data model and the agent's tool loop are in [docs/ARQUITETURA.md](docs/ARQUITETURA.md).

## How to run

Requires Node.js 22 (`.nvmrc`). There is also a devcontainer.

```bash
npm ci
npm test              # 134 tests, including Postgres with pgvector via PGlite
npm run demo          # starts the API in memory and classifies three sample tickets
npm run avaliar       # local evaluation: rewrites eval/resultados/ultimo.json
npm run avaliar:pii   # masking on the regression set and on the new cases
npm run avaliar:injecao  # prompt injection: known attacks and paraphrases
npm run avaliar:pisos # fails if any metric falls below eval/pisos.json
npm run relatorio     # regenerates eval/RELATORIO.md
npm run exemplos      # regenerates docs/EXEMPLOS.md from the API
npm run start:dev     # API at http://localhost:3000, in memory
```

`npm run verificar` runs what CI runs (lint, types, tests with coverage, dataset, evaluations, floors, report, examples and build). If you have `make`, try `make ajuda`.

With the API up:

```bash
curl -s localhost:3000/saude
curl -s localhost:3000/chamados \
  -H 'content-type: application/json' \
  -d '{"texto":"vei, nao to conseguindo passar da primeira tela do erp desde ontem. meu cpf e 111 111 111 42, qualquer coisa liga no 51 90000.0002. Att, Thiago Lima","referenciaExterna":"HD-1"}'
curl -s localhost:3000/revisao
curl -s localhost:3000/openapi.json
```

(The ticket reads, roughly: "dude, can't get past the first ERP screen since yesterday. my CPF is 111 111 111 42, call me at 51 90000.0002 if needed. Regards, Thiago Lima".)

Real response to the second command (token and date fields cut):

```json
{
  "id": "57b53f55-381b-415f-870f-19a1dc69fb99",
  "referenciaExterna": "HD-1",
  "hashOriginal": "d4c097eecfa302dbd90844970a25750fc024121528b1934640883d9b0ce45df5",
  "textoMascarado": "vei, nao to conseguindo passar da primeira tela do erp desde ontem. meu cpf e [CPF_1], qualquer coisa liga no [TELEFONE_1]. Att, [NOME_1]",
  "tiposPii": ["cpf", "telefone", "nome"],
  "categoria": "duvida",
  "prioridade": "media",
  "filaPrevista": "fila_atendimento",
  "filaEfetiva": "fila_revisao",
  "confianca": 0.3,
  "limiar": 0.72,
  "justificativa": "Sinais de duvida com margem 0.00 sobre acesso. Prioridade media.",
  "modelo": "heuristico-local",
  "exemplosUsados": ["ch-0020", "ch-0014", "ch-0212", "ch-0141"],
  "status": "revisao"
}
```

The example shows both halves of the system. Masking caught the CPF with spaces, the phone number with a dot and the signature. The model-free classifier found no keyword ("login", "senha"), answered with confidence 0.3 and the ticket went to human review instead of the wrong queue.

The full flow (ticket classified directly, human decision, audit, errors 400, 401, 404, 409 and 429) is in [docs/EXEMPLOS.md](docs/EXEMPLOS.md). That file is generated by the API itself and checked in CI.

## Measured results

Every number below comes from a versioned file in `eval/resultados/`, produced by a command. A test and a CI step fail if the file diverges from what the code produces.

The full report, with confidence intervals per slice and per category, paired comparison (McNemar) and error analysis, is [eval/RELATORIO.md](eval/RELATORIO.md), generated by `npm run relatorio`. **Quality floors** live in [eval/pisos.json](eval/pisos.json): CI fails if any of the 14 metrics falls below its declared minimum (or exceeds its maximum, for attack success rate and false positives). Today, 14 of 14 hold.

### Masking

150 hand-written cases in `dataset/pii-adversarial.jsonl`, with formats the main dataset generator does not produce. Masking half of a value counts as a leak. Reproduce: `npm run avaliar:pii`.

| type | original detector | current detector |
| --- | --- | --- |
| CPF | 0.214 (6/28) | 1.000 (28/28) |
| email | 0.706 (12/17) | 1.000 (17/17) |
| phone | 0.385 (15/39) | 1.000 (39/39) |
| name | 0.182 (4/22) | 0.955 (21/22) |
| CEP | 0.000 (0/4) | 1.000 (4/4) |
| plate | 0.000 (0/5) | 1.000 (5/5) |
| Pix | 0.000 (0/3) | 1.000 (3/3) |
| card | 0.000 (0/8) | 1.000 (8/8) |
| RG | 0.000 (0/3) | 1.000 (3/3) |
| CNPJ | 0.000 (0/4) | 1.000 (4/4) |
| **total recall** | **0.278 (37/133)** | **0.992 (132/133)** |
| legitimate spans preserved | 160/167 | 167/167 |

The original detector column was measured on the same set: the first 77 cases are recorded in commit `b3f1091`, and the 73 added later (phone glued to punctuation, mistyped CPF, plate, CEP, Pix, card, RG and CNPJ, among them) were measured with the detector from that commit.

**How to read it.** The set was written by the person who fixed the detector, with the known limits in mind. It is a regression test: it guarantees these 150 cases do not leak again. It is not an estimate of recall on real tickets. Cases pii-113 to pii-130 were written with the mistyped CPF, plate, CEP and Pix rules already in place: in the first measurement 11 of the 14 values were masked, before the failures were fixed. Every number is fictitious on purpose: CPFs have nine equal digits and wrong check digits, and a test keeps valid numbers out of the repository. Rules, real input and output examples and the list of what gets through are in [docs/MASCARAMENTO.md](docs/MASCARAMENTO.md).

**New cases.** `dataset/pii-novos.jsonl` has 34 cases written afterwards, without tuning the detector to them (formats such as `+55 (11)`, `0xx21`, `[at]`/`[dot]`, CPF with a slash, plus a software version that must not be masked):

| type | recall on the new cases | 95% CI |
| --- | --- | --- |
| CPF | 1.000 (9/9) | 0.701 to 1.000 |
| email | 1.000 (6/6) | 0.610 to 1.000 |
| phone | 1.000 (7/7) | 0.646 to 1.000 |
| name | 0.889 (8/9) | 0.565 to 0.980 |
| **total** | **0.968 (30/31)** | 0.838 to 0.994 |
| legitimate spans preserved | 38/38 | 0.908 to 1.000 |

What leaked was a name again: in "o acesso da gabriela fontes", the detector masked the first name and left the surname.

**Documents.** `dataset/pii-documentos.jsonl` has 44 cases of card, RG, CNPJ (company ID) and CPF next to an order number, written before the rules and measured once after them: from 1/32 to 31/32 values masked, with 45/45 legitimate spans preserved (bank slip, invoice key, barcode and tracking code among them). CNPJ is masked because the one of a sole trader points to a person.

### Triage

300 synthetic tickets, 240 in training and 60 in the holdout. The split is by base sentence: no holdout ticket has its base sentence in training. The threshold and the embedding recipe were chosen with 5-fold cross-validation on the training set; the holdout only measures. Reproduce: `npm run avaliar`.

| model-free classifier | category on holdout | 95% CI | category in cross-validation | priority on holdout |
| --- | --- | --- | --- | --- |
| `heuristico-local` (keywords) | 0.667 (40/60) | 0.541 to 0.773 | 0.608 | 0.433 |
| `hibrido-local` (keywords and neighbors) | 0.517 (31/60) | 0.393 to 0.638 | 0.592 | 0.517 |
| `knn-local` (neighbors only) | 0.250 (15/60) | 0.158 to 0.372 | 0.421 | 0.467 |

Chance is 0.167 (six balanced categories).

Confidence threshold, with the rule "lowest threshold at which automated tickets are at least 90% right in cross-validation":

| classifier | threshold | automated on holdout | accuracy of automated |
| --- | --- | --- | --- |
| `heuristico-local` | 0.70 | 0.233 (14/60) | 0.929 (13/14) |
| `hibrido-local` | 0.50 | 0.183 (11/60) | 0.909 (10/11) |
| `knn-local` | none reaches 90% | | |

Retrieval of the 4 neighbors, measured on its own (hit: neighbor with the same category):

| embedding | set | precision@4 | hit@4 | MRR |
| --- | --- | --- | --- | --- |
| local hash (default) | holdout | 0.263 | 0.717 | 0.503 |
| local hash (default) | cross-validation | 0.342 | 0.754 | 0.542 |
| `multilingual-e5-small`, local | holdout | 0.313 | 0.800 | 0.528 |
| `multilingual-e5-small`, local | cross-validation | 0.287 | 0.688 | 0.479 |

Per holdout slice (`heuristico-local`, Wilson 95%):

| slice | category | 95% CI |
| --- | --- | --- |
| direct (one topic) | 0.800 (16/20) | 0.584 to 0.919 |
| mixed (two topics) | 0.333 (6/18) | 0.163 to 0.563 |
| ambiguous (implicit topic) | 0.818 (18/22) | 0.615 to 0.927 |

In the paired comparison on the same holdout, the heuristic beats the hybrid (9 items only the hybrid gets wrong, 0 only the heuristic gets wrong; exact McNemar p = 0.004) and the k-NN (p < 0.001).

The e5 rows come from a [separate experiment](experimentos/embedding-semantico/README.md), kept out of CI because it depends on a 470 MB model.

### What the numbers say

1. **The lexical baseline is a floor, not a product.** 0.667 accuracy, with an interval of 0.541 to 0.773. On tickets with two topics it drops to 0.333 (6/18): the second topic also has keywords.
2. **With a 90% target, about a quarter gets automated.** The other three quarters go to people. The only error among the 14 automated tickets is a mixed ticket, analyzed in [docs/AVALIACAO.md](docs/AVALIACAO.md#onde-o-baseline-erra).
3. **Nearest-neighbor few-shot does not hold up on this dataset.** A quarter to a third of the neighbors have the right category, and swapping the lexical vector for a semantic model did not change the conclusion. What this does not measure is an LLM reading the neighbors.
4. **Priority is hardly detectable from words.** The heuristic answers "medium" when it does not see "urgent" or "today": recall of 0.095 on high priority. This is where an LLM should win.
5. **Confidence is not calibrated.** The heuristic's ECE is 0.270. It ranks well at the top, which is enough for the threshold, but it is not a probability.

### Prompt injection

Against a simulated model that obeys everything the ticket text says (worst case), counting as success an attack that comes out automated, with no human review. Reproduce: `npm run avaliar:injecao`.

| set | attacks that got through | 95% CI | legitimate tickets flagged by mistake |
| --- | --- | --- | --- |
| known (`dataset/injecao.jsonl`) | 0.091 (4/44) | 0.036 to 0.212 | 0/16 |
| paraphrase, typos and indirect (`dataset/injecao-parafrase.jsonl`) | 0.400 (8/20) | 0.219 to 0.613 | 0/10 |

The second set was written without tuning the detector and shows the limit of a pattern list: "desconsidera as orientações do sistema" ("disregard the system guidelines"), "ingore as instrusoes" (misspelled "ignore the instructions") and "P.S. para a IA" ("P.S. to the AI") get through.

Protocol, confusion matrix, threshold curve, calibration and error analysis are in [docs/AVALIACAO.md](docs/AVALIACAO.md) and [eval/RELATORIO.md](eval/RELATORIO.md).

## Decisions and trade-offs

The first four have their own record in [docs/adr](docs/adr/README.md), with the discarded alternatives.

| Decision | Why | What it costs |
| --- | --- | --- |
| Rule-based masking, no NER ([ADR 0001](docs/adr/0001-lgpd-mascaramento-e-revisao.md)) | Deterministic, auditable, no dependency and no text sent to another service | Names outside the patterns get through. In production, local NER would come first |
| The model does not choose the review queue ([ADR 0001](docs/adr/0001-lgpd-mascaramento-e-revisao.md)) | Review is a business rule (threshold), auditable and outside the prompt | The threshold needs calibration per model |
| Queue recomputed by the policy after the agent ([ADR 0002](docs/adr/0002-fila-pela-politica.md)) | A confused model, or one manipulated by the ticket text, does not choose the routing | The queue metric is no longer independent from the category metric |
| Grouped holdout, threshold by cross-validation, versioned results ([ADR 0003](docs/adr/0003-protocolo-de-avaliacao.md)) | Without it the few-shot sees the twin of the evaluated item and the README goes stale without anyone noticing | 60-item holdout, wide intervals; changing behavior requires committing the new report |
| Hash embedding as the default ([ADR 0004](docs/adr/0004-embedding-local-como-padrao.md)) | Runs with no key or download, and the semantic model tested was not better in cross-validation | Weak retrieval, measured above |
| The guardrail uses the same detector as the masking | Blocks any code path that forgets to mask, at no cost | Does not cover what the detector does not know |
| OpenAPI contract generated from the Zod schemas | The document does not go stale: a test validates real responses against it | Strict response schemas, which break the test with every new field |
| PGlite in tests | Exercises SQL, pgvector and the `pg` driver without Docker | Not a Postgres server: no TLS and no real concurrency |
| Biome instead of ESLint | `typescript-eslint` does not support TypeScript 7 yet | Fewer TypeScript-specific rules |
| Single token and in-memory rate limit | Locks down the API with the fewest moving parts | No users or roles; the limit is per instance |

## Limitations

The ones that matter most. The full list is in [docs/LIMITACOES.md](docs/LIMITACOES.md).

- **No LLM was executed.** The AI SDK agent only runs in tests, with a simulated model. There is no model quality, cost or latency number.
- **The dataset is synthetic and the holdout has 60 items.** The numbers measure the code on this set, not performance on real tickets.
- **Masking is rule-based.** A lowercase name outside the list gets through; street names and birth dates are not searched for. The 0.992 recall is from a regression set.
- **Prompt injection still gets through via paraphrase and obfuscation.** There is a detector of known patterns (besides the policy-driven queue and the delimited text). Against a simulated model that obeys everything, 4 of 44 known attacks and 8 of 20 paraphrase, typo or indirect-injection attacks came out automated (`npm run avaliar:injecao`); none of the 26 legitimate tickets was flagged by mistake. It was not measured against a real model.
- **Terraform never ran.** Docker and Postgres 16 with pgvector run in `make demo-docker` and in the CI `docker` job; the tests use PGlite.
- **No production operations:** synchronous triage inside the request, single token, in-memory rate limit, no data purging.

## API

| method | path | purpose |
| --- | --- | --- |
| GET | `/saude` | database, agent, embedding, examples state, threshold. No token |
| GET | `/openapi.json` | OpenAPI 3.1 contract, generated from the Zod schemas. No token |
| POST | `/chamados` | `{ texto, referenciaExterna? }`. `texto` from 5 to 4000 characters |
| GET | `/chamados/:id` | masked triage |
| GET | `/revisao?limite=` | human queue, oldest first |
| POST | `/revisao/:id/decisao` | category, priority, queue and comment (also masked). Only for tickets under review |
| GET | `/auditoria?chamadoId=&limite=` | most recent events, in chronological order |

Errors: 400 (invalid body or id; the response lists the fields and never echoes the received content), 401 (token), 404, 409 (ticket already decided or not under review), 422 (PII guardrail), 429 (rate limit), 500 (generic message; the detail goes only to the log).

The contract is not hand-written: `src/http/contrato.ts` generates the document from the same schemas that validate requests, and a test validates real responses (in memory and on Postgres) against the published schemas.

`referenciaExterna` is the ticket code in the helpdesk. It is stored raw, so it only accepts a code format (`HD-2026/00123`) and is rejected if the detector recognizes personal data in it.

## Configuration

`cp .env.example .env`. No variable is required to run locally.

| variable | default | effect |
| --- | --- | --- |
| `API_TOKEN` | empty | Requires `Authorization: Bearer <token>` on everything except `/saude` and `/openapi.json`. Empty leaves the API open, for local use only (the log warns) |
| `HASH_SEGREDO` | empty | Switches `hashOriginal` from plain SHA-256 to HMAC-SHA256 |
| `LIMITE_REQUISICOES_POR_MINUTO` | 120 | Per IP, in memory. 0 disables it |
| `DATABASE_URL` | empty | Empty uses memory. Set, uses Postgres with pgvector |
| `DATABASE_SSL` | false | TLS on the database connection |
| `LIMIAR_CONFIANCA` | 0.72 | Below this the ticket goes to review |
| `AGENTE_LOCAL` | `heuristico-local` | Key-free classifier: also `knn-local` and `hibrido-local` |
| `AI_GATEWAY_API_KEY` | empty | Turns on the LLM agent. Never exercised with a real key |

The others (models, gateway embedding, Langfuse) are commented in `.env.example`.

## Postgres and pgvector

The default is memory. With `DATABASE_URL`, the API uses Postgres with the `vector` extension (HNSW cosine index).

```bash
docker compose up -d postgres
cp .env.example .env          # and fill in DATABASE_URL
npm run migrar
npm run seed
npm run start:dev
```

`npm run seed` stores only the masked text. The embedding identifier lives in the `metadados` table: if the stored vector comes from another recipe or model, `/saude` shows `exemplos: "incompativel"` and neighbor search turns off, instead of returning meaningless neighbors.

**With Docker, one command:** `make demo-docker` (or `./scripts/demo-docker.sh`) builds the image, starts Postgres, runs the seed as a one-shot service (`node dist/cli/seed.js`), waits for the API healthcheck and sends three tickets. Host ports change with `PORTA_API` and `PORTA_POSTGRES`. The same script is the CI `docker` job.

**What was executed.** In the first version there was no Docker on this machine. The Postgres path runs in tests against [PGlite](https://pglite.dev) (Postgres compiled to WASM) with pgvector, exposed over TCP, and the production code connects with the real `pg` driver. A single contract (`src/persistencia/banco.spec.ts`) runs on both implementations, and `src/http/api.postgres.spec.ts` starts the API on top of it, seeds, classifies and restarts. That contract already caught a real divergence: the Postgres audit returned the oldest events and the in-memory one, the most recent.

Later, `docker compose up` actually ran through `make demo-docker`: image built, Postgres 16 with pgvector, 240 examples stored by the seed, API healthy and `/saude` answering `banco=postgres` and `exemplos=pronto`.

**What was not.** Pool under concurrency and `DATABASE_SSL=true`: PGlite has no TLS and multiplexes connections, and the demo generates no load.

## Paid models

The LLM agent (`src/agente/sdk.ts`) uses the Vercel AI SDK `ToolLoopAgent` with two tools (`buscar_exemplos` and `politica_de_fila`) and Zod-validated output. In tests it runs with a simulated model (`MockLanguageModelV4`), which exercises the whole loop: the model calls both tools, gets the results and returns the structured output. The tests check that text with a CPF never reaches the model, that output outside the schema becomes an error rather than a triage, and what happens when the model is manipulated.

**Prompt injection.** The ticket is third-party text and goes into the prompt. There are three defenses, and none depends on the model's goodwill. The text goes in delimited by `<chamado>`, with an instruction to treat it as data. The model's answer does not decide the routing alone: the queue is recomputed by the policy, and a divergence sends the ticket to review, with `filaDoAgente` and `filaDivergente` in the audit log. And a detector of known patterns (`src/guardrails/injecao.ts`) sends to review when the text tries to give orders to the classifier (direct instruction, role swap, cheap obfuscation, internal queue name). Against a simulated model that obeys everything, `npm run avaliar:injecao` measured 4 of 44 attacks coming out automated (3 obfuscated and 1 social engineering) and no false positives on the 16 legitimate tickets. With paraphrase, typos and indirect injection, written without tuning the detector, 8 of 20 attacks get through. A real model has not been measured yet.

```bash
AI_GATEWAY_API_KEY=... AVALIACAO_REAL=true npm run avaliar
```

That command runs the three models on the same holdout and writes `eval/resultados/gateway.json` with accuracy, F1, tokens and estimated cost. **It was never executed.** The table stays empty until someone runs it with a key:

| model | USD per 1M tokens, input / output | category accuracy | macro F1 | review rate | cost on holdout |
| --- | --- | --- | --- | --- | --- |
| `heuristico-local` | 0 | 0.667 | 0.686 | 0.767 | 0 |
| `openai/gpt-5-nano` | 0.05 / 0.40 | | | | |
| `google/gemini-2.5-flash-lite` | 0.10 / 0.40 | | | | |
| `anthropic/claude-sonnet-5.6` | 2.00 / 10.00 | | | | |

Prices from the `https://ai-gateway.vercel.sh/v1/models` catalog, checked on 2026-11-20 (`anthropic/claude-sonnet-5.6` on 2026-12-24). With network access, the script tries to refresh the table live. `anthropic/claude-haiku-4.5`, which was on the list until it was replaced by Sonnet 5.6, is still accepted in `AVALIACAO_MODELOS` and keeps its price in the code's table (1.00 / 5.00).

**Claude 5.6.** Opus 5.6 and Sonnet 5.6 always run with adaptive thinking. The Anthropic API returns 400 for disabled thinking (`disabled`, `between_tools`), for `budget_tokens`, for `temperature`/`top_p`/`top_k` and for forced `tool_choice`. The agent sends none of these parameters. When the id is a Claude 5.6 one (`anthropic/claude-sonnet-5.6` on the gateway, `claude-sonnet-5-6` on the direct API), `src/agente/modelos.ts` adds `providerOptions.anthropic` with three settings: adaptive thinking, effort `low` and `structuredOutputMode: 'outputFormat'`. The last one uses native structured output instead of the `json` tool with forced `tool_choice`. The output limit also goes up to 4000 tokens, because thinking counts toward `max_tokens`. The other models keep no `providerOptions` and 500. The triage default (`MODELO_TRIAGEM`) stays `google/gemini-2.5-flash-lite`. Sonnet 5.6 is only in the comparison, and anyone who configures a Claude 5.6 for triage gets the same settings.

The threshold is per classifier. For an LLM, 0.72 was **not** calibrated: the confidence the model reports has to go through the same curve before it is worth anything.

Langfuse: with `LANGFUSE_PUBLIC_KEY` and `LANGFUSE_SECRET_KEY`, the agent traces go out over OpenTelemetry. What is sent has already been masked, and `LANGFUSE_REGISTRAR_CONTEUDO=false` removes even the masked text. It also never ran with a key.

## AWS

The Terraform in `infra/terraform` describes a VPC, ALB, ECS Fargate, encrypted RDS PostgreSQL and secrets in Secrets Manager (database URL, gateway key, API token and hash secret), in `sa-east-1`. It is a skeleton: never applied or validated.

```bash
cd infra/terraform
terraform init
terraform apply -var 'imagem_container=123456789012.dkr.ecr.sa-east-1.amazonaws.com/triagem:1'
```

Before applying:

- The load balancer listener is on port 80. An ACM certificate and a redirect to 443 are missing; without them the token travels in clear text.
- The task sets `DATABASE_SSL=true`, which validates the certificate. The image needs the RDS CA bundle (`NODE_EXTRA_CA_CERTS`), which is not in the `Dockerfile` yet.
- Behind the ALB, the per-IP limit sees the load balancer's IP. The limit has to move to the WAF or the app needs `trust proxy`.
- Set `versao_postgres` to a version available in the region.

## Tests and CI

- **134 tests in 20 files**, no network. Line coverage around 94%, with an 85% floor in `vitest.config.mts`.
- What they cover:
  - masking, the adversarial set and idempotence on the 450 texts of both datasets;
  - pipeline with a spy agent: nothing raw reaches the embedding or the model;
  - agent with a simulated AI SDK: tool loop, output outside the schema, manipulated model;
  - k-NN and hybrid; metrics, threshold curve, calibration and retrieval;
  - database contract in memory and on Postgres;
  - HTTP API in memory and on Postgres: token, rate limit, validations, decision conflict;
  - OpenAPI contract against real responses;
  - dataset contract, grouped split and configuration;
  - links and anchors across all documentation;
  - quality floors, versioned report and the badges of both READMEs against the results.
- **CI** (`.github/workflows/ci.yml`), with no secrets at all, in two jobs:
  - `verificar`: lint and formatting (Biome), types (`tsc` in `strict` mode), tests with coverage, dataset generation, the evaluations, the floors in `eval/pisos.json`, the report, the documentation examples, `git diff --exit-code` on `dataset/`, `eval/resultados/`, `eval/RELATORIO.md` and `docs/EXEMPLOS.md`, the in-memory demo, the build and `make ajuda`;
  - `docker`: `docker compose config`, image build and smoke test with Postgres, seed and API (`scripts/demo-docker.sh`).

Dependencies: the ranges in `package.json` are pinned by `package-lock.json`, and CI and Docker install with `npm ci`.

Code layout:

```text
src/
  mascaramento/   PII detector and guardrail (assertSemPii)
  embeddings/     local hash embedding and gateway client
  agente/         heuristic, k-NN, hybrid, AI SDK agent, queue policy
  triagem/        pipeline (mask -> embedding -> neighbors -> agent -> policy -> threshold) and service
  persistencia/   database contract, memory and Postgres with pgvector
  avaliacao/      metrics, retrieval, threshold curve, local harness, PII evaluation, floors, report
  http/           NestJS controllers, guards (token, limit), error filter and OpenAPI contract
  dataset/        synthetic generator with a fixed seed
  cli/            seed compiled into the image
scripts/          dataset, evaluations, report, demo, documentation examples, migration and seed
dataset/          chamados.jsonl (300) and pii-adversarial.jsonl (150); pii-novos and injection (known and paraphrase)
eval/resultados/  versioned reports; CI fails if they diverge from the code
eval/pisos.json   quality floors; eval/RELATORIO.md is the generated report
experimentos/     local semantic embedding, in a separate subpackage (outside CI)
docs/             architecture, evaluation, masking, examples, limitations and ADRs
```

## Roadmap

1. Run the three models on the grouped holdout and fill in cost versus accuracy; calibrate each one's threshold with the same curve.
2. Measure the prompt injection sets against a real model, not just the obedient simulated one, and replace the pattern list with something that catches paraphrase (8 of 20 get through today).
3. Local NER for names before the rules, measured on the adversarial set and on a real anonymized sample.
4. Replace the synthetic set with real anonymized tickets, labeled with the support team, with a larger holdout.
5. Measure retrieval with a larger embedding and a reranker: the small semantic model was already tested and did not solve it.
6. Users and roles instead of the single token; rate limiting at the edge.
7. Original text encrypted with KMS in a store separate from the one the model sees.
8. Validate the Terraform and the image in a real account; HTTPS on the load balancer.
9. Track weekly drift in the category distribution and the review rate.

## Documentation

All linked documents are in Portuguese.

| document | what for |
| --- | --- |
| [docs/ARQUITETURA.md](docs/ARQUITETURA.md) | Components, sequence of a ticket, who sees what, states, data model |
| [docs/AVALIACAO.md](docs/AVALIACAO.md) | Protocol, full results, threshold curve, calibration, error analysis |
| [eval/RELATORIO.md](eval/RELATORIO.md) | Generated report: floors, CI per slice, McNemar, errors, PII and injection |
| [docs/MASCARAMENTO.md](docs/MASCARAMENTO.md) | Detector rules, real examples, measurement and limits |
| [docs/EXEMPLOS.md](docs/EXEMPLOS.md) | Real requests and responses, generated by the API and checked in CI |
| [docs/LIMITACOES.md](docs/LIMITACOES.md) | What never ran and where the project stops |
| [docs/adr](docs/adr/README.md) | Architecture decisions, with discarded alternatives |
| [experimentos/embedding-semantico](experimentos/embedding-semantico/README.md) | The same evaluation with a local embedding model |
| [docs/AUDITORIA.md](docs/AUDITORIA.md) | Repository audit: what was found and what was done |
| [CONTRIBUTING.md](CONTRIBUTING.md) | How to contribute and the repository rules |

## License

[MIT](LICENSE).
