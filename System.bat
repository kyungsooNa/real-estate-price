@echo off
setlocal
node "%~dp0scripts\system-server.mjs" --open
if errorlevel 1 pause
