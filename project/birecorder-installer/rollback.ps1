[CmdletBinding()]
param(
    [string]$InstallRoot = $(if ($env:LOCALAPPDATA) { Join-Path $env:LOCALAPPDATA 'BiliRecorder' } else { throw 'LOCALAPPDATA is not set; specify -InstallRoot.' }),
    [string]$DataDir,
    [string]$BackupPath,
    [string]$ShortcutRoot = $(if ($env:APPDATA) { Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\BiliRecorder' } else { $null }),
    [string]$DesktopShortcutDir = $(if ($env:USERPROFILE) { Join-Path $env:USERPROFILE 'Desktop' } else { $null }),
    [switch]$NoRegister,
    [switch]$NoShortcuts
)

. (Join-Path $PSScriptRoot 'common.ps1')
$stagingRoot = $null
try {
    $InstallRoot = Get-BirecorderFullPath $InstallRoot
    if ($InstallRoot -eq [IO.Path]::GetPathRoot($InstallRoot)) { throw 'Refusing to use a drive root as InstallRoot.' }
    $currentPath = Join-Path $InstallRoot 'current.json'
    if (-not (Test-Path -LiteralPath $currentPath -PathType Leaf)) { throw "No BiliRecorder installation state found under $InstallRoot" }
    $current = Read-BirecorderJson $currentPath
    if (-not $PSBoundParameters.ContainsKey('DataDir')) { $DataDir = [string]$current.dataDir }
    if (-not $PSBoundParameters.ContainsKey('ShortcutRoot') -and $current.shortcutRoot) { $ShortcutRoot = [string]$current.shortcutRoot }
    if (-not $PSBoundParameters.ContainsKey('DesktopShortcutDir') -and $current.desktopShortcutDir) { $DesktopShortcutDir = [string]$current.desktopShortcutDir }
    if ([string]::IsNullOrWhiteSpace($DataDir)) { throw 'Installed DataDir is missing; specify -DataDir.' }
    $DataDir = Get-BirecorderFullPath $DataDir
    Assert-BirecorderNotRunning $InstallRoot

    if ($BackupPath) {
        $selectedPath = Get-BirecorderFullPath $BackupPath
        if (-not (Test-BirecorderPathWithin $selectedPath (Join-Path $InstallRoot 'backups/app'))) { throw 'BackupPath must be inside InstallRoot/backups/app.' }
    } else {
        $indexPath = Join-Path $InstallRoot 'backups/rollback.json'
        if (-not (Test-Path -LiteralPath $indexPath -PathType Leaf)) { throw 'No application rollback backup is available.' }
        $records = @(Read-BirecorderJson $indexPath | Where-Object { Test-Path -LiteralPath $_.path -PathType Container } | Sort-Object createdUtc)
        if ($records.Count -eq 0) { throw 'No valid application rollback backup is available.' }
        $selectedRecord = $records[-1]
        $selectedPath = [string]$selectedRecord.path
    }
    $backupManifest = Assert-BirecorderAppBackup $selectedPath
    $version = [string]$backupManifest.version
    if ($version -notmatch '^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$') { throw 'Backup contains an unsafe version.' }
    $sourceApp = Join-Path $selectedPath 'app'
    if (-not (Test-Path -LiteralPath (Join-Path $sourceApp 'birecorder-shell/birecorder-shell.exe') -PathType Leaf)) { throw 'Backup application entry point is missing.' }

    $stagingRoot = Join-Path $InstallRoot ('.rollback-' + [Guid]::NewGuid().ToString('N'))
    $candidate = Join-Path $stagingRoot $version
    Copy-Item -LiteralPath $sourceApp -Destination $candidate -Recurse -Force
    if (-not (Test-Path -LiteralPath (Join-Path $candidate 'birecorder-shell/birecorder-shell.exe') -PathType Leaf)) { throw 'Rollback staging is incomplete.' }

    $currentVersion = [string]$current.version
    $currentVersionRoot = Join-Path (Join-Path $InstallRoot 'app') $currentVersion
    $safetyBackup = $null
    if (Test-Path -LiteralPath $currentVersionRoot -PathType Container) {
        $safetyBackup = New-BirecorderAppBackup $currentVersionRoot $currentVersion $InstallRoot
    }
    $target = Join-Path (Join-Path $InstallRoot 'app') $version
    [IO.Directory]::CreateDirectory((Join-Path $InstallRoot 'app')) | Out-Null
    if (Test-Path -LiteralPath $target) { Remove-Item -LiteralPath $target -Recurse -Force }
    Move-Item -LiteralPath $candidate -Destination $target

    $state = [ordered]@{
        schemaVersion = 1; product = 'BiliRecorder'; version = $version; installRoot = $InstallRoot; dataDir = $DataDir
        installedUtc = [DateTime]::UtcNow.ToString('o'); rolledBackFrom = $currentVersion; rollbackBackup = $selectedPath
        packageArchive = $current.packageArchive; packageArchiveSha256 = $current.packageArchiveSha256
        previousBackup = $safetyBackup; webView2 = $current.webView2
    }
    if ($current.shortcutRoot) { $state['shortcutRoot'] = [string]$current.shortcutRoot }
    if ($current.desktopShortcutDir) { $state['desktopShortcutDir'] = [string]$current.desktopShortcutDir }
    Write-BirecorderJson $currentPath $state
    if (-not $NoShortcuts) { Set-BirecorderShortcuts $InstallRoot $version $DataDir $ShortcutRoot $DesktopShortcutDir }
    $registrationKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\BiliRecorder'
    if (-not $NoRegister -and (Test-Path -LiteralPath $registrationKey)) { Set-BirecorderUninstallRegistration $InstallRoot $version $DataDir }
    $result = [ordered]@{
        status = 'PASS'; operation = 'rollback'; version = $version; rolledBackFrom = $currentVersion
        backupPath = $selectedPath; safetyBackup = $safetyBackup; dataDir = $DataDir; shortcutsUpdated = -not $NoShortcuts
    }
    Write-Output (ConvertTo-Json $result -Depth 8)
    exit 0
} catch {
    Write-Error ("ROLLBACK FAILED: " + $_.Exception.Message)
    exit 1
} finally {
    if ($stagingRoot -and (Test-Path -LiteralPath $stagingRoot)) {
        Remove-Item -LiteralPath $stagingRoot -Recurse -Force -ErrorAction SilentlyContinue
    }
}
