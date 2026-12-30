# Build the backend services required by this app from its pinned
# vendor/omni-backend submodule and stage them under build/omni-artifacts/backends.
# The staged folders are copied into the app's resources/backends by electron-builder.

function Build-OmniBackends {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory = $true)][string]$ProjectRoot,
        [Parameter(Mandatory = $true)][string[]]$Services,
        [string]$Python = ""
    )

    $ErrorActionPreference = "Stop"
    $ProjectRoot = (Resolve-Path -LiteralPath $ProjectRoot).Path
    $backendRoot = Join-Path $ProjectRoot "vendor\omni-backend"
    if (-not (Test-Path -LiteralPath (Join-Path $backendRoot "common\backend_manifest.py"))) {
        throw "未初始化 vendor/omni-backend 子模块。请先执行 git submodule update --init --recursive。"
    }
    if (-not $Python) {
        $venv = Join-Path $ProjectRoot ".venv\Scripts\python.exe"
        if (Test-Path -LiteralPath $venv) {
            $Python = $venv
        } else {
            $cmd = Get-Command python -ErrorAction SilentlyContinue
            if ($cmd) { $Python = $cmd.Source }
        }
    }
    if (-not $Python -or -not (Test-Path -LiteralPath $Python)) {
        throw "找不到用于构建后端的 Python。请创建 .venv 或用 -Python 指定含 PyInstaller 与后端依赖的解释器。"
    }
    $Python = (Resolve-Path -LiteralPath $Python).Path

    $stageDir = Join-Path $ProjectRoot "build\omni-artifacts"
    $backendsDir = Join-Path $stageDir "backends"
    if (Test-Path -LiteralPath $backendsDir) { Remove-Item -LiteralPath $backendsDir -Recurse -Force }
    New-Item -ItemType Directory -Path $backendsDir -Force | Out-Null
    $outDir = Join-Path $ProjectRoot "build\omni-backends"
    if (Test-Path -LiteralPath $outDir) { Remove-Item -LiteralPath $outDir -Recurse -Force }

    $appNames = @{
        link = "omni-link-backend"
        bus = "omni-bus-backend"
        esp = "omni-esp-backend"
        motor = "omni-motor-backend"
    }
    $resolved = @{}
    foreach ($service in $Services) {
        if (-not $appNames.ContainsKey($service)) { throw "不支持的后端服务：$service" }
        $buildScript = Join-Path $backendRoot "$service\build.py"
        if (-not (Test-Path -LiteralPath $buildScript)) { throw "找不到后端构建脚本：$buildScript" }
        Write-Host "--- 构建 $service 后端（vendor/omni-backend @ $(git -C $backendRoot rev-parse --short HEAD)）---" -ForegroundColor Yellow
        & $Python -B $buildScript --out (Join-Path $outDir $service)
        if ($LASTEXITCODE -ne 0) { throw "$service 后端构建失败" }
        $bundleDir = Join-Path (Join-Path $outDir $service) $appNames[$service]
        $manifestPath = Join-Path $bundleDir "backend-manifest.ini"
        if (-not (Test-Path -LiteralPath $manifestPath)) { throw "$service 后端产物缺少 manifest：$manifestPath" }
        $version = ""
        $protocol = 0
        foreach ($line in Get-Content -LiteralPath $manifestPath -Encoding UTF8) {
            if ($line -match '^\s*version\s*=\s*(.+?)\s*$') { $version = $Matches[1] }
            if ($line -match '^\s*protocol\s*=\s*(.+?)\s*$') { $protocol = [int]$Matches[1] }
        }
        $executable = Join-Path $bundleDir "omni-$service-backend.exe"
        if (-not (Test-Path -LiteralPath $executable)) { throw "$service 后端产物缺少可执行文件：$executable" }
        $dest = Join-Path $backendsDir $service
        Move-Item -LiteralPath $bundleDir -Destination $dest
        $resolved[$service] = [pscustomobject]@{
            service = $service
            version = $version
            protocol = $protocol
            executable = (Join-Path $dest "omni-$service-backend.exe")
        }
        Write-Host "[backends] $service@$version (protocol $protocol) -> $dest" -ForegroundColor Green
    }
    if (Test-Path -LiteralPath $outDir) { Remove-Item -LiteralPath $outDir -Recurse -Force }
    return [pscustomobject]@{
        Services = $resolved
        StageDir = $stageDir
        BackendsDir = $backendsDir
    }
}
