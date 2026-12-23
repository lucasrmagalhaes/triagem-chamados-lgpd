# Experimento: embedding semântico local

Pergunta: o few-shot por vizinhos é fraco por causa do embedding por hash, ou por causa do dataset? Este experimento repete a avaliação local trocando só o embedding, por um modelo multilíngue pequeno rodando na máquina (`Xenova/multilingual-e5-small`, ONNX em CPU, 384 dimensões). Nenhum texto sai para API nenhuma, e o texto chega ao modelo já mascarado, com a mesma checagem das outras fronteiras.

Fica fora do pacote principal de propósito: a dependência pesa centenas de MB e baixa um modelo de cerca de 470 MB na primeira execução. O CI não roda este diretório.

## Como rodar

```bash
npm ci                                   # na raiz do repositório
cd experimentos/embedding-semantico
npm ci
npm run avaliar      # grava eval/resultados/embedding-semantico.json
npm run por-frase    # grava eval/resultados/recuperacao-por-frase.json
npm run typecheck
```

Precisa de rede na primeira vez (download do modelo no Hugging Face). Em CPU os dois scripts levam de alguns minutos a dezenas de minutos, conforme a máquina.

## Resultado

Mesmo protocolo do README principal: holdout por frase-base (n=60), validação cruzada de 5 dobras por grupo no treino (n=240), k = 4, acaso em 0,167.

Recuperação, com o chamado inteiro como consulta:

| embedding | conjunto | precisão@4 | acerto@4 | MRR | primeiro vizinho certo |
| --- | --- | --- | --- | --- | --- |
| hash local | holdout | 0,263 | 0,717 | 0,503 | 0,350 |
| e5-small | holdout | 0,313 | 0,800 | 0,528 | 0,333 |
| hash local | validação cruzada | 0,342 | 0,754 | 0,542 | 0,408 |
| e5-small | validação cruzada | 0,287 | 0,688 | 0,479 | 0,338 |

Classificadores que usam os vizinhos (acurácia de categoria):

| classificador | embedding | validação cruzada | holdout | limiar que chega a 90% |
| --- | --- | --- | --- | --- |
| `knn-local` | hash local | 0,421 | 0,250 | nenhum |
| `knn-local` | e5-small | 0,362 | 0,450 | nenhum |
| `hibrido-local` | hash local | 0,592 | 0,517 | 0,50 |
| `hibrido-local` | e5-small | 0,550 | 0,650 | nenhum |
| `heuristico-local` | não usa | 0,608 | 0,667 | 0,70 |

Indexar por frase em vez de pelo chamado inteiro (similaridade entre dois chamados é a maior entre uma frase de um e uma do outro), só na validação cruzada:

| embedding | unidade | precisão@4 | acerto@4 | primeiro vizinho certo |
| --- | --- | --- | --- | --- |
| hash local | chamado | 0,342 | 0,754 | 0,408 |
| hash local | frase | 0,286 | 0,496 | 0,267 |
| e5-small | chamado | 0,287 | 0,688 | 0,338 |
| e5-small | frase | 0,235 | 0,475 | 0,242 |

## Leitura

1. **Trocar o embedding não resolve.** O e5 sobe no holdout e cai na validação cruzada. Os dois conjuntos discordam do sinal, e com 60 itens no holdout a diferença de 0,263 para 0,313 não sustenta conclusão nenhuma. Nenhum dos dois embeddings passa de um vizinho certo em três.
2. **A comparação na validação cruzada favorece o hash.** A receita do hash (stopwords, sem bigramas) foi escolhida nesse mesmo conjunto; o e5 entrou sem ajuste nenhum. O 0,342 contra 0,287 tem esse viés embutido.
3. **O gargalo parece ser o dado, não o vetor.** Os chamados são curtos, cheios de saudação e ruído, e mais da metade é de mistos ou ambíguos (177 de 300): o vizinho mais parecido no texto inteiro costuma ser parecido pelo ruído ou pelo segundo assunto. Um modelo de frase genérico, sem ajuste para o domínio, não separa isso.
4. **Quebrar por frase piora.** A hipótese era que a frase do assunto principal casaria melhor sozinha. Não casa: a frase de ruído de um chamado encontra a frase de ruído de outro com similaridade máxima.
5. **O heurístico continua o melhor baseline local** pela validação cruzada, que é o conjunto que decide. Por isso o padrão do repositório não mudou.

O que isto não mede: um embedding maior ou ajustado ao domínio, um reranker, e principalmente um LLM lendo os vizinhos. Vizinho de categoria errada ainda pode ajudar um modelo que lê o texto; o k-NN só conta votos.

## Reprodutibilidade

O modelo roda em `fp32`. A versão quantizada em 8 bits (`q8`), que é a recomendada por ser menor, **não foi determinística nesta máquina**: o mesmo texto embutido duas vezes deu vetores com cosseno entre 0,89 e 0,99, e as métricas mudavam a cada execução. Todos os números com `q8` foram descartados. Com `fp32`, duas execuções seguidas de cada script geraram arquivos idênticos byte a byte.

Isso vale para a máquina em que rodou (Linux x86-64, Node 22, `@huggingface/transformers` 4.3.2). Em outro processador a última casa pode mudar, e por isso estes dois arquivos de resultado não entram na conferência do CI.
