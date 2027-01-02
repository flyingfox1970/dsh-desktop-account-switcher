@echo off
rem Launch the release panel with the electron already on this machine.
rem Optional first argument: path of the plugin repository to publish.
setlocal
set "HERE=%~dp0"
set "ELECTRON=%HERE%..\..\node_modules\electron\dist\electron.exe"
if not exist "%ELECTRON%" set "ELECTRON=C:\Users\flyin\Apps\TaskbarHub\node_modules\electron\dist\electron.exe"
if not exist "%ELECTRON%" (
  echo electron.exe not found.
  echo install one with: npm i -D electron
  pause
  exit /b 1
)
start "" "%ELECTRON%" "%HERE%main.cjs" %*
