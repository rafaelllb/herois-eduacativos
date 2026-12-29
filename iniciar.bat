@echo off
rem [2026-12-17] Criado: launcher desktop do Minha Cidade (build de producao + janela Edge em modo app/tela cheia) - Rafael Brito
cd /d "%~dp0"
if not exist node_modules call npm install
call npm run build
start "Minha Cidade server" /min cmd /c "npm run preview"
timeout /t 2 >nul
set EDGE="%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
if exist %EDGE% (start "" %EDGE% --app=http://localhost:4173 --start-fullscreen) else (start "" http://localhost:4173)
