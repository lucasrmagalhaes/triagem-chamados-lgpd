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

Em ordem de impacto. A coluna "feito" é preenchida no fim do trabalho.

| # | Achado | Por que pesa | Ação | Feito |
| --- | --- | --- | --- | --- |
| 1 | A avaliação mede só um contador de palavras. A busca vetorial (few-shot) existe, mas nenhum número a mede, e o próprio README diz que 47 dos 61 itens do holdout têm a mesma frase-base no treino | É o centro de uma vaga de AI Engineer: sem medição da recuperação e sem holdout limpo, o harness não sustenta nenhuma decisão | Holdout separado por frase-base; baseline k-NN sobre o embedding local e um híbrido, medidos no mesmo harness; métricas de recuperação; curva de limiar | sim |
| 2 | O limiar 0,72 manda 75% do holdout para revisão humana por construção (um único sinal dá sempre 0,695) | Um limiar não calibrado anula o argumento de "automação com revisão" | Curva cobertura × acurácia no relatório, e limiar escolhido por validação cruzada no treino | sim |
| 3 | Os limites do mascaramento estão listados, mas não medidos: CPF com espaços, telefone com espaço ou ponto e assinatura "Att, Nome" passam crus; "São Paulo" vira "São [NOME_1]" | Em um projeto cujo título é LGPD, vazamento conhecido e não corrigido é o primeiro ponto que um revisor testa | Conjunto adversarial versionado com recall e precisão por tipo, correção dos formatos, números de antes e depois | sim |
| 4 | API sem autenticação e sem limite de requisições; `referenciaExterna` não passa pelo mascaramento; `hashOriginal` é SHA-256 sem sal de um texto curto | Fila de revisão e auditoria abertas; hash de texto curto com CPF é reversível por força bruta | Token de API opcional, limite de requisições, validação de `referenciaExterna`, HMAC com segredo | sim |
| 5 | O caminho Postgres com pgvector nunca foi executado | "Escrito, nunca rodado" em metade da persistência | Teste de integração com PGlite (Postgres em WASM com pgvector), sem Docker | sim |
| 6 | Bugs de fluxo: dá para decidir um chamado que não está em revisão (ou decidir duas vezes); id que não é UUID vira erro 500 no Postgres; erro 500 devolve a mensagem interna; `PORT` inválido não é validado; falha ao ler o dataset é engolida em silêncio | Erros que aparecem no primeiro `curl` exploratório | Corrigir, com teste para cada caso | sim |
| 7 | Sem lint, sem formatação e sem medição de cobertura; o CI roda só typecheck, teste, avaliação e build | Sinal básico de higiene | ESLint, Prettier, cobertura com piso, CI com todas as etapas | sim |
| 8 | `npm run avaliar` reescreve `eval/resultados/ultimo.json` com data e latência a cada execução | O arquivo versionado nunca é igual ao que o CI produz, então ninguém confere se o README continua verdadeiro | Relatório determinístico e etapa de CI que falha se o arquivo versionado divergir | sim |
| 9 | Faltam LICENSE, CONTRIBUTING, Makefile, devcontainer e `.nvmrc`; a imagem Docker não tem healthcheck | Itens de prateleira que o avaliador procura | Acrescentar | sim |
| 10 | README sem exemplo de resposta da API, sem seção de decisões e trade-offs, e com o diagrama mostrando pgvector como caminho padrão quando o padrão é memória | Custa pouco e é a primeira coisa lida | Reescrever depois das mudanças, com números só de execuções reais | sim |

## Fora do escopo desta rodada

- Rodar os três modelos pagos do AI Gateway. Continua sem chave; a tabela do comparativo segue vazia e marcada como não executada.
- Aplicar o Terraform. Segue como esqueleto, sem conta AWS.
- Validar o Dockerfile com build real: não há Docker nesta máquina, a revisão foi só de leitura.
- Trocar o dataset sintético por chamados reais anonimizados.
