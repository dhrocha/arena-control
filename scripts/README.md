# Scripts de operação (quadra)

## Servidor Debian (`scripts/debian`)

Atualiza o código (`git pull`), reinstala dependências, recompila front/server e sobe o processo.

O **banco SQLite** (`data/*.db`) e os **uploads** não são apagados. As migrações rodam sozinhas ao iniciar (`ArenaDatabase.migrate()`).

### Primeira vez no servidor

```bash
sudo mkdir -p /opt/arena-control
sudo chown "$USER:$USER" /opt/arena-control
git clone <URL_DO_REPO> /opt/arena-control
cd /opt/arena-control
cp .env.example .env   # ajuste PORT / telefone se quiser
chmod +x scripts/debian/arena-update-and-start.sh
./scripts/debian/arena-update-and-start.sh
```

Opcional — serviço systemd (reinício automático):

```bash
sudo cp scripts/debian/arena-control.service.example /etc/systemd/system/arena-control.service
# edite User, WorkingDirectory e PATH do Node
sudo systemctl daemon-reload
sudo systemctl enable --now arena-control
```

Com o unit instalado, o script só faz `git pull` + `build` + `systemctl restart`.

### Atualizar depois de um push

```bash
cd /opt/arena-control
./scripts/debian/arena-update-and-start.sh
```

Variáveis úteis: `APP_DIR`, `BRANCH`, `PORT`, `SKIP_GIT=1`, `SKIP_BUILD=1`.

---

## PC da TV / Windows (`scripts/windows`)

Abre o navegador em **kiosk** na rota `/arena` ao entrar no Windows.

1. Copie a pasta `scripts/windows` para o PC da TV (ex.: `C:\ArenaControl\`).
2. Edite a URL do servidor Debian em `open-arena-kiosk.bat` ou passe `-ArenaUrl` no `.ps1`.
3. `Win+R` → `shell:startup` → crie um atalho para o `.bat` (ou para o `.ps1` com  
   `powershell -ExecutionPolicy Bypass -WindowStyle Hidden -File "...\open-arena-kiosk.ps1"`).

O script espera o `/api/health` do servidor (até ~3 min) e depois abre Edge/Chrome em tela cheia.

**Dica:** deixe o Windows logar automaticamente na conta da TV e desative bloqueio de tela para a sessão da quadra.
