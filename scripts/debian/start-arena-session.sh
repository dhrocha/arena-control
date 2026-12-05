#!/usr/bin/env bash
# Sessão da TV (Linux Mint): garante o servidor no ar e abre o kiosk.
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# Env gravado pelo install (APP_DIR, PORT, NVM_DIR, ARENA_NODE, ARENA_NPM)
if [[ -f "${SCRIPT_DIR}/.arena-autostart.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "${SCRIPT_DIR}/.arena-autostart.env"
  set +a
fi

APP_DIR="${APP_DIR:-$(cd "${SCRIPT_DIR}/../.." && pwd)}"
export APP_DIR

RUN_SERVER_SCRIPT="${SCRIPT_DIR}/run-server.sh"
KIOSK_SCRIPT="${SCRIPT_DIR}/open-arena-kiosk.sh"
LOG_DIR="${LOG_DIR:-$APP_DIR/data/logs}"
PID_FILE="${PID_FILE:-$APP_DIR/data/arena-control.pid}"
SESSION_LOG="${LOG_DIR}/session-$(date +%Y%m%d).log"
BOOT_LOG="${HOME:-/tmp}/arena-autostart.log"

mkdir -p "$LOG_DIR" "$APP_DIR/data/uploads" 2>/dev/null || true
chmod +x "$RUN_SERVER_SCRIPT" "$KIOSK_SCRIPT" "${SCRIPT_DIR}/ensure-node24.sh" 2>/dev/null || true

PASSED_PORT="${PORT:-}"
if [[ -f "$APP_DIR/.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "$APP_DIR/.env"
  set +a
fi
if [[ -n "$PASSED_PORT" ]]; then
  PORT="$PASSED_PORT"
fi
PORT="${PORT:-3000}"
if ! [[ "$PORT" =~ ^[0-9]+$ ]]; then
  PORT=3000
fi
export PORT

log() {
  local line="$*"
  echo "$line" | tee -a "$SESSION_LOG" 2>/dev/null
  echo "$line" >>"$BOOT_LOG" 2>/dev/null || true
}

dump_tail() {
  log "------- últimas linhas ($1) -------"
  if [[ -f "$SESSION_LOG" ]]; then
    tail -n 30 "$SESSION_LOG" | tee -a "$BOOT_LOG" 2>/dev/null || tail -n 30 "$SESSION_LOG"
  fi
  log "------------------------------------"
}

server_up() {
  if command -v curl >/dev/null 2>&1; then
    curl -fsS --connect-timeout 1 --max-time 2 "http://127.0.0.1:${PORT}/api/health" >/dev/null 2>&1 && return 0
  fi
  (echo >/dev/tcp/127.0.0.1/"$PORT") >/dev/null 2>&1 && return 0
  return 1
}

ensure_server() {
  if server_up; then
    log "→ Servidor já no ar (porta ${PORT})"
    return 0
  fi

  log "→ Servidor offline — iniciando…"
  log "   APP_DIR=$APP_DIR"
  log "   ARENA_NODE=${ARENA_NODE:-?} ARENA_NPM=${ARENA_NPM:-?}"
  log "   NVM_DIR=${NVM_DIR:-?}"

  if [[ -f "$PID_FILE" ]]; then
    local old
    old="$(cat "$PID_FILE" 2>/dev/null || true)"
    if [[ -n "${old:-}" ]] && kill -0 "$old" 2>/dev/null; then
      kill "$old" 2>/dev/null || true
      sleep 1
      kill -9 "$old" 2>/dev/null || true
    fi
    rm -f "$PID_FILE"
  fi

  # Preferir binários absolutos gravados no install
  if [[ -n "${ARENA_NODE:-}" && -x "${ARENA_NODE}" && -n "${ARENA_NPM:-}" && -x "${ARENA_NPM}" ]]; then
    export PATH="$(dirname "$ARENA_NODE"):$PATH"
    log "→ usando Node fixo do install: $ARENA_NODE ($("$ARENA_NODE" -v 2>/dev/null || echo ?))"
  else
    # shellcheck disable=SC1091
    source "${SCRIPT_DIR}/ensure-node24.sh"
    if ! ensure_node24 >>"$SESSION_LOG" 2>&1; then
      log "ERRO: Node 24 não disponível neste login."
      log "       Rode UMA vez no terminal (usuário da TV):"
      log "         source ~/.nvm/nvm.sh && nvm install 24 && nvm alias default 24"
      log "         cd $APP_DIR && ./scripts/debian/install-mint-autostart.sh"
      dump_tail "ensure_node24"
      return 1
    fi
  fi

  # Liberar porta se algo zumbi estiver escutando parcialmente
  if command -v fuser >/dev/null 2>&1; then
    fuser -k "${PORT}/tcp" >/dev/null 2>&1 || true
    sleep 1
  fi

  nohup env PORT="$PORT" APP_DIR="$APP_DIR" \
    ARENA_NODE="${ARENA_NODE:-}" ARENA_NPM="${ARENA_NPM:-}" \
    ARENA_NODE_BIN_DIR="${ARENA_NODE_BIN_DIR:-}" \
    NVM_DIR="${NVM_DIR:-}" \
    PATH="$PATH" \
    "$RUN_SERVER_SCRIPT" >>"$SESSION_LOG" 2>&1 &
  local spid=$!
  echo "$spid" >"$PID_FILE"
  log "→ PID $spid — aguardando http://127.0.0.1:${PORT}/api/health …"

  local i
  for i in $(seq 1 45); do
    if server_up; then
      log "→ Servidor OK após ${i}s"
      return 0
    fi
    if ! kill -0 "$spid" 2>/dev/null; then
      log "ERRO: processo do servidor morreu antes de abrir a porta."
      dump_tail "run-server"
      return 1
    fi
    sleep 1
  done

  log "ERRO: timeout — porta ${PORT} não respondeu em 45s."
  dump_tail "timeout"
  return 1
}

log "═══════════════════════════════════════"
log "  Arena session — $(date '+%Y-%m-%d %H:%M:%S')"
log "  APP_DIR=$APP_DIR PORT=$PORT HOME=${HOME:-?}"
log "═══════════════════════════════════════"

if [[ ! -d "$APP_DIR" ]]; then
  log "ERRO: APP_DIR não existe: $APP_DIR"
  exit 1
fi

if ! ensure_server; then
  log "ERRO: abortando kiosk (servidor fora do ar). exit=1"
  exit 1
fi

log "→ Abrindo kiosk…"
set +e
APP_DIR="$APP_DIR" PORT="$PORT" "$KIOSK_SCRIPT" >>"$SESSION_LOG" 2>&1
kiosk_ec=$?
set -u
if [[ "$kiosk_ec" -ne 0 ]]; then
  log "ERRO: kiosk exit=$kiosk_ec"
  dump_tail "kiosk"
  exit "$kiosk_ec"
fi
log "→ Sessão concluída OK"
exit 0
