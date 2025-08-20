@echo off
setlocal
set "APP_DIR=%~dp0"
set "HTML_FILE=%APP_DIR%index.html"
set "DESKTOP=%UserProfile%\Desktop"
set "SHORTCUT=%DESKTOP%\Bookmark Caddy [v3].url"
for %%I in ("%HTML_FILE%") do set "HTML_URI=file:///%%~fI"
(
  echo [InternetShortcut]
  echo URL=%HTML_URI%
  echo IconFile=%APP_DIR%assets\bookmark_caddy_v3.ico
  echo IconIndex=0
)>"%SHORTCUT%"
echo Raccourci cree: %SHORTCUT%
pause
