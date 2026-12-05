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

No Mint da quadra, no **login** deve subir o servidor (se estiver parado) **e** abrir o kiosk — sem clicar.

O fluxo do autostart é `start-arena-session.sh`:

1. Se `http://127.0.0.1:PORT/api/health` não responde → inicia `run-server.sh` (Node 24)
2. Espera a porta
3. Abre Chromium/Firefox em kiosk (`/arena?kiosk=1`)

```bash
# start completo (git/build + servidor + kiosk agora)
./scripts/debian/arena-update-and-start.sh

# sessão TV: sobe servidor se preciso + kiosk
./scripts/debian/start-arena-session.sh

# (re)instala autostart no login + atalho na Área de Trabalho — rode DEPOIS do pull
./scripts/debian/install-mint-autostart.sh

# start sem abrir navegador
SKIP_BROWSER=1 ./scripts/debian/arena-update-and-start.sh
```

Se reiniciar/logar e **nada acontecer**, no Mint (como o usuário da TV):

```bash
cd /opt/arena-control   # sua pasta
git pull
./scripts/debian/install-mint-autostart.sh    # reinstala .desktop + systemd --user
./scripts/debian/diagnose-autostart.sh
systemctl --user restart arena-session.service
tail -50 ~/arena-autostart.log
```

O install agora registra **duas** formas de subida no login:
1. `~/.config/autostart/arena-control-session.desktop`
2. `systemctl --user` → `arena-session.service` (mais confiável no Cinnamon)

Confira: **Menu → Preferências → Aplicativos de início** → “Arena Control” **ligado**.

Recomendado na TV: login automático no Cinnamon, `sudo apt install -y chromium`, sem bloqueio de tela.

---

## PC da TV / Windows (`scripts/windows`)

Abre o navegador em **kiosk** na rota `/arena?kiosk=1` ao entrar no Windows.

1. Copie a pasta `scripts/windows` para o PC da TV (ex.: `C:\ArenaControl\`).
2. Edite a URL do servidor Debian em `open-arena-kiosk.bat` ou passe `-ArenaUrl` no `.ps1`.
3. `Win+R` → `shell:startup` → crie um atalho para o `.bat` (ou para o `.ps1` com  
   `powershell -ExecutionPolicy Bypass -WindowStyle Hidden -File "...\open-arena-kiosk.ps1"`).

O script espera o `/api/health` do servidor (até ~3 min) e depois abre Edge/Chrome em tela cheia.

**Dica:** deixe o Windows logar automaticamente na conta da TV e desative bloqueio de tela para a sessão da quadra.
