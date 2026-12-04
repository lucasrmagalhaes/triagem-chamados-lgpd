# Auditoria do repositório

Leitura feita em 04/12/2026, no papel de quem avalia o repositório para uma vaga de AI Engineer: README, estrutura, testes, CI, código e honestidade dos números, nessa ordem.

## Estado encontrado

Rodei tudo antes de mexer: `npm ci`, `npm run typecheck`, `npm test` (20 testes em 7 arquivos), `npm run avaliar` e `npm run build` passam. Os números do README batem com `eval/resultados/ultimo.json`.

Pontos fortes que valem preservar:

- O README já é honesto: diz o que nunca rodou (modelos pagos, Postgres, Terraform) e explica por que as métricas medem mais o dataset do que o classificador.
- O mascaramento roda antes do embedding e do agente, com checagem em cada fronteira e teste que espiona o que chega ao modelo.
- TypeScript em modo `strict`, saída do modelo validada com Zod, ADR de privacidade.

Varredura de segredos: nenhum segredo, `.env`, chave ou dado pessoal real no working tree. O dataset é sintético (domínio `exemplo.com`, CPFs gerados). A senha `triagem` do `docker-compose.yml` é de banco local de desenvolvimento.

## O que um avaliador nota em cinco minutos

Em ordem de impacto, com o que foi feito em cada item.

| # | Achado | Por que pesa | O que foi feito |
| --- | --- | --- | --- |
| 1 | A avaliação media só um contador de palavras. A busca vetorial (few-shot) existia, mas nenhum número a media, e o próprio README dizia que 47 dos 61 itens do holdout tinham a mesma frase-base no treino | É o centro de uma vaga de AI Engineer: sem medir a recuperação e sem holdout limpo, o harness não sustenta nenhuma decisão | Holdout separado por frase-base (campo `grupo`); baselines `knn-local` e `hibrido-local`; precisão@k, acerto@k e MRR; intervalo de Wilson. Resultado: com holdout limpo, o embedding local fica perto do acaso (precisão@4 de 0,263 contra 0,167) e o heurístico continua o melhor baseline (0,667). O README agora diz isso |
| 2 | O limiar 0,72 mandava 75% do holdout para revisão por construção, sem calibração | Um limiar não calibrado anula o argumento de "automação com revisão" | Curva cobertura × acerto e escolha do limiar por validação cruzada de 5 dobras por grupo no treino. Com meta de 90%, o heurístico automatiza 23% do holdout (13 certos em 14) |
| 3 | Limites do mascaramento listados, mas não medidos nem corrigidos: CPF com espaços, telefone com espaço ou ponto e "Att, Nome" passavam crus; "São Paulo" virava "São [NOME_1]" | Em um projeto com LGPD no título, é o primeiro ponto que um revisor testa | Conjunto adversarial de 77 casos versionado. Recall de 0,394 (26/66) para 0,985 (65/66); trechos legítimos preservados de 77/81 para 81/81. O conjunto foi escrito junto com a correção: é regressão, não estimativa de produção |
| 4 | API sem autenticação e sem limite de requisições; `referenciaExterna` fora do mascaramento; `hashOriginal` em SHA-256 sem sal | Fila de revisão e auditoria abertas; hash de texto curto com CPF é reversível por força bruta | Token Bearer opcional, limite por IP, `referenciaExterna` só em formato de código, HMAC com `HASH_SEGREDO`. Sem as variáveis a API continua aberta para uso local e avisa no log |
| 5 | O caminho Postgres com pgvector nunca tinha sido executado | "Escrito, nunca rodado" em metade da persistência | Contrato único do banco rodando em memória e em Postgres (PGlite com pgvector, driver `pg` por TCP) e teste da API de ponta a ponta sobre ele. Achou uma divergência real na auditoria. Segue sem rodar em um servidor Postgres |
| 6 | Bugs de fluxo: decidir chamado fora da revisão ou duas vezes; id que não é UUID virava 500 no Postgres; erro 500 devolvia a mensagem interna; `PORT` sem validação; falha ao ler o dataset engolida | Aparecem no primeiro `curl` exploratório | Corrigidos, cada um com teste (409, 400, mensagem genérica, validação na subida, aviso no log) |
| 7 | Sem lint, formatação nem cobertura | Higiene básica | Biome (o `typescript-eslint` não aceita TypeScript 7), cobertura com piso de 85% (medido: cerca de 90% de linhas), 70 testes |
| 8 | `npm run avaliar` reescrevia o resultado com data e latência a cada execução | O arquivo versionado nunca batia com o que o CI produzia | Relatório determinístico; um teste e um passo do CI falham se `eval/resultados/` ou `dataset/` divergirem do código |
| 9 | Faltavam LICENSE, CONTRIBUTING, Makefile, devcontainer, `.nvmrc`; imagem sem healthcheck | Itens de prateleira | Acrescentados. Makefile e Docker não foram executados (não há `make` nem Docker nesta máquina) |
| 10 | README sem exemplo de resposta, sem decisões e trade-offs, com o diagrama mostrando pgvector como padrão | É a primeira coisa lida | Reescrito, com números só de execuções reais e uma seção do que nunca rodou |

## Achados durante o trabalho

- O heurístico compilava uma regex por termo a cada chamado. Corrigido com cache.
- A auditoria do Postgres, com `limite`, devolvia os eventos mais antigos; a de memória, os mais recentes. Pego pelo teste de contrato.
- O embedding local aproximava chamados pela saudação e pela gíria. A receita nova (sem stopwords, sem marcadores de máscara, sem bigramas) foi escolhida na validação cruzada do treino e subiu o k-NN de 0,304 para 0,421 nesse conjunto; no holdout o k-NN continua perto do acaso (0,250).

## Pendências

- Rodar os três modelos pagos do AI Gateway. Continua sem chave; a tabela do comparativo segue vazia e marcada como não executada.
- Validar `Dockerfile`, `docker-compose.yml` e `Makefile` com execução real, e o workflow no próprio GitHub Actions.
- Aplicar ou ao menos validar o Terraform. As mudanças feitas nele (segredos do token e do hash, SSL) não passaram por `terraform validate`.
- Trocar o dataset sintético por chamados reais anonimizados; o holdout de 60 itens dá intervalos largos.
- Nome em minúscula fora da lista e dados como RG e endereço continuam passando pelo mascaramento. O caminho é NER local.
