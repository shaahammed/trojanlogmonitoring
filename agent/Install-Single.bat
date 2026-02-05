@echo off
echo ========================================
echo   NexKhad Agent - Single PC Installer
echo ========================================
echo.

:: Check for admin privileges
net session >nul 2>&1
if %errorLevel% == 0 (
    echo Administrator privileges confirmed.
) else (
    echo Error: Please run this batch file as Administrator.
    pause
    exit /b 1
)

:: Get Server URL from user or use default
set /p SERVER_URL="Enter Server URL (default http://trojan.nexkhad.com:8080): "
if "%SERVER_URL%"=="" set SERVER_URL=http://trojan.nexkhad.com:8080

echo Starting installation from current directory...
powershell -ExecutionPolicy Bypass -File .\NexKhadAgent.ps1 -Install -ServerURL %SERVER_URL%

echo.
echo Installation process finished. Check the dashboard.
pause
