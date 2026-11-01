<#
===============================================================================
腳本名稱: build-launcher.ps1
用途說明: 個人資產一體化工作台 - 原生微型啟動器建置腳本
建立日期: 2026-10-18
說明:
    利用 Windows 內建 Microsoft.NET Framework 隨附之 csc.exe 編譯器，
    將 Start-Workbench.cs 編譯為原生 WinExe 視窗應用程式 (Start-Workbench.exe)。
    完全無需安裝 Visual Studio 或外部第三方 SDK。
編碼標準: UTF-8 with BOM
===============================================================================
#>

[cmdletbinding()]
param()

$errorActionPreference = "Stop"

# 設定工作目錄為專案根目錄
$scriptDirectory = $PSScriptRoot
if (-not $scriptDirectory) {
    $scriptDirectory = Split-Path -Parent $MyInvocation.MyCommand.Path
}
$rootDirectory = Split-Path -Parent $scriptDirectory
Set-Location $rootDirectory

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "  個人資產工作台 - 原生微型啟動器建置流程 (build-launcher)  " -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Cyan

# 尋找 Windows 內建 .NET Framework csc.exe 編譯器
$candidatePaths = @(
    "$env:SystemRoot\Microsoft.NET\Framework64\v4.0.30319\csc.exe",
    "$env:SystemRoot\Microsoft.NET\Framework\v4.0.30319\csc.exe"
)

$cscPath = $null
foreach ($path in $candidatePaths) {
    if (Test-Path $path) {
        $cscPath = $path
        break
    }
}

if (-not $cscPath) {
    Write-Error "找不到 Windows 內建的 .NET csc.exe 編譯器！請確認環境具備 .NET Framework 4.0 以上版本。"
    exit 1
}

Write-Host "[1/3] 已定位 C# 編譯器: $cscPath" -ForegroundColor Gray

$sourceFile = Join-Path $scriptDirectory "Start-Workbench.cs"
$targetExe = Join-Path $rootDirectory "Start-Workbench.exe"

if (-not (Test-Path $sourceFile)) {
    Write-Error "找不到原始碼檔案: $sourceFile"
    exit 1
}

Write-Host "[2/3] 正在編譯 Start-Workbench.cs -> Start-Workbench.exe (WinExe 模式)..." -ForegroundColor Yellow

# 編譯指令: /target:winexe 確保執行時 100% 不彈出 Console 黑窗
$compileArguments = @(
    "/target:winexe",
    "/optimize+",
    "/nologo",
    "/utf8output",
    "/reference:System.dll",
    "/reference:System.Windows.Forms.dll",
    "/reference:System.Drawing.dll",
    "/out:$targetExe",
    $sourceFile
)

$process = Start-Process -FilePath $cscPath -ArgumentList $compileArguments -NoNewWindow -Wait -PassThru

if ($process.ExitCode -eq 0 -and (Test-Path $targetExe)) {
    $fileInfo = Get-Item $targetExe
    Write-Host "[3/3] 編譯成功！" -ForegroundColor Green
    Write-Host "      產出檔案: $($fileInfo.FullName)" -ForegroundColor Green
    Write-Host "      檔案大小: $($fileInfo.Length) 位元組" -ForegroundColor Green
    Write-Host "==========================================================" -ForegroundColor Cyan
    Write-Host "完成！未來您可以直接雙擊 Start-Workbench.exe 啟動工作台。" -ForegroundColor Cyan
} else {
    Write-Error "編譯失敗，csc.exe 退出代碼: $($process.ExitCode)"
    exit $process.ExitCode
}
