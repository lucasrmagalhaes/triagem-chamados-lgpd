# Como contribuir

Requer Node.js 22 (`.nvmrc`). Não precisa de Docker nem de chave de modelo para desenvolver.

```bash
npm ci
npm run verificar
```

`npm run verificar` roda o mesmo que o CI: lint, tipos, testes com cobertura, dataset, avaliações e build.

## Regras do repositório

- **Nada de dado real.** Dataset, testes e exemplos usam só dado sintético (domínio `exemplo.com`, CPF gerado). Não commite `.env`, chave ou texto de chamado de verdade.
- **Número publicado é número rodado.** Toda métrica do README sai de `eval/resultados/*.json`, que é versionado. Se uma mudança altera o resultado, rode `npm run avaliar` e `npm run avaliar:pii`, commite os arquivos e atualize o README no mesmo commit. O CI falha se o arquivo versionado divergir do que o código produz.
- **O holdout não escolhe nada.** Limiar, pesos e receita de embedding se decidem na validação cruzada do treino. O holdout só mede.
- **Mudou o mascaramento?** Acrescente o caso em `dataset/pii-adversarial.jsonl` antes de corrigir, para o antes e o depois ficarem registrados.
- **Texto cru não cruza fronteira.** Embedding, agente, banco, auditoria e log só recebem texto mascarado. Função nova que recebe texto chama `assertSemPii`.

## Commits

Mensagens em português, no estilo Conventional Commits (`feat:`, `fix:`, `test:`, `docs:`, `chore:`), pequenas e com um assunto só.

## Estilo

Biome cuida de lint e formatação: `npm run format`. Nomes de domínio em português, como no restante do código.
