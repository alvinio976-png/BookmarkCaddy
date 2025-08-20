@echo off
setlocal
set "APP_DIR=%~dp0"
set "HTML=%APP_DIR%index.html"
start "" "%HTML%"
