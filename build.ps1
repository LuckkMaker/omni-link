<#
.SYNOPSIS
    OMNI 桌面应用打包脚本（从随仓库固定的 vendor/omni-backend 构建自带后端）。
.DESCRIPTION
    应用仓库用 vendor/omni-backend 子模块固定后端源码，只构建 package.json
    omniBackends 列出的服务，输出到 build\omni-artifacts\backends，再由
    electron-builder 的 extraResources 放进应用 resources\backends。
    不读取 OMNI CLI 制品，不安装 OMNI CLI，也不向 CLI store 登记后端。
.PARAMETER Python
    构建后端用的解释器（需有 PyInstaller 与后端依赖）；默认仓库 .venv，其次 PATH 的 python。
.PARAMETER SkipBackends
    跳过后端构建，沿用 build\omni-artifacts\backends 中已有产物（仅供调试打包 UI 时使用）。
.PARAMETER SkipFrontend
    只构建/暂存后端，不构建 Electron 与安装包。
.PARAMETER PfxPath / PfxPassword / CertSha1 / CertSubject / TimestampServer / RequireSigned
    与之前一致的可选 Windows 代码签名参数。
#>
param(
    [string]$Python = "",
    [switch]$SkipBackends,
    [switch]$SkipFrontend,
    [switch]$Clean,
    [string]$PfxPath = "",
    [string]$PfxPassword = "",
    [string]$CertSha1 = "",
    [string]$CertSubject = "",
    [string]$TimestampServer = "http://timestamp.digicert.com",
    [switch]$RequireSigned
)

$ErrorActionPreference = "Stop"
$ProjectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$PackageJson = Get-Content (Join-Path $ProjectRoot "package.json") -Raw -Encoding UTF8 | ConvertFrom-Json
$BuildConfig = $PackageJson.build
$ProductName = [string]$BuildConfig.productName
if (-not $ProductName) { $ProductName = (Get-Content (Join-Path $ProjectRoot "package.json") -Raw -Encoding UTF8 | ConvertFrom-Json).name }
$backendServices = @($PackageJson.omniBackends)
if ($backendServices.Count -eq 0) { throw "package.json 缺少 omniBackends（本应用需要的后端服务列表）。" }

Write-Host ""
Write-Host "==========================================" -ForegroundColor Cyan
Write-Host "  $ProductName Build" -ForegroundColor Cyan
Write-Host "==========================================" -ForegroundColor Cyan

$backendScript = Join-Path $ProjectRoot "scripts\backend-build.ps1"
if (-not (Test-Path -LiteralPath $backendScript)) { throw "缺少 $backendScript" }
. $backendScript
if ($SkipBackends) {
    $backendsDir = Join-Path $ProjectRoot "build\omni-artifacts\backends"
    $artifacts = [pscustomobject]@{ Services = @{} }
    foreach ($service in $backendServices) {
        $exe = Join-Path (Join-Path $backendsDir $service) "omni-$service-backend.exe"
        if (-not (Test-Path -LiteralPath $exe)) { throw "-SkipBackends 需要已有的随包后端：$exe" }
        $artifacts.Services[$service] = [pscustomobject]@{ service = $service; version = "existing"; protocol = 0; executable = $exe }
    }
} else {
    $artifacts = Build-OmniBackends -ProjectRoot $ProjectRoot -Services $backendServices -Python $Python
}
if ($SkipFrontend) {
    Write-Host "[build] -SkipFrontend：只完成后端构建/暂存。" -ForegroundColor Yellow
    exit 0
}

$ebArgs = @("--win", "--publish", "never")
$signingMode = "none"
$timestamp = if ($TimestampServer) { $TimestampServer } else { "http://timestamp.digicert.com" }
if ($PfxPath) {
    if (-not (Test-Path -LiteralPath $PfxPath)) { throw "找不到证书文件：$PfxPath" }
    $env:WIN_CSC_LINK = (Resolve-Path -LiteralPath $PfxPath).Path
    if ($PfxPassword) { $env:WIN_CSC_KEY_PASSWORD = $PfxPassword }
    $signingMode = "pfx"
} elseif ($env:WIN_CSC_LINK -or $env:CSC_LINK) {
    $signingMode = "pfx (env)"
} elseif ($CertSha1) {
    $ebArgs += "--config.win.signtoolOptions.certificateSha1=$CertSha1"
    $signingMode = "store"
} elseif ($CertSubject) {
    $ebArgs += "--config.win.signtoolOptions.certificateSubjectName=$CertSubject"
    $signingMode = "store"
} elseif ($BuildConfig.win -and $BuildConfig.win.azureSignOptions) {
    $signingMode = "azure"
}
if ($signingMode -ne "none") {
    $ebArgs += "--config.win.signtoolOptions.rfc3161TimeStampServer=$timestamp"
    $ebArgs += "--config.win.signtoolOptions.timeStampServer=$timestamp"
}
if ($RequireSigned -and $signingMode -eq "none") {
    throw "指定了 -RequireSigned，但没有找到任何签名配置。"
}
Write-Host ("[build] 代码签名: {0}" -f $signingMode)

Push-Location $ProjectRoot
try {
    # 防止历史构建产物被 electron-builder 一并打包；同时与 renderer 的 emptyOutDir 双保险
    $outDir = Join-Path $ProjectRoot "out"
    if (Test-Path -LiteralPath $outDir) { Remove-Item -LiteralPath $outDir -Recurse -Force }

    Write-Host "--- electron-vite build ---" -ForegroundColor Yellow
    & npm.cmd run build
    if ($LASTEXITCODE -ne 0) { throw "前端构建失败" }

    $releaseDir = Join-Path $ProjectRoot "release"
    if (Test-Path -LiteralPath $releaseDir) { Remove-Item -LiteralPath $releaseDir -Recurse -Force }

    Write-Host "--- electron-builder ---" -ForegroundColor Yellow
    $env:ELECTRON_BUILDER_BINARIES_MIRROR = "https://npmmirror.com/mirrors/electron-builder-binaries/"
    & npx.cmd electron-builder @ebArgs
    if ($LASTEXITCODE -ne 0) { throw "electron-builder 失败（退出码 $LASTEXITCODE）" }
    $installer = Get-ChildItem (Join-Path $releaseDir "*.exe") -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -like "*Setup*" } | Select-Object -First 1
    if (-not $installer) { throw "未生成安装包：$releaseDir" }
    Write-Host "[build] Installer: $($installer.FullName)" -ForegroundColor Green
} finally {
    Pop-Location
}

foreach ($service in ($artifacts.Services.Keys | Sort-Object)) {
    $item = $artifacts.Services[$service]
    Write-Host "  backend: $service@$($item.version) (protocol $($item.protocol)) -> $($item.executable)" -ForegroundColor DarkGray
}
