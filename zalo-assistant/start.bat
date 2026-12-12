@echo off
cd /d "%~dp0"
if not exist node_modules call npm install
:loop
node src/index.js
echo Tro ly dung, khoi dong lai sau 10 giay...
timeout /t 10
goto loop
