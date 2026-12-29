# Resolve OMNI CLI prebuilt artifacts for an Electron app.
# The app repo only pins versions; binaries/installer come from omni-cli's
# scripts/build-artifacts.ps1 output directory (default: ../omni-cli/dist/release).

function Resolve-OmniArtifacts {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory = $true)][string]$ProjectRoot,
        [string]$ArtifactsDir = ""
    )

    $ErrorActionPreference = "Stop"
    $ProjectRoot = (Resolve-Path -LiteralPath $ProjectRoot).Path
    if (-not $ArtifactsDir) {
        if ($env:OMNI_ARTIFACTS_DIR) {
            $ArtifactsDir = $env:OMNI_ARTIFACTS_DIR
        } else {
            foreach ($candidate in @(
                (Join-Path (Split-Path -Parent $ProjectRoot) "omni-cli\dist\release"),
                (Join-Path $ProjectRoot ".artifacts\omni-cli")
            )) {
                if (Test-Path -LiteralPath (Join-Path $candidate "omni-artifacts.json")) {
                    $ArtifactsDir = $candidate
                    break
                }
            }
        }
    }
    if (-not $ArtifactsDir) {
        throw "找不到 OMNI CLI 制品目录。先在 omni-cli 执行 scripts\build-artifacts.ps1，或传 -ArtifactsDir / 设置 OMNI_ARTIFACTS_DIR。"
    }
    $ArtifactsDir = (Resolve-Path -LiteralPath $ArtifactsDir).Path
    $manifestPath = Join-Path $ArtifactsDir "omni-artifacts.json"
    if (-not (Test-Path -LiteralPath $manifestPath)) {
        throw "缺少制品清单：$manifestPath"
    }
    $manifest = Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
    if ([int]$manifest.schema -ne 1) { throw "不支持的 omni-artifacts.json schema：$($manifest.schema)" }
    if (-not $manifest.cliVersion -or -not $manifest.cliInstaller.file -or -not $manifest.cliInstaller.sha256) {
        throw "omni-artifacts.json 缺少 cliVersion/cliInstaller 字段：$manifestPath"
    }

    $lockPath = Join-Path $ProjectRoot "omni-artifacts.lock.json"
    if (-not (Test-Path -LiteralPath $lockPath)) { throw "缺少应用制品锁文件：$lockPath" }
    $lock = Get-Content -LiteralPath $lockPath -Raw -Encoding UTF8 | ConvertFrom-Json
    if ([string]$lock.cliVersion -ne [string]$manifest.cliVersion) {
        throw "OMNI CLI 版本不匹配：应用锁定 $($lock.cliVersion)，制品为 $($manifest.cliVersion)"
    }

    $stageDir = Join-Path $ProjectRoot "build\omni-artifacts"
    if (Test-Path -LiteralPath $stageDir) { Remove-Item -LiteralPath $stageDir -Recurse -Force }
    New-Item -ItemType Directory -Path $stageDir -Force | Out-Null

    function Assert-ArtifactHash([string]$Path, [string]$ExpectedSha) {
        if (-not (Test-Path -LiteralPath $Path)) { throw "缺少制品：$Path" }
        $actual = (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash
        if ($actual.ToLowerInvariant() -ne ([string]$ExpectedSha).ToLowerInvariant()) {
            throw "制品 SHA-256 不匹配：$Path（期望 $ExpectedSha，实际 $actual）"
        }
    }

    $cliMeta = $manifest.cliInstaller
    if ($manifest.cliCoreInstaller -and $manifest.cliCoreInstaller.file) { $cliMeta = $manifest.cliCoreInstaller }
    $cliSrc = Join-Path $ArtifactsDir ([string]$cliMeta.file)
    Assert-ArtifactHash $cliSrc ([string]$cliMeta.sha256)
    $cliDest = Join-Path $stageDir "omni-cli-setup.exe"
    Copy-Item -LiteralPath $cliSrc -Destination $cliDest -Force

    $nshLines = @(
        "; 由 scripts/omni-artifacts.ps1 根据 omni-artifacts.json 自动生成，请勿提交。"
        "!define OMNI_CLI_VERSION `"$($manifest.cliVersion)`""
        '!define OMNI_CLI_SETUP_FILE "build\omni-artifacts\omni-cli-setup.exe"'
    )
    $resolvedServices = @{}
    $serviceNames = @($lock.services.PSObject.Properties.Name)
    foreach ($service in $serviceNames) {
        $wanted = $lock.services.PSObject.Properties[$service].Value
        $entry = @($manifest.bundles) | Where-Object { $_.service -eq $service } | Select-Object -First 1
        if (-not $entry) { throw "omni-artifacts.json 缺少 $service bundle" }
        if ([string]$wanted.version -ne [string]$entry.version) {
            throw "$service bundle 版本不匹配：应用锁定 $($wanted.version)，制品为 $($entry.version)"
        }
        if ($null -ne $wanted.protocol -and [int]$wanted.protocol -ne [int]$entry.protocol) {
            throw "$service bundle 协议不匹配：应用锁定 $($wanted.protocol)，制品为 $($entry.protocol)"
        }
        $bundleSrc = Join-Path (Join-Path $ArtifactsDir "bundles") ([string]$entry.file)
        Assert-ArtifactHash $bundleSrc ([string]$entry.sha256)
        $bundleFile = "omni-$service-backend.zip"
        Copy-Item -LiteralPath $bundleSrc -Destination (Join-Path $stageDir $bundleFile) -Force
        $upper = $service.ToUpperInvariant()
        $nshLines += "!define OMNI_${upper}_BUNDLE_FILE `"build\omni-artifacts\$bundleFile`""
        $nshLines += "!define OMNI_${upper}_BUNDLE_VERSION `"$($entry.version)`""
        $resolvedServices[$service] = [pscustomobject]@{
            service = $service
            version = [string]$entry.version
            protocol = [int]$entry.protocol
            file = $bundleFile
            sha256 = [string]$entry.sha256
        }
    }

    $nshPath = Join-Path $ProjectRoot "build\omni-artifacts.nsh"
    $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($nshPath, (($nshLines -join "`r`n") + "`r`n"), $utf8NoBom)

    Write-Host "[artifacts] CLI v$($manifest.cliVersion)，来源 $ArtifactsDir" -ForegroundColor Green
    foreach ($item in $resolvedServices.Values) {
        Write-Host ("[artifacts] {0} v{1} (protocol {2})" -f $item.service, $item.version, $item.protocol) -ForegroundColor Green
    }
    return [pscustomobject]@{
        CliVersion = [string]$manifest.cliVersion
        CliInstallerPath = $cliDest
        Services = $resolvedServices
        StageDir = $stageDir
        NshPath = $nshPath
        ArtifactsDir = $ArtifactsDir
    }
}
