@echo off
REM Abre a Arena em tela cheia (kiosk) ao logar no Windows.
REM 1. Edite ARENA_URL abaixo (IP do servidor Debian na rede local).
REM 2. Atalho deste .bat na pasta Inicializar:
REM    Win+R -> shell:startup -> colar atalho
REM Ou chame o PowerShell (recomendado — espera o servidor subir):
REM    powershell -ExecutionPolicy Bypass -File "%~dp0open-arena-kiosk.ps1"

set ARENA_URL=http://192.168.0.220:3000/arena?kiosk=1

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0open-arena-kiosk.ps1" -ArenaUrl "%ARENA_URL%"
exit /b %ERRORLEVEL%
