param(
    [string]$ResultsPath,
    [string]$RuntimeDir
)

$ErrorActionPreference = 'Stop'
$shellRoot = $PSScriptRoot
$repoRoot = Split-Path (Split-Path $shellRoot -Parent) -Parent
$dotnet = if ($env:BILIRECORDER_DOTNET) { $env:BILIRECORDER_DOTNET } else { Join-Path $repoRoot 'experiments/tools/dotnet/dotnet.exe' }
$packageSource = Join-Path $repoRoot 'experiments/.nuget/packages/microsoft.web.webview2/1.0.4370.26'
$project = Join-Path $shellRoot 'BiliRecorder.Shell.csproj'
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
if (-not $RuntimeDir) { $RuntimeDir = Join-Path $shellRoot ".runtime/selftest-$stamp-$PID" }
if (-not $ResultsPath) { $ResultsPath = Join-Path $repoRoot "research/stage-3/logs/shell-ux-selftest-$stamp.json" }

# Process-local settings only; no global SDK, NuGet, Node, or system configuration is changed.
$env:DOTNET_ROOT = Split-Path $dotnet -Parent
$env:DOTNET_MULTILEVEL_LOOKUP = '0'
$env:DOTNET_CLI_HOME = Join-Path $shellRoot '.dotnet-home'
$env:NUGET_PACKAGES = Join-Path $shellRoot '.nuget-packages'

& $dotnet restore $project --source $packageSource -p:NuGetAudit=false
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
& $dotnet build $project --no-restore -c Release
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$exe = Join-Path $shellRoot 'bin/Release/net10.0-windows/BiliRecorder.Shell.exe'
& $exe --selftest --runtime-dir $RuntimeDir --selftest-results $ResultsPath --log-dir (Join-Path $repoRoot 'research/stage-3/logs')
$code = $LASTEXITCODE
Write-Output "Selftest exit code: $code"
Write-Output "Results: $ResultsPath"
exit $code
