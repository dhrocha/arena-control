#!/usr/bin/env bash
# Instala:
#   1) autostart no login (Cinnamon/MATE/XFCE)
#   2) atalho na Área de Trabalho (lançador sem Terminal= — senão o Chromium morre ao fechar)
#
# Uso (como o usuário da TV):
#   ./scripts/debian/install-mint-autostart.sh
#   APP_DIR=/opt/arena-control ./scripts/debian/install-mint-autostart.sh

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
APP_DIR="${APP_DIR:-$REPO_ROOT}"
KIOSK_SCRIPT="${SCRIPT_DIR}/open-arena-kiosk.sh"
PORT="${PORT:-3000}"

TARGET_USER="${GUI_USER:-${SUDO_USER:-$(id -un)}}"
if [[ "$TARGET_USER" == "root" ]]; then
  echo "ERRO: rode como o usuário da sessão gráfica (não root)." >&2
  exit 1
fi

TARGET_HOME="$(getent passwd "$TARGET_USER" | cut -d: -f6)"
AUTOSTART_DIR="${TARGET_HOME}/.config/autostart"
DESKTOP_DIR="${TARGET_HOME}/Desktop"
# Mint/Cinnamon em pt-BR
if [[ -d "${TARGET_HOME}/Área de Trabalho" ]]; then
  DESKTOP_DIR="${TARGET_HOME}/Área de Trabalho"
elif [[ -d "${TARGET_HOME}/Area de Trabalho" ]]; then
  DESKTOP_DIR="${TARGET_HOME}/Area de Trabalho"
fi

AUTOSTART_FILE="${AUTOSTART_DIR}/arena-control-kiosk.desktop"
LAUNCHER_FILE="${DESKTOP_DIR}/Arena Kiosk.desktop"

mkdir -p "$AUTOSTART_DIR" "$DESKTOP_DIR"
chmod +x "$KIOSK_SCRIPT" 2>/dev/null || true

# Terminal=false é obrigatório: com Terminal=true o Mint fecha o terminal
# no fim do script e manda SIGHUP no Chromium.
write_desktop() {
  local dest="$1"
  cat >"$dest" <<EOF
[Desktop Entry]
Type=Application
Version=1.0
Name=Arena Kiosk
Comment=Abre a TV da arena em tela cheia
Exec=env PORT=${PORT} APP_DIR=${APP_DIR} ${KIOSK_SCRIPT}
Path=${APP_DIR}
Icon=video-display
Terminal=false
StartupNotify=false
Categories=AudioVideo;Network;
X-GNOME-Autostart-enabled=true
X-GNOME-Autostart-Delay=5
OnlyShowIn=X-Cinnamon;MATE;XFCE;GNOME;Unity;
EOF
  chmod +x "$dest" 2>/dev/null || true
}

write_desktop "$AUTOSTART_FILE"
write_desktop "$LAUNCHER_FILE"

# Cinnamon: marcar lançador como confiável (senão pede "Permitir lançar")
if command -v gio >/dev/null 2>&1; then
  sudo -u "$TARGET_USER" gio set "$LAUNCHER_FILE" metadata::trusted true 2>/dev/null || \
    gio set "$LAUNCHER_FILE" metadata::trusted true 2>/dev/null || true
fi

if [[ "$(id -un)" == "root" ]]; then
  chown -R "$TARGET_USER:$TARGET_USER" "$AUTOSTART_DIR" "$LAUNCHER_FILE" 2>/dev/null || true
fi

echo "OK — instalado para $TARGET_USER:"
echo "    Autostart: $AUTOSTART_FILE"
echo "    Área de Trabalho: $LAUNCHER_FILE"
echo
echo "No lançador da Área de Trabalho: NÃO marque \"Executar no terminal\"."
echo "Se o Cinnamon pedir permissão, clique em \"Confiar e lançar\"."
