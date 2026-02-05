@echo off
setlocal

echo Building NexKhad Agent MSI...

REM Check for WiX Toolset
set "WIX_BIN=%ProgramFiles(x86)%\WiX Toolset v3.11\bin"
if not exist "%WIX_BIN%" set "WIX_BIN=%ProgramFiles%\WiX Toolset v3.11\bin"
if not exist "%WIX_BIN%" (
    echo WiX Toolset not found in standard locations.
    echo Attempting to use PATH...
    set "CMD_CANDLE=candle.exe"
    set "CMD_LIGHT=light.exe"
) else (
    set "CMD_CANDLE="%WIX_BIN%\candle.exe""
    set "CMD_LIGHT="%WIX_BIN%\light.exe""
)

REM Run Candle (Compiler)
%CMD_CANDLE% Product.wxs
if %ERRORLEVEL% NEQ 0 (
    echo Compilation failed.
    exit /b %ERRORLEVEL%
)

REM Run Light (Linker)
%CMD_LIGHT% -out NexKhadAgent.msi Product.wixobj
if %ERRORLEVEL% NEQ 0 (
    echo Linking failed.
    exit /b %ERRORLEVEL%
)

echo.
echo ==========================================
echo SUCCESS: NexKhadAgent.msi created
echo ==========================================
echo.
pause
