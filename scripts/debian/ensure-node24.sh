#!/usr/bin/env bash
# Carrega nvm e força Node.js 24 no início do PATH (antes de /usr/bin do Mint).
# Uso:  source scripts/debian/ensure-node24.sh && ensure_node24
#
# Variáveis:
#   NODE_MAJOR   major exigida (padrão: 24)
#   NVM_DIR      pasta do nvm (auto-detecta se vazio)

NODE_MAJOR="${NODE_MAJOR:-24}"

_find_nvm_dir() {
  local d home
  # Homes candidatos (systemd/sudo mudam $HOME)
  local homes=(
    "${HOME:-}"
    "/home/${SUDO_USER:-}"
    "/home/${USER:-}"
    "/root"
  )
  # Usuários com sessão gráfica / home comum na TV
  if [[ -d /home ]]; then
    for home in /home/*; do
      homes+=("$home")
    done
  fi

  if [[ -n "${NVM_DIR:-}" && -s "${NVM_DIR}/nvm.sh" ]]; then
    echo "$NVM_DIR"
    return 0
  fi

  for home in "${homes[@]}"; do
    [[ -n "$home" && -d "$home" ]] || continue
    d="${home}/.nvm"
    if [[ -s "$d/nvm.sh" ]]; then
      echo "$d"
      return 0
    fi
  done

  for d in /usr/local/nvm /opt/nvm; do
    if [[ -s "$d/nvm.sh" ]]; then
      echo "$d"
      return 0
    fi
  done
  return 1
}

# Resolve o diretório .../node/v24.*/bin mais recente
_resolve_node_bin_dir() {
  local nvm_root="$1"
  local versions_dir="${nvm_root}/versions/node"
  local best="" ver

  if [[ ! -d "$versions_dir" ]]; then
    return 1
  fi

  # Prefer exact major, highest patch
  while IFS= read -r ver; do
    best="$ver"
  done < <(find "$versions_dir" -maxdepth 1 -type d -name "v${NODE_MAJOR}.*" 2>/dev/null | sort -V)

  if [[ -n "$best" && -x "${best}/bin/node" && -x "${best}/bin/npm" ]]; then
    echo "${best}/bin"
    return 0
  fi
  return 1
}

_prepend_path() {
  local bin_dir="$1"
  # Remove entradas antigas do nvm/node do PATH e coloca a nossa na frente
  local cleaned="" part
  IFS=':' read -ra parts <<<"${PATH:-}"
  for part in "${parts[@]}"; do
    [[ -z "$part" ]] && continue
    [[ "$part" == "$bin_dir" ]] && continue
    [[ "$part" == *'/.nvm/versions/node/'* ]] && continue
    cleaned="${cleaned:+$cleaned:}$part"
  done
  export PATH="${bin_dir}:${cleaned}"
  hash -r 2>/dev/null || true
}

ensure_node24() {
  local nvm_dir bin_dir ver major node_path npm_path

  echo "→ Procurando Node ${NODE_MAJOR} (nvm)…"

  if nvm_dir="$(_find_nvm_dir)"; then
    export NVM_DIR="$nvm_dir"
    echo "→ NVM_DIR=${NVM_DIR}"
    # nvm.sh referencia variáveis opcionais — desliga nounset só no source
    local _had_nounset=0
    case $- in *u*) _had_nounset=1; set +u ;; esac
    # shellcheck source=/dev/null
    . "$NVM_DIR/nvm.sh"
    if [[ "$_had_nounset" == "1" ]]; then set -u; fi

    # Tenta instalar/usar (pode falhar offline — ainda assim usamos bin já presente)
    if [[ -f "${APP_DIR:-}/.nvmrc" ]]; then
      nvm install >/dev/null 2>&1 || true
      nvm use >/dev/null 2>&1 || true
    else
      nvm install "$NODE_MAJOR" >/dev/null 2>&1 || true
      nvm use "$NODE_MAJOR" >/dev/null 2>&1 || true
    fi
  fi

  # Sempre resolve o bin absoluto v24.* e coloca NA FRENTE do PATH
  # (não confiar só no nvm use — /usr/bin/npm do apt quebra com Node 18)
  bin_dir=""
  if [[ -n "${NVM_DIR:-}" ]]; then
    bin_dir="$(_resolve_node_bin_dir "$NVM_DIR" || true)"
  fi
  if [[ -z "$bin_dir" ]]; then
    local home
    for home in "${HOME:-}" "/home/${SUDO_USER:-}" /home/*; do
      [[ -d "${home}/.nvm/versions/node" ]] || continue
      bin_dir="$(_resolve_node_bin_dir "${home}/.nvm" || true)"
      if [[ -n "$bin_dir" ]]; then
        export NVM_DIR="${home}/.nvm"
        break
      fi
    done
  fi
  if [[ -n "$bin_dir" ]]; then
    _prepend_path "$bin_dir"
  fi

  node_path="$(command -v node 2>/dev/null || true)"
  npm_path="$(command -v npm 2>/dev/null || true)"

  if [[ -z "$node_path" || -z "$npm_path" ]]; then
    echo "ERRO: Node.js/npm não encontrados." >&2
    echo "       Instale o nvm + Node ${NODE_MAJOR} no usuário da TV:" >&2
    echo "         curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.2/install.sh | bash" >&2
    echo "         source ~/.nvm/nvm.sh && nvm install ${NODE_MAJOR} && nvm alias default ${NODE_MAJOR}" >&2
    return 1
  fi

  # Recusa /usr/bin/npm do apt — o shebang fixa Node 18 do sistema
  if [[ "$npm_path" == /usr/bin/npm || "$npm_path" == /bin/npm || "$node_path" == /usr/bin/node || "$node_path" == /bin/node ]]; then
    echo "ERRO: ainda no Node do sistema (${node_path}, ${npm_path})." >&2
    echo "       Precisa do Node ${NODE_MAJOR} do nvm no PATH (não /usr/bin)." >&2
    echo "         source ~/.nvm/nvm.sh && nvm install ${NODE_MAJOR} && nvm alias default ${NODE_MAJOR}" >&2
    echo "         which node; node -v   # deve ser ~/.nvm/versions/node/v${NODE_MAJOR}.x/bin/node" >&2
    return 1
  fi

  ver="$("$node_path" -v 2>/dev/null || echo '?')"
  major="$(echo "$ver" | sed -E 's/^v?([0-9]+).*/\1/')"
  if [[ "$major" != "$NODE_MAJOR" ]]; then
    echo "ERRO: exige Node ${NODE_MAJOR}. Encontrado: ${ver} (${node_path})" >&2
    return 1
  fi

  # Exporta caminhos absolutos para o caller (run-server)
  export ARENA_NODE="$node_path"
  export ARENA_NPM="$npm_path"
  export ARENA_NODE_BIN_DIR="$(dirname "$node_path")"

  echo "→ Node ${ver} / npm $("$npm_path" -v) "
  echo "   node=${node_path}"
  echo "   npm=${npm_path}"
  return 0
}
