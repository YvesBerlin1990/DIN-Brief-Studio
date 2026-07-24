@echo off
setlocal

cd /d "%~dp0"

set "CODEX_NODE=C:\Users\yvesk\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe"
set "NODE_CMD="

if exist "%CODEX_NODE%" set "NODE_CMD=%CODEX_NODE%"

if not defined NODE_CMD (
  where node >nul 2>nul
  if not errorlevel 1 set "NODE_CMD=node"
)

if not defined NODE_CMD (
  echo Node.js wurde nicht gefunden.
  echo Bitte installiere Node.js oder starte die App aus Codex heraus.
  pause
  exit /b 1
)

start "" "http://127.0.0.1:4173"
echo DIN-Brief Studio startet...
echo Dieses Fenster bitte offen lassen, solange du die App benutzt.
echo.
"%NODE_CMD%" server.mjs

pause
