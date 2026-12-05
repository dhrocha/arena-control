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
#   SKIP_GIT=1      não faz git pull
#   SKIP_BUILD=1    não roda npm install/build
#   SKIP_BROWSER=1  não abre o navegador kiosk /arena
#   OPEN_ARENA=0    alias de SKIP_BROWSER=1
#   NODE_MAJOR=24   major do Node exigida (nvm)

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
APP_DIR="${APP_DIR:-$REPO_ROOT}"
BRANCH="${BRANCH:-main}"
# PORT resolvido depois (CLI > .env > 3000) — não fixar 3000 aqui.
SERVICE="${SERVICE:-arena-control}"
LOG_DIR="${LOG_DIR:-$APP_DIR/data/logs}"
PID_FILE="${PID_FILE:-$APP_DIR/data/arena-control.pid}"
KIOSK_SCRIPT="${SCRIPT_DIR}/open-arena-kiosk.sh"
AUTOSTART_SCRIPT="${SCRIPT_DIR}/install-mint-autostart.sh"
RUN_SERVER_SCRIPT="${SCRIPT_DIR}/run-server.sh"
SESSION_SCRIPT="${SCRIPT_DIR}/start-arena-session.sh"
NODE_MAJOR="${NODE_MAJOR:-24}"

# shellcheck disable=SC1091
source "${SCRIPT_DIR}/ensure-node24.sh"

if [[ "${OPEN_ARENA:-1}" == "0" ]]; then
  SKIP_BROWSER=1
fi

ensure_scripts_executable() {
  chmod +x "$KIOSK_SCRIPT" "$AUTOSTART_SCRIPT" "$RUN_SERVER_SCRIPT" \
    "$SESSION_SCRIPT" "${SCRIPT_DIR}/ensure-node24.sh" \
    "${SCRIPT_DIR}/autostart-arena.sh" 2>/dev/null || true
}

install_mint_autostart() {
  ensure_scripts_executable
  if [[ -x "$AUTOSTART_SCRIPT" ]]; then
    echo "→ Autostart Linux Mint (kiosk no login)"
    PORT="$PORT" APP_DIR="$APP_DIR" "$AUTOSTART_SCRIPT" || true
  fi
}

open_arena_kiosk() {
  ensure_scripts_executable
  if [[ -x "$KIOSK_SCRIPT" ]]; then
    # APP_DIR para o kiosk ler o mesmo .env / PORT do servidor
    APP_DIR="$APP_DIR" PORT="$PORT" SKIP_BROWSER="${SKIP_BROWSER:-0}" \
      "$KIOSK_SCRIPT" || true
  else
    echo "AVISO: $KIOSK_SCRIPT não encontrado/executável"
  fi
}

cd "$APP_DIR"

# Resolve PORT cedo para o banner (CLI > .env > 3000)
PASSED_PORT="${PORT:-}"
if [[ -f .env ]]; then
  set -a
  # shellcheck disable=SC1091
  source .env
  set +a
fi
if [[ -n "$PASSED_PORT" ]]; then
  PORT="$PASSED_PORT"
fi
PORT="${PORT:-3000}"
if ! [[ "$PORT" =~ ^[0-9]+$ ]]; then
  echo "AVISO: PORT inválido no .env — usando 3000"
  PORT=3000
fi
export PORT
export NODE_ENV=production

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

wait_for_listen() {
  local url="http://127.0.0.1:${PORT}/api/health"
  local i
  echo "→ Conferindo se a porta ${PORT} está aceitando conexões…"
  for i in $(seq 0 29); do
    if command -v curl >/dev/null 2>&1; then
      if curl -fsS --connect-timeout 1 --max-time 2 "$url" >/dev/null 2>&1; then
        echo "→ Servidor respondendo em ${url}"
        return 0
      fi
    elif (echo >/dev/tcp/127.0.0.1/"$PORT") >/dev/null 2>&1; then
      echo "→ Porta ${PORT} aberta (TCP)"
      return 0
    fi
    sleep 1
  done
  return 1
}

# Sempre seleciona Node 24 (nvm) antes de build/start — evita /usr/bin/node v18 do Mint.
ensure_scripts_executable
ensure_node24

if [[ "${SKIP_BUILD:-0}" != "1" ]]; then
  # Com NODE_ENV=production o npm omite devDependencies por padrão.
  # vite / tsc / tsx são devDeps e são necessários no build e no start.
  echo "→ npm install --include=dev (vite/tsc/tsx)"
  npm install --include=dev
  # Native addon (Node ABI / Debian) — precisa do mesmo Node do runtime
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
  if ! systemctl cat "${SERVICE}.service" 2>/dev/null | grep -q 'run-server.sh'; then
    echo "AVISO: o unit ${SERVICE}.service não usa scripts/debian/run-server.sh"
    echo "       Ele pode estar subindo com Node 18 do sistema. Atualize:"
    echo "         sudo cp ${SCRIPT_DIR}/arena-control.service.example /etc/systemd/system/${SERVICE}.service"
    echo "         # ajuste User/HOME/NVM_DIR e depois:"
    echo "         sudo systemctl daemon-reload && sudo systemctl restart ${SERVICE}"
  fi
  echo "→ systemctl restart ${SERVICE}"
  sudo systemctl restart "$SERVICE"
  sudo systemctl --no-pager --full status "$SERVICE" | head -20 || true
  echo "OK — serviço systemd reiniciado. Migrações do banco aplicam na subida."
  if ! wait_for_listen; then
    echo "ERRO: serviço reiniciou mas a porta ${PORT} não responde." >&2
    echo "       sudo journalctl -u ${SERVICE} -n 40 --no-pager" >&2
    exit 1
  fi
  install_mint_autostart
  open_arena_kiosk
  exit 0
fi

echo "→ Início em foreground/background (sem unit systemd ${SERVICE})"
stop_pidfile
free_port

LOG_FILE="$LOG_DIR/arena-$(date +%Y%m%d).log"
echo "→ Log: $LOG_FILE"
# run-server.sh carrega nvm/Node 24 (não use /usr/bin/npm do sistema)
nohup "$RUN_SERVER_SCRIPT" >>"$LOG_FILE" 2>&1 &
echo $! >"$PID_FILE"

if ! wait_for_listen; then
  echo "ERRO: processo iniciou mas nada escuta na porta ${PORT}." >&2
  echo "------- últimas linhas do log -------" >&2
  tail -n 40 "$LOG_FILE" >&2 || true
  echo "------------------------------------" >&2
  exit 1
fi

if kill -0 "$(cat "$PID_FILE")" 2>/dev/null; then
  echo "OK — servidor rodando PID $(cat "$PID_FILE") na porta $PORT"
  echo "    Arena TV: http://$(hostname -I 2>/dev/null | awk '{print $1}'):${PORT}/arena"
  install_mint_autostart
  open_arena_kiosk
else
  echo "ERRO: processo não ficou ativo. Veja $LOG_FILE" >&2
  tail -n 40 "$LOG_FILE" >&2 || true
  exit 1
fi
