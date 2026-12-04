# Triagem de chamados com LGPD

API que classifica chamados de suporte escritos em português informal (categoria, prioridade e fila) e **mascara CPF, email, telefone e nome antes de qualquer embedding ou chamada de modelo**. O que o classificador não sustenta vai para uma fila de revisão humana, e toda decisão fica em um log de auditoria sem o texto original.

O cenário é o helpdesk interno de uma empresa fictícia de atacado. O sistema de chamados continua dono do texto original; este serviço devolve a triagem e guarda só a versão mascarada.

O repositório roda inteiro sem chave de API e sem Docker: `npm ci && npm run verificar`.

## Por que este projeto existe

Colocar um LLM para ler chamados de suporte esbarra em três perguntas, e o projeto tenta responder cada uma com código e com medição:

| Pergunta | Resposta no repositório | Como é medido |
| --- | --- | --- |
| O dado pessoal chega ao provedor do modelo? | Mascaramento antes do embedding e do agente, com uma checagem em cada fronteira ([ADR 0001](docs/adr/0001-lgpd-mascaramento-e-revisao.md)) | Conjunto adversarial de 77 casos: recall 0,985 (65/66), 81 de 81 trechos legítimos preservados |
| Quanto dá para automatizar sem errar a fila? | Limiar de confiança escolhido por validação cruzada; abaixo dele, revisão humana | Com meta de 90% de acerto, o baseline automatiza 23% do holdout (13 certos em 14) |
| O few-shot por vizinhos ajuda? | Busca vetorial medida sozinha, em holdout sem frase repetida do treino, com dois embeddings | Pouco: precisão@4 de 0,263 com o embedding por hash e de 0,313 com um modelo semântico local, contra 0,167 do acaso |

O que **não** foi medido: nenhum modelo pago rodou (não há chave neste ambiente). A tabela de comparação de LLMs está vazia de propósito. Ver [O que nunca rodou](#o-que-nunca-rodou).

## Arquitetura

```mermaid
flowchart TD
  helpdesk[Sistema de chamados] -->|POST /chamados| guardas[Limite por IP e token Bearer]
  guardas --> valida[Validação Zod]
  valida --> mascara["Mascaramento: CPF, email, telefone, nome"]
  mascara --> guard{"Sobrou padrão conhecido?"}
  guard -->|sim| bloqueio["422 e evento bloqueio_pii"]
  guard -->|não| embed[Embedding do texto mascarado]
  embed --> exemplos[("Exemplos rotulados: memória ou Postgres com pgvector")]
  exemplos -->|k = 4 vizinhos| agente[Agente de triagem]
  agente -.->|sem chave| local["heurístico, k-NN ou híbrido"]
  agente -.->|com chave| llm["ToolLoopAgent + saída Zod via AI Gateway"]
  agente --> limiar{"Confiança maior ou igual ao limiar?"}
  limiar -->|sim| fila[Fila operacional]
  limiar -->|não| revisao[Fila de revisão humana]
  fila --> auditoria[("Auditoria: só metadados e hash")]
  revisao --> auditoria
  llm -.-> langfuse["Langfuse, se houver chave"]
```

O fluxo de um `POST /chamados`:

1. Limite de requisições por IP e, se `API_TOKEN` estiver definido, `Authorization: Bearer`.
2. Mascara o texto e calcula o hash do original (HMAC-SHA256 quando há `HASH_SEGREDO`).
3. O guardrail roda o detector de novo. Se sobrar padrão conhecido, a chamada para com 422 e a auditoria grava só o hash e os tipos.
4. Gera o embedding do texto mascarado e busca até 4 exemplos rotulados.
5. O agente devolve categoria, prioridade, fila, confiança e uma justificativa curta. A fila gravada é sempre recalculada pela política fixa (`src/agente/politica.ts`) a partir da categoria e da prioridade; se o agente respondeu outra fila, vale a da política e o chamado vai para revisão.
6. Confiança abaixo do limiar manda o chamado para `fila_revisao`. O modelo não escolhe essa fila.
7. A auditoria grava a decisão. O corpo guardado é o texto mascarado.

Estrutura do código:

```text
src/
  mascaramento/   detector de PII e guardrail (assertSemPii)
  embeddings/     embedding local por hash e cliente do gateway
  agente/         heurístico, k-NN, híbrido, agente com AI SDK, política de fila
  triagem/        pipeline (mascara -> embedding -> vizinhos -> agente -> limiar) e serviço
  persistencia/   contrato do banco, memória e Postgres com pgvector
  avaliacao/      métricas, recuperação, curva de limiar, harness local, avaliação de PII
  http/           controladores NestJS, guardas (token, limite), filtro de erros e contrato OpenAPI
  dataset/        gerador sintético com semente fixa
dataset/          chamados.jsonl (300) e pii-adversarial.jsonl (77)
eval/resultados/  relatórios versionados; o CI falha se divergirem do código
experimentos/     embedding semântico local, em subpacote à parte (fora do CI)
```

## Como rodar

Requer Node.js 22 (`.nvmrc`). Há também um devcontainer.

```bash
npm ci
npm test              # 76 testes, incluindo Postgres com pgvector via PGlite
npm run avaliar       # avaliação local: reescreve eval/resultados/ultimo.json
npm run avaliar:pii   # mascaramento no conjunto adversarial
npm run start:dev     # API em http://localhost:3000, em memória
```

`npm run verificar` roda o que o CI roda (lint, tipos, testes com cobertura, dataset, avaliações e build). Quem tem `make` pode usar `make ajuda`.

Com a API no ar:

```bash
curl -s localhost:3000/saude
curl -s localhost:3000/chamados \
  -H 'content-type: application/json' \
  -d '{"texto":"vei, nao to conseguindo passar da primeira tela do erp desde ontem. meu cpf e 390 533 447 05, qualquer coisa liga no 51 99876.5432. Att, Thiago Lima","referenciaExterna":"HD-1"}'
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

O exemplo é escolhido para mostrar as duas metades do sistema: o mascaramento pegou o CPF com espaços, o telefone com ponto e a assinatura; o classificador sem modelo não achou palavra-chave ("login", "senha"), respondeu com confiança 0,3 e o chamado foi para revisão humana em vez de ir para a fila errada.

### Variáveis de ambiente

`cp .env.example .env`. Nenhuma é obrigatória para rodar local.

| variável | padrão | efeito |
| --- | --- | --- |
| `API_TOKEN` | vazio | Exige `Authorization: Bearer <token>` em tudo menos `/saude`. Vazio deixa a API aberta, só para uso local (o log avisa) |
| `HASH_SEGREDO` | vazio | Troca o `hashOriginal` de SHA-256 puro para HMAC-SHA256 |
| `LIMITE_REQUISICOES_POR_MINUTO` | 120 | Por IP, em memória. 0 desliga |
| `DATABASE_URL` | vazio | Vazio usa memória. Preenchido usa Postgres com pgvector |
| `DATABASE_SSL` | false | TLS na conexão com o banco |
| `LIMIAR_CONFIANCA` | 0.72 | Abaixo disso o chamado vai para revisão |
| `AGENTE_LOCAL` | `heuristico-local` | Classificador sem chave: também `knn-local` e `hibrido-local` |
| `AI_GATEWAY_API_KEY` | vazio | Liga o agente com LLM. Nunca foi exercitado com chave real |

## Mascaramento

O detector (`src/mascaramento/mascaramento.ts`) não usa modelo. Ele junta:

- **CPF**: com pontuação canônica sempre; com espaços, barra ou só dígitos quando o dígito verificador fecha ou a palavra "cpf" vem antes. Um pedido de 11 dígitos continua no texto.
- **Telefone**: DDD válido com celular ou fixo, com espaço, ponto, hífen, parênteses ou `+55`; celular sem DDD; fixo sem DDD só depois de rótulo ("telefone:", "zap").
- **Email**: formato comum, com espaço em volta do `@` ou escrito "arroba".
- **Nome**: lista de nomes e sobrenomes comuns, frase de apresentação ("me chamo", "aqui é o"), assinatura ("Att,", "Atenciosamente"), rótulo ("cliente", "sr.", "dona"), sequência de palavras com inicial maiúscula e sobrenome colado em nome conhecido. Lugares ("São Paulo", "porto de Santos") e papéis ("sou o responsável") ficam de fora.

A mesma detecção roda de novo como guardrail em cada fronteira (embedding, exemplos, prompt, ferramenta do agente). Ela protege contra um caminho de código que esqueça de mascarar; **não** protege contra um formato que o detector não conhece.

### Medição

`dataset/pii-adversarial.jsonl` tem 77 casos escritos à mão, com formatos que o gerador do dataset principal não produz, e 17 casos sem dado pessoal para medir o que é apagado por engano. O critério é duro: mascarar metade de um dado conta como vazamento.

| tipo | antes | depois |
| --- | --- | --- |
| CPF | 0,500 (8/16) | 1,000 (16/16) |
| email | 0,778 (7/9) | 1,000 (9/9) |
| telefone | 0,368 (7/19) | 1,000 (19/19) |
| nome | 0,182 (4/22) | 0,955 (21/22) |
| **recall total** | **0,394 (26/66)** | **0,985 (65/66)** |
| trechos legítimos preservados | 77/81 | 81/81 |

Reproduzir: `npm run avaliar:pii` (resultado em `eval/resultados/pii.json`). A coluna "antes" é o detector original no mesmo conjunto, registrada no commit `b3f1091` ("test: mede o mascaramento em conjunto adversarial de PII").

**Como ler esse número.** O conjunto foi escrito pela mesma pessoa que corrigiu o detector, com os limites conhecidos em mente. Ele é um teste de regressão: garante que estes 77 casos não voltam a vazar. Não é uma estimativa de recall em chamados reais, que só sai com dado real anonimizado e rotulado.

### Limites conhecidos

Passam sem máscara:

- nome em minúscula, fora da lista e sem frase de apresentação: "quem abriu foi o kevin" (é o caso que falha no conjunto);
- nome isolado com maiúscula sem rótulo nem "do/da" depois: "Kelly pediu acesso";
- outros dados pessoais que o detector nem tenta: RG, endereço, data de nascimento, número de cartão, chave Pix aleatória.

Falsos positivos que mudam o texto:

- nome próprio de empresa ou evento com duas maiúsculas vira nome: "Black Friday" e "Casas Bahia" viram `[NOME_1]`;
- número com espaços cujo dígito verificador fecha por coincidência vira CPF: "pedido 123 456 789 09";
- número de 10 dígitos com separador e DDD válido vira telefone: "nota 11 3456-7890".

O `hashOriginal` sem `HASH_SEGREDO` é um SHA-256 puro de um texto curto: quem lê o banco consegue testar CPFs candidatos contra ele. Em qualquer ambiente que não seja a máquina local, defina o segredo.

O caminho de produção para nome é um modelo de NER rodando localmente, antes do provedor. O detector por regras fica como segunda camada e como guardrail.

## Avaliação da triagem

### Dataset

`dataset/chamados.jsonl` tem 300 chamados sintéticos, gerados por `npm run dataset` com semente 42. 146 trazem CPF, email, telefone ou nome inventados. O texto varia de uma frase curta a um relato com saudação, contexto e ruído, com gíria, erro de digitação e dois assuntos no mesmo chamado.

| tipo | quantidade | o que é |
| --- | --- | --- |
| direto | 123 | um assunto, com vocabulário e tamanho variados |
| misto | 99 | dois assuntos. O rótulo é o principal |
| ambíguo | 78 | duas leituras defensáveis. O rótulo é a intenção de quem escreveu a cena |

Categorias: acesso, pagamento, bug, cadastro, entrega, dúvida. Prioridades: baixa, média, alta, urgente.

### Protocolo

- **Holdout por frase-base.** O gerador monta cada chamado a partir de uma frase-base (178 no total) e varia saudação, gíria e PII em volta. Cada chamado carrega o campo `grupo`, e o split é por grupo: 240 chamados no treino, 60 no holdout (10 por categoria, 37 grupos), e nenhum chamado do holdout tem a frase-base no treino. Na versão anterior do split, 47 dos 61 itens do holdout tinham.
- **O holdout não escolhe nada.** Limiar e receita do embedding foram decididos em validação cruzada de 5 dobras por grupo, só no treino. O holdout só mede.
- **Intervalo junto do ponto.** Com 60 itens, a acurácia vem com intervalo de Wilson de 95%.
- **Determinístico.** `npm run avaliar` produz sempre o mesmo `eval/resultados/ultimo.json`. O arquivo é versionado, um teste compara com o que o código produz e o CI falha em caso de divergência. Todo número abaixo está nesse arquivo.

### Classificadores sem modelo

Os três rodam sem rede e sem custo. `heuristico-local` conta palavras-chave e ignora os vizinhos. `knn-local` vota só com os 4 vizinhos recuperados e ignora o texto. `hibrido-local` soma as duas fontes com peso igual.

| classificador | categoria no holdout | IC 95% | F1 macro | categoria na validação cruzada (n=240) | prioridade no holdout |
| --- | --- | --- | --- | --- | --- |
| `heuristico-local` | 0,667 (40/60) | 0,541 a 0,773 | 0,686 | 0,608 | 0,433 |
| `hibrido-local` | 0,517 (31/60) | 0,393 a 0,638 | 0,518 | 0,592 | 0,517 |
| `knn-local` | 0,250 (15/60) | 0,158 a 0,372 | 0,255 | 0,421 | 0,467 |

O acaso é 0,167 em categoria (seis classes balanceadas).

### Recuperação (a busca vetorial sozinha)

Consulta: o chamado mascarado. Acerto: vizinho com a mesma categoria. k = 4, que é o que o agente recebe.

| conjunto | precisão@4 | acerto@4 | MRR | primeiro vizinho certo | precisão ao acaso |
| --- | --- | --- | --- | --- | --- |
| holdout (n=60) | 0,263 | 0,717 | 0,503 | 0,350 | 0,167 |
| validação cruzada (n=240) | 0,342 | 0,754 | 0,542 | 0,408 | 0,167 |

A suspeita natural é que o culpado seja o embedding por hash. Para testar, [um experimento à parte](experimentos/embedding-semantico/README.md) repete a mesma avaliação com um modelo semântico rodando na máquina (`multilingual-e5-small`, sem API):

| embedding | conjunto | precisão@4 | acerto@4 | MRR | `knn-local` | `hibrido-local` |
| --- | --- | --- | --- | --- | --- | --- |
| hash local | holdout | 0,263 | 0,717 | 0,503 | 0,250 | 0,517 |
| e5-small | holdout | 0,313 | 0,800 | 0,528 | 0,450 | 0,650 |
| hash local | validação cruzada | 0,342 | 0,754 | 0,542 | 0,421 | 0,592 |
| e5-small | validação cruzada | 0,287 | 0,688 | 0,479 | 0,362 | 0,550 |

O modelo semântico sobe no holdout e cai na validação cruzada (onde a receita do hash foi ajustada, o que a favorece). Em nenhum dos dois conjuntos um classificador por vizinhos passa do heurístico, e com o e5 nenhum limiar chega à meta de 90%. Indexar por frase em vez de pelo chamado inteiro piorou os dois embeddings. Esses números estão em `eval/resultados/embedding-semantico.json` e `recuperacao-por-frase.json`; ficam fora da conferência do CI porque dependem de um modelo de 470 MB.

### O que os números dizem

1. **O few-shot por vizinhos não se sustenta neste dataset, com nenhum dos dois embeddings.** Em média, de um quarto a um terço dos vizinhos tem a categoria do chamado. Trocar o vetor lexical por um semântico não mudou a conclusão, então o gargalo parece ser o dado: chamados curtos, com saudação e ruído, e mais da metade com dois assuntos ou duas leituras. O split antigo deixava 47 dos 61 itens com a frase-base no treino, que é exatamente o caso que favorece essa busca. O que isso **não** mede é um LLM lendo os vizinhos: vizinho de categoria errada ainda pode ajudar quem lê o texto, e o k-NN só conta votos. O caminho com `USAR_EMBEDDING_GATEWAY=true` existe e não foi medido.
2. **O baseline lexical é um piso, não um produto.** 0,667 de acurácia, com intervalo de 0,541 a 0,773. Por tipo de chamado: direto 0,800 (16/20), ambíguo 0,818 (18/22), misto 0,333 (6/18). O chamado com dois assuntos derruba um contador de palavras, porque o segundo assunto também tem palavra-chave.
3. **Prioridade quase não é detectável por palavra.** O heurístico responde "média" quando não vê "urgente", "hoje" ou "sem pressa": recall de 1,000 em média e de 0,095 em alta. A urgência está na situação descrita, que é onde um LLM deveria ganhar.
4. **A validação cruzada e o holdout discordam no k-NN** (0,421 contra 0,250). Com 60 itens os intervalos quase se tocam; a leitura honesta é que o holdout é pequeno e que nenhum dos dois números recomenda esse classificador.
5. **A métrica de fila acrescenta pouco.** O rótulo de fila sai da mesma política usada na previsão, então ela acompanha a categoria (0,667 no heurístico).

Por categoria, no `heuristico-local`:

| classe | precisão | recall | F1 | suporte |
| --- | --- | --- | --- | --- |
| acesso | 1,000 | 0,800 | 0,889 | 10 |
| pagamento | 1,000 | 0,800 | 0,889 | 10 |
| bug | 0,778 | 0,700 | 0,737 | 10 |
| cadastro | 0,545 | 0,600 | 0,571 | 10 |
| entrega | 0,667 | 0,600 | 0,632 | 10 |
| dúvida | 0,333 | 0,500 | 0,400 | 10 |

"Dúvida" é a classe de fuga: sem palavra-chave, o heurístico cai nela, e por isso a precisão é baixa.

### Onde o baseline erra

O relatório lista os erros do holdout um a um (`modelos[].erros` em `ultimo.json`). No `heuristico-local` são 20: 12 em chamados mistos, 4 em diretos e 4 em ambíguos. As confusões mais comuns são cadastro lido como dúvida (4) e dúvida lida como cadastro (3).

O erro com maior confiança (0,787, acima do limiar) é o `ch-0246`, rotulado como entrega e previsto como cadastro:

> meu cpf e [CPF_1]. vei boa tarde. na abertura da loja. a loja amanheceu sem mercadoria, o caminhao nao apareceu. nao sei se importa, mas o cnpj da filial nova tambem nao consta

O assunto principal ("o caminhão não apareceu") não tem palavra-chave de entrega; o comentário lateral tem "cnpj" e "filial", que são de cadastro. É o único dos 14 chamados automatizados que vai para a fila errada, e é o tipo de caso em que ler a frase inteira decide, não contar termos.

### Calibração da confiança

Um limiar só faz sentido se a confiança disser alguma coisa sobre o acerto. O relatório traz o erro de calibração esperado (ECE, 10 faixas): a diferença média entre a confiança declarada e a taxa de acerto de cada faixa.

| classificador | ECE no holdout | ECE na validação cruzada |
| --- | --- | --- |
| `heuristico-local` | 0,270 | 0,253 |
| `hibrido-local` | 0,241 | 0,263 |
| `knn-local` | 0,265 | 0,109 |

Um ECE de 0,25 é alto: a confiança do heurístico é uma função da margem entre contagens de palavras, não uma probabilidade. Ela **ordena** os chamados bem o bastante para o limiar funcionar no topo (13 certos em 14), mas não deve ser lida como "70% de chance de estar certo". Para um LLM, a mesma medida diria se a confiança que ele declara serve para alguma coisa.

### Limiar de confiança

Regra de escolha: o menor limiar em que, na validação cruzada do treino, os chamados automatizados acertam a categoria em pelo menos 90% dos casos (com no mínimo 10 chamados acima do limiar).

| classificador | limiar escolhido | cobertura na validação cruzada | acerto dos automatizados | cobertura no holdout | acerto dos automatizados |
| --- | --- | --- | --- | --- | --- |
| `heuristico-local` | 0,70 | 0,242 (58/240) | 0,931 | 0,233 (14/60) | 0,929 (13/14) |
| `hibrido-local` | 0,50 | 0,229 (55/240) | 0,927 | 0,183 (11/60) | 0,909 (10/11) |
| `knn-local` | nenhum | nenhum limiar chega a 90% | | | |

Leitura: com este baseline e meta de 90%, automatiza-se cerca de um quarto dos chamados e três quartos vão para pessoas. O padrão da API, 0,72, cai no mesmo ponto da curva do heurístico (os mesmos 14 chamados passam). A curva completa de cobertura contra acerto, de 0,05 em 0,05, está em `ultimo.json` (`curvaHoldout` e `validacaoCruzada.curva`).

O limiar é por classificador. Para um LLM, 0,72 **não** foi calibrado: a confiança que o modelo declara precisa passar pela mesma curva antes de valer alguma coisa.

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

**O que foi executado.** Nesta máquina não há Docker. O caminho Postgres roda nos testes contra o [PGlite](https://pglite.dev) (Postgres compilado para WASM) com pgvector, exposto por TCP, e o código de produção conecta com o driver `pg` de verdade. Um contrato único (`src/persistencia/banco.spec.ts`) roda nas duas implementações, e `src/http/api.postgres.spec.ts` sobe a API sobre ele, faz o seed, classifica e reinicia. Esse contrato já pegou uma divergência real (a auditoria do Postgres devolvia os eventos mais antigos e a memória, os mais recentes).

**O que não foi.** `docker compose up`, o `Dockerfile` e um servidor Postgres de verdade. O PGlite não tem TLS e multiplexa as conexões, então pool sob concorrência e `DATABASE_SSL=true` continuam sem execução. A imagem foi revisada por leitura.

## Modelos pagos

O agente com LLM (`src/agente/sdk.ts`) usa o `ToolLoopAgent` do Vercel AI SDK com duas ferramentas (`buscar_exemplos` e `politica_de_fila`) e saída validada por Zod. Nos testes ele roda com um modelo simulado (`MockLanguageModelV4`), que exercita o laço inteiro: o modelo chama as duas ferramentas, recebe os resultados e devolve a saída estruturada. Os testes conferem que texto com CPF não chega ao modelo, que saída fora do esquema vira erro e não triagem, e o que acontece quando o modelo é manipulado.

**Injeção de prompt.** O chamado é texto de terceiros e vai para o prompt. Duas defesas, nenhuma delas dependente da boa vontade do modelo: o texto entra delimitado por `<chamado>`, com instrução de tratá-lo como dado (e a marca é removida do texto para ele não fechar o bloco); e o que o modelo responde não decide o roteamento sozinho, porque a fila é recalculada pela política e uma divergência manda o chamado para revisão, com `filaDoAgente` e `filaDivergente` na auditoria. Um chamado que convença o modelo a trocar a **categoria** com confiança alta ainda passa: isso só se mede com um modelo de verdade e um conjunto de ataques, o que não foi feito.

```bash
AI_GATEWAY_API_KEY=... AVALIACAO_REAL=true npm run avaliar
```

Esse comando roda os três modelos no mesmo holdout e grava `eval/resultados/gateway.json` com acurácia, F1, tokens e custo estimado. **Nunca foi executado.** A tabela fica vazia até alguém rodar com chave:

| modelo | USD por 1M tokens, entrada / saída | acurácia categoria | F1 macro | taxa de revisão | custo no holdout |
| --- | --- | --- | --- | --- | --- |
| `heuristico-local` | 0 | 0,667 | 0,686 | 0,767 | 0 |
| `openai/gpt-5-nano` | 0,05 / 0,40 | | | | |
| `google/gemini-2.5-flash-lite` | 0,10 / 0,40 | | | | |
| `anthropic/claude-haiku-4.5` | 1,00 / 5,00 | | | | |

Preços do catálogo `https://ai-gateway.vercel.sh/v1/models`, conferidos em 20/11/2026. Com rede, o script tenta atualizar a tabela ao vivo.

Langfuse: com `LANGFUSE_PUBLIC_KEY` e `LANGFUSE_SECRET_KEY`, os traces do agente saem por OpenTelemetry. O que segue já passou pelo mascaramento, e `LANGFUSE_REGISTRAR_CONTEUDO=false` tira até o texto mascarado. Também nunca rodou com chave.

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

## Decisões e trade-offs

| Decisão | Por quê | O que custa |
| --- | --- | --- |
| Mascarar por regras, sem NER | Determinístico, auditável, sem dependência e sem mandar texto para outro serviço | Nome fora de padrão passa. Em produção, NER local viria antes |
| O guardrail usa o mesmo detector | Barra qualquer caminho de código que esqueça de mascarar, sem custo | Não cobre o que o detector não conhece |
| O modelo não escolhe a fila de revisão | Revisão é regra de negócio (limiar), auditável e fora do prompt | O limiar precisa de calibração por modelo |
| Fila por política fixa, oferecida ao agente como ferramenta e recalculada depois dele | A regra de roteamento muda sem retreinar nem reescrever prompt, e um modelo manipulado não escolhe a fila | A métrica de fila deixa de ser independente da de categoria |
| Embedding local por hash como padrão | O repositório roda e é testável sem chave nem download de modelo; o modelo semântico testado não foi melhor na validação cruzada | Qualidade de recuperação baixa, medida acima |
| Holdout por grupo e limiar por validação cruzada | Sem isso o few-shot vê o gêmeo do item avaliado | Holdout de 60 itens: intervalos largos |
| Resultados versionados e conferidos no CI | O README não envelhece sem alguém notar | Mudança de comportamento exige commitar o relatório novo |
| PGlite nos testes | Exercita SQL, pgvector e o driver `pg` sem Docker | Não é um servidor Postgres: sem TLS e sem concorrência real |
| Biome no lugar de ESLint | O `typescript-eslint` ainda não aceita TypeScript 7 | Menos regras específicas de TypeScript |
| Token único e limite em memória | Fecha a API com o mínimo de peças | Sem usuários nem papéis; o limite vale por instância |

## O que nunca rodou

- Os três modelos pagos, o embedding do gateway e o Langfuse (sem chave).
- `docker build`, `docker compose up` e um servidor Postgres de verdade (sem Docker nesta máquina).
- O Terraform de `infra/terraform` (sem conta AWS; também não passou por `terraform validate`).
- O `Makefile` (sem `make` nesta máquina; cada alvo só chama um script `npm` que foi executado).
- O workflow do GitHub Actions no próprio GitHub. Os mesmos passos passam localmente com `npm run verificar`.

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

- **76 testes em 14 arquivos**, cerca de 5 segundos, sem rede. Cobertura de linhas perto de 90%, com piso de 85% no `vitest.config.mts`.
- O que eles cobrem: mascaramento e conjunto adversarial; idempotência do mascaramento nos 377 textos dos dois conjuntos; pipeline com agente espião (nada cru chega ao embedding nem ao modelo); agente com AI SDK simulado (laço de ferramentas, saída fora do esquema, modelo manipulado); k-NN e híbrido; métricas, curva de limiar, calibração e recuperação; contrato OpenAPI contra as respostas reais; contrato do banco em memória e em Postgres; API HTTP em memória e sobre Postgres (token, limite, validações, conflito de decisão); contrato do dataset e do split por grupo; configuração.
- **CI** (`.github/workflows/ci.yml`): lint e formatação (Biome), tipos (`tsc` em modo `strict`), testes com cobertura, geração do dataset, as duas avaliações, `git diff --exit-code` em `dataset/` e `eval/resultados/`, e build.

Dependências: as faixas do `package.json` são travadas pelo `package-lock.json`, e CI e Docker instalam com `npm ci`.

## Roadmap

1. Rodar os três modelos no holdout por grupo e preencher custo contra acurácia; calibrar o limiar de cada um pela mesma curva.
2. Medir a recuperação com um embedding maior e com reranker, e principalmente com dado real: o modelo semântico pequeno já foi testado e não resolveu.
3. NER local para nome antes das regras, medido no conjunto adversarial e em uma amostra real anonimizada.
4. Trocar o conjunto sintético por chamados reais anonimizados, rotulados com o time de suporte, com holdout maior.
5. Usuários e papéis no lugar do token único; limite de requisições na borda.
6. Texto original criptografado com KMS em base separada da que o modelo enxerga.
7. Validar o Terraform e a imagem em uma conta de verdade; HTTPS no balanceador.
8. Acompanhar drift semanal da distribuição de categorias e da taxa de revisão.

## Documentos

- [ADR 0001: mascarar antes do modelo e revisar o que o modelo não sustenta](docs/adr/0001-lgpd-mascaramento-e-revisao.md)
- [Experimento com embedding semântico local](experimentos/embedding-semantico/README.md)
- [Auditoria do repositório](docs/AUDITORIA.md)
- [Como contribuir](CONTRIBUTING.md)

## Licença

[MIT](LICENSE).
