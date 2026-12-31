# Limitações e o que nunca rodou

Uma lista só, para quem quer saber até onde este repositório vai antes de ler o resto. Nada aqui está escondido em outro documento; os links levam ao detalhe e à medição.

## O que nunca foi executado

| item | por quê | o que existe no lugar |
| --- | --- | --- |
| Os três LLMs pelo AI Gateway | sem chave neste ambiente | O agente roda nos testes com modelo simulado (`MockLanguageModelV4`). A tabela de comparação de modelos do README está vazia de propósito |
| Embedding do gateway | sem chave | Embedding por hash (padrão) e um modelo semântico local, medido em experimento à parte |
| Langfuse | sem chave | Código de telemetria escrito, nunca exercitado |
| Terraform (`plan`, `apply`, `validate`) | sem conta AWS nem o binário | Esqueleto revisado por leitura, com pendências conhecidas |

A consequência mais importante: **este repositório não tem nenhum número de qualidade de LLM.** O que ele demonstra é o que fica em volta do modelo (mascaramento, guardrail, roteamento, revisão, auditoria, avaliação) e um harness pronto para medir o modelo quando houver chave.

Executado depois da primeira versão desta lista: `docker build` e `docker compose up` (imagem, Postgres 16 com pgvector, seed e API) rodaram com `make demo-docker`, que também virou um job do CI. O workflow do GitHub Actions passou no próprio GitHub, nos jobs `verificar` e `docker`, e ali roda `make ajuda`; os demais alvos do `Makefile` só chamam scripts `npm` que foram executados. Continuam sem execução o pool sob concorrência e `DATABASE_SSL=true`.

## Dados

- **O dataset é sintético.** 300 chamados gerados a partir de 178 frases-base escritas à mão. Os números medem o comportamento do código neste conjunto; não estimam o desempenho em chamados reais.
- **O holdout é pequeno.** 60 itens. O melhor baseline tem intervalo de 95% de 0,541 a 0,773. Diferenças de poucos pontos não significam nada.
- **Rótulo de fila não é independente.** Ele sai da mesma política usada na previsão, então a métrica de fila acompanha a de categoria.
- **Quem escreveu os casos também escreveu o código.** Vale para o dataset de triagem e, com mais peso, para o conjunto adversarial de PII.

## Mascaramento

Detalhe e exemplos reais em [MASCARAMENTO.md](MASCARAMENTO.md#limites).

- Nome em minúscula, fora da lista e sem frase de apresentação passa ("quem abriu foi o kevin").
- Nome de rua e data de nascimento não são procurados. RG fora do formato `00.000.000-0` e CNPJ só com dígitos e verificador errado dependem de um rótulo antes ("rg", "cnpj").
- Cartão dividido em 6 e 10 ou 6 e 13 dígitos só sai com "cartão" ou a bandeira antes, e outras divisões incomuns (5, 5 e 6) passam. Em cartão de 19 dígitos agrupado, os 3 últimos ficam no texto quando vem "reais", "vezes", "caixas" ou parecido logo depois. No sentido contrário, uma quantidade de 3 dígitos fora dessa lista, logo depois do cartão, sai junto com ele.
- CPF com dígito errado logo depois de "pedido", "nota" e parecidos passa, a não ser que o pedido já tenha número ou o texto diga que é o CPF. Placa antiga, chave Pix aleatória e telefone só com dígitos e sem DDD dependem de um rótulo antes.
- Há falsos positivos: "Black Friday" vira nome; número de pedido com dígito verificador coincidente vira CPF; código com cara de telefone vira telefone; matrícula ou sequência de 11 dígitos vira CPF; código com a forma de RG ou de cartão também sai.
- O guardrail usa o mesmo detector: barra caminho de código que esqueça de mascarar, não formato desconhecido.
- O recall de 0,992 é de um conjunto de regressão de 150 casos, não de produção. Em 34 casos novos, escritos sem ajustar o detector, foi 0,968 (30/31), sem placa, CEP, Pix, cartão, RG nem CNPJ medidos ali. Em 44 casos de documentos, escritos antes das regras, foi 0,969 (31/32).
- Sem `HASH_SEGREDO`, o `hashOriginal` é um SHA-256 puro e permite testar CPFs candidatos por força bruta.
- Mascarar não é anonimizar: o contexto ainda pode identificar a pessoa.

## Classificação e avaliação

Detalhe em [AVALIACAO.md](AVALIACAO.md).

- Os classificadores medidos são baselines sem modelo. O melhor acerta 0,667 da categoria e 0,433 da prioridade.
- A recuperação de vizinhos é fraca com os dois embeddings testados (precisão@4 de 0,263 e 0,313, contra 0,167 do acaso).
- A confiança do heurístico não é calibrada (ECE de 0,270). O limiar funciona porque ela ordena bem no topo, e só no topo.
- O limiar padrão de 0,72 foi calibrado para o heurístico. Para um LLM ele é um chute até a curva ser refeita.
- O experimento com embedding semântico rodou em uma máquina só e fica fora do CI.

## Segurança

- **Injeção de prompt.** A fila é recalculada pela política e o texto vai delimitado ([ADR 0002](adr/0002-fila-pela-politica.md)), mas um chamado que convença o modelo a trocar a categoria com confiança alta passa. Contra um modelo simulado que obedece a tudo, 4 de 44 ataques conhecidos e 8 de 20 ataques por paráfrase, digitação ou injeção indireta saem automatizados ([eval/RELATORIO.md](../eval/RELATORIO.md#injeção-de-prompt)). Não há medição contra modelo real.
- **Autenticação.** Um token único, sem usuários nem papéis. Quem tem o token lê a fila de revisão e a auditoria inteiras.
- **Limite de requisições.** Em memória, por instância e por IP. Atrás de um balanceador ele enxerga o IP do balanceador.
- **Auditoria.** A aplicação só insere, mas o banco não impede alteração. Não há assinatura nem encadeamento dos eventos.
- **Transporte.** O esqueleto Terraform expõe HTTP na porta 80. Sem HTTPS, o token trafega em claro.
- **Retenção.** Não há expurgo do texto mascarado nem dos eventos.

## Operação

- Sem fila nem processamento assíncrono: a triagem acontece dentro da requisição. Com LLM, a latência do modelo é a latência da API.
- Sem timeout nem fallback próprios quando o provedor falha; fica só o comportamento padrão do AI SDK. Uma falha do modelo vira 500.
- Sem métricas de serviço (latência, taxa de revisão, distribuição de categorias) além do que está no banco.
- Sem migrações versionadas: há um único `sql/migracao.sql` idempotente.
- Trocar o modelo de embedding exige refazer o seed dos exemplos.
