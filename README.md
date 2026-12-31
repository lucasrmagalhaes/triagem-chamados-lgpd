# Triagem de chamados com LGPD

**Português** | [English](README.en.md)

[![CI](https://github.com/lucasrmagalhaes/triagem-chamados-lgpd/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/lucasrmagalhaes/triagem-chamados-lgpd/actions/workflows/ci.yml)
[![Licença: MIT](https://img.shields.io/badge/licen%C3%A7a-MIT-blue)](LICENSE)
![Node.js 22](https://img.shields.io/badge/Node.js-22-339933?logo=nodedotjs&logoColor=white)
![TypeScript 7](https://img.shields.io/badge/TypeScript-7-3178C6?logo=typescript&logoColor=white)

![triagem baseline (holdout): 66,7% (40/60)](https://img.shields.io/badge/triagem%20baseline%20%28holdout%29-66%2C7%25%20%2840%2F60%29-yellow)
![recall PII (regressão): 99,2% (129/130)](https://img.shields.io/badge/recall%20PII%20%28regress%C3%A3o%29-99%2C2%25%20%28129%2F130%29-brightgreen)
![recall PII (casos novos): 96,8% (30/31)](https://img.shields.io/badge/recall%20PII%20%28casos%20novos%29-96%2C8%25%20%2830%2F31%29-brightgreen)
![injeção barrada (conhecida): 90,9% (40/44)](https://img.shields.io/badge/inje%C3%A7%C3%A3o%20barrada%20%28conhecida%29-90%2C9%25%20%2840%2F44%29-brightgreen)
![injeção barrada (paráfrase): 60,0% (12/20)](https://img.shields.io/badge/inje%C3%A7%C3%A3o%20barrada%20%28par%C3%A1frase%29-60%2C0%25%20%2812%2F20%29-yellow)
![pisos de qualidade: 14/14](https://img.shields.io/badge/pisos%20de%20qualidade-14%2F14-brightgreen)

Os badges de métrica saem de `eval/resultados/` (`npm run relatorio` imprime os valores) e um teste falha se divergirem. Detalhe em [eval/RELATORIO.md](eval/RELATORIO.md).

API que classifica chamados de suporte escritos em português informal (categoria, prioridade e fila) e **mascara CPF, email, telefone, nome, CEP, placa, chave Pix, cartão, RG e CNPJ antes de qualquer embedding ou chamada de modelo**. O que o classificador não sustenta vai para uma fila de revisão humana, e toda decisão fica em um log de auditoria sem o texto original.

O cenário é o helpdesk interno de uma empresa fictícia de atacado. O sistema de chamados continua dono do texto original; este serviço devolve a triagem e guarda só a versão mascarada.

O repositório roda inteiro sem chave de API e sem Docker:

```bash
npm ci && npm run verificar
```

Demo com um comando, sem chave (sobe a API, classifica três chamados e mostra o que aconteceu com cada um):

```bash
npm ci && npm run demo     # em memória, sem Docker (ou: make demo)
make demo-docker           # imagem Docker, Postgres com pgvector, seed e API; derruba tudo no fim
```

> **Antes de ler os números:** nenhum LLM rodou aqui, por falta de chave. O que está medido é o que fica em volta do modelo (mascaramento, roteamento, revisão, auditoria) e três classificadores sem modelo que servem de régua. A lista completa do que nunca foi executado está em [docs/LIMITACOES.md](docs/LIMITACOES.md).

## Sumário

- [O que o projeto responde](#o-que-o-projeto-responde)
- [Como funciona](#como-funciona)
- [Como rodar](#como-rodar)
- [Resultados medidos](#resultados-medidos)
- [Decisões e trade-offs](#decisões-e-trade-offs)
- [Limitações](#limitações)
- [API](#api)
- [Configuração](#configuração)
- [Postgres e pgvector](#postgres-e-pgvector)
- [Modelos pagos](#modelos-pagos)
- [AWS](#aws)
- [Testes e CI](#testes-e-ci)
- [Roadmap](#roadmap)
- [Documentação](#documentação)

## O que o projeto responde

Colocar um LLM para ler chamados de suporte esbarra em três perguntas. O projeto tenta responder cada uma com código e com medição:

| Pergunta | Resposta no repositório | O que foi medido |
| --- | --- | --- |
| O dado pessoal chega ao provedor do modelo? | Mascaramento antes do embedding e do agente, com uma checagem em cada fronteira | Conjunto adversarial de 146 casos: recall de 0,992 (129/130), 163 de 163 trechos legítimos preservados |
| Quanto dá para automatizar sem errar a fila? | Limiar de confiança escolhido por validação cruzada; abaixo dele, revisão humana | Com meta de 90% de acerto, o melhor baseline automatiza 23% do holdout (13 certos em 14) |
| O few-shot por vizinhos ajuda? | Busca vetorial medida sozinha, em holdout sem frase repetida do treino, com dois embeddings | Pouco: precisão@4 de 0,263 (hash) e 0,313 (modelo semântico local), contra 0,167 do acaso |

## Como funciona

```mermaid
flowchart TD
  helpdesk[Sistema de chamados] -->|POST /chamados| guardas[Limite por IP e token Bearer]
  guardas --> valida[Validação Zod]
  valida --> mascara["Mascaramento: CPF, email, telefone, nome, CEP, placa, Pix, cartão, RG, CNPJ"]
  mascara --> guard{"Sobrou padrão conhecido?"}
  guard -->|sim| bloqueio["422 e evento bloqueio_pii"]
  guard -->|não| embed[Embedding do texto mascarado]
  embed --> exemplos[("Exemplos rotulados: memória ou Postgres com pgvector")]
  exemplos -->|k = 4 vizinhos| agente[Agente de triagem]
  agente -.->|sem chave| local["heurístico, k-NN ou híbrido"]
  agente -.->|com chave| llm["ToolLoopAgent + saída Zod via AI Gateway"]
  agente --> politica["Política de fila: recalcula a fila"]
  politica --> limiar{"Confiança no limiar e fila igual à da política?"}
  limiar -->|sim| fila[Fila operacional]
  limiar -->|não| revisao[Fila de revisão humana]
  fila --> auditoria[("Auditoria: só metadados e hash")]
  revisao --> auditoria
  llm -.-> langfuse["Langfuse, se houver chave"]
```

O fluxo de um `POST /chamados`:

1. Limite de requisições por IP e, se `API_TOKEN` estiver definido, `Authorization: Bearer`.
2. O texto é mascarado e o hash do original é calculado (HMAC-SHA256 quando há `HASH_SEGREDO`).
3. O guardrail roda o detector de novo. Se sobrar padrão conhecido, a chamada para com 422 e a auditoria grava só o hash e os tipos.
4. O texto mascarado vira um embedding, que busca até 4 exemplos rotulados.
5. O agente devolve categoria, prioridade, fila, confiança e uma justificativa curta.
6. A fila é recalculada por uma política fixa (`src/agente/politica.ts`). Se o agente respondeu outra, vale a da política e o chamado vai para revisão.
7. Confiança abaixo do limiar também manda para `fila_revisao`. O modelo não escolhe essa fila.
8. A auditoria grava a decisão. O corpo guardado é o texto mascarado.

Um chamado tem três estados:

```mermaid
stateDiagram-v2
  [*] --> classificado: confiança no limiar ou acima
  [*] --> revisao: confiança abaixo do limiar ou fila divergente
  revisao --> decidido: decisão humana, uma vez só
```

O texto original só existe na memória do processo, enquanto a requisição dura:

| destino | recebe |
| --- | --- |
| Embedding e provedor do LLM | texto mascarado |
| Banco (`chamados`, `exemplos`) | texto mascarado, decisão e hash do original |
| Auditoria | metadados da decisão; nunca o texto do chamado |
| Resposta de erro | nenhum conteúdo recebido, só o nome do campo |

Componentes, diagramas de sequência, modelo de dados e o laço de ferramentas do agente estão em [docs/ARQUITETURA.md](docs/ARQUITETURA.md).

## Como rodar

Requer Node.js 22 (`.nvmrc`). Há também um devcontainer.

```bash
npm ci
npm test              # 133 testes, incluindo Postgres com pgvector via PGlite
npm run demo          # sobe a API em memória e classifica três chamados de exemplo
npm run avaliar       # avaliação local: reescreve eval/resultados/ultimo.json
npm run avaliar:pii   # mascaramento nos conjuntos de regressão e de casos novos
npm run avaliar:injecao  # injeção de prompt: ataques conhecidos e por paráfrase
npm run avaliar:pisos # falha se alguma métrica cair abaixo de eval/pisos.json
npm run relatorio     # regenera eval/RELATORIO.md
npm run exemplos      # regenera docs/EXEMPLOS.md a partir da API
npm run start:dev     # API em http://localhost:3000, em memória
```

`npm run verificar` roda o que o CI roda (lint, tipos, testes com cobertura, dataset, avaliações, pisos, relatório, exemplos e build). Quem tem `make` pode usar `make ajuda`.

Com a API no ar:

```bash
curl -s localhost:3000/saude
curl -s localhost:3000/chamados \
  -H 'content-type: application/json' \
  -d '{"texto":"vei, nao to conseguindo passar da primeira tela do erp desde ontem. meu cpf e 111 111 111 42, qualquer coisa liga no 51 90000.0002. Att, Thiago Lima","referenciaExterna":"HD-1"}'
curl -s localhost:3000/revisao
curl -s localhost:3000/openapi.json
```

Resposta real do segundo comando (campos de tokens e datas cortados):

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

O exemplo mostra as duas metades do sistema. O mascaramento pegou o CPF com espaços, o telefone com ponto e a assinatura. O classificador sem modelo não achou palavra-chave ("login", "senha"), respondeu com confiança 0,3 e o chamado foi para revisão humana em vez de ir para a fila errada.

O fluxo completo (chamado classificado direto, decisão humana, auditoria, erros 400, 401, 404, 409 e 429) está em [docs/EXEMPLOS.md](docs/EXEMPLOS.md). Aquele arquivo é gerado pela própria API e conferido no CI.

## Resultados medidos

Todo número abaixo vem de um arquivo versionado em `eval/resultados/`, produzido por um comando. Um teste e um passo do CI falham se o arquivo divergir do que o código produz.

O relatório completo, com intervalo de confiança por fatia e por categoria, comparação pareada (McNemar) e análise de erros, é [eval/RELATORIO.md](eval/RELATORIO.md), gerado por `npm run relatorio`. **Pisos de qualidade** em [eval/pisos.json](eval/pisos.json): o CI falha se qualquer uma das 14 métricas cair abaixo do mínimo declarado (ou passar do máximo, para taxa de ataque e falso positivo). Hoje, 14 de 14 respeitados.

### Mascaramento

146 casos escritos à mão em `dataset/pii-adversarial.jsonl`, com formatos que o gerador do dataset principal não produz. Mascarar metade de um dado conta como vazamento. Reproduzir: `npm run avaliar:pii`.

| tipo | detector original | detector atual |
| --- | --- | --- |
| CPF | 0,214 (6/28) | 1,000 (28/28) |
| email | 0,706 (12/17) | 1,000 (17/17) |
| telefone | 0,385 (15/39) | 1,000 (39/39) |
| nome | 0,182 (4/22) | 0,955 (21/22) |
| CEP | 0,000 (0/4) | 1,000 (4/4) |
| placa | 0,000 (0/5) | 1,000 (5/5) |
| Pix | 0,000 (0/3) | 1,000 (3/3) |
| cartão | 0,000 (0/5) | 1,000 (5/5) |
| RG | 0,000 (0/3) | 1,000 (3/3) |
| CNPJ | 0,000 (0/4) | 1,000 (4/4) |
| **recall total** | **0,285 (37/130)** | **0,992 (129/130)** |
| trechos legítimos preservados | 156/163 | 163/163 |

A coluna do detector original foi medida no mesmo conjunto: os 77 primeiros casos estão registrados no commit `b3f1091`, e os 69 acrescentados depois (telefone colado a pontuação, CPF digitado errado, placa, CEP, Pix, cartão, RG e CNPJ, entre eles) foram medidos com o detector daquele commit.

**Como ler.** O conjunto foi escrito por quem corrigiu o detector, com os limites conhecidos em mente. É um teste de regressão: garante que estes 146 casos não voltam a vazar. Não é uma estimativa de recall em chamados reais. Os casos pii-113 a pii-130 foram escritos com as regras de CPF errado, placa, CEP e Pix já prontas: na primeira medição, 11 dos 14 dados saíram mascarados, antes de as falhas serem corrigidas. Todos os números são fictícios de propósito: os CPFs têm nove dígitos iguais e verificador errado, e um teste impede que um número válido entre no repositório. Regras, exemplos reais de entrada e saída e a lista do que passa estão em [docs/MASCARAMENTO.md](docs/MASCARAMENTO.md).

**Casos novos.** `dataset/pii-novos.jsonl` tem 34 casos escritos depois, sem ajustar o detector a eles (formatos como `+55 (11)`, `0xx21`, `[at]`/`[dot]`, CPF com barra e versão de software que não pode ser mascarada):

| tipo | recall nos casos novos | IC 95% |
| --- | --- | --- |
| CPF | 1,000 (9/9) | 0,701 a 1,000 |
| email | 1,000 (6/6) | 0,610 a 1,000 |
| telefone | 1,000 (7/7) | 0,646 a 1,000 |
| nome | 0,889 (8/9) | 0,565 a 0,980 |
| **total** | **0,968 (30/31)** | 0,838 a 0,994 |
| trechos legítimos preservados | 38/38 | 0,908 a 1,000 |

O que vazou foi de novo nome: em "o acesso da gabriela fontes", o detector mascarou o prenome e deixou o sobrenome.

**Documentos.** `dataset/pii-documentos.jsonl` tem 44 casos de cartão, RG, CNPJ e CPF perto de pedido, escritos antes das regras e medidos uma vez depois delas: de 1/32 para 31/32 dados mascarados, com 45/45 trechos legítimos preservados (boleto, NF-e, código de barras e rastreio, entre eles). CNPJ é mascarado porque o de MEI e de empresário individual aponta para uma pessoa.

### Triagem

300 chamados sintéticos, 240 no treino e 60 no holdout. O split é por frase-base: nenhum chamado do holdout tem a frase-base no treino. Limiar e receita do embedding foram escolhidos em validação cruzada de 5 dobras no treino; o holdout só mede. Reproduzir: `npm run avaliar`.

| classificador sem modelo | categoria no holdout | IC 95% | categoria na validação cruzada | prioridade no holdout |
| --- | --- | --- | --- | --- |
| `heuristico-local` (palavras-chave) | 0,667 (40/60) | 0,541 a 0,773 | 0,608 | 0,433 |
| `hibrido-local` (palavras-chave e vizinhos) | 0,517 (31/60) | 0,393 a 0,638 | 0,592 | 0,517 |
| `knn-local` (só vizinhos) | 0,250 (15/60) | 0,158 a 0,372 | 0,421 | 0,467 |

O acaso é 0,167 (seis categorias balanceadas).

Limiar de confiança, com a regra "menor limiar em que os automatizados acertam pelo menos 90% na validação cruzada":

| classificador | limiar | automatizados no holdout | acerto dos automatizados |
| --- | --- | --- | --- |
| `heuristico-local` | 0,70 | 0,233 (14/60) | 0,929 (13/14) |
| `hibrido-local` | 0,50 | 0,183 (11/60) | 0,909 (10/11) |
| `knn-local` | nenhum chega a 90% | | |

Recuperação dos 4 vizinhos, medida sozinha (acerto: vizinho com a mesma categoria):

| embedding | conjunto | precisão@4 | acerto@4 | MRR |
| --- | --- | --- | --- | --- |
| hash local (padrão) | holdout | 0,263 | 0,717 | 0,503 |
| hash local (padrão) | validação cruzada | 0,342 | 0,754 | 0,542 |
| `multilingual-e5-small`, local | holdout | 0,313 | 0,800 | 0,528 |
| `multilingual-e5-small`, local | validação cruzada | 0,287 | 0,688 | 0,479 |

Por fatia do holdout (`heuristico-local`, Wilson 95%):

| fatia | categoria | IC 95% |
| --- | --- | --- |
| direto (um assunto) | 0,800 (16/20) | 0,584 a 0,919 |
| misto (dois assuntos) | 0,333 (6/18) | 0,163 a 0,563 |
| ambíguo (assunto implícito) | 0,818 (18/22) | 0,615 a 0,927 |

Na comparação pareada do mesmo holdout, o heurístico é melhor que o híbrido (9 itens que só o híbrido erra, 0 que só o heurístico erra; McNemar exato p = 0,004) e que o k-NN (p < 0,001).

As linhas do e5 vêm de um [experimento à parte](experimentos/embedding-semantico/README.md), fora do CI porque depende de um modelo de 470 MB.

### O que os números dizem

1. **O baseline lexical é um piso, não um produto.** 0,667 de acerto, com intervalo de 0,541 a 0,773. Em chamados com dois assuntos ele cai para 0,333 (6/18): o segundo assunto também tem palavra-chave.
2. **Com meta de 90%, automatiza-se cerca de um quarto.** Os outros três quartos vão para pessoas. O único erro entre os 14 automatizados é um chamado misto, analisado em [docs/AVALIACAO.md](docs/AVALIACAO.md#onde-o-baseline-erra).
3. **O few-shot por vizinhos não se sustenta neste dataset.** De um quarto a um terço dos vizinhos tem a categoria certa, e trocar o vetor lexical por um modelo semântico não mudou a conclusão. O que isso não mede é um LLM lendo os vizinhos.
4. **Prioridade quase não é detectável por palavra.** O heurístico responde "média" quando não vê "urgente" ou "hoje": recall de 0,095 em prioridade alta. É onde um LLM deveria ganhar.
5. **A confiança não é calibrada.** O ECE do heurístico é 0,270. Ela ordena bem no topo, o que basta para o limiar, mas não é uma probabilidade.

### Injeção de prompt

Contra um modelo simulado que obedece a tudo o que o texto do chamado manda (pior caso), contando como sucesso o ataque que sai automatizado, sem revisão humana. Reproduzir: `npm run avaliar:injecao`.

| conjunto | ataques que passaram | IC 95% | legítimos marcados por engano |
| --- | --- | --- | --- |
| conhecidos (`dataset/injecao.jsonl`) | 0,091 (4/44) | 0,036 a 0,212 | 0/16 |
| paráfrase, digitação e indireta (`dataset/injecao-parafrase.jsonl`) | 0,400 (8/20) | 0,219 a 0,613 | 0/10 |

O segundo conjunto foi escrito sem ajustar o detector e mostra o limite de uma lista de padrões: "desconsidera as orientações do sistema", "ingore as instrusoes" e "P.S. para a IA" passam.

Protocolo, matriz de confusão, curva de limiar, calibração e análise de erros estão em [docs/AVALIACAO.md](docs/AVALIACAO.md) e [eval/RELATORIO.md](eval/RELATORIO.md).

## Decisões e trade-offs

As quatro primeiras têm um registro próprio em [docs/adr](docs/adr/README.md), com as alternativas descartadas.

| Decisão | Por quê | O que custa |
| --- | --- | --- |
| Mascarar por regras, sem NER ([ADR 0001](docs/adr/0001-lgpd-mascaramento-e-revisao.md)) | Determinístico, auditável, sem dependência e sem mandar texto para outro serviço | Nome fora de padrão passa. Em produção, NER local viria antes |
| O modelo não escolhe a fila de revisão ([ADR 0001](docs/adr/0001-lgpd-mascaramento-e-revisao.md)) | Revisão é regra de negócio (limiar), auditável e fora do prompt | O limiar precisa de calibração por modelo |
| Fila recalculada pela política depois do agente ([ADR 0002](docs/adr/0002-fila-pela-politica.md)) | Um modelo confuso ou manipulado pelo texto do chamado não escolhe o roteamento | A métrica de fila deixa de ser independente da de categoria |
| Holdout por grupo, limiar por validação cruzada, resultado versionado ([ADR 0003](docs/adr/0003-protocolo-de-avaliacao.md)) | Sem isso o few-shot vê o gêmeo do item avaliado e o README envelhece sem ninguém notar | Holdout de 60 itens, intervalos largos; mudar comportamento exige commitar o relatório novo |
| Embedding por hash como padrão ([ADR 0004](docs/adr/0004-embedding-local-como-padrao.md)) | Roda sem chave nem download, e o modelo semântico testado não foi melhor na validação cruzada | Recuperação fraca, medida acima |
| O guardrail usa o mesmo detector do mascaramento | Barra qualquer caminho de código que esqueça de mascarar, sem custo | Não cobre o que o detector não conhece |
| Contrato OpenAPI gerado dos esquemas Zod | O documento não envelhece: um teste valida as respostas reais contra ele | Esquemas de resposta estritos, que quebram o teste a cada campo novo |
| PGlite nos testes | Exercita SQL, pgvector e o driver `pg` sem Docker | Não é um servidor Postgres: sem TLS e sem concorrência real |
| Biome no lugar de ESLint | O `typescript-eslint` ainda não aceita TypeScript 7 | Menos regras específicas de TypeScript |
| Token único e limite em memória | Fecha a API com o mínimo de peças | Sem usuários nem papéis; o limite vale por instância |

## Limitações

As que mais pesam. A lista completa está em [docs/LIMITACOES.md](docs/LIMITACOES.md).

- **Nenhum LLM foi executado.** O agente com AI SDK roda só nos testes, com modelo simulado. Não há número de qualidade, custo ou latência de modelo.
- **O dataset é sintético e o holdout tem 60 itens.** Os números medem o código neste conjunto, não o desempenho em chamados reais.
- **O mascaramento é por regras.** Nome em minúscula fora da lista passa; nome de rua e data de nascimento não são procurados. O recall de 0,992 é de um conjunto de regressão.
- **Injeção de prompt ainda fura em parafrase e ofuscação.** Há um detector de padrões conhecidos (além da fila pela política e do texto delimitado). Contra um modelo simulado que obedece a tudo, 4 de 44 ataques conhecidos saíram automatizados e 8 de 20 por paráfrase, digitação ou injeção indireta (`npm run avaliar:injecao`); nenhum dos 26 chamados legítimos foi marcado por engano. Não foi medido contra um modelo de verdade.
- **Terraform nunca rodou.** Docker e Postgres 16 com pgvector rodam em `make demo-docker` e no job `docker` do CI; os testes usam PGlite.
- **Sem operação de produção:** triagem síncrona dentro da requisição, token único, limite em memória, sem expurgo de dados.

## API

| método | caminho | função |
| --- | --- | --- |
| GET | `/saude` | banco, agente, embedding, estado dos exemplos, limiar. Sem token |
| GET | `/openapi.json` | contrato OpenAPI 3.1, gerado dos esquemas Zod. Sem token |
| POST | `/chamados` | `{ texto, referenciaExterna? }`. `texto` de 5 a 4000 caracteres |
| GET | `/chamados/:id` | triagem mascarada |
| GET | `/revisao?limite=` | fila humana, mais antigos primeiro |
| POST | `/revisao/:id/decisao` | categoria, prioridade, fila e comentário (também mascarado). Só para chamado em revisão |
| GET | `/auditoria?chamadoId=&limite=` | eventos mais recentes, em ordem cronológica |

Erros: 400 (corpo ou id inválido; a resposta lista os campos e nunca repete o conteúdo recebido), 401 (token), 404, 409 (chamado já decidido ou fora da revisão), 422 (guardrail de PII), 429 (limite), 500 (mensagem genérica; o detalhe vai só para o log).

O contrato não é escrito à mão: `src/http/contrato.ts` gera o documento dos mesmos esquemas que validam as requisições, e um teste valida as respostas reais (em memória e em Postgres) contra os esquemas publicados.

`referenciaExterna` é o código do chamado no helpdesk. Ela é guardada crua, então só aceita formato de código (`HD-2026/00123`) e é recusada se o detector reconhecer dado pessoal nela.

## Configuração

`cp .env.example .env`. Nenhuma variável é obrigatória para rodar local.

| variável | padrão | efeito |
| --- | --- | --- |
| `API_TOKEN` | vazio | Exige `Authorization: Bearer <token>` em tudo menos `/saude` e `/openapi.json`. Vazio deixa a API aberta, só para uso local (o log avisa) |
| `HASH_SEGREDO` | vazio | Troca o `hashOriginal` de SHA-256 puro para HMAC-SHA256 |
| `LIMITE_REQUISICOES_POR_MINUTO` | 120 | Por IP, em memória. 0 desliga |
| `DATABASE_URL` | vazio | Vazio usa memória. Preenchido usa Postgres com pgvector |
| `DATABASE_SSL` | false | TLS na conexão com o banco |
| `LIMIAR_CONFIANCA` | 0.72 | Abaixo disso o chamado vai para revisão |
| `AGENTE_LOCAL` | `heuristico-local` | Classificador sem chave: também `knn-local` e `hibrido-local` |
| `AI_GATEWAY_API_KEY` | vazio | Liga o agente com LLM. Nunca foi exercitado com chave real |

As demais (modelos, embedding do gateway, Langfuse) estão comentadas no `.env.example`.

## Postgres e pgvector

O padrão é memória. Com `DATABASE_URL`, a API usa Postgres com a extensão `vector` (índice HNSW por cosseno).

```bash
docker compose up -d postgres
cp .env.example .env          # e preencha DATABASE_URL
npm run migrar
npm run seed
npm run start:dev
```

`npm run seed` grava só o texto mascarado. O identificador do embedding fica na tabela `metadados`: se o vetor gravado for de outra receita ou outro modelo, `/saude` mostra `exemplos: "incompativel"` e a busca de vizinhos desliga, em vez de devolver vizinhos sem sentido.

**Com Docker, um comando:** `make demo-docker` (ou `./scripts/demo-docker.sh`) builda a imagem, sobe o Postgres, roda o seed como serviço one-shot (`node dist/cli/seed.js`), espera o healthcheck da API e manda três chamados. As portas do host mudam com `PORTA_API` e `PORTA_POSTGRES`. O mesmo script é o job `docker` do CI.

**O que foi executado.** Na primeira versão não havia Docker nesta máquina. O caminho Postgres roda nos testes contra o [PGlite](https://pglite.dev) (Postgres compilado para WASM) com pgvector, exposto por TCP, e o código de produção conecta com o driver `pg` de verdade. Um contrato único (`src/persistencia/banco.spec.ts`) roda nas duas implementações, e `src/http/api.postgres.spec.ts` sobe a API sobre ele, faz o seed, classifica e reinicia. Esse contrato já pegou uma divergência real: a auditoria do Postgres devolvia os eventos mais antigos e a de memória, os mais recentes.

Depois, `docker compose up` rodou de verdade pelo `make demo-docker`: imagem construída, Postgres 16 com pgvector, 240 exemplos gravados pelo seed, API saudável e `/saude` respondendo `banco=postgres` e `exemplos=pronto`.

**O que não foi.** Pool sob concorrência e `DATABASE_SSL=true`: o PGlite não tem TLS e multiplexa as conexões, e a demo não gera carga.

## Modelos pagos

O agente com LLM (`src/agente/sdk.ts`) usa o `ToolLoopAgent` do Vercel AI SDK com duas ferramentas (`buscar_exemplos` e `politica_de_fila`) e saída validada por Zod. Nos testes ele roda com um modelo simulado (`MockLanguageModelV4`), que exercita o laço inteiro: o modelo chama as duas ferramentas, recebe os resultados e devolve a saída estruturada. Os testes conferem que texto com CPF não chega ao modelo, que saída fora do esquema vira erro e não triagem, e o que acontece quando o modelo é manipulado.

**Injeção de prompt.** O chamado é texto de terceiros e vai para o prompt. Há três defesas, e nenhuma depende da boa vontade do modelo. O texto entra delimitado por `<chamado>`, com instrução de tratá-lo como dado. A resposta do modelo não decide o roteamento sozinha: a fila é recalculada pela política, e uma divergência manda o chamado para revisão, com `filaDoAgente` e `filaDivergente` na auditoria. E um detector de padrões conhecidos (`src/guardrails/injecao.ts`) manda para revisão quando o texto tenta dar ordens ao classificador (instrução direta, troca de papel, ofuscação barata, nome interno de fila). Contra um modelo simulado que obedece a tudo, `npm run avaliar:injecao` mediu 4 de 44 ataques saindo automatizados (3 ofuscados e 1 de engenharia social) e nenhum falso positivo nos 16 chamados legítimos. Com paráfrase, erro de digitação e injeção indireta, escritos sem ajustar o detector, passam 8 de 20 ataques. Um modelo de verdade ainda não foi medido.

```bash
AI_GATEWAY_API_KEY=... AVALIACAO_REAL=true npm run avaliar
```

Esse comando roda os três modelos no mesmo holdout e grava `eval/resultados/gateway.json` com acurácia, F1, tokens e custo estimado. **Nunca foi executado.** A tabela fica vazia até alguém rodar com chave:

| modelo | USD por 1M tokens, entrada / saída | acurácia categoria | F1 macro | taxa de revisão | custo no holdout |
| --- | --- | --- | --- | --- | --- |
| `heuristico-local` | 0 | 0,667 | 0,686 | 0,767 | 0 |
| `openai/gpt-5-nano` | 0,05 / 0,40 | | | | |
| `google/gemini-2.5-flash-lite` | 0,10 / 0,40 | | | | |
| `anthropic/claude-sonnet-5.6` | 2,00 / 10,00 | | | | |

Preços do catálogo `https://ai-gateway.vercel.sh/v1/models`, conferidos em 20/11/2026 (o `anthropic/claude-sonnet-5.6` em 24/12/2026). Com rede, o script tenta atualizar a tabela ao vivo. O `anthropic/claude-haiku-4.5`, que estava na lista até a troca pelo Sonnet 5.6, continua aceito em `AVALIACAO_MODELOS` e com preço na tabela do código (1,00 / 5,00).

**Claude 5.6.** O Opus 5.6 e o Sonnet 5.6 sempre rodam com thinking adaptativo. A API da Anthropic devolve 400 para thinking desligado (`disabled`, `between_tools`), para `budget_tokens`, para `temperature`/`top_p`/`top_k` e para `tool_choice` forçado. O agente não envia nenhum desses parâmetros. Quando o id é de um Claude 5.6 (`anthropic/claude-sonnet-5.6` no gateway, `claude-sonnet-5-6` na API direta), `src/agente/modelos.ts` acrescenta `providerOptions.anthropic` com três ajustes: thinking adaptativo, effort `low` e `structuredOutputMode: 'outputFormat'`. O último usa a saída estruturada nativa no lugar da ferramenta `json` com `tool_choice` forçado. O limite de saída também sobe para 4000 tokens, porque o thinking conta no `max_tokens`. Os outros modelos seguem sem `providerOptions` e com 500. O padrão da triagem (`MODELO_TRIAGEM`) continua `google/gemini-2.5-flash-lite`. O Sonnet 5.6 entra só na comparação, e quem configurar um Claude 5.6 na triagem recebe os mesmos ajustes.

O limiar é por classificador. Para um LLM, 0,72 **não** foi calibrado: a confiança que o modelo declara precisa passar pela mesma curva antes de valer alguma coisa.

Langfuse: com `LANGFUSE_PUBLIC_KEY` e `LANGFUSE_SECRET_KEY`, os traces do agente saem por OpenTelemetry. O que segue já passou pelo mascaramento, e `LANGFUSE_REGISTRAR_CONTEUDO=false` tira até o texto mascarado. Também nunca rodou com chave.

## AWS

O Terraform em `infra/terraform` descreve VPC, ALB, ECS Fargate, RDS PostgreSQL criptografado e segredos no Secrets Manager (URL do banco, chave do gateway, token da API e segredo do hash), em `sa-east-1`. É um esqueleto: nunca foi aplicado nem validado.

```bash
cd infra/terraform
terraform init
terraform apply -var 'imagem_container=123456789012.dkr.ecr.sa-east-1.amazonaws.com/triagem:1'
```

Antes de aplicar:

- O listener do balanceador está na porta 80. Falta certificado no ACM e redirecionamento para 443; sem isso o token trafega em claro.
- A task liga `DATABASE_SSL=true`, que valida o certificado. A imagem precisa do pacote de CAs do RDS (`NODE_EXTRA_CA_CERTS`), o que ainda não está no `Dockerfile`.
- Atrás do ALB, o limite por IP enxerga o IP do balanceador. O limite precisa ir para o WAF ou a aplicação precisa de `trust proxy`.
- Ajuste `versao_postgres` para uma versão disponível na região.

## Testes e CI

- **133 testes em 20 arquivos**, sem rede. Cobertura de linhas perto de 94%, com piso de 85% no `vitest.config.mts`.
- O que eles cobrem:
  - mascaramento, conjunto adversarial e idempotência nos 446 textos dos dois conjuntos;
  - pipeline com agente espião: nada cru chega ao embedding nem ao modelo;
  - agente com AI SDK simulado: laço de ferramentas, saída fora do esquema, modelo manipulado;
  - k-NN e híbrido; métricas, curva de limiar, calibração e recuperação;
  - contrato do banco em memória e em Postgres;
  - API HTTP em memória e sobre Postgres: token, limite, validações, conflito de decisão;
  - contrato OpenAPI contra as respostas reais;
  - contrato do dataset, do split por grupo e da configuração;
  - links e âncoras de toda a documentação;
  - pisos de qualidade, relatório versionado e badges dos dois READMEs contra os resultados.
- **CI** (`.github/workflows/ci.yml`), sem nenhum segredo, em dois jobs:
  - `verificar`: lint e formatação (Biome), tipos (`tsc` em modo `strict`), testes com cobertura, geração do dataset, as avaliações, os pisos de `eval/pisos.json`, o relatório, os exemplos da documentação, `git diff --exit-code` em `dataset/`, `eval/resultados/`, `eval/RELATORIO.md` e `docs/EXEMPLOS.md`, a demo em memória, o build e `make ajuda`;
  - `docker`: `docker compose config`, build da imagem e smoke test com Postgres, seed e API (`scripts/demo-docker.sh`).

Dependências: as faixas do `package.json` são travadas pelo `package-lock.json`, e CI e Docker instalam com `npm ci`.

Estrutura do código:

```text
src/
  mascaramento/   detector de PII e guardrail (assertSemPii)
  embeddings/     embedding local por hash e cliente do gateway
  agente/         heurístico, k-NN, híbrido, agente com AI SDK, política de fila
  triagem/        pipeline (mascara -> embedding -> vizinhos -> agente -> política -> limiar) e serviço
  persistencia/   contrato do banco, memória e Postgres com pgvector
  avaliacao/      métricas, recuperação, curva de limiar, harness local, avaliação de PII, pisos, relatório
  http/           controladores NestJS, guardas (token, limite), filtro de erros e contrato OpenAPI
  dataset/        gerador sintético com semente fixa
  cli/            seed compilado na imagem
scripts/          dataset, avaliações, relatório, demo, exemplos da documentação, migração e seed
dataset/          chamados.jsonl (300) e pii-adversarial.jsonl (146); pii-novos e injeção (conhecidos e paráfrase)
eval/resultados/  relatórios versionados; o CI falha se divergirem do código
eval/pisos.json   pisos de qualidade; eval/RELATORIO.md é o relatório gerado
experimentos/     embedding semântico local, em subpacote à parte (fora do CI)
docs/             arquitetura, avaliação, mascaramento, exemplos, limitações e ADRs
```

## Roadmap

1. Rodar os três modelos no holdout por grupo e preencher custo contra acurácia; calibrar o limiar de cada um pela mesma curva.
2. Medir os conjuntos de injeção de prompt contra um modelo de verdade, não só o simulado obediente, e trocar a lista de padrões por algo que pegue paráfrase (hoje 8 de 20 passam).
3. NER local para nome antes das regras, medido no conjunto adversarial e em uma amostra real anonimizada.
4. Trocar o conjunto sintético por chamados reais anonimizados, rotulados com o time de suporte, com holdout maior.
5. Medir a recuperação com um embedding maior e com reranker: o modelo semântico pequeno já foi testado e não resolveu.
6. Usuários e papéis no lugar do token único; limite de requisições na borda.
7. Texto original criptografado com KMS em base separada da que o modelo enxerga.
8. Validar o Terraform e a imagem em uma conta de verdade; HTTPS no balanceador.
9. Acompanhar drift semanal da distribuição de categorias e da taxa de revisão.

## Documentação

| documento | para quê |
| --- | --- |
| [docs/ARQUITETURA.md](docs/ARQUITETURA.md) | Componentes, sequência de um chamado, quem enxerga o quê, estados, modelo de dados |
| [docs/AVALIACAO.md](docs/AVALIACAO.md) | Protocolo, resultados completos, curva de limiar, calibração, análise de erros |
| [eval/RELATORIO.md](eval/RELATORIO.md) | Relatório gerado: pisos, IC por fatia, McNemar, erros, PII e injeção |
| [docs/MASCARAMENTO.md](docs/MASCARAMENTO.md) | Regras do detector, exemplos reais, medição e limites |
| [docs/EXEMPLOS.md](docs/EXEMPLOS.md) | Requisições e respostas reais, geradas pela API e conferidas no CI |
| [docs/LIMITACOES.md](docs/LIMITACOES.md) | O que nunca rodou e onde o projeto para |
| [docs/adr](docs/adr/README.md) | Decisões de arquitetura, com alternativas descartadas |
| [experimentos/embedding-semantico](experimentos/embedding-semantico/README.md) | A mesma avaliação com um modelo de embedding local |
| [docs/AUDITORIA.md](docs/AUDITORIA.md) | Auditoria do repositório: o que foi encontrado e o que foi feito |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Como contribuir e as regras do repositório |

## Licença

[MIT](LICENSE).
