# ADR 0004: Embedding por hash como padrão

## Contexto

O pipeline busca 4 chamados rotulados parecidos para dar de exemplo ao agente. Isso precisa de um embedding. As opções eram um modelo pago pelo gateway, um modelo aberto rodando na máquina ou um vetor lexical calculado em código.

O repositório tem duas restrições: precisa rodar inteiro sem chave de API, e o CI precisa ser rápido e determinístico, porque os resultados são versionados e conferidos byte a byte.

## Decisão

O padrão é um embedding lexical por hash de 256 dimensões (`src/embeddings/local.ts`): tokens sem stopwords e sem marcadores de máscara, mais trigramas de caracteres por token. O embedding do gateway fica atrás de `USAR_EMBEDDING_GATEWAY=true`. O pipeline depende só da interface `Embutidor`, então trocar é uma linha na composição.

A tabela `metadados` guarda o identificador do embedding que gerou os vetores gravados. Se a API sobe com outro, a busca de vizinhos desliga e `/saude` mostra `exemplos: "incompativel"`.

## O que foi medido antes de manter a decisão

A suspeita óbvia era que o embedding por hash fosse o motivo de a recuperação ser fraca. Um experimento isolado (`experimentos/embedding-semantico`) repetiu a avaliação com `multilingual-e5-small` rodando localmente:

| embedding | precisão@4 no holdout | precisão@4 na validação cruzada |
| --- | --- | --- |
| hash local | 0,263 | 0,342 |
| e5-small | 0,313 | 0,287 |

O modelo semântico ganha em um conjunto e perde no outro, e em nenhum dos dois um classificador por vizinhos passa do heurístico. A validação cruzada, que é o conjunto que decide, não justifica a troca. O padrão ficou.

## Alternativas descartadas

- **Modelo local como padrão.** Baixa cerca de 470 MB, leva minutos em CPU e a versão quantizada não foi determinística na máquina de teste. Inviável para um CI que compara resultado byte a byte, e sem ganho medido.
- **Exigir chave para rodar.** Quem clona o repositório não conseguiria executar nada.

## Consequências

- A recuperação é fraca e isso está medido e escrito, não escondido.
- A comparação acima favorece o hash na validação cruzada, porque a receita dele foi ajustada ali e o e5 entrou sem ajuste.
- O embedding do gateway nunca foi medido. É o primeiro experimento a repetir quando houver chave e, principalmente, dado real: a conclusão vale para chamados sintéticos curtos.
