# Como contribuir

Requer Node.js 22 (`.nvmrc`). Não precisa de Docker nem de chave de modelo para desenvolver.

```bash
npm ci
npm run verificar
```

`npm run verificar` roda o mesmo que o CI: lint, tipos, testes com cobertura, dataset, avaliações, exemplos da documentação e build.

## Regras do repositório

- **Nada de dado real.** Dataset, testes e exemplos usam só dado sintético (domínios `example.com` e `.example`, CPF com nove dígitos iguais e verificador errado, celular `90000-00xx`). Teste que precisa de CPF válido monta o número na hora com `test/documentos.ts`. Não commite `.env`, chave ou texto de chamado de verdade.
- **Número publicado é número rodado.** Toda métrica do README sai de `eval/resultados/*.json`, que é versionado. Se uma mudança altera o resultado, rode `npm run avaliar` e `npm run avaliar:pii`, commite os arquivos e atualize o README no mesmo commit. O CI falha se o arquivo versionado divergir do que o código produz.
- **O holdout não escolhe nada.** Limiar, pesos e receita de embedding se decidem na validação cruzada do treino. O holdout só mede.
- **Mudou o mascaramento?** Acrescente o caso em `dataset/pii-adversarial.jsonl` antes de corrigir, para o antes e o depois ficarem registrados.
- **Texto cru não cruza fronteira.** Embedding, agente, banco, auditoria e log só recebem texto mascarado. Função nova que recebe texto chama `assertSemPii`.

## Documentação

- `docs/EXEMPLOS.md` é gerado: mude `scripts/gerar-exemplos.ts` e rode `npm run exemplos`. Se uma mudança altera uma resposta da API, o arquivo muda junto e vai no mesmo commit.
- Decisão que custa alguma coisa ganha um ADR em `docs/adr`, com as alternativas descartadas.
- O que não foi executado é dito como tal. `docs/LIMITACOES.md` é a lista única.
- Um teste confere os links relativos e as âncoras de todos os arquivos Markdown.

## Commits

Mensagens em português, no estilo Conventional Commits (`feat:`, `fix:`, `test:`, `docs:`, `chore:`), pequenas e com um assunto só.

## Estilo

Biome cuida de lint e formatação: `npm run format`. Nomes de domínio em português, como no restante do código.
