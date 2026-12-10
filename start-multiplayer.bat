@echo off
rem Starts the multiplayer server (game files plus co-op rooms on one port) and opens the game in your browser.
rem Friends on your network join at http://YOUR-LAN-IP:8766/index.html (see "Multiplayer" in README.md).
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js 24 or newer is needed: https://nodejs.org/ & pause & exit /b 1)
start "Nishi multiplayer server" /min node server\server.mjs 8766
timeout /t 2 /nobreak >nul
start "" http://127.0.0.1:8766/index.html
echo The game is running at http://127.0.0.1:8766/index.html
echo Friends on your LAN: http://YOUR-LAN-IP:8766/index.html  (run "ipconfig" to find your IPv4 address)
echo Close the "Nishi multiplayer server" window to stop it.
