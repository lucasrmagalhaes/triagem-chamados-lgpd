# O que vale portar para o repositório privado

Lista curta, em ordem de valor. Cada item aponta o commit ou os arquivos de origem neste repositório. Nada aqui depende de dado deste repositório: o dataset sintético e os resultados não precisam ir junto.

## Correções que mudam comportamento (portar primeiro)

1. **Mascaramento** (`src/mascaramento/mascaramento.ts`, commit "fix: mascaramento cobre os formatos que passavam crus"). CPF com espaços ou barra, telefone com espaço, ponto, fixo ou sem DDD, email com "arroba", nome por assinatura, rótulo e inicial maiúscula; lugares e papéis preservados. Levar junto `dataset/pii-adversarial.jsonl`, `src/avaliacao/pii.ts` e `scripts/avaliar-pii.ts`, e acrescentar ao conjunto os formatos que aparecem nos chamados reais.
2. **Segurança da API** (commit "feat: protege a API com token..."): `src/http/guardas.ts`, `src/http/filtro.ts`, validação de `referenciaExterna` e de UUID em `src/dominio/esquema.ts` e `src/http/controladores.ts`, HMAC em `hashTexto`. Atenção: ligar `HASH_SEGREDO` muda todos os hashes; se o privado já tem chamados gravados, o `hashOriginal` antigo deixa de bater com o novo.
3. **Decisão humana uma vez só**: `decidirChamado` devolve booleano e confere o status no próprio `UPDATE` (`src/persistencia/*.ts`, `ConflitoEstado` em `src/triagem/pipeline.ts`).
4. **Auditoria no Postgres** devolvia os eventos mais antigos quando havia limite; agora devolve os mais recentes em ordem cronológica (`listarAuditoria` em `src/persistencia/postgres.ts`).
5. **Regex de termo compilada uma vez** (`src/dominio/texto.ts`). Pequeno, sem risco.

## Avaliação (portar e rodar com os dados reais)

6. **Split por grupo**: campo `grupo` e separação do holdout por frase-base (`src/dataset/gerar.ts`). No privado, o equivalente é agrupar por chamado de origem, cliente ou template antes de separar treino e holdout.
7. **Harness local** (`src/avaliacao/local.ts`, `limiar.ts`, `recuperacao.ts`, `intervaloWilson` em `metricas.ts`): validação cruzada por grupo, curva de limiar, métricas de recuperação e relatório determinístico. É aqui que entram os modelos pagos: o privado tem chave, então rodar `AVALIACAO_REAL=true npm run avaliar` e calibrar o limiar de cada modelo pela mesma curva.
8. **Agentes `knn-local` e `hibrido-local`** (`src/agente/vizinhos.ts`). Servem de régua para o embedding: se o k-NN com o embedding de verdade não passar do heurístico, o few-shot não está ajudando.

## Testes e infraestrutura

9. **Postgres nos testes com PGlite** (`test/pglite.ts`, `src/persistencia/banco.spec.ts`, `src/http/api.postgres.spec.ts`). Se o privado tem Postgres de verdade no CI, o contrato de `banco.spec.ts` roda igual, apontado para ele.
10. **Biome, cobertura com piso, `npm run verificar` e o workflow do CI** (`biome.json`, `vitest.config.mts`, `package.json`, `.github/workflows/ci.yml`), incluindo o passo `git diff --exit-code` sobre os resultados versionados.
11. **Dockerfile com healthcheck, compose com portas em 127.0.0.1, devcontainer, Makefile**. Validar a imagem com build real antes de confiar: aqui foi só leitura.
12. **Terraform**: segredos de `API_TOKEN` e `HASH_SEGREDO` e `DATABASE_SSL=true`. Não foi validado. Antes de aplicar, incluir o pacote de CAs do RDS na imagem (`NODE_EXTRA_CA_CERTS`) e HTTPS no balanceador.

## O que não portar

- Os números do README e os arquivos de `eval/resultados/`: são do dataset sintético e do embedding local.
- A lista de nomes do detector como solução final: no privado, com dado real, o passo certo é NER local antes das regras.
