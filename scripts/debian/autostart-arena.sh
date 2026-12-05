#!/usr/bin/env bash
# Entrada do autostart no login (Cinnamon/Mint).
# Espera o display gráfico, registra log em ~/arena-autostart.log e chama a sessão.
#
# Não use "Executar no terminal". O .desktop deve apontar para ESTE arquivo.

set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# Preferências gravadas pelo install-mint-autostart.sh
if [[ -f "${SCRIPT_DIR}/.arena-autostart.env" ]]; then
  # shellcheck disable=SC1091
  set -a
  source "${SCRIPT_DIR}/.arena-autostart.env"
  set +a
fi

APP_DIR="${APP_DIR:-$(cd "${SCRIPT_DIR}/../.." && pwd)}"
export APP_DIR
PORT="${PORT:-3000}"
export PORT

BOOT_LOG="${HOME:-/tmp}/arena-autostart.log"
SESSION_SCRIPT="${SCRIPT_DIR}/start-arena-session.sh"

{
  echo "═══════════════════════════════════════"
  echo "autostart $(date '+%Y-%m-%d %H:%M:%S')"
  echo "USER=$(id -un) HOME=$HOME"
  echo "DISPLAY=${DISPLAY:-} XDG_CURRENT_DESKTOP=${XDG_CURRENT_DESKTOP:-}"
  echo "APP_DIR=$APP_DIR PORT=$PORT"
  echo "SCRIPT=$SESSION_SCRIPT"
  echo "═══════════════════════════════════════"
} >>"$BOOT_LOG" 2>&1

# Ambiente gráfico mínimo (autostart às vezes vem sem DISPLAY preenchido cedo)
export DISPLAY="${DISPLAY:-:0}"
if [[ -z "${XAUTHORITY:-}" && -f "${HOME}/.Xauthority" ]]; then
  export XAUTHORITY="${HOME}/.Xauthority"
fi

# Espera o X11 / Wayland ficar disponível (até ~45s)
for i in $(seq 1 45); do
  if [[ -n "${WAYLAND_DISPLAY:-}" ]] || [[ -S /tmp/.X11-unix/X${DISPLAY#:} ]] || [[ -S /tmp/.X11-unix/X0 ]]; then
    echo "→ display pronto após ${i}s (DISPLAY=$DISPLAY)" >>"$BOOT_LOG"
    break
  fi
  sleep 1
done

# Cinnamon ainda está montando o desktop — pequena folga
sleep 5

if [[ ! -x "$SESSION_SCRIPT" ]]; then
  chmod +x "$SESSION_SCRIPT" 2>/dev/null || true
fi

if [[ ! -f "$SESSION_SCRIPT" ]]; then
  echo "ERRO: não achei $SESSION_SCRIPT" >>"$BOOT_LOG"
  exit 1
fi

echo "→ iniciando start-arena-session.sh…" >>"$BOOT_LOG"
# setsid: sobrevive se o gerenciador de autostart encerrar o job
if command -v setsid >/dev/null 2>&1; then
  setsid env PORT="$PORT" APP_DIR="$APP_DIR" DISPLAY="$DISPLAY" \
    XAUTHORITY="${XAUTHORITY:-}" \
    "$SESSION_SCRIPT" >>"$BOOT_LOG" 2>&1 &
else
  nohup env PORT="$PORT" APP_DIR="$APP_DIR" DISPLAY="$DISPLAY" \
    XAUTHORITY="${XAUTHORITY:-}" \
    "$SESSION_SCRIPT" >>"$BOOT_LOG" 2>&1 &
fi

echo "→ sessão disparada PID $!" >>"$BOOT_LOG"
exit 0
