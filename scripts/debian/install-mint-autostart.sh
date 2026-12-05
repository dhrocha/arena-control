#!/usr/bin/env bash
# Instala no login do usuário da TV:
#   1) ~/.config/autostart/*.desktop
#   2) systemd --user arena-session.service  (mais confiável no Cinnamon)
#   3) atalho na Área de Trabalho
#
# Rode como o usuário que FAZ LOGIN (não root):
#   cd /opt/arena-control && ./scripts/debian/install-mint-autostart.sh

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
APP_DIR="${APP_DIR:-$REPO_ROOT}"
AUTOSTART_WRAPPER="${SCRIPT_DIR}/autostart-arena.sh"
PORT="${PORT:-3000}"

TARGET_USER="${GUI_USER:-${SUDO_USER:-$(id -un)}}"
if [[ "$TARGET_USER" == "root" ]]; then
  echo "ERRO: rode como o usuário da sessão gráfica (não como root)." >&2
  exit 1
fi

TARGET_HOME="$(getent passwd "$TARGET_USER" | cut -d: -f6)"
AUTOSTART_DIR="${TARGET_HOME}/.config/autostart"
SYSTEMD_USER_DIR="${TARGET_HOME}/.config/systemd/user"
DESKTOP_DIR="${TARGET_HOME}/Desktop"
if [[ -d "${TARGET_HOME}/Área de Trabalho" ]]; then
  DESKTOP_DIR="${TARGET_HOME}/Área de Trabalho"
elif [[ -d "${TARGET_HOME}/Area de Trabalho" ]]; then
  DESKTOP_DIR="${TARGET_HOME}/Area de Trabalho"
fi

AUTOSTART_FILE="${AUTOSTART_DIR}/arena-control-session.desktop"
LAUNCHER_FILE="${DESKTOP_DIR}/Arena Kiosk.desktop"
USER_SERVICE="${SYSTEMD_USER_DIR}/arena-session.service"

mkdir -p "$AUTOSTART_DIR" "$DESKTOP_DIR" "$SYSTEMD_USER_DIR"
chmod +x "$AUTOSTART_WRAPPER" "${SCRIPT_DIR}/start-arena-session.sh" \
  "${SCRIPT_DIR}/open-arena-kiosk.sh" "${SCRIPT_DIR}/run-server.sh" \
  "${SCRIPT_DIR}/ensure-node24.sh" 2>/dev/null || true

rm -f "${AUTOSTART_DIR}/arena-control-kiosk.desktop" 2>/dev/null || true

ENV_FILE="${SCRIPT_DIR}/.arena-autostart.env"

# Resolve Node 24 AGORA (no terminal do usuário) e grava caminhos absolutos
# para o systemd/autostart não depender de achar o nvm de novo.
RESOLVED_NVM=""
RESOLVED_NODE=""
RESOLVED_NPM=""
RESOLVED_BIN=""
# shellcheck disable=SC1091
source "${SCRIPT_DIR}/ensure-node24.sh"
export APP_DIR
if ensure_node24; then
  RESOLVED_NVM="${NVM_DIR:-}"
  RESOLVED_NODE="${ARENA_NODE:-$(command -v node)}"
  RESOLVED_NPM="${ARENA_NPM:-$(command -v npm)}"
  RESOLVED_BIN="${ARENA_NODE_BIN_DIR:-$(dirname "$RESOLVED_NODE")}"
  echo "→ Node fixado para autostart: $RESOLVED_NODE"
else
  echo "AVISO: Node 24 não resolvido agora. O login pode falhar até você rodar:"
  echo "         source ~/.nvm/nvm.sh && nvm install 24 && nvm alias default 24"
  echo "         e este install de novo."
fi

cat >"$ENV_FILE" <<EOF
APP_DIR=${APP_DIR}
PORT=${PORT}
NVM_DIR=${RESOLVED_NVM}
ARENA_NODE=${RESOLVED_NODE}
ARENA_NPM=${RESOLVED_NPM}
ARENA_NODE_BIN_DIR=${RESOLVED_BIN}
EOF

# .desktop — Exec simples com bash absoluto
write_desktop() {
  local dest="$1"
  cat >"$dest" <<EOF
[Desktop Entry]
Type=Application
Version=1.0
Name=Arena Control
Comment=Sobe servidor + kiosk no login
Exec=/bin/bash ${AUTOSTART_WRAPPER}
Path=${APP_DIR}
Icon=video-display
Terminal=false
StartupNotify=false
Hidden=false
NoDisplay=false
X-GNOME-Autostart-enabled=true
Categories=Utility;
EOF
  chmod +x "$dest" 2>/dev/null || true
}

write_desktop "$AUTOSTART_FILE"
write_desktop "$LAUNCHER_FILE"

# systemd --user (dispara após graphical-session)
cat >"$USER_SERVICE" <<EOF
[Unit]
Description=Arena Control — servidor + kiosk no login
After=graphical-session.target
Wants=graphical-session.target

[Service]
Type=oneshot
RemainAfterExit=yes
Environment=DISPLAY=:0
Environment=HOME=${TARGET_HOME}
Environment=APP_DIR=${APP_DIR}
Environment=PORT=${PORT}
Environment=ARENA_UNDER_SYSTEMD=1
ExecStart=/bin/bash ${AUTOSTART_WRAPPER}
TimeoutStartSec=180

[Install]
WantedBy=graphical-session.target
EOF

if command -v gio >/dev/null 2>&1; then
  sudo -u "$TARGET_USER" gio set "$LAUNCHER_FILE" metadata::trusted true 2>/dev/null || \
    gio set "$LAUNCHER_FILE" metadata::trusted true 2>/dev/null || true
fi

# Habilita systemd --user (como o usuário alvo)
enable_user_service() {
  if [[ "$(id -un)" == "$TARGET_USER" ]]; then
    systemctl --user daemon-reload
    systemctl --user enable arena-session.service
    echo "→ systemctl --user enable arena-session.service OK"
    # Teste imediato opcional
    if [[ "${START_NOW:-1}" == "1" ]]; then
      systemctl --user restart arena-session.service || true
      echo "→ disparado agora (systemctl --user restart arena-session)"
    fi
  else
    sudo -u "$TARGET_USER" XDG_RUNTIME_DIR="/run/user/$(id -u "$TARGET_USER")" \
      systemctl --user daemon-reload || true
    sudo -u "$TARGET_USER" XDG_RUNTIME_DIR="/run/user/$(id -u "$TARGET_USER")" \
      systemctl --user enable arena-session.service || true
    echo "→ tentou enable como $TARGET_USER (se falhar, rode o install logado como esse usuário)"
  fi
}

enable_user_service || true

if [[ "$(id -un)" == "root" ]]; then
  chown -R "$TARGET_USER:$TARGET_USER" "$AUTOSTART_DIR" "$SYSTEMD_USER_DIR" \
    "$LAUNCHER_FILE" "$ENV_FILE" 2>/dev/null || true
fi

echo
echo "OK — instalado para $TARGET_USER"
echo "    Autostart .desktop: $AUTOSTART_FILE"
echo "    systemd --user:     $USER_SERVICE"
echo "    Mesa:               $LAUNCHER_FILE"
echo "    Log:                ${TARGET_HOME}/arena-autostart.log"
echo
echo "Verifique:"
echo "  1) Menu → Preferências → Aplicativos de início → 'Arena Control' LIGADO"
echo "  2) systemctl --user status arena-session.service"
echo "  3) tail -50 ~/arena-autostart.log"
echo
echo "Teste sem logout:"
echo "  systemctl --user restart arena-session.service"
echo "  # ou: /bin/bash $AUTOSTART_WRAPPER"
