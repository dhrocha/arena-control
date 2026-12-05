#!/usr/bin/env bash
# Entrada do login (Cinnamon .desktop OU systemd --user).
# Sempre grava ~/arena-autostart.log para diagnosticar.

set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [[ -f "${SCRIPT_DIR}/.arena-autostart.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "${SCRIPT_DIR}/.arena-autostart.env"
  set +a
fi

APP_DIR="${APP_DIR:-$(cd "${SCRIPT_DIR}/../.." && pwd)}"
export APP_DIR
PORT="${PORT:-3000}"
export PORT

BOOT_LOG="${HOME:-/tmp}/arena-autostart.log"
SESSION_SCRIPT="${SCRIPT_DIR}/start-arena-session.sh"

mkdir -p "$(dirname "$BOOT_LOG")" 2>/dev/null || true

{
  echo ""
  echo "═══════════════════════════════════════"
  echo "autostart $(date '+%Y-%m-%d %H:%M:%S')"
  echo "USER=$(id -un) UID=$(id -u) HOME=$HOME"
  echo "DISPLAY=${DISPLAY:-} WAYLAND=${WAYLAND_DISPLAY:-}"
  echo "DESKTOP=${XDG_CURRENT_DESKTOP:-} SESSION=${DESKTOP_SESSION:-}"
  echo "APP_DIR=$APP_DIR PORT=$PORT"
  echo "UNDER_SYSTEMD=${ARENA_UNDER_SYSTEMD:-0}"
  echo "SESSION_SCRIPT=$SESSION_SCRIPT"
  echo "═══════════════════════════════════════"
} >>"$BOOT_LOG" 2>&1

export DISPLAY="${DISPLAY:-:0}"
if [[ -z "${XAUTHORITY:-}" && -f "${HOME}/.Xauthority" ]]; then
  export XAUTHORITY="${HOME}/.Xauthority"
fi
# D-Bus da sessão gráfica (Chromium / notify)
if [[ -z "${DBUS_SESSION_BUS_ADDRESS:-}" && -S "/run/user/$(id -u)/bus" ]]; then
  export DBUS_SESSION_BUS_ADDRESS="unix:path=/run/user/$(id -u)/bus"
fi

# Espera X11
for i in $(seq 1 60); do
  if [[ -n "${WAYLAND_DISPLAY:-}" ]] || [[ -S "/tmp/.X11-unix/X${DISPLAY#:}" ]] || [[ -S /tmp/.X11-unix/X0 ]]; then
    echo "→ display OK (${i}s) DISPLAY=$DISPLAY" >>"$BOOT_LOG"
    break
  fi
  sleep 1
done

# Folga para o Cinnamon terminar de subir
sleep 8

if command -v notify-send >/dev/null 2>&1; then
  notify-send -u normal "Arena Control" "Iniciando servidor e kiosk…" 2>>"$BOOT_LOG" || true
fi

if [[ ! -f "$SESSION_SCRIPT" ]]; then
  echo "ERRO: falta $SESSION_SCRIPT" >>"$BOOT_LOG"
  command -v notify-send >/dev/null && notify-send -u critical "Arena Control" "Script da sessão não encontrado" || true
  exit 1
fi
chmod +x "$SESSION_SCRIPT" 2>/dev/null || true

echo "→ rodando start-arena-session.sh…" >>"$BOOT_LOG"

run_session() {
  env PORT="$PORT" APP_DIR="$APP_DIR" DISPLAY="$DISPLAY" \
    XAUTHORITY="${XAUTHORITY:-}" \
    DBUS_SESSION_BUS_ADDRESS="${DBUS_SESSION_BUS_ADDRESS:-}" \
    "$SESSION_SCRIPT"
}

# systemd oneshot: foreground. .desktop: nohup/setsid em background.
if [[ "${ARENA_UNDER_SYSTEMD:-0}" == "1" ]]; then
  run_session >>"$BOOT_LOG" 2>&1
  ec=$?
  echo "→ sessão terminou exit=$ec" >>"$BOOT_LOG"
  if command -v notify-send >/dev/null 2>&1; then
    if [[ "$ec" -eq 0 ]]; then
      notify-send -u low "Arena Control" "Kiosk iniciado" 2>>"$BOOT_LOG" || true
    else
      notify-send -u critical "Arena Control" "Falha ao iniciar — veja ~/arena-autostart.log" 2>>"$BOOT_LOG" || true
    fi
  fi
  exit "$ec"
fi

if command -v setsid >/dev/null 2>&1; then
  setsid env PORT="$PORT" APP_DIR="$APP_DIR" DISPLAY="$DISPLAY" \
    XAUTHORITY="${XAUTHORITY:-}" \
    DBUS_SESSION_BUS_ADDRESS="${DBUS_SESSION_BUS_ADDRESS:-}" \
    "$SESSION_SCRIPT" >>"$BOOT_LOG" 2>&1 </dev/null &
else
  nohup env PORT="$PORT" APP_DIR="$APP_DIR" DISPLAY="$DISPLAY" \
    XAUTHORITY="${XAUTHORITY:-}" \
    DBUS_SESSION_BUS_ADDRESS="${DBUS_SESSION_BUS_ADDRESS:-}" \
    "$SESSION_SCRIPT" >>"$BOOT_LOG" 2>&1 </dev/null &
fi

echo "→ disparado em background PID $!" >>"$BOOT_LOG"
exit 0
