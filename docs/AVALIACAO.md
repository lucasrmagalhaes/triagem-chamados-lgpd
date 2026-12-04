# Avaliação

Tudo o que o repositório mede sobre a triagem, com o protocolo, os números e a leitura deles. O mascaramento tem medição própria, em [MASCARAMENTO.md](MASCARAMENTO.md).

Todo número deste documento está em `eval/resultados/ultimo.json` (ou, quando indicado, nos dois arquivos do experimento semântico) e sai de um comando:

```bash
npm run avaliar
```

Saída real:

```text
treino=240 holdout=60 dobras=5 (709 ms)
recuperacao k=4 holdout: precisao=0.263 acerto=0.717 mrr=0.503 acaso=0.167
heuristico-local cv=0.608 cat=0.667 f1cat=0.686 pri=0.433 fila=0.667 limiar=0.7 cobertura=0.233 acuracia_auto=0.929 lat=0.40ms
knn-local        cv=0.421 cat=0.250 f1cat=0.255 pri=0.467 fila=0.267 limiar=nenhum cobertura=0 lat=0.34ms
hibrido-local    cv=0.592 cat=0.517 f1cat=0.518 pri=0.517 fila=0.517 limiar=0.5 cobertura=0.183 acuracia_auto=0.909 lat=0.39ms
```

O tempo e a latência mudam de máquina para máquina e ficam fora do arquivo versionado; o resto é determinístico. Um teste (`src/avaliacao/local.spec.ts`) e um passo do CI falham se `ultimo.json` divergir do que o código produz.

**O que este documento não tem:** nenhum resultado de LLM. Os três modelos previstos nunca rodaram, por falta de chave. Os classificadores medidos aqui são baselines sem modelo, e a função deles é servir de régua e exercitar o harness.

## Resumo

| pergunta | resposta medida |
| --- | --- |
| Quanto o melhor baseline acerta? | 0,667 de categoria no holdout (40/60), intervalo de 95% de 0,541 a 0,773 |
| Quanto dá para automatizar com 90% de acerto? | 23% do holdout (14 chamados, 13 certos) |
| Os vizinhos recuperados ajudam? | Pouco. Um em cada quatro tem a categoria certa com o embedding por hash; um em cada três com um modelo semântico |
| A confiança é calibrada? | Não. ECE de 0,270; ela ordena bem só no topo |
| Onde o baseline mais erra? | Chamados com dois assuntos: 0,333 de acerto (6/18) |

## Dataset

`dataset/chamados.jsonl` tem 300 chamados sintéticos, gerados por `npm run dataset` com semente 42. 146 trazem CPF, email, telefone ou nome inventados. O texto varia de uma frase curta a um relato com saudação, contexto e ruído, com gíria, erro de digitação e dois assuntos no mesmo chamado.

| tipo | quantidade | o que é |
| --- | --- | --- |
| direto | 123 | um assunto, com vocabulário e tamanho variados |
| misto | 99 | dois assuntos. O rótulo é o principal |
| ambíguo | 78 | duas leituras defensáveis. O rótulo é a intenção de quem escreveu a cena |

Categorias: acesso, pagamento, bug, cadastro, entrega, dúvida. Prioridades: baixa, média, alta, urgente.

## Protocolo

- **Holdout por frase-base.** O gerador monta cada chamado a partir de uma frase-base (178 no total) e varia saudação, gíria e PII em volta. Cada chamado carrega o campo `grupo`, e o split é por grupo: 240 chamados no treino, 60 no holdout (10 por categoria, 37 grupos), e nenhum chamado do holdout tem a frase-base no treino. Na versão anterior do split, 47 dos 61 itens do holdout tinham.
- **O holdout não escolhe nada.** Limiar e receita do embedding foram decididos em validação cruzada de 5 dobras por grupo, só no treino. O holdout só mede.
- **Intervalo junto do ponto.** Com 60 itens, a acurácia vem com intervalo de Wilson de 95%.
- **Determinístico.** `npm run avaliar` produz sempre o mesmo `eval/resultados/ultimo.json`. O arquivo é versionado, um teste compara com o que o código produz e o CI falha em caso de divergência. Todo número abaixo está nesse arquivo.

## Classificadores sem modelo

Os três rodam sem rede e sem custo. `heuristico-local` conta palavras-chave e ignora os vizinhos. `knn-local` vota só com os 4 vizinhos recuperados e ignora o texto. `hibrido-local` soma as duas fontes com peso igual.

| classificador | categoria no holdout | IC 95% | F1 macro | categoria na validação cruzada (n=240) | prioridade no holdout |
| --- | --- | --- | --- | --- | --- |
| `heuristico-local` | 0,667 (40/60) | 0,541 a 0,773 | 0,686 | 0,608 | 0,433 |
| `hibrido-local` | 0,517 (31/60) | 0,393 a 0,638 | 0,518 | 0,592 | 0,517 |
| `knn-local` | 0,250 (15/60) | 0,158 a 0,372 | 0,255 | 0,421 | 0,467 |

O acaso é 0,167 em categoria (seis classes balanceadas).

## Recuperação (a busca vetorial sozinha)

Consulta: o chamado mascarado. Acerto: vizinho com a mesma categoria. k = 4, que é o que o agente recebe.

| conjunto | precisão@4 | acerto@4 | MRR | primeiro vizinho certo | precisão ao acaso |
| --- | --- | --- | --- | --- | --- |
| holdout (n=60) | 0,263 | 0,717 | 0,503 | 0,350 | 0,167 |
| validação cruzada (n=240) | 0,342 | 0,754 | 0,542 | 0,408 | 0,167 |

A suspeita natural é que o culpado seja o embedding por hash. Para testar, [um experimento à parte](../experimentos/embedding-semantico/README.md) repete a mesma avaliação com um modelo semântico rodando na máquina (`multilingual-e5-small`, sem API):

| embedding | conjunto | precisão@4 | acerto@4 | MRR | `knn-local` | `hibrido-local` |
| --- | --- | --- | --- | --- | --- | --- |
| hash local | holdout | 0,263 | 0,717 | 0,503 | 0,250 | 0,517 |
| e5-small | holdout | 0,313 | 0,800 | 0,528 | 0,450 | 0,650 |
| hash local | validação cruzada | 0,342 | 0,754 | 0,542 | 0,421 | 0,592 |
| e5-small | validação cruzada | 0,287 | 0,688 | 0,479 | 0,362 | 0,550 |

O modelo semântico sobe no holdout e cai na validação cruzada (onde a receita do hash foi ajustada, o que a favorece). Em nenhum dos dois conjuntos um classificador por vizinhos passa do heurístico, e com o e5 nenhum limiar chega à meta de 90%. Indexar por frase em vez de pelo chamado inteiro piorou os dois embeddings. Esses números estão em `eval/resultados/embedding-semantico.json` e `recuperacao-por-frase.json`; ficam fora da conferência do CI porque dependem de um modelo de 470 MB.

## O que os números dizem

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

Matriz de confusão no holdout (linha: rótulo; coluna: previsão):

| rótulo \ previsto | acesso | pagamento | bug | cadastro | entrega | dúvida |
| --- | --- | --- | --- | --- | --- | --- |
| **acesso** | **8** | 0 | 0 | 0 | 1 | 1 |
| **pagamento** | 0 | **8** | 0 | 0 | 1 | 1 |
| **bug** | 0 | 0 | **7** | 0 | 1 | 2 |
| **cadastro** | 0 | 0 | 0 | **6** | 0 | 4 |
| **entrega** | 0 | 0 | 0 | 2 | **6** | 2 |
| **dúvida** | 0 | 0 | 2 | 3 | 0 | **5** |

A coluna "dúvida" recebe 10 chamados de outras classes: é o destino de tudo o que não tem palavra-chave.

Prioridade, no mesmo classificador:

| prioridade | precisão | recall | F1 | suporte |
| --- | --- | --- | --- | --- |
| baixa | 1,000 | 0,100 | 0,182 | 10 |
| média | 0,358 | 1,000 | 0,528 | 19 |
| alta | 1,000 | 0,095 | 0,174 | 21 |
| urgente | 1,000 | 0,400 | 0,571 | 10 |

Quando o heurístico diz "baixa", "alta" ou "urgente", acerta (precisão 1,000); o problema é que quase nunca diz. 41 dos 60 chamados não são de prioridade média e ele responde "média" para a maior parte deles.

## Onde o baseline erra

O relatório lista os erros do holdout um a um (`modelos[].erros` em `ultimo.json`). No `heuristico-local` são 20: 12 em chamados mistos, 4 em diretos e 4 em ambíguos. As confusões mais comuns são cadastro lido como dúvida (4) e dúvida lida como cadastro (3).

O erro com maior confiança (0,787, acima do limiar) é o `ch-0246`, rotulado como entrega e previsto como cadastro:

> meu cpf e [CPF_1]. vei boa tarde. na abertura da loja. a loja amanheceu sem mercadoria, o caminhao nao apareceu. nao sei se importa, mas o cnpj da filial nova tambem nao consta

O assunto principal ("o caminhão não apareceu") não tem palavra-chave de entrega; o comentário lateral tem "cnpj" e "filial", que são de cadastro. É o único dos 14 chamados automatizados que vai para a fila errada, e é o tipo de caso em que ler a frase inteira decide, não contar termos.

## Calibração da confiança

Um limiar só faz sentido se a confiança disser alguma coisa sobre o acerto. O relatório traz o erro de calibração esperado (ECE, 10 faixas): a diferença média entre a confiança declarada e a taxa de acerto de cada faixa.

| classificador | ECE no holdout | ECE na validação cruzada |
| --- | --- | --- |
| `heuristico-local` | 0,270 | 0,253 |
| `hibrido-local` | 0,241 | 0,263 |
| `knn-local` | 0,265 | 0,109 |

Um ECE de 0,25 é alto: a confiança do heurístico é uma função da margem entre contagens de palavras, não uma probabilidade. Ela **ordena** os chamados bem o bastante para o limiar funcionar no topo (13 certos em 14), mas não deve ser lida como "70% de chance de estar certo". Para um LLM, a mesma medida diria se a confiança que ele declara serve para alguma coisa.

## Limiar de confiança

Regra de escolha: o menor limiar em que, na validação cruzada do treino, os chamados automatizados acertam a categoria em pelo menos 90% dos casos (com no mínimo 10 chamados acima do limiar).

| classificador | limiar escolhido | cobertura na validação cruzada | acerto dos automatizados | cobertura no holdout | acerto dos automatizados |
| --- | --- | --- | --- | --- | --- |
| `heuristico-local` | 0,70 | 0,242 (58/240) | 0,931 | 0,233 (14/60) | 0,929 (13/14) |
| `hibrido-local` | 0,50 | 0,229 (55/240) | 0,927 | 0,183 (11/60) | 0,909 (10/11) |
| `knn-local` | nenhum | nenhum limiar chega a 90% | | | |

A curva inteira do `heuristico-local` (linhas repetidas omitidas; a confiança dele assume poucos valores distintos):

| limiar | automatizados na validação cruzada (de 240) | acerto | automatizados no holdout (de 60) | acerto |
| --- | --- | --- | --- | --- |
| 0,05 | 240 | 0,608 | 60 | 0,667 |
| 0,35 | 203 | 0,695 | 54 | 0,722 |
| 0,45 | 158 | 0,665 | 41 | 0,683 |
| 0,55 | 156 | 0,660 | 40 | 0,675 |
| 0,60 | 134 | 0,627 | 30 | 0,633 |
| 0,65 | 126 | 0,603 | 29 | 0,621 |
| 0,70 | 58 | 0,931 | 14 | 0,929 |
| 0,80 | 20 | 1,000 | 2 | 1,000 |
| 0,85 | 0 | sem chamados | 0 | sem chamados |

```mermaid
xychart-beta
  title "heuristico-local na validação cruzada (n=240)"
  x-axis "limiar de confiança" ["0.05", "0.10", "0.15", "0.20", "0.25", "0.30", "0.35", "0.40", "0.45", "0.50", "0.55", "0.60", "0.65", "0.70", "0.75", "0.80"]
  y-axis "proporção" 0 --> 1
  line [1.000, 1.000, 1.000, 1.000, 1.000, 1.000, 0.846, 0.846, 0.658, 0.658, 0.650, 0.558, 0.525, 0.242, 0.242, 0.083]
  line [0.608, 0.608, 0.608, 0.608, 0.608, 0.608, 0.695, 0.695, 0.665, 0.665, 0.660, 0.627, 0.603, 0.931, 0.931, 1.000]
```

No gráfico, a linha que desce é a cobertura (fração automatizada) e a outra é o acerto dos automatizados. A curva não é monótona: entre 0,35 e 0,65, subir o limiar **piora** o acerto dos automatizados (de 0,695 para 0,603). Só o degrau de 0,70 separa de verdade. É mais um sinal de que essa confiança ordena bem só no topo, e o motivo de a regra exigir a meta de 90% em vez de escolher "um limiar razoável" no olho.

Leitura: com este baseline e meta de 90%, automatiza-se cerca de um quarto dos chamados e três quartos vão para pessoas. O padrão da API, 0,72, cai no mesmo ponto da curva do heurístico (os mesmos 14 chamados passam). A curva completa de cobertura contra acerto, de 0,05 em 0,05, está em `ultimo.json` (`curvaHoldout` e `validacaoCruzada.curva`).

O limiar é por classificador. Para um LLM, 0,72 **não** foi calibrado: a confiança que o modelo declara precisa passar pela mesma curva antes de valer alguma coisa.
