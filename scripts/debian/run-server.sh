#!/usr/bin/env bash
# Sobe o Arena Control com Node 24 (nvm). Usado pelo systemd e pelo start sem unit.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="${APP_DIR:-$(cd "${SCRIPT_DIR}/../.." && pwd)}"
export APP_DIR

# shellcheck disable=SC1091
source "${SCRIPT_DIR}/ensure-node24.sh"
ensure_node24

cd "$APP_DIR"

# Preserva PATH do Node 24 — .env não pode recolocar /usr/bin na frente
SAVED_PATH="$PATH"
SAVED_NODE="${ARENA_NODE:-}"
SAVED_NPM="${ARENA_NPM:-}"
SAVED_BIN="${ARENA_NODE_BIN_DIR:-}"

if [[ -f .env ]]; then
  set -a
  # shellcheck disable=SC1091
  source .env
  set +a
fi

export PATH="$SAVED_PATH"
if [[ -n "$SAVED_BIN" ]]; then
  export PATH="${SAVED_BIN}:$PATH"
fi
export NODE_ENV=production
export PORT="${PORT:-3000}"

NODE_BIN="${SAVED_NODE:-$(command -v node)}"
NPM_BIN="${SAVED_NPM:-$(command -v npm)}"

echo "→ run-server: $($NODE_BIN -v) | npm=$NPM_BIN | PORT=$PORT"

# Usa o npm do nvm (nunca /usr/bin/npm, cujo shebang aponta pro Node 18)
exec "$NPM_BIN" start
