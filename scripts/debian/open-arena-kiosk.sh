#!/usr/bin/env bash
# Abre /arena em modo kiosk na máquina local (Linux Mint / Debian / Ubuntu).
# Funciona mesmo quando o start roda sem DISPLAY (ex.: sudo/systemctl):
# detecta a sessão gráfica (:0), o usuário logado e lança o navegador nele.
#
# Uso:
#   ./scripts/debian/open-arena-kiosk.sh
#   PORT=3000 ./scripts/debian/open-arena-kiosk.sh
#
# Variáveis:
#   PORT              porta HTTP (padrão: 3000)
#   ARENA_URL         URL completa (padrão: http://127.0.0.1:$PORT/arena?kiosk=1)
#   MAX_WAIT_SECONDS  espera pelo /api/health (padrão: 120)
#   SKIP_BROWSER=1    não abre o navegador
#   GUI_USER          força o usuário da sessão gráfica
#   DISPLAY           força o display (padrão: auto :0)

set -euo pipefail

PORT="${PORT:-3000}"
ARENA_URL="${ARENA_URL:-http://127.0.0.1:${PORT}/arena?kiosk=1}"
MAX_WAIT_SECONDS="${MAX_WAIT_SECONDS:-120}"

if [[ "${SKIP_BROWSER:-0}" == "1" ]]; then
  echo "→ SKIP_BROWSER=1 — não abrindo navegador"
  exit 0
fi

health_url() {
  local base="${ARENA_URL%%\?*}"
  base="${base%/arena}"
  base="${base%/}"
  echo "${base}/api/health"
}

HEALTH_URL="$(health_url)"
echo "→ Aguardando servidor (${HEALTH_URL})…"
deadline=$((SECONDS + MAX_WAIT_SECONDS))
until curl -fsS --max-time 2 "$HEALTH_URL" >/dev/null 2>&1; do
  if (( SECONDS >= deadline )); then
    echo "AVISO: /api/health não respondeu a tempo. Abrindo mesmo assim."
    break
  fi
  sleep 1
done

# ── Sessão gráfica (Linux Mint / Cinnamon costuma ser :0) ─────────────
detect_display() {
  if [[ -n "${DISPLAY:-}" ]]; then
    echo "$DISPLAY"
    return 0
  fi
  if [[ -n "${WAYLAND_DISPLAY:-}" ]]; then
    echo ""
    return 0
  fi
  if [[ -S /tmp/.X11-unix/X0 ]]; then
    echo ":0"
    return 0
  fi
  if [[ -S /tmp/.X11-unix/X1 ]]; then
    echo ":1"
    return 0
  fi
  return 1
}

detect_gui_user() {
  if [[ -n "${GUI_USER:-}" ]]; then
    echo "$GUI_USER"
    return 0
  fi
  local u disp
  disp="${1:-:0}"
  # Dono do socket X11
  if [[ -S "/tmp/.X11-unix/X${disp#:}" ]]; then
    u="$(stat -c '%U' "/tmp/.X11-unix/X${disp#:}" 2>/dev/null || true)"
    if [[ -n "${u:-}" && "$u" != "root" ]]; then
      echo "$u"
      return 0
    fi
  fi
  # who / w
  u="$(who 2>/dev/null | awk -v d="(${disp})" '$0 ~ d {print $1; exit}')"
  if [[ -n "${u:-}" ]]; then
    echo "$u"
    return 0
  fi
  # loginctl seat0
  if command -v loginctl >/dev/null 2>&1; then
    local sid
    sid="$(loginctl list-sessions --no-legend 2>/dev/null | awk '/seat0/ {print $1; exit}')"
    if [[ -n "${sid:-}" ]]; then
      u="$(loginctl show-session "$sid" -p Name --value 2>/dev/null || true)"
      if [[ -n "${u:-}" && "$u" != "root" ]]; then
        echo "$u"
        return 0
      fi
    fi
  fi
  # fallback: usuário que chamou sudo
  if [[ -n "${SUDO_USER:-}" && "${SUDO_USER}" != "root" ]]; then
    echo "$SUDO_USER"
    return 0
  fi
  if [[ "$(id -u)" -ne 0 ]]; then
    id -un
    return 0
  fi
  return 1
}

if ! DISPLAY_VAL="$(detect_display)"; then
  echo "AVISO: nenhum display gráfico (:0) encontrado — kiosk ignorado."
  echo "       Faça login na sessão do Linux Mint nesta máquina da TV."
  exit 0
fi

if [[ -n "$DISPLAY_VAL" ]]; then
  export DISPLAY="$DISPLAY_VAL"
fi

if ! GUI_USER_VAL="$(detect_gui_user "${DISPLAY:-:0}")"; then
  echo "AVISO: não foi possível detectar o usuário da sessão gráfica."
  exit 0
fi

GUI_HOME="$(getent passwd "$GUI_USER_VAL" | cut -d: -f6)"
if [[ -z "$GUI_HOME" || ! -d "$GUI_HOME" ]]; then
  echo "AVISO: home de $GUI_USER_VAL não encontrado."
  exit 0
fi

export XAUTHORITY="${XAUTHORITY:-$GUI_HOME/.Xauthority}"
USER_DATA_DIR="${USER_DATA_DIR:-$GUI_HOME/.arena-control-kiosk}"

echo "→ Sessão gráfica: user=$GUI_USER_VAL DISPLAY=${DISPLAY:-wayland} XAUTHORITY=$XAUTHORITY"

find_browser_for_user() {
  local c path
  for c in \
    /usr/bin/chromium-browser \
    /usr/bin/chromium \
    /usr/bin/google-chrome-stable \
    /usr/bin/google-chrome \
    /usr/bin/microsoft-edge \
    /usr/bin/microsoft-edge-stable \
    /snap/bin/chromium \
    /usr/bin/firefox \
    /snap/bin/firefox; do
    if [[ -x "$c" ]]; then
      echo "$c"
      return 0
    fi
  done
  for c in chromium-browser chromium google-chrome-stable google-chrome firefox; do
    path="$(sudo -u "$GUI_USER_VAL" -H bash -lc "command -v $c" 2>/dev/null || true)"
    if [[ -n "$path" ]]; then
      echo "$path"
      return 0
    fi
  done
  return 1
}

if ! BROWSER="$(find_browser_for_user)"; then
  echo "AVISO: nenhum navegador encontrado (instale chromium-browser no Mint)."
  echo "       sudo apt install -y chromium-browser"
  exit 0
fi

IS_FIREFOX=0
if [[ "$BROWSER" == *firefox* ]]; then
  IS_FIREFOX=1
fi

# Fecha instâncias anteriores deste perfil kiosk
pkill -f "user-data-dir=${USER_DATA_DIR}" 2>/dev/null || true
pkill -f "arena-control-kiosk" 2>/dev/null || true
sleep 0.4

run_as_gui() {
  if [[ "$(id -un)" == "$GUI_USER_VAL" ]]; then
    mkdir -p "$USER_DATA_DIR"
    "$@" &
    disown || true
  else
    sudo -u "$GUI_USER_VAL" -H \
      DISPLAY="${DISPLAY:-:0}" \
      XAUTHORITY="$XAUTHORITY" \
      DBUS_SESSION_BUS_ADDRESS="unix:path=/run/user/$(id -u "$GUI_USER_VAL")/bus" \
      bash -lc "mkdir -p $(printf %q "$USER_DATA_DIR") && nohup $(printf '%q ' "$@") >/dev/null 2>&1 &"
  fi
}

if [[ "$IS_FIREFOX" == "1" ]]; then
  ARGS=(
    "$BROWSER"
    --kiosk
    --new-instance
    "${ARENA_URL}"
  )
else
  ARGS=(
    "$BROWSER"
    --kiosk
    --start-fullscreen
    --no-first-run
    --no-default-browser-check
    --disable-session-crashed-bubble
    --disable-infobars
    --autoplay-policy=no-user-gesture-required
    --check-for-update-interval=31536000
    --user-data-dir="${USER_DATA_DIR}"
    "${ARENA_URL}"
  )
fi

echo "→ Abrindo arena em kiosk: $ARENA_URL ($BROWSER)"
run_as_gui "${ARGS[@]}"
echo "OK — navegador kiosk iniciado na sessão de $GUI_USER_VAL"
