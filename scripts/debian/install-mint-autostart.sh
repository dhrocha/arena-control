#!/usr/bin/env bash
# Instala:
#   1) autostart no login → servidor + kiosk (via autostart-arena.sh)
#   2) atalho na Área de Trabalho
#
# Uso (como o usuário da TV que faz login):
#   ./scripts/debian/install-mint-autostart.sh
#   APP_DIR=/opt/arena-control ./scripts/debian/install-mint-autostart.sh

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
APP_DIR="${APP_DIR:-$REPO_ROOT}"
AUTOSTART_WRAPPER="${SCRIPT_DIR}/autostart-arena.sh"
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

AUTOSTART_FILE="${AUTOSTART_DIR}/arena-control-session.desktop"
# Remove nome antigo se existir
rm -f "${AUTOSTART_DIR}/arena-control-kiosk.desktop" 2>/dev/null || true
LAUNCHER_FILE="${DESKTOP_DIR}/Arena Kiosk.desktop"

mkdir -p "$AUTOSTART_DIR" "$DESKTOP_DIR"
chmod +x "$AUTOSTART_WRAPPER" "$SESSION_SCRIPT" \
  "${SCRIPT_DIR}/open-arena-kiosk.sh" "${SCRIPT_DIR}/run-server.sh" \
  "${SCRIPT_DIR}/ensure-node24.sh" 2>/dev/null || true

# Exec com bash absoluto — mais confiável que "env VAR=... script"
# Sem OnlyShowIn (em alguns Mints isso impedia o autostart).
write_desktop() {
  local dest="$1"
  cat >"$dest" <<EOF
[Desktop Entry]
Type=Application
Version=1.0
Name=Arena Control
Comment=No login: sobe o servidor Arena e abre o kiosk em tela cheia
Exec=/bin/bash ${AUTOSTART_WRAPPER}
Path=${APP_DIR}
Icon=video-display
Terminal=false
StartupNotify=false
Hidden=false
NoDisplay=false
X-GNOME-Autostart-enabled=true
X-GNOME-Autostart-Delay=8
Categories=AudioVideo;Network;
EOF
  # Grava PORT/APP_DIR num drop-in ao lado do wrapper (lido se existir)
  chmod +x "$dest" 2>/dev/null || true
}

# Arquivo de ambiente fixo para o wrapper (caminhos absolutos do install)
ENV_FILE="${SCRIPT_DIR}/.arena-autostart.env"
cat >"$ENV_FILE" <<EOF
APP_DIR=${APP_DIR}
PORT=${PORT}
EOF

write_desktop "$AUTOSTART_FILE"
write_desktop "$LAUNCHER_FILE"

if command -v gio >/dev/null 2>&1; then
  sudo -u "$TARGET_USER" gio set "$LAUNCHER_FILE" metadata::trusted true 2>/dev/null || \
    gio set "$LAUNCHER_FILE" metadata::trusted true 2>/dev/null || true
fi

if [[ "$(id -un)" == "root" ]]; then
  chown -R "$TARGET_USER:$TARGET_USER" "$AUTOSTART_DIR" "$LAUNCHER_FILE" 2>/dev/null || true
  chown "$TARGET_USER:$TARGET_USER" "$ENV_FILE" 2>/dev/null || true
fi

echo "OK — instalado para $TARGET_USER"
echo "    Autostart: $AUTOSTART_FILE"
echo "    Mesa:      $LAUNCHER_FILE"
echo "    Wrapper:   $AUTOSTART_WRAPPER"
echo "    Env:       $ENV_FILE"
echo
echo "Teste agora (sem reiniciar):"
echo "    /bin/bash $AUTOSTART_WRAPPER"
echo "    tail -f ~/arena-autostart.log"
echo
echo "Confira em: Menu → Preferências → Aplicativos de início → 'Arena Control' marcado."
echo "Depois: logout/login (ou reiniciar) com login automático se possível."
