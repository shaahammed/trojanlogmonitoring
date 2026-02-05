@echo off
echo ========================================
echo  NexKhad Security Monitor - Web Portal
echo ========================================
echo.

echo [1/3] Installing backend dependencies...
cd backend
call npm install
if errorlevel 1 (
    echo ERROR: Failed to install backend dependencies
    pause
    exit /b 1
)

echo.
echo [2/3] Starting backend server...
start "NexKhad Backend" cmd /k "npm start"

timeout /t 3 /nobreak >nul

echo.
echo [3/3] Opening web portal...
cd ..\frontend
start index.html

echo.
echo ========================================
echo  Web Portal Started Successfully!
echo ========================================
echo.
echo  Backend API: http://localhost:3000
echo  Web Portal: Opening in browser...
echo.
echo  Press any key to stop the server...
pause >nul

taskkill /FI "WINDOWTITLE eq NexKhad Backend*" /F
