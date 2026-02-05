@echo off
echo.
echo ========================================
echo   NexKhad PC Agent Installer
echo ========================================
echo.

:: Check for admin rights
net session >nul 2>&1
if %errorLevel% NEQ 0 (
    echo [!] Requesting Administrator privileges...
    powershell -Command "Start-Process cmd -ArgumentList '/c cd /d \"%~dp0\" && \"%~f0\"' -Verb RunAs"
    exit /b
)

echo [OK] Running as Administrator
echo.

:: Get server IP
set /p ServerIP="Enter Server IP (default: localhost): "
if "%ServerIP%"=="" set ServerIP=localhost

echo.
echo Installing agent with Server: %ServerIP%:5000
echo.

:: Run PowerShell installer
powershell -ExecutionPolicy Bypass -File "%~dp0Install-Agent.ps1" -ServerIP %ServerIP% -ServerPort 5000

echo.
pause
