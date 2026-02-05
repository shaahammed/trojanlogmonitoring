@echo off
echo ========================================
echo  Opening NexKhad Web Portal
echo ========================================
echo.
echo Backend API: http://localhost:5000
echo Frontend: Opening in browser...
echo.

start "" "C:\Users\speed\.gemini\antigravity\scratch\pc_info\WebPortal\frontend\index.html"

echo.
echo Portal opened in your default browser!
echo.
echo If the page doesn't load data:
echo 1. Make sure the backend is running (node server.js)
echo 2. Check http://localhost:5000/api/dashboard in browser
echo.
pause
