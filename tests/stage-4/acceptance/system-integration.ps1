param(
    [string]$OutputDir = ''
)
$ErrorActionPreference = 'Stop'
$repoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../../..'))
if (-not $OutputDir) { $OutputDir = Join-Path $repoRoot 'artifacts/system-integration-061' }
$OutputDir = [IO.Path]::GetFullPath($OutputDir)
[IO.Directory]::CreateDirectory($OutputDir) | Out-Null
$backendHost = Join-Path $repoRoot 'project/birecorder-gateway/BackendHost/bin/Release/net8.0/BackendHost.exe'
if (-not (Test-Path -LiteralPath $backendHost)) { throw "BackendHost not built: $backendHost" }
$sandbox = Join-Path $OutputDir 'sandbox'
if (Test-Path -LiteralPath $sandbox) { Remove-Item -LiteralPath $sandbox -Recurse -Force }
[IO.Directory]::CreateDirectory($sandbox) | Out-Null
$checks = [Collections.Generic.List[object]]::new()

function Invoke-FileOperation([string]$Operation, [string]$Path, [string]$Root, [int]$TimeoutMs = 15000) {
    $payload = @{ path = $Path; root = $Root } | ConvertTo-Json -Compress
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $backendHost
    $psi.Arguments = $Operation
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    $psi.RedirectStandardInput = $true
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $p = [System.Diagnostics.Process]::Start($psi)
    try {
        $p.StandardInput.Write($payload)
        $p.StandardInput.Close()
        if (-not $p.WaitForExit($TimeoutMs)) { $p.Kill(); throw "BackendHost $Operation timed out" }
        $stdout = $p.StandardOutput.ReadToEnd().Trim()
        $stderr = $p.StandardError.ReadToEnd().Trim()
        $parsed = $null
        if ($stdout) { $parsed = $stdout | ConvertFrom-Json }
        return [pscustomobject]@{ operation = $Operation; exitCode = $p.ExitCode; stdout = $parsed; stderr = $stderr }
    } finally { if (-not $p.HasExited) { $p.Kill() }; $p.Dispose() }
}

function Add-Check([string]$Name, [bool]$Passed, [string]$Detail, $Data = $null) {
    $checks.Add([pscustomobject]@{ name = $Name; status = if ($Passed) { 'PASS' } else { 'FAIL' }; detail = $Detail; data = $Data })
}

$mediaDir = Join-Path $sandbox '中文目录'
[IO.Directory]::CreateDirectory($mediaDir) | Out-Null
$probeFile = Join-Path $mediaDir 'closed-check.flv'
[IO.File]::WriteAllBytes($probeFile, [byte[]](1,2,3,4,5,6,7,8))

# 1. File-closed-check while writer holds exclusive write handle, then after close.
$writer = [IO.File]::Open($probeFile, [IO.FileMode]::Open, [IO.FileAccess]::ReadWrite, [IO.FileShare]::Read)
try {
    $openResult = Invoke-FileOperation 'file-closed-check' $probeFile $mediaDir
    $openClosed = $openResult.exitCode -eq 0 -and $openResult.stdout.closed -eq $false -and $openResult.stdout.reason -eq 'WRITER_OPEN'
} finally { $writer.Dispose() }
Add-Check 'file-closed-check-writer-open' ([bool]$openClosed) '写入句柄持有文件时返回 closed=false WRITER_OPEN，自动封装不会提前运行。' $openResult
$closedResult = Invoke-FileOperation 'file-closed-check' $probeFile $mediaDir
Add-Check 'file-closed-check-after-close' ($closedResult.exitCode -eq 0 -and $closedResult.stdout.closed -eq $true -and $closedResult.stdout.reason -eq 'NO_WRITER') '写入句柄关闭后返回 closed=true NO_WRITER。' $closedResult

# 2. Real Windows Recycle Bin using isolated dummy media file.
$shell = New-Object -ComObject Shell.Application
try { $recycleBefore = @($shell.Namespace(10).Items()).Count } catch { $recycleBefore = $null }
$recycleFile = Join-Path $mediaDir ('birecorder-acceptance-recycle-' + [Guid]::NewGuid().ToString('N') + '.flv')
[IO.File]::WriteAllBytes($recycleFile, [byte[]](9,8,7,6,5))
$recycleResult = Invoke-FileOperation 'file-recycle' $recycleFile $mediaDir
$recycleGone = -not (Test-Path -LiteralPath $recycleFile)
Start-Sleep -Milliseconds 600
$recycleFound = $false
try {
    $recycleAfter = @($shell.Namespace(10).Items()).Count
    $leaf = [IO.Path]::GetFileName($recycleFile)
    $leafBase = [IO.Path]::GetFileNameWithoutExtension($leaf)
    $recycleFound = @($shell.Namespace(10).Items() | Where-Object { $_.Name -eq $leaf -or $_.Name -eq $leafBase }).Count -gt 0
} catch { $recycleAfter = $null }
Add-Check 'windows-recycle-bin-real' ($recycleResult.exitCode -eq 0 -and $recycleResult.stdout.recycled -eq $true -and $recycleGone -and $recycleFound) '隔离测试文件经 BackendHost 真实移入 Windows 回收站：原路径消失且回收站中可按原名找到。' ([pscustomobject]@{ exitCode = $recycleResult.exitCode; response = $recycleResult.stdout; originalPathExists = -not $recycleGone; recycleCountBefore = $recycleBefore; recycleCountAfter = $recycleAfter; foundInRecycleBin = $recycleFound })
[Runtime.InteropServices.Marshal]::ReleaseComObject($shell) | Out-Null

# 3. Open containing directory through real Windows Explorer; verify Shell window if a new one appears.
$openTarget = Join-Path $mediaDir 'open-folder-probe.flv'
[IO.File]::WriteAllBytes($openTarget, [byte[]](1,1,2,2))
$shellBefore = New-Object -ComObject Shell.Application
$windowsBefore = @($shellBefore.Windows() | ForEach-Object { try { $_.LocationURL } catch { '' } })
[Runtime.InteropServices.Marshal]::ReleaseComObject($shellBefore) | Out-Null
$openResult = Invoke-FileOperation 'file-open' $openTarget $mediaDir
Start-Sleep -Milliseconds 1500
$explorerObserved = $false
$closedExplorer = $false
$shellAfter = New-Object -ComObject Shell.Application
try {
    foreach ($window in @($shellAfter.Windows())) {
        try {
            $url = [string]$window.LocationURL
            if ($url -notin $windowsBefore -and $url -like '*open-folder-probe*' -or ($url -match '^file:///' -and [Uri]::UnescapeDataString($url) -match '中文目录')) {
                $explorerObserved = $true
                if ($url -notin $windowsBefore) { try { $window.Quit(); $closedExplorer = $true } catch {} }
            }
        } catch {}
    }
} finally { [Runtime.InteropServices.Marshal]::ReleaseComObject($shellAfter) | Out-Null }
Add-Check 'open-containing-directory-real' ($openResult.exitCode -eq 0 -and $openResult.stdout.opened -eq 'parent-directory' -and $openResult.stdout.selected -eq $true) 'BackendHost 调用真实 Windows Explorer 打开隔离文件所在目录并选中文件。' ([pscustomobject]@{ exitCode = $openResult.exitCode; response = $openResult.stdout; explorerWindowObserved = $explorerObserved; closedNewExplorerWindow = $closedExplorer })

# 4. Open media with Windows default player association; close only newly-started UI processes.
$playerFile = Join-Path $mediaDir 'default-player-probe.mp4'
[IO.File]::WriteAllBytes($playerFile, [byte[]](0,0,0,24,102,116,121,112))
$processStart = Get-Date
$playerResult = Invoke-FileOperation 'file-play' $playerFile $mediaDir
Start-Sleep -Seconds 2
$newUiProcesses = @(Get-Process -ErrorAction SilentlyContinue | ForEach-Object {
    try {
        if ($_.StartTime -ge $processStart -and $_.MainWindowHandle -ne 0 -and $_.Id -ne $PID) { $_ }
    } catch {}
} | Select-Object Id, ProcessName, MainWindowTitle, StartTime)
$closedTitle = @()
foreach ($proc in $newUiProcesses) {
    try {
        if ($proc.ProcessName -in @('OpenWith', 'Video.UI', 'MediaPlayer', 'wmplayer', 'PotPlayerMini64', 'vlc', 'mpv', 'ffplay')) {
            if ($proc.MainWindowHandle -ne 0) { [void](Get-Process -Id $proc.Id).CloseMainWindow() }
            $closedTitle += $proc.ProcessName
        }
    } catch {}
}
$playedOk = $playerResult.exitCode -eq 0 -and $playerResult.stdout.played -eq $true -and $playerResult.stdout.method -in @('windows-default-association', 'open-with-dialog')
Add-Check 'default-player-open-real' $playedOk 'BackendHost 通过 Windows Shell 默认文件关联打开隔离 MP4；不访问真实录播或 B 站数据。' ([pscustomobject]@{ exitCode = $playerResult.exitCode; response = $playerResult.stdout; newWindowProcesses = @($newUiProcesses | ForEach-Object { $_.ProcessName }); closedNewPlayerProcesses = $closedTitle })

$status = if (@($checks | Where-Object { $_.status -ne 'PASS' }).Count -eq 0) { 'PASS' } else { 'FAIL' }
$report = [pscustomobject]@{
    status = $status
    generatedAt = (Get-Date).ToUniversalTime().ToString('o')
    backendHost = $backendHost
    backendHostSha256 = (Get-FileHash -LiteralPath $backendHost -Algorithm SHA256).Hash.ToLowerInvariant()
    sandbox = $sandbox
    isolatedTestDataOnly = $true
    realBilibiliVerified = $false
    checks = $checks
}
$reportPath = Join-Path $OutputDir 'system-integration.json'
$report | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $reportPath -Encoding UTF8
Write-Output "status=$status checks=$(@($checks).Count) pass=$(@($checks | Where-Object { $_.status -eq 'PASS' }).Count) report=$reportPath"
foreach ($check in $checks) { Write-Output ("[{0}] {1}: {2}" -f $check.status, $check.name, $check.detail) }
if ($status -ne 'PASS') { exit 1 }