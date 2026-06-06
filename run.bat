@echo off
CHCP 65001 >nul
SETLOCAL EnableExtensions EnableDelayedExpansion
TITLE Smart Utility Dashboard
color 0b

:: انتقال به مسیر فایل
cd /d "%~dp0"

echo.
echo  ======================================================
echo     SMART UTILITY DASHBOARD - STABLE RUNNER
echo  ======================================================
echo.

:: مرحله 1: چک کردن وجود Node.js
echo [1/3] Checking Node.js environment...
node -v >nul 2>&1
if %errorlevel% neq 0 (
    echo [X] Node.js is NOT installed! 
    echo Please download and install Node.js (LTS version) from: https://nodejs.org/
    echo.
    pause
    exit /b
)

:: مرحله 2: چک کردن و نصب پکیج‌ها
echo [2/3] Preparing dependencies...
if exist "node_modules\" goto :skip_install
echo.
echo [i] First time setup or missing dependencies. Installing modules...
echo This may take 1-2 minutes. Please wait...
echo.
call npm install --no-audit --no-fund
:skip_install

:: مرحله 3: اجرای برنامه
echo.
echo [3/3] Starting Application...
echo ---------------------------------------------------
echo  If your browser does not open automatically, 
echo  go to: http://127.0.0.1:3000
echo ---------------------------------------------------
echo.

:: اجرای مستقیم سرور
call npm run dev

:: اگر خطایی رخ داد، پنجره را باز نگه دار
if %errorlevel% neq 0 (
    echo.
    echo [!] An error occurred during startup.
    echo [!] Make sure no other program is using port 3000.
    echo.
    pause
)
