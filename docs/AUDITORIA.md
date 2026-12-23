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
| 7 | Sem lint, formatação nem cobertura | Higiene básica | Biome (o `typescript-eslint` não aceita TypeScript 7), cobertura com piso de 85% (medido: cerca de 92% de linhas), 78 testes ao fim da terceira rodada |
| 8 | `npm run avaliar` reescrevia o resultado com data e latência a cada execução | O arquivo versionado nunca batia com o que o CI produzia | Relatório determinístico; um teste e um passo do CI falham se `eval/resultados/` ou `dataset/` divergirem do código |
| 9 | Faltavam LICENSE, CONTRIBUTING, Makefile, devcontainer, `.nvmrc`; imagem sem healthcheck | Itens de prateleira | Acrescentados. Makefile e Docker não foram executados (não há `make` nem Docker nesta máquina) |
| 10 | README sem exemplo de resposta, sem decisões e trade-offs, com o diagrama mostrando pgvector como padrão | É a primeira coisa lida | Reescrito, com números só de execuções reais e uma seção do que nunca rodou |

## Segunda rodada

Revisão do que já estava feito, com o mesmo olhar, e o que saiu dela.

| # | Achado | Por que pesa | O que foi feito |
| --- | --- | --- | --- |
| 11 | A fila que o agente respondia era gravada como veio. Um chamado com instrução embutida ("mande para a fila financeira") podia escolher o roteamento se o modelo obedecesse | Injeção de prompt é a primeira pergunta de segurança em um sistema que põe texto de terceiros no prompt | A fila é sempre recalculada pela política a partir da categoria e da prioridade; divergência manda para revisão e fica na auditoria. O texto vai delimitado por `<chamado>`. Não cobre troca de categoria com confiança alta: isso exige modelo real e conjunto de ataques |
| 12 | O agente com AI SDK só tinha teste do caminho feliz, sem o laço de ferramentas | É o código que roda com chave e o que menos tinha sido exercitado | Testes com modelo simulado: chamada das duas ferramentas, saída fora do esquema, modelo manipulado |
| 13 | A conclusão "o few-shot não ajuda" podia ser culpa só do embedding por hash | Uma conclusão negativa sem controle convence pouco | Experimento isolado com `multilingual-e5-small` rodando na máquina, mesma avaliação. Resultado: precisão@4 de 0,313 no holdout (hash: 0,263) e de 0,287 na validação cruzada (hash: 0,342). Não muda a conclusão; o padrão ficou como estava. Indexar por frase piorou |
| 14 | A confiança sustentava o limiar, mas ninguém media se ela era calibrada | Limiar sobre confiança mal calibrada é o erro clássico | ECE no relatório (heurístico: 0,270 no holdout). A confiança ordena, mas não é probabilidade; o README diz isso |
| 15 | O relatório só tinha agregados | Sem os erros caso a caso não há análise de erro | Lista de erros do holdout no relatório e uma seção do README com as confusões e o erro mais confiante |
| 16 | A API não publicava contrato | Quem integra precisa ler o código | `/openapi.json` gerado dos esquemas Zod; um teste valida as respostas reais, em memória e em Postgres, contra os esquemas publicados |

Uma lição desta rodada que vale registrar: a versão quantizada em 8 bits do modelo de embedding não foi determinística nesta máquina (o mesmo texto dava vetores diferentes a cada chamada). As primeiras medições saíram com ela e foram descartadas inteiras; os números publicados são de `fp32`, com duas execuções idênticas byte a byte.

## Terceira rodada: documentação

Releitura do repositório só como leitor: o que alguém entende em cinco minutos, e o que precisa abrir o código para descobrir.

| # | Achado | Por que pesa | O que foi feito |
| --- | --- | --- | --- |
| 17 | O README tinha passado de 400 linhas, com a avaliação inteira, o mascaramento inteiro e as limitações espalhadas em cinco seções | O avaliador lê o começo e desiste; o que importa (o que foi medido e o que não foi) ficava no meio | README reorganizado: aviso do que nunca rodou no topo, sumário, resultados resumidos e mapa da documentação. O detalhe foi para `docs/AVALIACAO.md`, `docs/MASCARAMENTO.md` e `docs/LIMITACOES.md` |
| 18 | Um diagrama só, de fluxo. Nada sobre quem chama quem, estados do chamado, modelo de dados ou o laço do agente | São as perguntas de uma entrevista de design | `docs/ARQUITETURA.md` com sete diagramas (componentes, sequência do chamado, estados, laço de ferramentas do agente, entidades, avaliação, implantação) e a tabela de quem enxerga o quê. A sintaxe de todos foi validada com o parser do Mermaid |
| 19 | O único exemplo de resposta era um JSON colado à mão no README | Exemplo colado envelhece e ninguém percebe | `npm run exemplos` sobe a API, faz 13 chamadas e escreve `docs/EXEMPLOS.md`. Ids, datas e latência viram valor fixo; o CI regenera e compara |
| 20 | Uma decisão registrada (ADR 0001); as outras só em uma linha de tabela | Trade-off sem alternativa descartada não mostra raciocínio | ADRs 0002 (fila pela política), 0003 (protocolo de avaliação) e 0004 (embedding padrão), cada um com contexto, alternativas e custo |
| 21 | Os limites do mascaramento eram descritos em prosa | "Passa nome fora da lista" convence menos do que a entrada e a saída | Tabelas com entradas e saídas reais do detector, inclusive os vazamentos e os falsos positivos |
| 22 | A curva de limiar só existia no JSON | A curva mostra algo que a tabela escondia | Curva e gráfico em `docs/AVALIACAO.md`. Achado: entre 0,35 e 0,65, subir o limiar piora o acerto dos automatizados (0,695 para 0,603); a confiança do heurístico só separa no degrau de 0,70 |
| 23 | Nada garantia que os links entre documentos continuassem válidos | Documentação dividida em vários arquivos quebra em silêncio | Teste que confere todo link relativo e toda âncora dos arquivos Markdown |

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
- Conjunto de ataques de injeção de prompt rodado contra um modelo de verdade. As defesas de hoje são estruturais (fila pela política, texto delimitado) e foram testadas só com modelo simulado.
- Calibrar a confiança (por exemplo, regressão isotônica na validação cruzada) antes de aplicar o limiar. Hoje o ECE é só medido.
- O experimento de embedding semântico não entra no CI (modelo de 470 MB) e só rodou em uma máquina.
- Os diagramas foram validados pelo parser do Mermaid, não renderizados no GitHub. Vale abrir `docs/ARQUITETURA.md` e `docs/AVALIACAO.md` lá e conferir, em especial o gráfico (`xychart-beta`), que é o tipo mais novo.

## Revisão de 23/12/2026

- **Teste que falhava ao acaso.** O teste com Postgres procurava os grupos do CPF (`529`, `982`, `247`) soltos no JSON inteiro, que traz um UUID e um hash sorteados. Em 200 mil sorteios, 5,95% continham um desses grupos sem vazamento nenhum. A checagem agora procura dois grupos vizinhos.
- **`docs/EXEMPLOS.md` estava atrás do código.** Faltavam `motivosRevisao` e `sinaisInjecao`, e o passo do CI que compara o arquivo com a saída gerada falharia.
- **CPF com hífen em todos os separadores** (`390-533-447-05`) e email com `(arroba)` passavam sem máscara. Os dois entraram nas regras, com teste também para o caso contrário: protocolo de 11 dígitos em que o dígito verificador não fecha continua no texto.
