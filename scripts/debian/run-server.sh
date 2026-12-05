#!/usr/bin/env bash
# Sobe o Arena Control com Node 24 (nvm). Usado pelo systemd e pelo start sem unit.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="${APP_DIR:-$(cd "${SCRIPT_DIR}/../.." && pwd)}"

# shellcheck disable=SC1091
source "${SCRIPT_DIR}/ensure-node24.sh"
ensure_node24

cd "$APP_DIR"

if [[ -f .env ]]; then
  set -a
  # shellcheck disable=SC1091
  source .env
  set +a
fi

export NODE_ENV=production
export PORT="${PORT:-3000}"

exec npm start
