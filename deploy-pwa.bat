@echo off
chcp 65001 >nul
echo ========================================================
echo   Person Dashboard - PWA Firebase Hosting 部署工具
echo ========================================================
echo.
echo 正在檢查與發布至 Firebase Hosting...
call npx --yes firebase-tools deploy --only hosting
echo.
if %ERRORLEVEL% equ 0 (
    echo [成功] PWA 已順利發布至 Firebase Hosting！
    echo 請使用手機開啟專案網址並「加到主畫面」體驗秒級記帳。
) else (
    echo [提示] 若尚未登入 Firebase，請在終端機執行: npx firebase-tools login
)
echo.
pause
