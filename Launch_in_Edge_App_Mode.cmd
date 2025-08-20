@echo off
setlocal
set "APP_DIR=%~dp0"
set "HTML_FILE=%APP_DIR%index.html"
for %%I in ("%HTML_FILE%") do set "HTML_URI=file:///%%~fI"
set "MS_EDGE_PATH=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
if not exist "%MS_EDGE_PATH%" set "MS_EDGE_PATH=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"
if not exist "%MS_EDGE_PATH%" (
  echo Edge introuvable. Ouvrez Launch_BookmarkCaddy.cmd ou modifiez ce script.
  pause
  exit /b 1
)
start "" "%MS_EDGE_PATH%" --app="%HTML_URI%"
