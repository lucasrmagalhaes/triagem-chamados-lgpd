# Exemplos de requisição e resposta

<!-- Arquivo gerado por `npm run exemplos`. Não edite à mão: o CI regenera e compara. -->

Respostas reais da API rodando em memória, com o classificador sem modelo (`heuristico-local`). Este arquivo é gerado por `npm run exemplos` (`scripts/gerar-exemplos.ts`); o CI roda o script e falha se o resultado divergir do que está versionado.

Só três coisas são trocadas por valor fixo, porque mudam a cada execução: os ids (UUID aleatório vira `00000000-0000-4000-8000-00000000000N`, na ordem em que aparecem), as datas (`2026-01-01T12:00:00.000Z`) e `latenciaMs` (1). Todo o resto é o que a API devolveu.

Todos os dados pessoais dos exemplos são inventados.

## Fluxo de um chamado

### Estado do serviço

```http
GET /saude
```

Resposta: `200`

```json
{
  "status": "ok",
  "banco": "memoria",
  "agente": "heuristico-local",
  "embedding": "local/hash-256-v2",
  "exemplos": "pronto",
  "identificadorEmbedding": "local/hash-256-v2",
  "langfuse": false,
  "limiar": 0.72
}
```

### Chamado claro: classificado e encaminhado sem revisão

Há palavra-chave de acesso ("login", "senha") e nenhuma de outra categoria. A confiança passa do limiar e o chamado segue para a fila operacional.

```http
POST /chamados
Content-Type: application/json

{
  "texto": "nao to conseguindo login, a senha fica invalida no portal.",
  "referenciaExterna": "HD-2026/00123"
}
```

Resposta: `201`

```json
{
  "id": "00000000-0000-4000-8000-000000000001",
  "referenciaExterna": "HD-2026/00123",
  "hashOriginal": "0fdcf54f3a60137f83a7ad5ab04ea32522f30ee4937c42f259ca98ea0d7328c4",
  "textoMascarado": "nao to conseguindo login, a senha fica invalida no portal.",
  "tiposPii": [],
  "categoria": "acesso",
  "prioridade": "media",
  "filaPrevista": "fila_acessos",
  "filaEfetiva": "fila_acessos",
  "confianca": 0.787,
  "limiar": 0.72,
  "justificativa": "Sinais de acesso com margem 0.67 sobre pagamento. Prioridade media.",
  "modelo": "heuristico-local",
  "exemplosUsados": [
    "ch-0041",
    "ch-0023",
    "ch-0004",
    "ch-0026"
  ],
  "tokensEntrada": 0,
  "tokensSaida": 0,
  "latenciaMs": 1,
  "status": "classificado",
  "motivosRevisao": [],
  "decisaoHumana": null,
  "criadoEm": "2026-01-01T12:00:00.000Z",
  "atualizadoEm": "2026-01-01T12:00:00.000Z"
}
```

### Chamado com dado pessoal e sem palavra-chave: mascarado e enviado para revisão

CPF com espaços, telefone com ponto e nome na assinatura saem do texto antes do embedding e do classificador. Sem palavra-chave, a confiança fica em 0,3, abaixo do limiar: `filaEfetiva` vira `fila_revisao`.

```http
POST /chamados
Content-Type: application/json

{
  "texto": "vei, nao to conseguindo passar da primeira tela do erp desde ontem. meu cpf e 390 533 447 05, qualquer coisa liga no 51 99876.5432. Att, Thiago Lima",
  "referenciaExterna": "HD-1"
}
```

Resposta: `201`

```json
{
  "id": "00000000-0000-4000-8000-000000000002",
  "referenciaExterna": "HD-1",
  "hashOriginal": "d4c097eecfa302dbd90844970a25750fc024121528b1934640883d9b0ce45df5",
  "textoMascarado": "vei, nao to conseguindo passar da primeira tela do erp desde ontem. meu cpf e [CPF_1], qualquer coisa liga no [TELEFONE_1]. Att, [NOME_1]",
  "tiposPii": [
    "cpf",
    "telefone",
    "nome"
  ],
  "categoria": "duvida",
  "prioridade": "media",
  "filaPrevista": "fila_atendimento",
  "filaEfetiva": "fila_revisao",
  "confianca": 0.3,
  "limiar": 0.72,
  "justificativa": "Sinais de duvida com margem 0.00 sobre acesso. Prioridade media.",
  "modelo": "heuristico-local",
  "exemplosUsados": [
    "ch-0020",
    "ch-0014",
    "ch-0212",
    "ch-0141"
  ],
  "tokensEntrada": 0,
  "tokensSaida": 0,
  "latenciaMs": 1,
  "status": "revisao",
  "motivosRevisao": [
    "confianca_baixa"
  ],
  "decisaoHumana": null,
  "criadoEm": "2026-01-01T12:00:00.000Z",
  "atualizadoEm": "2026-01-01T12:00:00.000Z"
}
```

### Decisão humana

O comentário do revisor também passa pelo mascaramento antes de ser gravado.

```http
POST /revisao/00000000-0000-4000-8000-000000000002/decisao
Content-Type: application/json

{
  "categoria": "acesso",
  "prioridade": "alta",
  "fila": "fila_acessos",
  "comentario": "liguei para o Thiago Lima no 51 99876.5432, era senha expirada"
}
```

Resposta: `201`

```json
{
  "id": "00000000-0000-4000-8000-000000000002",
  "referenciaExterna": "HD-1",
  "hashOriginal": "d4c097eecfa302dbd90844970a25750fc024121528b1934640883d9b0ce45df5",
  "textoMascarado": "vei, nao to conseguindo passar da primeira tela do erp desde ontem. meu cpf e [CPF_1], qualquer coisa liga no [TELEFONE_1]. Att, [NOME_1]",
  "tiposPii": [
    "cpf",
    "telefone",
    "nome"
  ],
  "categoria": "duvida",
  "prioridade": "media",
  "filaPrevista": "fila_atendimento",
  "filaEfetiva": "fila_acessos",
  "confianca": 0.3,
  "limiar": 0.72,
  "justificativa": "Sinais de duvida com margem 0.00 sobre acesso. Prioridade media.",
  "modelo": "heuristico-local",
  "exemplosUsados": [
    "ch-0020",
    "ch-0014",
    "ch-0212",
    "ch-0141"
  ],
  "tokensEntrada": 0,
  "tokensSaida": 0,
  "latenciaMs": 1,
  "status": "decidido",
  "motivosRevisao": [
    "confianca_baixa"
  ],
  "decisaoHumana": {
    "categoria": "acesso",
    "prioridade": "alta",
    "fila": "fila_acessos",
    "comentario": "liguei para o [NOME_1] no [TELEFONE_1], era senha expirada"
  },
  "criadoEm": "2026-01-01T12:00:00.000Z",
  "atualizadoEm": "2026-01-01T12:00:00.000Z"
}
```

### Segunda decisão para o mesmo chamado

A decisão humana vale uma vez.

```http
POST /revisao/00000000-0000-4000-8000-000000000002/decisao
Content-Type: application/json

{
  "categoria": "bug",
  "prioridade": "baixa",
  "fila": "fila_engenharia"
}
```

Resposta: `409`

```json
{
  "status": 409,
  "mensagem": "O chamado nao esta na fila de revisao. Status atual: decidido."
}
```

### Auditoria do chamado

Só metadados da decisão. O texto do chamado não aparece, nem mascarado.

```http
GET /auditoria?chamadoId=00000000-0000-4000-8000-000000000002
```

Resposta: `200`

```json
[
  {
    "id": "00000000-0000-4000-8000-000000000003",
    "chamadoId": "00000000-0000-4000-8000-000000000002",
    "evento": "encaminhado_revisao",
    "detalhe": {
      "modelo": "heuristico-local",
      "categoria": "duvida",
      "prioridade": "media",
      "filaPrevista": "fila_atendimento",
      "filaEfetiva": "fila_revisao",
      "filaDoAgente": "fila_atendimento",
      "filaDivergente": false,
      "motivosRevisao": [
        "confianca_baixa"
      ],
      "sinaisInjecao": [],
      "confianca": 0.3,
      "limiar": 0.72,
      "tiposPii": [
        "cpf",
        "telefone",
        "nome"
      ],
      "exemplosUsados": [
        "ch-0020",
        "ch-0014",
        "ch-0212",
        "ch-0141"
      ],
      "tokensEntrada": 0,
      "tokensSaida": 0,
      "latenciaMs": 1
    },
    "criadoEm": "2026-01-01T12:00:00.000Z"
  },
  {
    "id": "00000000-0000-4000-8000-000000000004",
    "chamadoId": "00000000-0000-4000-8000-000000000002",
    "evento": "decisao_humana",
    "detalhe": {
      "categoria": "acesso",
      "prioridade": "alta",
      "fila": "fila_acessos",
      "comentario": "liguei para o [NOME_1] no [TELEFONE_1], era senha expirada",
      "filaPrevista": "fila_atendimento",
      "modelo": "heuristico-local"
    },
    "criadoEm": "2026-01-01T12:00:00.000Z"
  }
]
```

## Erros

### Corpo inválido

A resposta diz qual campo falhou e nunca repete o que foi enviado: o texto recusado pode conter dado pessoal.

```http
POST /chamados
Content-Type: application/json

{
  "texto": "oi"
}
```

Resposta: `400`

```json
{
  "status": 400,
  "mensagem": "requisicao invalida",
  "campos": [
    "texto"
  ]
}
```

### Dado pessoal na referência externa

`referenciaExterna` é guardada crua, então só aceita formato de código.

```http
POST /chamados
Content-Type: application/json

{
  "texto": "a senha do portal nao aceita desde ontem",
  "referenciaExterna": "joao.silva@exemplo.com"
}
```

Resposta: `400`

```json
{
  "status": 400,
  "mensagem": "requisicao invalida",
  "campos": [
    "referenciaExterna"
  ]
}
```

### Id que não é UUID

```http
GET /chamados/1%27%20OR%201=1
```

Resposta: `400`

```json
{
  "status": 400,
  "mensagem": "requisicao invalida",
  "campos": [
    "parametro"
  ]
}
```

### Chamado que não existe

```http
GET /chamados/00000000-0000-4000-8000-000000000005
```

Resposta: `404`

```json
{
  "status": 404,
  "mensagem": "Chamado nao encontrado."
}
```

## Token e limite de requisições

API subida com `API_TOKEN` definido e `LIMITE_REQUISICOES_POR_MINUTO=3`.

### Sem token

```http
GET /revisao
```

Resposta: `401`

```json
{
  "status": 401,
  "mensagem": "token ausente ou invalido"
}
```

### Com token

Fila de revisão vazia nesta instância.

```http
GET /revisao
Authorization: Bearer <API_TOKEN>
```

Resposta: `200`

```json
[]
```

### Quarta requisição no mesmo minuto

O limite conta antes do token, então tentativa de adivinhar token também consome a cota. A terceira requisição foi um `GET /saude`, omitido aqui.

```http
GET /revisao
Authorization: Bearer <API_TOKEN>
```

Resposta: `429`

```json
{
  "status": 429,
  "mensagem": "limite de requisicoes excedido"
}
```
