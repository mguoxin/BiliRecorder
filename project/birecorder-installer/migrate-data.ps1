[CmdletBinding()]
param(
    [string]$InstallRoot = $(if ($env:LOCALAPPDATA) { Join-Path $env:LOCALAPPDATA 'BiliRecorder' } else { throw 'LOCALAPPDATA is not set; specify -InstallRoot.' }),
    [string]$DataDir,
    [string]$BackupDirectory,
    [switch]$DryRun
)

. (Join-Path $PSScriptRoot 'common.ps1')
$script:MigrationExitCode = 1
try {
    $InstallRoot = Get-BirecorderFullPath $InstallRoot
    $currentPath = Join-Path $InstallRoot 'current.json'
    $current = $null
    if (Test-Path -LiteralPath $currentPath -PathType Leaf) {
        $current = Read-BirecorderJson $currentPath
        if ($current.product -ne 'BiliRecorder') { throw 'current.json is not a BiliRecorder installation state.' }
    }
    if (-not $DataDir -and $current -and $current.dataDir) { $DataDir = [string]$current.dataDir }
    if (-not $DataDir) {
        $DataDir = $(if ($env:DOCUMENTS) { Join-Path $env:DOCUMENTS 'BiliRecorder' } elseif ($env:USERPROFILE) { Join-Path $env:USERPROFILE 'Documents\BiliRecorder' } else { $null })
    }
    if (-not $DataDir) { throw 'DataDir is required when current.json does not contain a data directory.' }
    $DataDir = Get-BirecorderFullPath $DataDir
    if ($DataDir -eq [IO.Path]::GetPathRoot($DataDir)) { throw 'Refusing to migrate a drive root as DataDir.' }
    if (-not (Test-Path -LiteralPath $DataDir -PathType Container)) { throw "Data directory not found: $DataDir" }

    $manifestPath = Join-Path $DataDir 'data-manifest.json'
    $fromVersion = 0
    $existingManifest = $null
    if (Test-Path -LiteralPath $manifestPath -PathType Leaf) {
        $existingManifest = Read-BirecorderJson $manifestPath
        if ($existingManifest.product -ne 'BiliRecorder' -or $existingManifest.kind -ne 'data') {
            throw 'data-manifest.json is not a BiliRecorder data manifest.'
        }
        $parsedVersion = 0
        if (-not [int]::TryParse([string]$existingManifest.schemaVersion, [ref]$parsedVersion)) {
            throw 'data-manifest.json has an invalid schemaVersion.'
        }
        $fromVersion = $parsedVersion
    }

    $supportedVersion = 1
    if ($fromVersion -gt $supportedVersion) {
        $script:MigrationExitCode = 3
        throw "DATA-VERSION: data schema $fromVersion is newer than supported schema $supportedVersion; refusing silent downgrade."
    }
    if ($fromVersion -lt 0) { throw 'data-manifest.json has a negative schemaVersion.' }

    $packageVersion = $null
    if ($current -and $current.version) {
        $packageVersion = [string]$current.version
        $installManifestPath = Join-Path (Join-Path (Join-Path $InstallRoot 'app') $packageVersion) 'install-manifest.json'
        if (Test-Path -LiteralPath $installManifestPath -PathType Leaf) {
            $installManifest = Read-BirecorderJson $installManifestPath
            if ($installManifest.product -eq 'BiliRecorder') { $packageVersion = [string]$installManifest.version }
        }
    }

    if ($fromVersion -eq $supportedVersion) {
        $result = [ordered]@{
            status = 'NOOP'; operation = 'migrate-data'; dryRun = [bool]$DryRun
            dataDir = $DataDir; fromVersion = $fromVersion; toVersion = $supportedVersion
            packageVersion = $packageVersion; changed = $false; backup = $null; manifest = $manifestPath
            completedUtc = [DateTime]::UtcNow.ToString('o')
        }
        Write-Output (ConvertTo-Json $result -Depth 8)
        exit 0
    }

    $plan = @(
        'Validate current.json and data-manifest.json without changing configuration values.',
        'Create and verify a complete data backup outside DataDir.',
        'Create data-manifest.json at schema version 1 and append logs/data-migration.log.'
    )
    if ($DryRun) {
        $result = [ordered]@{
            status = 'DRY_RUN'; operation = 'migrate-data'; dryRun = $true
            dataDir = $DataDir; fromVersion = $fromVersion; toVersion = $supportedVersion
            packageVersion = $packageVersion; changed = $false; backup = $null
            plannedSteps = $plan; manifest = $manifestPath; completedUtc = [DateTime]::UtcNow.ToString('o')
        }
        Write-Output (ConvertTo-Json $result -Depth 8)
        exit 0
    }

    if (-not $BackupDirectory) { $BackupDirectory = Join-Path $InstallRoot 'backups/data-migration' }
    $BackupDirectory = Get-BirecorderFullPath $BackupDirectory
    if (Test-BirecorderPathWithin $BackupDirectory $DataDir) { throw 'Migration backup directory cannot be inside DataDir.' }
    $backup = New-BirecorderDataBackup $DataDir $BackupDirectory 'BiliRecorder-pre-migration'

    $now = [DateTime]::UtcNow.ToString('o')
    $history = @()
    if ($existingManifest -and $existingManifest.migrationHistory) { $history = @($existingManifest.migrationHistory) }
    $history += [ordered]@{
        fromVersion = $fromVersion; toVersion = $supportedVersion; migratedUtc = $now
        packageVersion = $packageVersion; strategy = 'adopt-legacy-data-without-rewriting-user-config'; backup = $backup.path
    }
    $manifest = [ordered]@{
        schemaVersion = $supportedVersion; product = 'BiliRecorder'; kind = 'data'
        createdAtUtc = $(if ($existingManifest -and $existingManifest.createdAtUtc) { [string]$existingManifest.createdAtUtc } else { $now })
        updatedAtUtc = $now; migrationHistory = $history
    }
    $temporaryManifest = Join-Path $DataDir ('.data-manifest-' + [Guid]::NewGuid().ToString('N') + '.tmp')
    Write-BirecorderJson $temporaryManifest $manifest
    Move-Item -LiteralPath $temporaryManifest -Destination $manifestPath -Force

    $logDirectory = Join-Path $DataDir 'logs'
    [IO.Directory]::CreateDirectory($logDirectory) | Out-Null
    $logPath = Join-Path $logDirectory 'data-migration.log'
    $logEntry = '{0} status=MIGRATED from={1} to={2} package={3} backup={4} manifestSha256={5}' -f `
        $now, $fromVersion, $supportedVersion, $(if ($packageVersion) { $packageVersion } else { 'unknown' }), $backup.path, (Get-BirecorderFileHash $manifestPath)
    [IO.File]::AppendAllText($logPath, $logEntry + [Environment]::NewLine, (New-Object Text.UTF8Encoding($false)))

    $result = [ordered]@{
        status = 'MIGRATED'; operation = 'migrate-data'; dryRun = $false
        dataDir = $DataDir; fromVersion = $fromVersion; toVersion = $supportedVersion
        packageVersion = $packageVersion; changed = $true; backup = $backup; manifest = $manifestPath
        log = $logPath; completedUtc = [DateTime]::UtcNow.ToString('o')
    }
    Write-Output (ConvertTo-Json $result -Depth 10)
    exit 0
} catch {
    Write-Error ("DATA MIGRATION FAILED: " + $_.Exception.Message) -ErrorAction Continue
    exit $script:MigrationExitCode
}
