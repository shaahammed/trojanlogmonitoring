@echo off
title NexKhad Enterprise Server
cd /d %~dp0
echo Starting NexKhad Security Server on port 8080...
set PORT=8080
node server-enterprise.js
pause
