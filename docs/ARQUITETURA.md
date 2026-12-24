# Arquitetura

Como as peças se encaixam, o que cada uma enxerga e onde ficam as garantias. O README tem a visão de uma página; este documento é para quem vai ler o código.

- [Componentes](#componentes)
- [O caminho de um chamado](#o-caminho-de-um-chamado)
- [Quem enxerga o quê](#quem-enxerga-o-quê)
- [Estados de um chamado](#estados-de-um-chamado)
- [O agente com LLM](#o-agente-com-llm)
- [Dados](#dados)
- [Como a avaliação se liga ao código](#como-a-avaliação-se-liga-ao-código)
- [Implantação descrita no Terraform](#implantação-descrita-no-terraform)

## Componentes

```mermaid
flowchart LR
  subgraph http["src/http"]
    guardas["Guardas: limite por IP, token"]
    controladores["Controladores e validação Zod"]
    filtro["Filtro de erros"]
    contrato["Contrato OpenAPI"]
  end
  subgraph triagem["src/triagem"]
    servico["TriagemService: grava e audita"]
    pipeline["PipelineTriagem: decide"]
  end
  mascaramento["src/mascaramento: mascarar e assertSemPii"]
  subgraph embeddings["src/embeddings"]
    embutidor{{"Embutidor"}}
    hash["hash local"]
    gatewayEmb["gateway"]
  end
  subgraph agente["src/agente"]
    contratoAgente{{"AgenteTriagem"}}
    heuristico["heurístico"]
    knn["k-NN"]
    hibrido["híbrido"]
    sdk["ToolLoopAgent (AI SDK)"]
    politica["Política de fila"]
  end
  subgraph persistencia["src/persistencia"]
    banco{{"Banco"}}
    memoria["memória"]
    postgres["Postgres + pgvector"]
  end

  guardas --> controladores --> servico --> pipeline
  pipeline --> mascaramento
  pipeline --> embutidor
  pipeline --> banco
  pipeline --> contratoAgente
  pipeline --> politica
  servico --> banco
  embutidor -.-> hash
  embutidor -.-> gatewayEmb
  contratoAgente -.-> heuristico
  contratoAgente -.-> knn
  contratoAgente -.-> hibrido
  contratoAgente -.-> sdk
  sdk --> politica
  banco -.-> memoria
  banco -.-> postgres
```

Os hexágonos são interfaces; as setas pontilhadas, implementações. O pipeline só conhece as três interfaces:

| interface | arquivo | implementações | quem escolhe |
| --- | --- | --- | --- |
| `Embutidor` | `src/embeddings/servico.ts` | hash local (padrão), gateway, e5 local no experimento | `USAR_EMBEDDING_GATEWAY` |
| `AgenteTriagem` | `src/agente/tipos.ts` | `heuristico-local`, `knn-local`, `hibrido-local`, agente com AI SDK | `AI_GATEWAY_API_KEY`, `AGENTE_LOCAL` |
| `Banco` | `src/persistencia/tipos.ts` | memória (padrão), Postgres com pgvector | `DATABASE_URL` |

A montagem fica em um lugar só, `src/composicao.ts`. É por isso que a avaliação (`src/avaliacao/local.ts`) e os testes rodam o mesmo `PipelineTriagem` da API, trocando só as implementações.

`PipelineTriagem` decide e não grava nada. `TriagemService` grava o chamado e o evento de auditoria. A separação existe para a avaliação usar a decisão sem banco de chamados.

## O caminho de um chamado

```mermaid
sequenceDiagram
  autonumber
  actor H as Helpdesk
  participant A as API (guardas e Zod)
  participant P as Pipeline
  participant M as Mascaramento
  participant E as Embedding
  participant B as Banco
  participant G as Agente
  participant F as Política de fila

  H->>A: POST /chamados (texto original)
  A->>A: limite por IP, token, esquema
  A->>P: texto original
  P->>M: mascarar
  M-->>P: texto mascarado e tipos de PII
  P->>M: assertSemPii (guardrail)
  alt sobrou padrão conhecido
    P->>B: auditoria bloqueio_pii (hash e tipos)
    A-->>H: 422
  else texto limpo
    P->>E: embed(texto mascarado)
    E-->>P: vetor
    P->>B: 4 vizinhos mais próximos
    B-->>P: exemplos rotulados (mascarados)
    P->>G: texto mascarado e exemplos
    G-->>P: categoria, prioridade, fila, confiança
    P->>F: fila para categoria e prioridade
    F-->>P: fila prevista
    P->>P: confiança abaixo do limiar ou fila divergente? revisão
    P->>B: chamado (texto mascarado) e evento de auditoria
    A-->>H: 201 com a triagem mascarada
  end
```

O texto original só existe no corpo da requisição e na memória do processo enquanto a requisição dura. Do passo 5 em diante tudo trabalha com o texto mascarado. Do original sobra o `hashOriginal`, para o helpdesk correlacionar com o registro que ele mesmo guarda.

Dois pontos do diagrama merecem atenção:

- **Passo 6.** O guardrail roda o mesmo detector do mascaramento. Ele não acha nada que o mascaramento não ache; serve para barrar um caminho de código que esqueça de mascarar. `assertSemPii` também é chamado dentro do embedding, antes de montar o prompt e dentro das ferramentas do agente.
- **Passos 15 a 17.** A fila que vale é a da política, calculada depois do agente. A resposta do agente para `fila` só é usada para comparar: se for diferente, o chamado vai para revisão e a auditoria guarda `filaDoAgente` e `filaDivergente`. Ver [ADR 0002](adr/0002-fila-pela-politica.md).

## Quem enxerga o quê

A tabela resume a regra do projeto: texto original não cruza fronteira.

| destino | texto original | texto mascarado | metadados da decisão | hash do original |
| --- | --- | --- | --- | --- |
| Processo da API (memória, por requisição) | sim | sim | sim | sim |
| Embedding (local ou gateway) | não | sim | não | não |
| Provedor do LLM | não | sim | não | não |
| Tabela `exemplos` | não | sim | rótulos | não |
| Tabela `chamados` | não | sim | sim | sim |
| Tabela `auditoria` | não | não (só o comentário do revisor, mascarado) | sim | só no `bloqueio_pii` |
| Langfuse, se ligado | não | sim, ou nada com `LANGFUSE_REGISTRAR_CONTEUDO=false` | sim | não |
| Resposta HTTP | não | sim | sim | sim |
| Resposta de erro | não | não | não | não |
| Log do servidor | não | só se uma exceção inesperada carregar o prompt | erro inesperado | não |

"Não" para texto original vale para o que o detector reconhece. Nome fora de padrão, RG e endereço passam pelo mascaramento e, portanto, por todas as linhas da coluna "texto mascarado". Os limites estão medidos em [LIMITACOES.md](LIMITACOES.md).

Há um campo guardado cru de propósito: `referenciaExterna`, o código do chamado no helpdesk. Por isso ele só aceita formato de código e é recusado se o detector reconhecer dado pessoal nele.

## Estados de um chamado

```mermaid
stateDiagram-v2
  [*] --> classificado: confiança no limiar ou acima, fila igual à da política
  [*] --> revisao: confiança abaixo do limiar ou fila divergente
  revisao --> decidido: decisão humana, uma vez só
  classificado --> [*]
  decidido --> [*]
```

- `classificado`: `filaEfetiva` é a fila da política. Evento `triagem_concluida`.
- `revisao`: `filaEfetiva` é `fila_revisao`. Evento `encaminhado_revisao`.
- `decidido`: `filaEfetiva` é a fila que a pessoa escolheu; a classificação original fica intacta ao lado, em `categoria`, `prioridade` e `filaPrevista`. Evento `decisao_humana`.

A transição `revisao -> decidido` acontece uma vez. O `UPDATE` do Postgres leva `WHERE status = 'revisao'`, então duas decisões simultâneas não gravam duas vezes: a segunda recebe 409. Decidir um chamado `classificado` também dá 409.

Um chamado bloqueado pelo guardrail não vira registro: só existe o evento `bloqueio_pii`, sem `chamadoId`.

## O agente com LLM

Só roda com `AI_GATEWAY_API_KEY`. Nunca foi executado contra um modelo de verdade; nos testes, o modelo é simulado (`MockLanguageModelV4`).

```mermaid
sequenceDiagram
  participant P as Pipeline
  participant S as classificarComSdk
  participant L as LLM (AI Gateway)
  participant B as Banco
  participant F as Política de fila

  P->>S: texto mascarado e 4 exemplos
  S->>S: assertSemPii no texto, nos exemplos e no prompt
  S->>L: instruções e chamado delimitado como dado
  loop até 6 passos
    L-->>S: chamada de ferramenta
    alt buscar_exemplos(consulta)
      S->>S: mascarar a consulta e assertSemPii
      S->>B: vizinhos da consulta
      B-->>S: exemplos
    else politica_de_fila(categoria, prioridade, sinais)
      S->>F: fila da política
      F-->>S: fila
    end
    S->>L: resultado da ferramenta
  end
  L-->>S: saída estruturada
  S->>S: validar com Zod, mascarar a justificativa
  S-->>P: categoria, prioridade, fila, confiança, tokens
```

O que o desenho garante, independente do que o modelo faça:

- A consulta que o modelo monta para `buscar_exemplos` é mascarada de novo. Se o modelo "inventar" um CPF, ele não chega ao embedding.
- A saída é validada por um esquema Zod (`esquemaTriagem`). Categoria fora da lista, confiança fora de 0 a 1 ou resposta em texto livre viram erro, não triagem.
- `fila_revisao` não está no esquema de saída. O modelo não consegue pedir nem evitar a revisão diretamente.
- A justificativa é mascarada antes de ser gravada.

O que não garante: a categoria e a confiança são do modelo. Um chamado escrito para convencê-lo a responder outra categoria com confiança alta passa pelo limiar.

### Parâmetros por modelo

`classificarComSdk` não define `temperature`, `top_p`, `top_k`, `toolChoice` (fica `auto`) nem thinking. A única diferença por modelo está em `src/agente/modelos.ts`:

| Modelo | `maxOutputTokens` | `providerOptions` |
| --- | --- | --- |
| Claude Opus 5.6 e Sonnet 5.6 (`anthropic/claude-sonnet-5.6`, `claude-sonnet-5-6`) | 4000 | `anthropic: { thinking: { type: 'adaptive' }, effort: 'low', structuredOutputMode: 'outputFormat' }` |
| Todos os outros | 500 | nenhum |

No Claude 5.6 o thinking não desliga: `disabled`, `between_tools` e `budget_tokens` devolvem 400, assim como sampling e `tool_choice` forçado. Effort `low` basta para classificar e custa menos que o padrão `medium`. `outputFormat` força a saída estruturada nativa da Anthropic: no modo `jsonTool` o provedor criaria uma ferramenta `json` com `tool_choice` forçado. O limite maior existe porque os tokens de thinking contam em `max_tokens`. O teste `src/agente/modelos.spec.ts` confere, com modelo simulado, o que chega ao provedor nos dois casos.

## Dados

```mermaid
erDiagram
  chamados ||--o{ auditoria : "chamado_id"
  chamados {
    uuid id PK
    text referencia_externa "código do helpdesk, cru"
    text hash_original "SHA-256 ou HMAC do texto original"
    text texto_mascarado
    jsonb tipos_pii
    text categoria
    text prioridade
    text fila_prevista "sempre a da política"
    text fila_efetiva "fila_revisao ou a operacional"
    real confianca
    real limiar "o que valia na hora"
    text justificativa
    text modelo
    jsonb exemplos_usados
    integer tokens_entrada
    integer tokens_saida
    integer latencia_ms
    text status "classificado, revisao ou decidido"
    jsonb decisao_humana
    timestamptz criado_em
    timestamptz atualizado_em
  }
  auditoria {
    uuid id PK
    uuid chamado_id FK "nulo no bloqueio_pii"
    text evento
    jsonb detalhe "metadados, sem texto de chamado"
    timestamptz criado_em
  }
  exemplos {
    text id PK
    text texto_mascarado
    text categoria
    text prioridade
    text fila
    vector embedding "256 dimensões, índice HNSW por cosseno"
  }
  metadados {
    text chave PK
    text valor "identificador do embedding dos exemplos"
  }
```

Esquema em `sql/migracao.sql`. Três decisões de modelagem:

- **O limiar é gravado em cada chamado.** Quem ler um registro antigo sabe contra qual limiar a confiança foi comparada, mesmo que a configuração tenha mudado.
- **`metadados` guarda de qual embedding são os vetores.** Vetores de modelos diferentes não se comparam. Se a API sobe com um embedding e a tabela foi populada com outro, `/saude` mostra `exemplos: "incompativel"` e a busca de vizinhos desliga, em vez de devolver vizinhos sem sentido.
- **A auditoria é uma tabela de eventos só de inserção** no código da aplicação: não há `UPDATE` nem `DELETE` nela. O banco não impede; em produção isso pede um usuário sem permissão de alteração nessa tabela.

O banco em memória implementa o mesmo contrato e é testado pelo mesmo arquivo (`src/persistencia/banco.spec.ts`), que roda nas duas implementações.

## Como a avaliação se liga ao código

```mermaid
flowchart TD
  dataset[("dataset/chamados.jsonl: 300 chamados, 178 frases-base")]
  dataset -->|split por frase-base| treino["treino: 240"]
  dataset -->|split por frase-base| holdout["holdout: 60"]
  treino --> cv["Validação cruzada: 5 dobras por grupo"]
  cv --> escolhas["Escolhe: limiar de cada classificador, receita do embedding"]
  escolhas --> medir
  treino -->|índice de exemplos| medir["Mede no holdout, uma vez"]
  holdout --> medir
  medir --> relatorio[("eval/resultados/ultimo.json")]
  relatorio --> teste["Teste: o arquivo é o que o código produz"]
  relatorio --> ci["CI: git diff --exit-code"]
  relatorio --> readme["Números do README"]
```

O harness não tem um classificador próprio: `classificarDivisao` monta um `PipelineTriagem` com um banco em memória contendo só o treino da vez e passa cada item de teste pelo pipeline inteiro (mascaramento, embedding, vizinhos, agente, política de fila). O que é medido é o que a API executa.

Detalhes do protocolo e os resultados estão em [AVALIACAO.md](AVALIACAO.md).

## Implantação descrita no Terraform

`infra/terraform` descreve o desenho abaixo em `sa-east-1`. **Nunca foi aplicado nem validado**; é um esqueleto para discussão, com as pendências listadas no README.

```mermaid
flowchart LR
  helpdesk["Helpdesk"] -->|HTTP na porta 80, falta HTTPS| alb["ALB"]
  subgraph vpc["VPC"]
    alb --> ecs["ECS Fargate: API"]
    ecs --> rds[("RDS PostgreSQL criptografado")]
  end
  ecs -->|texto mascarado| gateway["AI Gateway: LLM e embedding"]
  segredos["Secrets Manager: DATABASE_URL, chave do gateway, API_TOKEN, HASH_SEGREDO"] -.-> ecs
```
