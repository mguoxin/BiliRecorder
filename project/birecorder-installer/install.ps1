[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$PackagePath,
    [string]$InstallRoot = $(if ($env:LOCALAPPDATA) { Join-Path $env:LOCALAPPDATA 'BiliRecorder' } else { throw 'LOCALAPPDATA is not set; specify -InstallRoot.' }),
    [string]$DataDir = $(if ($env:DOCUMENTS) { Join-Path $env:DOCUMENTS 'BiliRecorder' } elseif ($env:USERPROFILE) { Join-Path $env:USERPROFILE 'Documents\BiliRecorder' } else { throw 'Documents path is unavailable; specify -DataDir.' }),
    [string]$ShortcutRoot = $(if ($env:APPDATA) { Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\BiliRecorder' } else { throw 'APPDATA is not set; specify -ShortcutRoot or -NoShortcuts.' }),
    [string]$DesktopShortcutDir = $(if ($env:USERPROFILE) { Join-Path $env:USERPROFILE 'Desktop' } else { throw 'USERPROFILE is not set; specify -DesktopShortcutDir or -NoShortcuts.' }),
    [switch]$NoRegister,
    [switch]$NoShortcuts
)

. (Join-Path $PSScriptRoot 'common.ps1')
$stagingRoot = $null
try {
    $InstallRoot = Get-BirecorderFullPath $InstallRoot
    $DataDir = Get-BirecorderFullPath $DataDir
    if ($InstallRoot -eq [IO.Path]::GetPathRoot($InstallRoot)) { throw 'Refusing to use a drive root as InstallRoot.' }
    if ($DataDir -eq [IO.Path]::GetPathRoot($DataDir)) { throw 'Refusing to use a drive root as DataDir.' }
    if (Test-BirecorderPathWithin $DataDir (Join-Path $InstallRoot 'app')) { throw 'DataDir cannot be inside the versioned application directory.' }
    Assert-BirecorderNotRunning $InstallRoot
    [IO.Directory]::CreateDirectory($InstallRoot) | Out-Null
    $stagingRoot = Join-Path $InstallRoot ('.package-' + [Guid]::NewGuid().ToString('N'))
    $packageRoot = Expand-BirecorderPackage $PackagePath $stagingRoot
    $manifest = Assert-BirecorderPackageHashes $packageRoot
    $version = [string]$manifest.version
    $versionRoot = Join-Path (Join-Path $InstallRoot 'app') $version
    $currentPath = Join-Path $InstallRoot 'current.json'
    $previousBackup = $null
    $migration = $null

    if (Test-Path -LiteralPath $currentPath -PathType Leaf) {
        $current = Read-BirecorderJson $currentPath
        $previousVersion = [string]$current.version
        $migrationDataDir = if ($current.dataDir) { [string]$current.dataDir } else { $DataDir }
        if (Test-Path -LiteralPath $migrationDataDir -PathType Container) {
            $migrationScript = Join-Path $packageRoot 'migrate-data.ps1'
            if (Test-Path -LiteralPath $migrationScript -PathType Leaf) {
                $migrationArguments = @('-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', $migrationScript, '-InstallRoot', $InstallRoot, '-DataDir', $migrationDataDir)
                $previousErrorPreference = $ErrorActionPreference
                $ErrorActionPreference = 'Continue'
                try {
                    $migrationOutput = & powershell.exe @migrationArguments 2>&1
                    $migrationExitCode = $LASTEXITCODE
                } finally {
                    $ErrorActionPreference = $previousErrorPreference
                }
                if ($migrationExitCode -ne 0) {
                    throw "Data migration failed before installation (exit $migrationExitCode): $($migrationOutput -join ' ')"
                }
                $migrationText = ($migrationOutput | ForEach-Object { [string]$_ }) -join "`n"
                $migration = $migrationText | ConvertFrom-Json
            } else {
                $migration = [ordered]@{ status = 'SKIPPED'; reason = 'package-does-not-include-migration-tool' }
            }
        }
        $previousRoot = Join-Path (Join-Path $InstallRoot 'app') $previousVersion
        if (Test-Path -LiteralPath $previousRoot -PathType Container) {
            $previousBackup = New-BirecorderAppBackup $previousRoot $previousVersion $InstallRoot
        }
    } elseif (Test-Path -LiteralPath $versionRoot -PathType Container) {
        $previousBackup = New-BirecorderAppBackup $versionRoot $version $InstallRoot
    }
    if ($currentPath -and (Test-Path -LiteralPath $currentPath -PathType Leaf) -and (Test-Path -LiteralPath $versionRoot -PathType Container)) {
        $stateBeforeInstall = Read-BirecorderJson $currentPath
        if ([string]$stateBeforeInstall.version -ne $version) {
            # Downgrades/reinstalls must not discard an already retained target version without a backup.
            [void](New-BirecorderAppBackup $versionRoot $version $InstallRoot)
        }
    }

    $candidateRoot = Join-Path $InstallRoot ('.installing-' + [Guid]::NewGuid().ToString('N'))
    [IO.Directory]::CreateDirectory($candidateRoot) | Out-Null
    try {
        $candidateApp = Join-Path $candidateRoot 'app'
        Copy-Item -LiteralPath (Join-Path $packageRoot 'app') -Destination $candidateApp -Recurse -Force
        Copy-Item -LiteralPath (Join-Path $packageRoot 'runtime') -Destination (Join-Path $candidateApp 'runtime') -Recurse -Force
        Copy-Item -LiteralPath (Join-Path $packageRoot 'manifest.json') -Destination (Join-Path $candidateApp 'install-manifest.json') -Force
        Copy-Item -LiteralPath (Join-Path $packageRoot 'sha256.json') -Destination (Join-Path $candidateApp 'install-sha256.json') -Force
        if (-not (Test-Path -LiteralPath (Join-Path $candidateApp 'birecorder-shell/birecorder-shell.exe') -PathType Leaf)) {
            throw 'Staged application entry point is missing.'
        }
        [IO.Directory]::CreateDirectory((Join-Path $InstallRoot 'app')) | Out-Null
        if (Test-Path -LiteralPath $versionRoot) { Remove-Item -LiteralPath $versionRoot -Recurse -Force }
        Move-Item -LiteralPath $candidateApp -Destination $versionRoot
    } catch {
        if (Test-Path -LiteralPath $candidateRoot) { Remove-Item -LiteralPath $candidateRoot -Recurse -Force }
        throw
    }

    $installerDestination = Join-Path $InstallRoot 'installer'
    [IO.Directory]::CreateDirectory($installerDestination) | Out-Null
    foreach ($script in @('common.ps1', 'install.ps1', 'uninstall.ps1', 'rollback.ps1', 'backup-data.ps1', 'restore-data.ps1', 'migrate-data.ps1', 'diagnostics.ps1')) {
        $source = Join-Path $packageRoot $script
        if (Test-Path -LiteralPath $source -PathType Leaf) {
            Copy-Item -LiteralPath $source -Destination (Join-Path $installerDestination $script) -Force
        }
    }
    $diagnosticsDestination = Join-Path $InstallRoot 'diagnostics'
    [IO.Directory]::CreateDirectory($diagnosticsDestination) | Out-Null
    foreach ($script in @('common.ps1', 'diagnostics.ps1')) {
        $source = Join-Path $packageRoot $script
        if (Test-Path -LiteralPath $source -PathType Leaf) {
            Copy-Item -LiteralPath $source -Destination (Join-Path $diagnosticsDestination $script) -Force
        }
    }
    $diagnosticsTool = Join-Path $diagnosticsDestination 'diagnostics.ps1'
    if (-not (Test-Path -LiteralPath $diagnosticsTool -PathType Leaf)) { $diagnosticsTool = $null }
    foreach ($directory in @($DataDir, (Join-Path $DataDir 'runtime'), (Join-Path $DataDir 'logs'), (Join-Path $DataDir 'recordings'))) {
        [IO.Directory]::CreateDirectory($directory) | Out-Null
    }
    $webView2 = Get-BirecorderWebView2Status
    $state = [ordered]@{
        schemaVersion = 1; product = 'BiliRecorder'; version = $version; installRoot = $InstallRoot; dataDir = $DataDir
        installedUtc = [DateTime]::UtcNow.ToString('o'); packageArchive = (Get-BirecorderFullPath $PackagePath)
        packageArchiveSha256 = $(if (Test-Path -LiteralPath $PackagePath -PathType Leaf) { Get-BirecorderFileHash $PackagePath } else { $null })
        previousBackup = $previousBackup; webView2 = $webView2
    }
    if (-not $NoShortcuts) {
        $state['shortcutRoot'] = Get-BirecorderFullPath $ShortcutRoot
        $state['desktopShortcutDir'] = Get-BirecorderFullPath $DesktopShortcutDir
    }
    Write-BirecorderJson $currentPath $state
    Write-BirecorderJson (Join-Path $diagnosticsDestination 'last-install.json') ([ordered]@{
        schemaVersion = 1; product = 'BiliRecorder'; version = $version; installRoot = $InstallRoot; dataDir = $DataDir
        installedUtc = [DateTime]::UtcNow.ToString('o'); source = 'install'
    })
    if (-not $NoShortcuts) {
        Set-BirecorderShortcuts $InstallRoot $version $DataDir $ShortcutRoot $DesktopShortcutDir
    }
    if (-not $NoRegister) { Set-BirecorderUninstallRegistration $InstallRoot $version $DataDir }

    $result = [ordered]@{
        status = 'PASS'; operation = 'install'; version = $version; installRoot = $InstallRoot; dataDir = $DataDir
        executable = (Join-Path $versionRoot 'birecorder-shell/birecorder-shell.exe'); registered = -not $NoRegister
        shortcutsCreated = -not $NoShortcuts; previousBackup = $previousBackup; webView2 = $webView2
        migration = $migration; diagnosticsTool = $diagnosticsTool
    }
    Write-Output (ConvertTo-Json $result -Depth 8)
    if ($webView2.status -ne 'PRESENT') { Write-Warning $webView2.message }
    exit 0
} catch {
    Write-Error ("INSTALL FAILED: " + $_.Exception.Message + "`n" + $_.ScriptStackTrace)
    exit 1
} finally {
    if ($stagingRoot -and (Test-Path -LiteralPath $stagingRoot)) {
        Remove-Item -LiteralPath $stagingRoot -Recurse -Force -ErrorAction SilentlyContinue
    }
}
