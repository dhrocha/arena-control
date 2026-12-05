#!/usr/bin/env bash
# Carrega nvm e garante Node.js 24 no PATH.
# Uso:  source scripts/debian/ensure-node24.sh && ensure_node24
#
# Variáveis:
#   NODE_MAJOR   major exigida (padrão: 24)
#   NVM_DIR      pasta do nvm (auto-detecta se vazio)

NODE_MAJOR="${NODE_MAJOR:-24}"

_find_nvm_dir() {
  local d
  for d in \
    "${NVM_DIR:-}" \
    "${HOME:-}/.nvm" \
    "/home/${SUDO_USER:-root}/.nvm" \
    "/usr/local/nvm" \
    "/opt/nvm"; do
    if [[ -n "$d" && -s "$d/nvm.sh" ]]; then
      echo "$d"
      return 0
    fi
  done
  return 1
}

_find_node24_bin() {
  local d
  # shellcheck disable=SC2086
  for d in \
    "${HOME:-}"/.nvm/versions/node/v"${NODE_MAJOR}".*/bin \
    /home/"${SUDO_USER:-}"/.nvm/versions/node/v"${NODE_MAJOR}".*/bin \
    /usr/local/nvm/versions/node/v"${NODE_MAJOR}".*/bin; do
    if [[ -x "${d}/node" ]]; then
      echo "$d"
      return 0
    fi
  done
  return 1
}

ensure_node24() {
  local nvm_dir bin_dir ver major

  if nvm_dir="$(_find_nvm_dir)"; then
    export NVM_DIR="$nvm_dir"
    # shellcheck disable=SC1091
    source "$NVM_DIR/nvm.sh"
    # Instala/usa a major pedida (respeita .nvmrc se existir)
    if [[ -f "${APP_DIR:-.}/.nvmrc" ]]; then
      nvm install >/dev/null 2>&1 || nvm install
      nvm use
    else
      nvm install "$NODE_MAJOR" >/dev/null 2>&1 || nvm install "$NODE_MAJOR"
      nvm use "$NODE_MAJOR"
    fi
    hash -r 2>/dev/null || true
  elif bin_dir="$(_find_node24_bin)"; then
    export PATH="${bin_dir}:$PATH"
    hash -r 2>/dev/null || true
  fi

  if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
    echo "ERRO: Node.js/npm não encontrados." >&2
    echo "       No Linux Mint, instale o nvm e o Node ${NODE_MAJOR}:" >&2
    echo "         curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.2/install.sh | bash" >&2
    echo "         source ~/.nvm/nvm.sh && nvm install ${NODE_MAJOR} && nvm alias default ${NODE_MAJOR}" >&2
    return 1
  fi

  ver="$(node -v 2>/dev/null || echo '?')"
  major="$(echo "$ver" | sed -E 's/^v?([0-9]+).*/\1/')"
  if [[ "$major" != "$NODE_MAJOR" ]]; then
    echo "ERRO: este projeto exige Node ${NODE_MAJOR}. Encontrado: ${ver} ($(command -v node))" >&2
    echo "       O sistema provavelmente está no Node 18 em /usr/bin." >&2
    echo "       Corrija com nvm:" >&2
    echo "         source ~/.nvm/nvm.sh && nvm install ${NODE_MAJOR} && nvm alias default ${NODE_MAJOR}" >&2
    echo "         hash -r && node -v" >&2
    return 1
  fi

  echo "→ Node $(node -v) / npm $(npm -v) ($(command -v node))"
  return 0
}
