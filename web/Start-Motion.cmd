@echo off
setlocal
cd /d "%~dp0"
if not exist "..\server\src\index.ts" (
 echo Missing server folder. Restore server.zip next to web.
 goto :failed
)
if not exist "..\server\node_modules\express\package.json" (
 call npm.cmd --prefix "..\server" install --ignore-scripts --no-audit --no-fund
 if errorlevel 1 goto :failed
)
if not exist "node_modules\vite\package.json" (
 call npm.cmd install --no-audit --no-fund
 if errorlevel 1 goto :failed
)
set "VITE_DEMO_MODE=false"
set "PORT=3001"
set "HOST=127.0.0.1"
set "WEB_DIST=%CD%\dist"
set "DB_PATH=%CD%\..\server\data\neckrehab.db"
call npm.cmd run build -- --emptyOutDir=false
if errorlevel 1 goto :failed
cd /d "%~dp0..\server"
call npm.cmd start
if errorlevel 1 goto :failed
exit /b 0
:failed
echo Motion startup failed. If already running, open http://127.0.0.1:3001/
pause
exit /b 1
