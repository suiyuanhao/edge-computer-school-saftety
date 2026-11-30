@echo off
cd /d "%~dp0"
if not exist node_modules call npm.cmd install
if not exist dist\index.html call npm.cmd run build
node server/index.js
pause
