[CmdletBinding()]
param(
    [string]$InstallRoot = $(if ($env:LOCALAPPDATA) { Join-Path $env:LOCALAPPDATA 'BiliRecorder' } else { throw 'LOCALAPPDATA is not set; specify -InstallRoot.' }),
    [string]$DataDir,
    [string]$ShortcutRoot = $(if ($env:APPDATA) { Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\BiliRecorder' } else { $null }),
    [string]$DesktopShortcutDir = $(if ($env:USERPROFILE) { Join-Path $env:USERPROFILE 'Desktop' } else { $null }),
    [switch]$NoRegister,
    [switch]$NoShortcuts,
    [switch]$RemoveData,
    [switch]$ConfirmRemoveData
)

. (Join-Path $PSScriptRoot 'common.ps1')
try {
    $InstallRoot = Get-BirecorderFullPath $InstallRoot
    if ($InstallRoot -eq [IO.Path]::GetPathRoot($InstallRoot)) { throw 'Refusing to uninstall a drive root.' }
    $currentPath = Join-Path $InstallRoot 'current.json'
    if (-not (Test-Path -LiteralPath $currentPath -PathType Leaf)) { throw "No BiliRecorder installation state found under $InstallRoot" }
    $current = Read-BirecorderJson $currentPath
    if (-not $PSBoundParameters.ContainsKey('DataDir')) { $DataDir = [string]$current.dataDir }
    if (-not $PSBoundParameters.ContainsKey('ShortcutRoot') -and $current.PSObject.Properties.Name -contains 'shortcutRoot') { $ShortcutRoot = [string]$current.shortcutRoot }
    if (-not $PSBoundParameters.ContainsKey('DesktopShortcutDir') -and $current.PSObject.Properties.Name -contains 'desktopShortcutDir') { $DesktopShortcutDir = [string]$current.desktopShortcutDir }
    if ([string]::IsNullOrWhiteSpace($DataDir)) { throw 'Installed DataDir is missing; specify -DataDir.' }
    $DataDir = Get-BirecorderFullPath $DataDir
    if ($RemoveData -and -not $ConfirmRemoveData) {
        throw '-RemoveData requires -ConfirmRemoveData. No files were changed.'
    }
    if ($RemoveData) {
        $forbidden = @([IO.Path]::GetPathRoot($DataDir), $env:USERPROFILE, [Environment]::GetFolderPath('MyDocuments'), $InstallRoot) |
            Where-Object { $_ -and (Get-BirecorderFullPath $_) }
        foreach ($path in $forbidden) {
            if ($DataDir.Equals((Get-BirecorderFullPath $path).TrimEnd('\'), [StringComparison]::OrdinalIgnoreCase)) {
                throw "Refusing to remove protected data path: $DataDir"
            }
        }
        if (Test-BirecorderPathWithin $InstallRoot $DataDir) { throw 'InstallRoot is inside DataDir; a safe external backup cannot be created. No files were changed.' }
    }
    Assert-BirecorderNotRunning $InstallRoot

    $dataBackup = $null
    if ($RemoveData -and (Test-Path -LiteralPath $DataDir -PathType Container)) {
        # This must complete and verify before shortcuts, registration or program files are touched.
        $dataBackup = New-BirecorderDataBackup $DataDir (Join-Path $InstallRoot 'backups/data') 'BiliRecorder-uninstall-data'
    }

    if (-not $NoShortcuts) { Remove-BirecorderShortcuts $ShortcutRoot $DesktopShortcutDir }
    if (-not $NoRegister) { Remove-BirecorderUninstallRegistration }
    $diagnosticsDestination = Join-Path $InstallRoot 'diagnostics'
    [IO.Directory]::CreateDirectory($diagnosticsDestination) | Out-Null
    foreach ($script in @('common.ps1', 'diagnostics.ps1')) {
        $source = Join-Path $PSScriptRoot $script
        if (Test-Path -LiteralPath $source -PathType Leaf) {
            Copy-Item -LiteralPath $source -Destination (Join-Path $diagnosticsDestination $script) -Force
        }
    }
    Write-BirecorderJson (Join-Path $diagnosticsDestination 'last-install.json') ([ordered]@{
        schemaVersion = 1; product = 'BiliRecorder'; version = [string]$current.version; installRoot = $InstallRoot; dataDir = $DataDir
        uninstalledUtc = [DateTime]::UtcNow.ToString('o'); source = 'uninstall'; dataPreserved = -not $RemoveData
    })
    foreach ($path in @((Join-Path $InstallRoot 'app'), (Join-Path $InstallRoot 'installer'), $currentPath)) {
        if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path -Recurse -Force }
    }
    $dataRemoved = $false
    if ($RemoveData -and (Test-Path -LiteralPath $DataDir -PathType Container)) {
        Remove-Item -LiteralPath $DataDir -Recurse -Force
        $dataRemoved = $true
    }
    $result = [ordered]@{
        status = 'PASS'; operation = 'uninstall'; installRoot = $InstallRoot; version = [string]$current.version
        dataPreserved = -not $RemoveData; dataRemoved = $dataRemoved; dataBackup = $dataBackup; backupsPreserved = $true
        diagnosticsTool = (Join-Path $diagnosticsDestination 'diagnostics.ps1'); diagnosticsPreserved = $true
    }
    Write-Output (ConvertTo-Json $result -Depth 8)
    exit 0
} catch {
    Write-Error ("UNINSTALL FAILED: " + $_.Exception.Message)
    exit 1
}
