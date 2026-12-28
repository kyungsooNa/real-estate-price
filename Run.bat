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
rem Reinstall whenever package-lock.json changes, for example after git pull.
fc /b package-lock.json node_modules\.installed-lock.json >nul 2>nul
if errorlevel 1 (
  echo Installing packages.
  call npm ci
  if errorlevel 1 goto end
  copy /y package-lock.json node_modules\.installed-lock.json >nul
)
call npm run -s menu

:end
echo.
pause
