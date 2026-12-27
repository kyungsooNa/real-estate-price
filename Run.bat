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
if not exist "node_modules\.package-lock.json" (
  echo Installing packages. This runs only once.
  call npm ci
  if errorlevel 1 goto end
)
call npm run -s menu

:end
echo.
pause
