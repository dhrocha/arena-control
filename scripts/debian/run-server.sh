#!/usr/bin/env bash
# Sobe o Arena Control com Node 24. Preferência: ARENA_NPM/ARENA_NODE do install.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [[ -f "${SCRIPT_DIR}/.arena-autostart.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "${SCRIPT_DIR}/.arena-autostart.env"
  set +a
fi

APP_DIR="${APP_DIR:-$(cd "${SCRIPT_DIR}/../.." && pwd)}"
export APP_DIR

# shellcheck disable=SC1091
source "${SCRIPT_DIR}/ensure-node24.sh"

# Se o install gravou caminhos absolutos, usa direto
if [[ -n "${ARENA_NODE:-}" && -x "${ARENA_NODE}" && -n "${ARENA_NPM:-}" && -x "${ARENA_NPM}" ]]; then
  export PATH="$(dirname "$ARENA_NODE"):${PATH:-}"
  export ARENA_NODE_BIN_DIR="$(dirname "$ARENA_NODE")"
  echo "→ run-server (fixo): $($ARENA_NODE -v) npm=$ARENA_NPM"
else
  ensure_node24
fi

cd "$APP_DIR"

SAVED_PATH="$PATH"
SAVED_NODE="${ARENA_NODE:-$(command -v node)}"
SAVED_NPM="${ARENA_NPM:-$(command -v npm)}"
SAVED_BIN="${ARENA_NODE_BIN_DIR:-$(dirname "$SAVED_NODE")}"

if [[ -f .env ]]; then
  set -a
  # shellcheck disable=SC1091
  source .env
  set +a
fi

export PATH="${SAVED_BIN}:${SAVED_PATH}"
export NODE_ENV=production
export PORT="${PORT:-3000}"

NODE_BIN="$SAVED_NODE"
NPM_BIN="$SAVED_NPM"

if [[ ! -x "$NODE_BIN" || ! -x "$NPM_BIN" ]]; then
  echo "ERRO: node/npm inválidos: node=$NODE_BIN npm=$NPM_BIN" >&2
  exit 1
fi

ver="$("$NODE_BIN" -v)"
echo "→ run-server: $ver | npm=$NPM_BIN | PORT=$PORT | cwd=$APP_DIR"

if [[ ! -d node_modules ]]; then
  echo "ERRO: falta node_modules em $APP_DIR — rode arena-update-and-start.sh uma vez." >&2
  exit 1
fi

exec "$NPM_BIN" start
