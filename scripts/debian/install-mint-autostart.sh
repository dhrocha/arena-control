#!/usr/bin/env bash
# Instala atalho de autostart no Linux Mint (Cinnamon/MATE/XFCE) para abrir
# a arena em kiosk após o login gráfico — útil quando o servidor Node sobe
# via systemd antes da sessão, ou no boot da máquina da TV.
#
# Uso (como o usuário da TV, ou com sudo que preserva SUDO_USER):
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
DESKTOP_FILE="${AUTOSTART_DIR}/arena-control-kiosk.desktop"

mkdir -p "$AUTOSTART_DIR"
chmod +x "$KIOSK_SCRIPT" 2>/dev/null || true

cat >"$DESKTOP_FILE" <<EOF
[Desktop Entry]
Type=Application
Version=1.0
Name=Arena Control Kiosk
Comment=Abre a TV da arena em tela cheia após o login
Exec=env PORT=${PORT} ${KIOSK_SCRIPT}
Terminal=false
X-GNOME-Autostart-enabled=true
X-GNOME-Autostart-Delay=5
OnlyShowIn=X-Cinnamon;MATE;XFCE;GNOME;Unity;
EOF

# Garante dono correto se rodou com sudo
if [[ "$(id -un)" == "root" ]]; then
  chown -R "$TARGET_USER:$TARGET_USER" "$AUTOSTART_DIR"
fi

echo "OK — autostart instalado para $TARGET_USER:"
echo "    $DESKTOP_FILE"
echo "    (abre $KIOSK_SCRIPT ~5s após o login no Mint)"
