@echo off
setlocal
cd /d "%~dp0"
title THE LAST BELL
where node >nul 2>&1 || goto neednode
node -e "const [m,n]=process.versions.node.split('.').map(Number); process.exit(m>22 || (m===22 && n>=12)?0:1)" || goto neednode
:play
node launch.mjs
if errorlevel 1 goto failed
exit /b 0
:neednode
echo Install Node.js 22.12 or later from https://nodejs.org/ and try again.
pause
exit /b 1
:failed
echo Check the message above. Close any previous server before restarting.
pause
exit /b 1
