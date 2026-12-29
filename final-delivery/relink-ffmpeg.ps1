[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$FFmpegDir,
    [Parameter(Mandatory = $true)][string]$InstallRoot,
    [string]$SmokeMedia
)

$ErrorActionPreference = 'Stop'
$source = [IO.Path]::GetFullPath($FFmpegDir)
$installRoot = [IO.Path]::GetFullPath($InstallRoot)
$sourceExe = Join-Path $source 'ffmpeg.exe'
if (-not (Test-Path -LiteralPath $sourceExe -PathType Leaf)) { throw 'FFmpegDir must contain ffmpeg.exe.' }
$required = @('avcodec-63.dll','avdevice-63.dll','avfilter-12.dll','avformat-63.dll','avutil-61.dll','swresample-7.dll','swscale-10.dll')
foreach ($name in $required) {
    if (-not (Test-Path -LiteralPath (Join-Path $source $name) -PathType Leaf)) { throw "FFmpegDir is missing $name." }
}

$statePath = Join-Path $installRoot 'current.json'
if (-not (Test-Path -LiteralPath $statePath -PathType Leaf)) { throw "BiliRecorder installation state not found: $statePath" }
$state = Get-Content -LiteralPath $statePath -Raw -Encoding UTF8 | ConvertFrom-Json
$versionRoot = Join-Path (Join-Path $installRoot 'app') ([string]$state.version)
$target = Join-Path $versionRoot 'runtime/ffmpeg'
if (-not (Test-Path -LiteralPath $target -PathType Container)) { throw "Installed FFmpeg directory not found: $target" }

$sourceVersion = (& $sourceExe -version | Select-Object -First 1).Trim()
if ($LASTEXITCODE -ne 0) { throw 'The replacement ffmpeg.exe failed its version check.' }
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss-fff'
$backupRoot = Join-Path $installRoot 'backups/ffmpeg'
[IO.Directory]::CreateDirectory($backupRoot) | Out-Null
$backup = Join-Path $backupRoot "$stamp-previous"
$candidate = Join-Path $versionRoot ("runtime/.ffmpeg-new-$stamp")
Copy-Item -LiteralPath $source -Destination $candidate -Recurse -Force
$oldHash = (Get-FileHash -LiteralPath (Join-Path $target 'ffmpeg.exe') -Algorithm SHA256).Hash.ToLowerInvariant()
$newHash = (Get-FileHash -LiteralPath (Join-Path $candidate 'ffmpeg.exe') -Algorithm SHA256).Hash.ToLowerInvariant()

$smoke = $null
try {
    Move-Item -LiteralPath $target -Destination $backup
    try {
        Move-Item -LiteralPath $candidate -Destination $target
    }
    catch {
        Move-Item -LiteralPath $backup -Destination $target
        throw
    }

    if ($SmokeMedia) {
        $mediaCli = Join-Path $versionRoot 'birecorder-media/media-cli.mjs'
        $smokeOutput = Join-Path ([IO.Path]::GetTempPath()) "birecorder-relink-$stamp.mp4"
        $node = Join-Path $versionRoot 'runtime/node.exe'
        & $node $mediaCli remux $SmokeMedia $smokeOutput --audio allow --ffmpeg (Join-Path $target 'ffmpeg.exe') | Out-Null
        if ($LASTEXITCODE -ne 0) { throw 'Replacement FFmpeg failed the Remux smoke test.' }
        & (Join-Path $target 'ffmpeg.exe') -hide_banner -v warning -i $smokeOutput -map 0:v:0 -map 0:a:0 -f null -
        if ($LASTEXITCODE -ne 0) { throw 'Replacement FFmpeg failed the decode smoke test.' }
        Remove-Item -LiteralPath $smokeOutput -Force -ErrorAction SilentlyContinue
        $smoke = 'PASS'
    }

    $result = [ordered]@{
        status = 'PASS'; version = $state.version; sourceVersion = $sourceVersion
        target = $target; backup = $backup; previousSha256 = $oldHash; replacementSha256 = $newHash
        smoke = $smoke; completedUtc = [DateTime]::UtcNow.ToString('o')
    }
    $result | ConvertTo-Json -Depth 8
}
catch {
    if (Test-Path -LiteralPath $backup) {
        if (Test-Path -LiteralPath $target) { Remove-Item -LiteralPath $target -Recurse -Force }
        Move-Item -LiteralPath $backup -Destination $target
    }
    throw
}
finally {
    if (Test-Path -LiteralPath $candidate) { Remove-Item -LiteralPath $candidate -Recurse -Force -ErrorAction SilentlyContinue }
}
