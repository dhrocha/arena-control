#!/usr/bin/env bash
# Diagnóstico rápido do autostart Arena no Mint.
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="${APP_DIR:-$(cd "${SCRIPT_DIR}/../.." && pwd)}"
HOME_DIR="${HOME:-}"

echo "══ Arena autostart diagnose ══"
echo "USER=$(id -un) HOME=$HOME_DIR"
echo "APP_DIR=$APP_DIR"
echo "DISPLAY=${DISPLAY:-?} DESKTOP=${XDG_CURRENT_DESKTOP:-?}"
echo

echo "── arquivos ──"
for f in \
  "$HOME_DIR/.config/autostart/arena-control-session.desktop" \
  "$HOME_DIR/.config/systemd/user/arena-session.service" \
  "$SCRIPT_DIR/autostart-arena.sh" \
  "$SCRIPT_DIR/start-arena-session.sh" \
  "$SCRIPT_DIR/.arena-autostart.env"; do
  if [[ -e "$f" ]]; then
    echo "OK  $f"
  else
    echo "FALTA  $f"
  fi
done

echo
echo "── .desktop Exec ──"
if [[ -f "$HOME_DIR/.config/autostart/arena-control-session.desktop" ]]; then
  grep -E '^(Name|Exec|Hidden|X-GNOME-Autostart)' \
    "$HOME_DIR/.config/autostart/arena-control-session.desktop" || true
fi

echo
echo "── systemd --user ──"
systemctl --user is-enabled arena-session.service 2>&1 || true
systemctl --user status arena-session.service --no-pager -l 2>&1 | head -20 || true

echo
echo "── porta / health ──"
PORT=3000
[[ -f "$SCRIPT_DIR/.arena-autostart.env" ]] && source "$SCRIPT_DIR/.arena-autostart.env" || true
echo "PORT=$PORT"
curl -fsS --max-time 2 "http://127.0.0.1:${PORT}/api/health" && echo || echo "health FALHOU"

echo
echo "── log (últimas 40 linhas) ──"
if [[ -f "$HOME_DIR/arena-autostart.log" ]]; then
  tail -40 "$HOME_DIR/arena-autostart.log"
else
  echo "(sem ~/arena-autostart.log — autostart nunca rodou)"
fi
