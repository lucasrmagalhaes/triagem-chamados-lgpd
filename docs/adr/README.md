# Decisões de arquitetura

Um registro por decisão que custou alguma coisa. Cada um traz o contexto, o que foi decidido, o que foi descartado e o que a decisão custa.

| nº | decisão | estado |
| --- | --- | --- |
| [0001](0001-lgpd-mascaramento-e-revisao.md) | Mascarar dado pessoal antes do modelo e mandar para revisão humana o que o modelo não sustenta | em vigor |
| [0002](0002-fila-pela-politica.md) | A fila sai da política de roteamento, não da resposta do modelo | em vigor, testado só com modelo simulado |
| [0003](0003-protocolo-de-avaliacao.md) | Holdout por grupo, escolhas na validação cruzada e resultado versionado | em vigor |
| [0004](0004-embedding-local-como-padrao.md) | Embedding por hash como padrão | em vigor, revisar com dado real |

Decisões menores (Biome no lugar de ESLint, PGlite nos testes, token único) estão na tabela de trade-offs do [README](../../README.md#decisões-e-trade-offs).
