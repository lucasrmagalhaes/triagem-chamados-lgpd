#!/usr/bin/env bash
# Demo e smoke test com Docker: builda a imagem, sobe Postgres com pgvector, roda o seed, sobe a API,
# manda chamados de exemplo (scripts/demo.ts com DEMO_URL) e derruba tudo no fim. Sem chave de API.
# Variaveis: PORTA_API (padrao 3000), PORTA_POSTGRES (5432), MANTER=1 para nao derrubar no fim,
# DOCKER (padrao "docker"; use DOCKER="sudo docker" se o seu usuario nao esta no grupo docker).
set -euo pipefail
cd "$(dirname "$0")/.."

DOCKER=${DOCKER:-docker}
PROJETO=${COMPOSE_PROJECT_NAME:-triagem-demo}
export PORTA_API=${PORTA_API:-3000}
export PORTA_POSTGRES=${PORTA_POSTGRES:-5432}
# A demo nunca usa chave: o agente fica no heuristico-local mesmo se houver uma no ambiente.
export AI_GATEWAY_API_KEY= LANGFUSE_PUBLIC_KEY= LANGFUSE_SECRET_KEY= API_TOKEN=
compose() { $DOCKER compose -p "$PROJETO" "$@"; }

derrubar() {
  if [ "${MANTER:-0}" != "1" ]; then compose down -v --remove-orphans >/dev/null 2>&1 || true; fi
}
trap derrubar EXIT

echo "==> build e subida (projeto $PROJETO, API na porta $PORTA_API)"
compose up -d --build --wait --wait-timeout 180 api

echo "==> logs do seed"
compose logs --no-log-prefix seed | tail -n 3

echo "==> chamados de exemplo"
if ! DEMO_URL="http://127.0.0.1:${PORTA_API}" npx --no-install tsx scripts/demo.ts; then
  compose logs --tail 50 api
  exit 1
fi
