@echo off
title Local Launcher (keep this window open)
cd /d "%~dp0"
start "" http://localhost:5000
node server.js
pause
