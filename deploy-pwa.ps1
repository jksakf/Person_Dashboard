# 繁體中文說明：Person Dashboard - PWA Firebase Hosting 部署工具
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Write-Host "========================================================" -ForegroundColor Cyan
Write-Host "  Person Dashboard - PWA Firebase Hosting 部署工具" -ForegroundColor Cyan
Write-Host "========================================================" -ForegroundColor Cyan
Write-Host ""
Write-Host "正在檢查與發布至 Firebase Hosting (專案: dashboard-c434d)..." -ForegroundColor Yellow

npx --yes firebase-tools deploy --only hosting --project dashboard-c434d

if ($LASTEXITCODE -eq 0) {
    Write-Host ""
    Write-Host "[成功] PWA 已順利發布至 Firebase Hosting！" -ForegroundColor Green
    Write-Host "專案線上網址: https://dashboard-c434d.web.app" -ForegroundColor Cyan
    Write-Host "請使用手機開啟專案網址並「加到主畫面」體驗秒級記帳。" -ForegroundColor Green
} else {
    Write-Host ""
    Write-Host "[提示] 若發布失敗，請確認網路連線或重新登入: npx firebase-tools login" -ForegroundColor Yellow
}
Write-Host ""
Write-Host "按任意鍵關閉視窗..."
$null = $Host.UI.RawUI.ReadKey("NoEcho,IncludeKeyDown")
