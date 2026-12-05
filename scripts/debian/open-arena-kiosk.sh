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
#   PORT              porta HTTP (padrão: .env ou 3000)
#   ARENA_URL         URL completa (padrão: http://127.0.0.1:$PORT/arena?kiosk=1)
#   MAX_WAIT_SECONDS  espera pelo servidor (padrão: 90)
#   SKIP_BROWSER=1    não abre o navegador
#   GUI_USER          força o usuário da sessão gráfica
#   DISPLAY           força o display (padrão: auto :0)
#   APP_DIR           raiz do projeto (para carregar .env)

set -uo pipefail
# Nota: sem `set -e` no wait — falha de curl/probe não pode matar o script.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="${APP_DIR:-$(cd "${SCRIPT_DIR}/../.." && pwd)}"

# PORT vindo do caller tem prioridade sobre .env (evita PORT= vazio no .env).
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
# Garante número válido (PORT= vazio no .env não pode derrubar o kiosk)
if ! [[ "$PORT" =~ ^[0-9]+$ ]]; then
  echo "AVISO: PORT inválido ('${PORT}') — usando 3000"
  PORT=3000
fi
ARENA_URL="${ARENA_URL:-http://127.0.0.1:${PORT}/arena?kiosk=1}"
MAX_WAIT_SECONDS="${MAX_WAIT_SECONDS:-90}"
# Se o servidor nunca responder, NÃO abrir o browser (evita "falha ao conectar").
OPEN_IF_DOWN="${OPEN_IF_DOWN:-0}"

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

# Probe sem depender só do curl (Mint minimal pode não ter, ou health atrasar).
server_is_up() {
  local url="$1"
  local port="$2"

  if command -v curl >/dev/null 2>&1; then
    if curl -fsS --connect-timeout 1 --max-time 2 "$url" >/dev/null 2>&1; then
      return 0
    fi
    # Às vezes o processo já escuta mas /api/health ainda não — tenta a home
    local root="${url%/api/health}"
    if curl -fsS --connect-timeout 1 --max-time 2 "$root/" -o /dev/null 2>&1; then
      return 0
    fi
  fi

  if command -v wget >/dev/null 2>&1; then
    if wget -q -T 2 -O /dev/null "$url" 2>/dev/null; then
      return 0
    fi
  fi

  # Fallback TCP puro (bash)
  if (echo >/dev/tcp/127.0.0.1/"$port") >/dev/null 2>&1; then
    return 0
  fi
  if (echo >/dev/tcp/localhost/"$port") >/dev/null 2>&1; then
    return 0
  fi

  return 1
}

HEALTH_URL="$(health_url)"
echo "→ Aguardando servidor em ${HEALTH_URL} (porta ${PORT}, máx. ${MAX_WAIT_SECONDS}s)…"

waited=0
server_ok=0
until server_is_up "$HEALTH_URL" "$PORT"; do
  if (( waited >= MAX_WAIT_SECONDS )); then
    echo
    echo "AVISO: servidor não respondeu em ${MAX_WAIT_SECONDS}s na porta ${PORT}."
    break
  fi
  if (( waited % 3 == 0 )); then
    printf "   … ainda aguardando (%ss)\n" "$waited"
  fi
  sleep 1
  waited=$((waited + 1))
done

if server_is_up "$HEALTH_URL" "$PORT"; then
  server_ok=1
  echo "→ Servidor OK após ${waited}s (porta ${PORT})"
fi

if [[ "$server_ok" != "1" ]]; then
  echo "ERRO: nada escutando em http://127.0.0.1:${PORT} — kiosk NÃO será aberto."
  echo "       Suba o servidor antes (./scripts/debian/arena-update-and-start.sh)"
  echo "       ou force com OPEN_IF_DOWN=1 (vai mostrar falha de conexão no browser)."
  if [[ "${OPEN_IF_DOWN}" != "1" ]]; then
    exit 1
  fi
  echo "→ OPEN_IF_DOWN=1 — abrindo mesmo assim"
fi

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
  if [[ -S "/tmp/.X11-unix/X${disp#:}" ]]; then
    u="$(stat -c '%U' "/tmp/.X11-unix/X${disp#:}" 2>/dev/null || true)"
    if [[ -n "${u:-}" && "$u" != "root" ]]; then
      echo "$u"
      return 0
    fi
  fi
  u="$(who 2>/dev/null | awk -v d="(${disp})" '$0 ~ d {print $1; exit}')"
  if [[ -n "${u:-}" ]]; then
    echo "$u"
    return 0
  fi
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
  echo "AVISO: nenhum navegador encontrado (instale chromium no Mint)."
  echo "       sudo apt install -y chromium"
  echo "       # ou: sudo apt install -y chromium-browser"
  exit 0
fi

IS_FIREFOX=0
if [[ "$BROWSER" == *firefox* ]]; then
  IS_FIREFOX=1
fi

# Fecha só browsers deste perfil kiosk — NUNCA use pkill genérico
# "arena-control-kiosk" (matava o próprio open-arena-kiosk.sh).
if command -v pgrep >/dev/null 2>&1; then
  while read -r pid; do
    [[ -n "$pid" ]] || continue
    kill "$pid" 2>/dev/null || true
  done < <(pgrep -f "user-data-dir=${USER_DATA_DIR}" 2>/dev/null || true)
fi
sleep 0.4

run_as_gui() {
  # setsid + nohup: o Chromium sobrevive quando o lançador/.desktop fecha o terminal
  local log_file="${USER_DATA_DIR}/chromium-kiosk.log"
  mkdir -p "$USER_DATA_DIR"

  if [[ "$(id -un)" == "$GUI_USER_VAL" ]]; then
    if command -v setsid >/dev/null 2>&1; then
      setsid "$@" >>"$log_file" 2>&1 </dev/null &
    else
      nohup "$@" >>"$log_file" 2>&1 </dev/null &
    fi
    disown 2>/dev/null || true
  else
    sudo -u "$GUI_USER_VAL" -H \
      DISPLAY="${DISPLAY:-:0}" \
      XAUTHORITY="$XAUTHORITY" \
      DBUS_SESSION_BUS_ADDRESS="unix:path=/run/user/$(id -u "$GUI_USER_VAL")/bus" \
      bash -lc "mkdir -p $(printf %q "$USER_DATA_DIR") && (command -v setsid >/dev/null && setsid $(printf '%q ' "$@") || nohup $(printf '%q ' "$@")) >>$(printf %q "$log_file") 2>&1 </dev/null &"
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
