#!/usr/bin/env bash
# Arena Control — atualiza via git, reinstala deps, rebuild e sobe o servidor (Debian/Ubuntu).
#
# Uso (na pasta do projeto ou com APP_DIR):
#   ./scripts/debian/arena-update-and-start.sh
#   APP_DIR=/opt/arena-control ./scripts/debian/arena-update-and-start.sh
#
# Variáveis opcionais:
#   APP_DIR      caminho do repositório (padrão: raiz do repo / cwd)
#   BRANCH       branch git (padrão: main)
#   PORT         porta HTTP (padrão: 3000)
#   SERVICE      nome do unit systemd (padrão: arena-control). Se existir, usa restart.
#   SKIP_GIT=1   não faz git pull
#   SKIP_BUILD=1 não roda npm install/build

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
APP_DIR="${APP_DIR:-$REPO_ROOT}"
BRANCH="${BRANCH:-main}"
PORT="${PORT:-3000}"
SERVICE="${SERVICE:-arena-control}"
LOG_DIR="${LOG_DIR:-$APP_DIR/data/logs}"
PID_FILE="${PID_FILE:-$APP_DIR/data/arena-control.pid}"

cd "$APP_DIR"

echo "═══════════════════════════════════════"
echo "  Arena Control — update & start"
echo "  Dir:    $APP_DIR"
echo "  Branch: $BRANCH"
echo "  Porta:  $PORT"
echo "═══════════════════════════════════════"

if [[ "${SKIP_GIT:-0}" != "1" ]]; then
  if [[ ! -d .git ]]; then
    echo "ERRO: $APP_DIR não é um repositório git." >&2
    exit 1
  fi
  echo "→ git fetch / pull ($BRANCH)"
  git fetch --prune origin
  # Descarta só arquivos rastreados sujos de build local; preserva data/uploads/.env
  git checkout "$BRANCH"
  git pull --ff-only origin "$BRANCH"
fi

export NODE_ENV=production
export PORT

# Carrega .env se existir (PORT, ARENA_ADVERTISE_PHONE, etc.)
if [[ -f .env ]]; then
  set -a
  # shellcheck disable=SC1091
  source .env
  set +a
fi

if [[ "${SKIP_BUILD:-0}" != "1" ]]; then
  if ! command -v node >/dev/null || ! command -v npm >/dev/null; then
    echo "ERRO: Node.js/npm não encontrados. Instale Node 22+ (nvm ou nodesource)." >&2
    exit 1
  fi
  echo "→ Node $(node -v) / npm $(npm -v)"
  # Com NODE_ENV=production o npm omite devDependencies por padrão.
  # vite / tsc / tsx são devDeps e são necessários no build e no start.
  echo "→ npm install --include=dev (vite/tsc/tsx)"
  npm install --include=dev
  # Native addon (Node ABI / Debian)
  echo "→ npm rebuild better-sqlite3"
  npm rebuild better-sqlite3
  echo "→ npm run build (frontend + server)"
  npm run build
fi

mkdir -p "$APP_DIR/data/uploads" "$LOG_DIR"

# Migrações SQLite: rodadas automaticamente ao subir (ArenaDatabase.migrate()).
# data/*.db e uploads são preservados (estão no .gitignore).

stop_pidfile() {
  if [[ -f "$PID_FILE" ]]; then
    local old
    old="$(cat "$PID_FILE" 2>/dev/null || true)"
    if [[ -n "${old:-}" ]] && kill -0 "$old" 2>/dev/null; then
      echo "→ Encerrando PID $old"
      kill "$old" 2>/dev/null || true
      sleep 1
      kill -9 "$old" 2>/dev/null || true
    fi
    rm -f "$PID_FILE"
  fi
}

free_port() {
  if command -v fuser >/dev/null; then
    local pids
    pids="$(fuser "${PORT}/tcp" 2>/dev/null || true)"
    if [[ -n "${pids:-}" ]]; then
      echo "→ Liberando porta $PORT ($pids)"
      fuser -k "${PORT}/tcp" 2>/dev/null || true
      sleep 1
    fi
  elif command -v lsof >/dev/null; then
    local pids
    pids="$(lsof -tiTCP:"$PORT" -sTCP:LISTEN 2>/dev/null || true)"
    if [[ -n "${pids:-}" ]]; then
      echo "→ Liberando porta $PORT ($pids)"
      # shellcheck disable=SC2086
      kill $pids 2>/dev/null || true
      sleep 1
      # shellcheck disable=SC2086
      kill -9 $pids 2>/dev/null || true
    fi
  fi
}

if systemctl list-unit-files "${SERVICE}.service" &>/dev/null \
  && systemctl cat "${SERVICE}.service" &>/dev/null; then
  echo "→ systemctl restart ${SERVICE}"
  sudo systemctl restart "$SERVICE"
  sudo systemctl --no-pager --full status "$SERVICE" | head -20 || true
  echo "OK — serviço systemd reiniciado. Migrações do banco aplicam na subida."
  exit 0
fi

echo "→ Início em foreground/background (sem unit systemd ${SERVICE})"
stop_pidfile
free_port

LOG_FILE="$LOG_DIR/arena-$(date +%Y%m%d).log"
echo "→ Log: $LOG_FILE"
nohup npm start >>"$LOG_FILE" 2>&1 &
echo $! >"$PID_FILE"
sleep 2
if kill -0 "$(cat "$PID_FILE")" 2>/dev/null; then
  echo "OK — servidor rodando PID $(cat "$PID_FILE") na porta $PORT"
  echo "    Arena TV: http://$(hostname -I 2>/dev/null | awk '{print $1}'):${PORT}/arena"
else
  echo "ERRO: processo não ficou ativo. Veja $LOG_FILE" >&2
  exit 1
fi
