<#
.SYNOPSIS
    OMNI 桌面应用打包脚本（只消费 OMNI CLI 发布的预构建制品）。
.DESCRIPTION
    应用仓库不再包含 omni-backend / omni-cli 子模块，也不在本机编译它们。
    制品来自 omni-cli 的 scripts\build-artifacts.ps1 输出目录：
      - OMNI CLI 安装器
      - 本应用 lock 文件指定的 backend bundle zip
    build.ps1 校验 SHA-256、暂存到 build\omni-artifacts，然后构建 Electron 并打安装包。
.PARAMETER ArtifactsDir
    制品目录；默认 OMNI_ARTIFACTS_DIR，其次 ..\omni-cli\dist\release。
.PARAMETER SkipFrontend
    只解析/校验/暂存制品，不构建 Electron 与安装包。
.PARAMETER PfxPath / PfxPassword / CertSha1 / CertSubject / TimestampServer / RequireSigned
    与之前一致的可选 Windows 代码签名参数。
#>
param(
    [string]$ArtifactsDir = "",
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
$BuildConfig = (Get-Content (Join-Path $ProjectRoot "package.json") -Raw -Encoding UTF8 | ConvertFrom-Json).build
$ProductName = [string]$BuildConfig.productName
if (-not $ProductName) { $ProductName = (Get-Content (Join-Path $ProjectRoot "package.json") -Raw -Encoding UTF8 | ConvertFrom-Json).name }

Write-Host ""
Write-Host "==========================================" -ForegroundColor Cyan
Write-Host "  $ProductName Build" -ForegroundColor Cyan
Write-Host "==========================================" -ForegroundColor Cyan

$artifactScript = Join-Path $ProjectRoot "scripts\omni-artifacts.ps1"
if (-not (Test-Path -LiteralPath $artifactScript)) { throw "缺少 $artifactScript" }
. $artifactScript
$artifacts = Resolve-OmniArtifacts -ProjectRoot $ProjectRoot -ArtifactsDir $ArtifactsDir
if ($SkipFrontend) {
    Write-Host "[build] -SkipFrontend：只完成制品校验/暂存。" -ForegroundColor Yellow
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

Write-Host ""
Write-Host "  CLI version: $($artifacts.CliVersion)" -ForegroundColor DarkGray
foreach ($service in ($artifacts.Services.Keys | Sort-Object)) {
    $item = $artifacts.Services[$service]
    Write-Host "  bundle: $service@$($item.version) (protocol $($item.protocol))" -ForegroundColor DarkGray
}
