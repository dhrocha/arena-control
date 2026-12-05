#!/usr/bin/env bash
# Sessão da TV (Linux Mint): garante o servidor no ar e abre o kiosk.
# Pensado para autostart no login e para o lançador da Área de Trabalho.
#
# Uso:
#   ./scripts/debian/start-arena-session.sh
#   APP_DIR=/opt/arena-control PORT=3000 ./scripts/debian/start-arena-session.sh
#
# Não faz git pull / build — só sobe o processo se a porta estiver morta.

set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="${APP_DIR:-$(cd "${SCRIPT_DIR}/../.." && pwd)}"
export APP_DIR

RUN_SERVER_SCRIPT="${SCRIPT_DIR}/run-server.sh"
KIOSK_SCRIPT="${SCRIPT_DIR}/open-arena-kiosk.sh"
LOG_DIR="${LOG_DIR:-$APP_DIR/data/logs}"
PID_FILE="${PID_FILE:-$APP_DIR/data/arena-control.pid}"
SESSION_LOG="${LOG_DIR}/session-$(date +%Y%m%d).log"

mkdir -p "$LOG_DIR" "$APP_DIR/data/uploads"
chmod +x "$RUN_SERVER_SCRIPT" "$KIOSK_SCRIPT" "${SCRIPT_DIR}/ensure-node24.sh" 2>/dev/null || true

# Resolve PORT (CLI > .env > 3000)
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
  echo "$*" | tee -a "$SESSION_LOG"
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

  log "→ Servidor offline — iniciando (Node 24 / run-server.sh)…"

  # Encerra PID antigo se ainda existir mas porta morta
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

  # shellcheck disable=SC1091
  source "${SCRIPT_DIR}/ensure-node24.sh"
  if ! ensure_node24 >>"$SESSION_LOG" 2>&1; then
    log "ERRO: não foi possível ativar Node 24. Veja $SESSION_LOG"
    return 1
  fi

  nohup "$RUN_SERVER_SCRIPT" >>"$SESSION_LOG" 2>&1 &
  echo $! >"$PID_FILE"
  log "→ PID $(cat "$PID_FILE") — aguardando porta ${PORT}…"

  local i
  for i in $(seq 1 60); do
    if server_up; then
      log "→ Servidor OK após ${i}s"
      return 0
    fi
    sleep 1
  done

  log "ERRO: servidor não respondeu em 60s. Veja $SESSION_LOG"
  return 1
}

log "═══════════════════════════════════════"
log "  Arena session — $(date '+%Y-%m-%d %H:%M:%S')"
log "  APP_DIR=$APP_DIR PORT=$PORT"
log "═══════════════════════════════════════"

if ! ensure_server; then
  log "ERRO: abortando kiosk (servidor fora do ar)."
  exit 1
fi

log "→ Abrindo kiosk…"
APP_DIR="$APP_DIR" PORT="$PORT" "$KIOSK_SCRIPT" >>"$SESSION_LOG" 2>&1
log "→ Sessão concluída"
