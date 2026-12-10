@echo off
rem Starts the local game server and opens Nishi: Dhaka After Dark in your browser.
cd /d "%~dp0"
where python >nul 2>nul || (echo Python 3 is needed: https://www.python.org/downloads/ & pause & exit /b 1)
start "Nishi server" /min python tools\serve.py 8765
timeout /t 2 /nobreak >nul
start "" http://127.0.0.1:8765/index.html
echo The game is running at http://127.0.0.1:8765/index.html
echo Close the "Nishi server" window to stop it.
