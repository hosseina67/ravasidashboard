@echo off
CHCP 65001 >nul
SETLOCAL EnableExtensions EnableDelayedExpansion
TITLE Smart Utility - High Speed Packager
color 0b

cd /d "%~dp0"

echo.
echo  ======================================================
echo     SMART UTILITY - HIGH SPEED OFFLINE PACKAGER
echo  ======================================================
echo.

:: مرحله 1: نصب پکیج‌ها
echo [1/5] Syncing dependencies...
call npm install --no-audit --no-fund
if %errorlevel% neq 0 (
    echo [X] Error during npm install!
    pause
    exit /b
)

:: مرحله 2: بیلد پروژه
echo.
echo [2/5] Compressing and Bundling Assets...
call npm run build
if %errorlevel% neq 0 (
    echo [X] Build failed!
    pause
    exit /b
)

:: مرحله 3: نسخه ویندوز برای بقیه
echo.
echo [3/5] Creating Fast Windows Package...
set "WIN_DIR=Smart_Utility_Windows"
if exist "%WIN_DIR%" rd /s /q "%WIN_DIR%"
mkdir "%WIN_DIR%"
xcopy /s /e /y "dist" "%WIN_DIR%\dist\" >nul

:: نوشتن فایل راه‌اندازی سه‌سوت آفلاین بدون پرانتزهای شکننده
echo @echo off > "%WIN_DIR%\Run_Offline.bat"
echo TITLE Smart Utility Local Server >> "%WIN_DIR%\Run_Offline.bat"
echo echo Starting High-Speed Offline Dashboard... >> "%WIN_DIR%\Run_Offline.bat"
echo start "" "http://localhost:3000" >> "%WIN_DIR%\Run_Offline.bat"
echo npx serve -s dist -l 3000 >> "%WIN_DIR%\Run_Offline.bat"

:: مرحله 4: پکیج لینوکس
echo.
echo [4/5] Zipping linux_deploy.zip for VPS...
if exist linux_deploy.zip del linux_deploy.zip
powershell -Command "Compress-Archive -Path 'dist', 'server.js', 'package.json' -DestinationPath 'linux_deploy.zip' -Force"

:: مرحله 5: نسخه ویندوز
echo.
echo [5/5] Zipping Windows_Portable.zip...
if exist Windows_Portable.zip del Windows_Portable.zip
powershell -Command "Compress-Archive -Path '%WIN_DIR%' -DestinationPath 'Windows_Portable.zip' -Force"

echo.
echo  ======================================================
echo     DONE! PERFORMANCE OPTIMIZED
echo  ======================================================
echo.
pause
