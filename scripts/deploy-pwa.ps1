# 繁體中文說明：Person Dashboard - PWA Firebase Hosting 部署工具
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$scriptDirectory = $PSScriptRoot
if (-not $scriptDirectory) {
    $scriptDirectory = Split-Path -Parent $MyInvocation.MyCommand.Path
}
$rootDirectory = Split-Path -Parent $scriptDirectory
Set-Location $rootDirectory

Write-Host "========================================================" -ForegroundColor Cyan
Write-Host "  Person Dashboard - PWA Firebase Hosting 部署工具" -ForegroundColor Cyan
Write-Host "========================================================" -ForegroundColor Cyan
Write-Host ""
Write-Host "正在檢查與發布至 Firebase Hosting (專案: dashboard-c434d)..." -ForegroundColor Yellow
Write-Host ""

npx --yes firebase-tools deploy --only hosting --project dashboard-c434d

Write-Host ""
if ($LASTEXITCODE -eq 0) {
    Write-Host "[成功] PWA 已順利發布至 Firebase Hosting！" -ForegroundColor Green
    Write-Host "專案線上網址: https://dashboard-c434d.web.app" -ForegroundColor Cyan
    Write-Host "請使用手機開啟專案網址並「加到主畫面」體驗秒級記帳。" -ForegroundColor Green
} else {
    Write-Host ""
    Write-Host "[提示] 若發布失敗，請確認網路連線或重新登入: npx firebase-tools login" -ForegroundColor Yellow
}
Write-Host ""
if ([Environment]::UserInteractive -and -not [Console]::IsInputRedirected) {
    try {
        Write-Host "5 秒後自動結束 (或按任意鍵立即關閉)..." -ForegroundColor Gray
        $timeout = [DateTime]::Now.AddSeconds(5)
        while ([DateTime]::Now -lt $timeout) {
            if ([Console]::KeyAvailable) {
                $null = [Console]::ReadKey($true)
                break
            }
            Start-Sleep -Milliseconds 100
        }
    } catch {
        Start-Sleep -Seconds 2
    }
} else {
    Start-Sleep -Seconds 2
}
