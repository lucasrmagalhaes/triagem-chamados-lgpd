# O que vale portar para o repositório privado

Lista curta, em ordem de valor. Cada item aponta o commit ou os arquivos de origem neste repositório. Nada aqui depende de dado deste repositório: o dataset sintético e os resultados não precisam ir junto.

## Correções que mudam comportamento (portar primeiro)

1. **Mascaramento** (`src/mascaramento/mascaramento.ts`, commit "fix: mascaramento cobre os formatos que passavam crus"). CPF com espaços ou barra, telefone com espaço, ponto, fixo ou sem DDD, email com "arroba", nome por assinatura, rótulo e inicial maiúscula; lugares e papéis preservados. Levar junto `dataset/pii-adversarial.jsonl`, `src/avaliacao/pii.ts` e `scripts/avaliar-pii.ts`, e acrescentar ao conjunto os formatos que aparecem nos chamados reais.
2. **Segurança da API** (commit "feat: protege a API com token..."): `src/http/guardas.ts`, `src/http/filtro.ts`, validação de `referenciaExterna` e de UUID em `src/dominio/esquema.ts` e `src/http/controladores.ts`, HMAC em `hashTexto`. Atenção: ligar `HASH_SEGREDO` muda todos os hashes; se o privado já tem chamados gravados, o `hashOriginal` antigo deixa de bater com o novo.
3. **Decisão humana uma vez só**: `decidirChamado` devolve booleano e confere o status no próprio `UPDATE` (`src/persistencia/*.ts`, `ConflitoEstado` em `src/triagem/pipeline.ts`).
4. **Auditoria no Postgres** devolvia os eventos mais antigos quando havia limite; agora devolve os mais recentes em ordem cronológica (`listarAuditoria` em `src/persistencia/postgres.ts`).
5. **Regex de termo compilada uma vez** (`src/dominio/texto.ts`). Pequeno, sem risco.
6. **Fila sempre pela política** (commit "feat: a fila sai sempre da política e o chamado vai delimitado no prompt"): em `PipelineTriagem.classificar`, a fila gravada é `filaPorPolitica(categoria, texto, prioridade)`; se o agente respondeu outra, o chamado vai para revisão e a auditoria guarda `filaDoAgente` e `filaDivergente`. Em `src/agente/sdk.ts`, o texto vai entre `<chamado>` e `</chamado>`. É a mudança mais importante para quem roda com modelo de verdade, que é o caso do privado. Levar junto os testes de `src/agente/sdk.spec.ts` e `src/triagem/pipeline.spec.ts`.

## Avaliação (portar e rodar com os dados reais)

7. **Split por grupo**: campo `grupo` e separação do holdout por frase-base (`src/dataset/gerar.ts`). No privado, o equivalente é agrupar por chamado de origem, cliente ou template antes de separar treino e holdout.
8. **Harness local** (`src/avaliacao/local.ts`, `limiar.ts`, `recuperacao.ts`, `intervaloWilson` em `metricas.ts`): validação cruzada por grupo, curva de limiar, métricas de recuperação e relatório determinístico. É aqui que entram os modelos pagos: o privado tem chave, então rodar `AVALIACAO_REAL=true npm run avaliar` e calibrar o limiar de cada modelo pela mesma curva.
9. **Agentes `knn-local` e `hibrido-local`** (`src/agente/vizinhos.ts`). Servem de régua para o embedding: se o k-NN com o embedding de verdade não passar do heurístico, o few-shot não está ajudando.
10. **Calibração e erros no relatório** (`erroDeCalibracao` em `src/avaliacao/limiar.ts`; `calibracao` e `erros` em `src/avaliacao/local.ts`). Com modelo pago, o ECE responde se a confiança que o LLM declara serve para limiar; a lista de erros é o ponto de partida da análise caso a caso.
11. **Interface `Embutidor`** (`src/embeddings/servico.ts`): o pipeline e o harness aceitam qualquer embedding. É o que permite comparar o embedding do gateway com outro sem tocar no pipeline. O experimento em `experimentos/embedding-semantico` serve de modelo; se for usar um modelo ONNX local, rodar em `fp32` e conferir que duas execuções dão o mesmo arquivo (a versão `q8` não foi determinística aqui).

## Testes e infraestrutura

12. **Postgres nos testes com PGlite** (`test/pglite.ts`, `src/persistencia/banco.spec.ts`, `src/http/api.postgres.spec.ts`). Se o privado tem Postgres de verdade no CI, o contrato de `banco.spec.ts` roda igual, apontado para ele.
13. **Biome, cobertura com piso, `npm run verificar` e o workflow do CI** (`biome.json`, `vitest.config.mts`, `package.json`, `.github/workflows/ci.yml`), incluindo o passo `git diff --exit-code` sobre os resultados versionados.
14. **Dockerfile com healthcheck, compose com portas em 127.0.0.1, devcontainer, Makefile**. Validar a imagem com build real antes de confiar: aqui foi só leitura.
15. **Terraform**: segredos de `API_TOKEN` e `HASH_SEGREDO` e `DATABASE_SSL=true`. Não foi validado. Antes de aplicar, incluir o pacote de CAs do RDS na imagem (`NODE_EXTRA_CA_CERTS`) e HTTPS no balanceador.
16. **Contrato OpenAPI** (`src/http/contrato.ts`, `ContratoController`, `src/http/contrato.spec.ts`). Os esquemas de resposta são estritos: se o privado tiver campos a mais no chamado, o teste de contrato acusa, e o certo é acrescentar o campo ao esquema.

## Documentação

17. **Exemplos gerados** (`scripts/gerar-exemplos.ts`, script `exemplos`, passo do CI). No privado, trocar os textos de entrada por casos do domínio real, sempre com dado inventado. Se a API rodar com modelo pago, o script precisa de um agente fixo (como o `FORCAR_HEURISTICA` usado aqui) para a saída continuar reproduzível.
18. **Teste de links** (`src/documentacao/links.spec.ts`). Independe do conteúdo; portar como está.
19. **Estrutura dos documentos** (`docs/ARQUITETURA.md`, `docs/LIMITACOES.md`, `docs/adr/`). Os diagramas de sequência, estados e dados valem para o privado se o pipeline for o mesmo; os ADRs 0002 e 0003 descrevem decisões que o privado herda ao portar os itens 6 a 8. Os números de `docs/AVALIACAO.md` e `docs/MASCARAMENTO.md` não valem: refazer com os resultados de lá.

## O que não portar

- Os números do README e os arquivos de `eval/resultados/`: são do dataset sintético e do embedding local.
- A conclusão "embedding semântico não ajuda": vale para chamados sintéticos curtos e um modelo pequeno. Com dado real, repetir a medição antes de decidir.
- A lista de nomes do detector como solução final: no privado, com dado real, o passo certo é NER local antes das regras.
