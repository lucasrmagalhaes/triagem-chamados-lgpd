.DEFAULT_GOAL := ajuda
.PHONY: ajuda instalar dev testar cobertura lint formatar tipos avaliar verificar build banco migrar seed

ajuda: ## Lista os alvos
	@grep -E '^[a-z-]+:.*## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*## "}; {printf "  %-12s %s\n", $$1, $$2}'

instalar: ## Instala as dependências do lockfile
	npm ci

dev: ## Sobe a API em modo watch (memória, sem chave)
	npm run start:dev

testar: ## Roda os testes
	npm test

cobertura: ## Testes com cobertura e piso
	npm run test:cobertura

lint: ## Lint e formatação (só confere)
	npm run lint

formatar: ## Aplica formatação e correções seguras
	npm run format

tipos: ## Checagem de tipos
	npm run typecheck

avaliar: ## Avaliação local e do mascaramento (reescreve eval/resultados)
	npm run avaliar
	npm run avaliar:pii
	npm run avaliar:injecao

verificar: ## Tudo o que o CI roda
	npm run verificar
	git diff --exit-code -- dataset eval/resultados docs/EXEMPLOS.md

build: ## Compila para dist/
	npm run build

banco: ## Sobe o Postgres com pgvector (precisa de Docker)
	docker compose up -d postgres

migrar: ## Aplica sql/migracao.sql no DATABASE_URL
	npm run migrar

seed: ## Grava os exemplos mascarados no Postgres
	npm run seed
