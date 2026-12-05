#!/usr/bin/env bash
# Instala:
#   1) autostart no login → sobe servidor (se preciso) + kiosk
#   2) atalho na Área de Trabalho (mesmo fluxo)
#
# Uso (como o usuário da TV):
#   ./scripts/debian/install-mint-autostart.sh
#   APP_DIR=/opt/arena-control ./scripts/debian/install-mint-autostart.sh

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
APP_DIR="${APP_DIR:-$REPO_ROOT}"
SESSION_SCRIPT="${SCRIPT_DIR}/start-arena-session.sh"
PORT="${PORT:-3000}"

TARGET_USER="${GUI_USER:-${SUDO_USER:-$(id -un)}}"
if [[ "$TARGET_USER" == "root" ]]; then
  echo "ERRO: rode como o usuário da sessão gráfica (não root)." >&2
  exit 1
fi

TARGET_HOME="$(getent passwd "$TARGET_USER" | cut -d: -f6)"
AUTOSTART_DIR="${TARGET_HOME}/.config/autostart"
DESKTOP_DIR="${TARGET_HOME}/Desktop"
if [[ -d "${TARGET_HOME}/Área de Trabalho" ]]; then
  DESKTOP_DIR="${TARGET_HOME}/Área de Trabalho"
elif [[ -d "${TARGET_HOME}/Area de Trabalho" ]]; then
  DESKTOP_DIR="${TARGET_HOME}/Area de Trabalho"
fi

AUTOSTART_FILE="${AUTOSTART_DIR}/arena-control-kiosk.desktop"
LAUNCHER_FILE="${DESKTOP_DIR}/Arena Kiosk.desktop"

mkdir -p "$AUTOSTART_DIR" "$DESKTOP_DIR"
chmod +x "$SESSION_SCRIPT" "${SCRIPT_DIR}/open-arena-kiosk.sh" \
  "${SCRIPT_DIR}/run-server.sh" "${SCRIPT_DIR}/ensure-node24.sh" 2>/dev/null || true

# Terminal=false: se o terminal fechar, o Chromium não pode morrer (setsid no kiosk).
write_desktop() {
  local dest="$1"
  cat >"$dest" <<EOF
[Desktop Entry]
Type=Application
Version=1.0
Name=Arena Kiosk
Comment=Sobe o servidor Arena (se preciso) e abre a TV em tela cheia
Exec=env PORT=${PORT} APP_DIR=${APP_DIR} ${SESSION_SCRIPT}
Path=${APP_DIR}
Icon=video-display
Terminal=false
StartupNotify=false
Categories=AudioVideo;Network;
X-GNOME-Autostart-enabled=true
X-GNOME-Autostart-Delay=3
OnlyShowIn=X-Cinnamon;MATE;XFCE;GNOME;Unity;
EOF
  chmod +x "$dest" 2>/dev/null || true
}

write_desktop "$AUTOSTART_FILE"
write_desktop "$LAUNCHER_FILE"

if command -v gio >/dev/null 2>&1; then
  sudo -u "$TARGET_USER" gio set "$LAUNCHER_FILE" metadata::trusted true 2>/dev/null || \
    gio set "$LAUNCHER_FILE" metadata::trusted true 2>/dev/null || true
fi

if [[ "$(id -un)" == "root" ]]; then
  chown -R "$TARGET_USER:$TARGET_USER" "$AUTOSTART_DIR" "$LAUNCHER_FILE" 2>/dev/null || true
fi

echo "OK — instalado para $TARGET_USER:"
echo "    Autostart (login): $AUTOSTART_FILE"
echo "    Área de Trabalho:  $LAUNCHER_FILE"
echo "    Script:            $SESSION_SCRIPT"
echo
echo "No login: sobe o servidor (se a porta estiver morta) e abre o Chromium em kiosk."
echo "Não marque \"Executar no terminal\" no lançador."
echo "Se o Cinnamon pedir permissão no ícone da mesa, clique em \"Confiar e lançar\"."
