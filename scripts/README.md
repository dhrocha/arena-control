# Scripts de operação (quadra)

## Servidor Debian (`scripts/debian`)

Atualiza o código (`git pull`), reinstala dependências, recompila front/server e sobe o processo.

O **banco SQLite** (`data/*.db`) e os **uploads** não são apagados. As migrações rodam sozinhas ao iniciar (`ArenaDatabase.migrate()`).

### Node 24 (obrigatório)

O Linux Mint costuma ter **Node 18** em `/usr/bin`. Este projeto exige **Node 24** (`.nvmrc` + `engines` no `package.json`).

O script de start carrega o **nvm** automaticamente e **recusa** `/usr/bin/node` (v18 do apt). Na primeira vez, como o usuário da TV:

```bash
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.2/install.sh | bash
source ~/.nvm/nvm.sh
nvm install 24
nvm alias default 24
hash -r
which node   # deve ser ~/.nvm/versions/node/v24.../bin/node
node -v      # v24.x
```

Se `run-server.sh` ainda mostrar Node 18: o `npm` do sistema (`/usr/bin/npm`) tem shebang fixo no 18. Confirme `which npm` após o nvm e rode de novo o start.

### Primeira vez no servidor

```bash
sudo mkdir -p /opt/arena-control
sudo chown "$USER:$USER" /opt/arena-control
git clone <URL_DO_REPO> /opt/arena-control
cd /opt/arena-control
cp .env.example .env   # ajuste PORT / telefone se quiser
chmod +x scripts/debian/*.sh
./scripts/debian/arena-update-and-start.sh
```

Opcional — serviço systemd (reinício automático, via `run-server.sh` + nvm):

```bash
sudo cp scripts/debian/arena-control.service.example /etc/systemd/system/arena-control.service
# edite User, WorkingDirectory, HOME e NVM_DIR
sudo systemctl daemon-reload
sudo systemctl enable --now arena-control
```

Com o unit instalado, o script só faz `git pull` + `build` + `systemctl restart`.

### Atualizar depois de um push

```bash
cd /opt/arena-control
./scripts/debian/arena-update-and-start.sh
```

Variáveis úteis: `APP_DIR`, `BRANCH`, `PORT`, `SKIP_GIT=1`, `SKIP_BUILD=1`, `SKIP_BROWSER=1`, `NODE_MAJOR=24`.

### Navegador arena (kiosk) — Linux Mint (máquina do servidor = TV)

No Mint da quadra o próprio servidor deve abrir a arena em tela cheia.

Ao terminar o start, o script:

1. Instala autostart em `~/.config/autostart/arena-control-kiosk.desktop` (abre no login do Cinnamon)
2. Chama `open-arena-kiosk.sh`: espera `/api/health`, detecta a sessão gráfica (`:0` + usuário logado) e abre Chromium/Firefox em **kiosk** em `/arena?kiosk=1`

Funciona mesmo se o start rodar com `sudo` / sem `DISPLAY` — ele localiza o usuário da TV e lança o browser na sessão dele.

```bash
# start completo (servidor + kiosk na tela do Mint)
./scripts/debian/arena-update-and-start.sh

# só o kiosk (servidor já no ar)
./scripts/debian/open-arena-kiosk.sh

# autostart no login + atalho na Área de Trabalho
./scripts/debian/install-mint-autostart.sh

# start sem abrir navegador
SKIP_BROWSER=1 ./scripts/debian/arena-update-and-start.sh
```

**Lançador na Área de Trabalho:** use o gerado pelo `install-mint-autostart.sh`, com **Terminal=false** (sem “Executar no terminal”). Se o terminal fecha no fim do script, o Mint manda SIGHUP e o Chromium morre — o script agora usa `setsid`/`nohup` para evitar isso.

Recomendado na TV: `sudo apt install -y chromium` (ou `chromium-browser`). Login automático no usuário da quadra + sem bloqueio de tela.

---

## PC da TV / Windows (`scripts/windows`)

Abre o navegador em **kiosk** na rota `/arena?kiosk=1` ao entrar no Windows.

1. Copie a pasta `scripts/windows` para o PC da TV (ex.: `C:\ArenaControl\`).
2. Edite a URL do servidor Debian em `open-arena-kiosk.bat` ou passe `-ArenaUrl` no `.ps1`.
3. `Win+R` → `shell:startup` → crie um atalho para o `.bat` (ou para o `.ps1` com  
   `powershell -ExecutionPolicy Bypass -WindowStyle Hidden -File "...\open-arena-kiosk.ps1"`).

O script espera o `/api/health` do servidor (até ~3 min) e depois abre Edge/Chrome em tela cheia.

**Dica:** deixe o Windows logar automaticamente na conta da TV e desative bloqueio de tela para a sessão da quadra.
