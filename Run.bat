@echo off
rem Keep this file ASCII with CRLF line endings. Korean text lives in scripts/menu.ts.
setlocal
chcp 65001 >nul
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found. Install version 22.12 or later from https://nodejs.org
  goto end
)
if not exist ".env" (
  if exist ".env.txt" (
    echo Found ".env.txt". Rename it to ".env" and run this file again.
  ) else (
    echo ".env" was not found. Copy ".env.example" to ".env" and fill in your key.
  )
  goto end
)
rem A failed npm ci can leave the marker behind after deleting packages.
if not exist "node_modules\.package-lock.json" goto install
if not exist "node_modules\.bin\next.cmd" goto install
if not exist "node_modules\.bin\tsx.cmd" goto install
fc /b package-lock.json node_modules\.installed-lock.json >nul 2>nul
if not errorlevel 1 goto launch

:install
rem Check loaded SWC binaries before npm ci removes any packages.
powershell.exe -NoLogo -NoProfile -NonInteractive -Command "foreach ($file in (Get-ChildItem -Path 'node_modules/@next/swc-win32-*/*.node' -File -ErrorAction SilentlyContinue)) { try { [IO.File]::Open($file.FullName, 'Open', 'ReadWrite', 'None').Dispose() } catch { exit 1 } }; exit 0"
if errorlevel 1 (
  echo A Next.js file is locked or inaccessible. Stop the running app, then run Run.bat again.
  goto failed
)
echo Installing packages.
call npm ci
if errorlevel 1 (
  echo Package installation failed. Close any running instance of this app and try again.
  goto failed
)
copy /y package-lock.json node_modules\.installed-lock.json >nul
if errorlevel 1 goto failed

:launch
if /i "%~1"=="menu" goto menu
node --env-file=.env scripts/start-local-db.mjs
if errorlevel 1 goto failed
call npm run -s web
if errorlevel 1 goto failed
exit /b 0

:menu
call npm run -s menu
if errorlevel 1 goto failed

:end
echo.
pause
exit /b 0

:failed
echo.
pause
exit /b 1
