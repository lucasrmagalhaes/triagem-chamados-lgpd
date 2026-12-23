# ADR 0003: Holdout por grupo, escolhas na validação cruzada e resultado versionado

## Contexto

O dataset é sintético: o gerador parte de 178 frases-base e produz 300 chamados variando saudação, gíria, erro de digitação e dado pessoal em volta de cada frase. Na primeira versão o split era aleatório por chamado, e 47 dos 61 itens do holdout tinham a mesma frase-base em algum item do treino. Para um sistema que recupera vizinhos do treino, isso é vazamento: o item avaliado encontra o próprio gêmeo.

Havia mais dois problemas. O limiar de confiança (0,72) tinha sido escolhido sem dado nenhum. E `npm run avaliar` gravava data e latência no relatório, então o arquivo versionado nunca era igual ao que o código produzia e ninguém notaria se o README ficasse desatualizado.

## Decisão

1. **Split por grupo.** Cada chamado carrega o campo `grupo` (a frase-base). Treino e holdout não compartilham grupo: 240 e 60 chamados, 10 por categoria no holdout.
2. **O holdout não escolhe nada.** Limiar de cada classificador e receita do embedding se decidem em validação cruzada de 5 dobras, também por grupo, só no treino. O holdout é medido depois, uma vez.
3. **Limiar por regra explícita.** O menor limiar em que os chamados automatizados acertam a categoria em pelo menos 90% dos casos na validação cruzada, com no mínimo 10 chamados acima dele. Se nenhum limiar chega lá, o relatório diz "nenhum" em vez de escolher o menos ruim.
4. **Incerteza junto do ponto.** Acurácia com intervalo de Wilson de 95%; calibração por ECE.
5. **Recuperação medida sozinha** (precisão@k, acerto@k, MRR), separada do classificador, para saber qual das duas peças está falhando.
6. **Relatório determinístico e versionado.** `eval/resultados/ultimo.json` não tem data nem latência. Um teste e um passo do CI falham se ele divergir do que o código produz. Os números da documentação saem dele.

## Alternativas descartadas

- **Split aleatório estratificado.** É o padrão e é o que estava inflando o resultado.
- **Escolher o limiar no holdout.** Daria um número melhor e sem valor.
- **Não versionar resultados.** Evita commits de JSON, mas tira a garantia de que o README descreve o código atual.

## Consequências

- Os números caíram e ficaram mais honestos. O k-NN, que parecia razoável, ficou perto do acaso no holdout.
- O holdout tem 60 itens e os intervalos são largos (0,541 a 0,773 no melhor baseline). Diferenças de poucos pontos entre classificadores não significam nada aqui.
- Validação cruzada e holdout às vezes discordam (o k-NN faz 0,421 em uma e 0,250 no outro). O relatório mostra os dois e a documentação não esconde a discordância.
- Toda mudança que altera um resultado exige commitar o relatório novo junto.
- O protocolo vale para dado sintético. Com dado real, o grupo passa a ser o chamado de origem, o cliente ou o template, e o tamanho do holdout precisa crescer.
