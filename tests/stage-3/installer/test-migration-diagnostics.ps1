[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$repoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../../..'))
$installerRoot = Join-Path $repoRoot 'project/birecorder-installer'
. (Join-Path $installerRoot 'common.ps1')
$runId = 'installer-docs-' + (Get-Date).ToUniversalTime().ToString('yyyyMMddTHHmmssfffZ') + '-' + [Guid]::NewGuid().ToString('N').Substring(0, 8)
$evidenceDir = Join-Path $PSScriptRoot ("results/$runId")
$sandbox = Join-Path $PSScriptRoot (".runtime/$runId")
$reportPath = Join-Path $evidenceDir 'installer-docs-results.json'
$researchLog = Join-Path $repoRoot ('research/stage-3/logs/installer-docs-tests-' + (Get-Date).ToUniversalTime().ToString('yyyyMMddTHHmmssfffZ') + '.log')
$researchReport = Join-Path $repoRoot ('research/stage-3/logs/installer-docs-tests-' + (Get-Date).ToUniversalTime().ToString('yyyyMMddTHHmmssfffZ') + '.json')
[IO.Directory]::CreateDirectory($evidenceDir) | Out-Null
[IO.Directory]::CreateDirectory($sandbox) | Out-Null
$script:Steps = [Collections.Generic.List[object]]::new()
$script:Commands = [Collections.Generic.List[object]]::new()
$script:CurrentStep = 'preflight'
$script:Status = 'FAIL'
$transcriptStarted = $false

function Add-Step([string]$Name, [string]$Status, $Data = $null, [int]$ExitCode = 0) {
    $script:Steps.Add([pscustomobject]@{ name = $Name; status = $Status; exitCode = $ExitCode; data = $Data })
    Write-Host "[$Status] $Name"
}

function Assert-True([bool]$Condition, [string]$Message) {
    if (-not $Condition) { throw $Message }
}

function Invoke-Recorded([string]$Name, [string]$FilePath, [string[]]$Arguments, [int]$ExpectedExitCode = 0) {
    $script:CurrentStep = $Name
    $previous = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        $output = & $FilePath @Arguments 2>&1
        $code = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $previous
    }
    $text = ($output | ForEach-Object { [string]$_ }) -join "`n"
    $script:Commands.Add([pscustomobject]@{ name = $Name; file = $FilePath; arguments = $Arguments; exitCode = $code })
    if ($code -ne $ExpectedExitCode) { throw "$Name exited $code; expected $ExpectedExitCode. Output: $text" }
    Add-Step $Name 'PASS' @{ expectedExitCode = $ExpectedExitCode; actualExitCode = $code; output = $text } $code
    return $text
}

function Invoke-Ps([string]$Name, [string]$Path, [string[]]$ScriptArguments, [int]$ExpectedExitCode = 0) {
    $arguments = @('-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', $Path) + $ScriptArguments
    return Invoke-Recorded $Name 'powershell.exe' $arguments $ExpectedExitCode
}

function Get-DataTreeHash([string]$Root) {
    $entries = @()
    Get-ChildItem -LiteralPath $Root -Recurse -Force -File | Sort-Object FullName | ForEach-Object {
        $relative = $_.FullName.Substring($Root.TrimEnd('\').Length + 1)
        $entries += $relative + '=' + (Get-BirecorderFileHash $_.FullName)
    }
    $sha = [Security.Cryptography.SHA256]::Create()
    try {
        $bytes = [Text.Encoding]::UTF8.GetBytes(($entries -join "`n"))
        return [BitConverter]::ToString($sha.ComputeHash($bytes)).Replace('-', '').ToLowerInvariant()
    } finally { $sha.Dispose() }
}

function New-TestPackage([string]$Root, [string]$Version) {
    if (Test-Path -LiteralPath $Root) { throw "Test package already exists: $Root" }
    [IO.Directory]::CreateDirectory($Root) | Out-Null
    Get-ChildItem -LiteralPath $installerRoot -Filter '*.ps1' -File | ForEach-Object {
        Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $Root $_.Name) -Force
    }
    $files = @(
        'app/birecorder-shell/birecorder-shell.exe',
        'app/birecorder-gateway/gateway.js',
        'app/birecorder-gateway/src/gateway.js',
        'app/birecorder-gateway/BackendHost/bin/Release/net8.0/BackendHost.dll',
        'app/birecorder-ui/dist-gateway/index.html',
        'app/birecorder-media/media-cli.mjs',
        'app/backend/BililiveRecorder.Cli.dll',
        'runtime/node.exe', 'runtime/dotnet.exe', 'runtime/ffmpeg/ffmpeg.exe'
    )
    foreach ($relative in $files) {
        $target = Join-Path $Root ($relative.Replace('/', '\'))
        [IO.Directory]::CreateDirectory((Split-Path -Parent $target)) | Out-Null
        [IO.File]::WriteAllText($target, ('test fixture: ' + $relative), (New-Object Text.UTF8Encoding($false)))
    }
    [IO.Directory]::CreateDirectory((Join-Path $Root 'runtime/shared/Microsoft.NETCore.App/8.0.0')) | Out-Null
    [IO.Directory]::CreateDirectory((Join-Path $Root 'runtime/shared/Microsoft.AspNetCore.App/8.0.0')) | Out-Null
    $manifest = [ordered]@{
        schemaVersion = 1; product = 'BiliRecorder'; version = $Version; platform = 'win-x64'
        builtUtc = [DateTime]::UtcNow.ToString('o'); entrypoint = 'app/birecorder-shell/birecorder-shell.exe'
        requirements = @{ nodeMajor = 20; dotnet = '8.0'; webView2 = 'test fixture' }
        upstream = @{ repository = 'https://github.com/BililiveRecorder/BililiveRecorder'; tag = 'v2.20.0'; commit = 'test-fixture' }
        toolVersions = @{}; inputs = @()
    }
    Write-BirecorderJson (Join-Path $Root 'manifest.json') $manifest
    $hashes = [ordered]@{}
    Get-ChildItem -LiteralPath $Root -Recurse -Force -File | Where-Object { $_.Name -notin @('manifest.json', 'sha256.json') } | ForEach-Object {
        $relative = $_.FullName.Substring($Root.TrimEnd('\').Length + 1).Replace('\', '/')
        $hashes[$relative] = @{ sha256 = (Get-BirecorderFileHash $_.FullName); size = $_.Length }
    }
    Write-BirecorderJson (Join-Path $Root 'sha256.json') ([ordered]@{ algorithm = 'SHA256'; generatedUtc = [DateTime]::UtcNow.ToString('o'); files = $hashes })
    [void](Assert-BirecorderPackageHashes $Root)
    return $Root
}

try {
    Start-Transcript -Path $researchLog -Append | Out-Null
    $transcriptStarted = $true
    Assert-True ($PSVersionTable.PSVersion.Major -eq 5) 'This test must run under Windows PowerShell 5.1.'
    Add-Step 'powershell-5.1' 'PASS' @{ version = $PSVersionTable.PSVersion.ToString(); os = [Environment]::OSVersion.ToString() }

    $installRoot = Join-Path $sandbox 'Migration Install'
    $dataDir = Join-Path $sandbox 'Migration Data'
    [IO.Directory]::CreateDirectory((Join-Path $installRoot 'app/1.0.0')) | Out-Null
    [IO.Directory]::CreateDirectory((Join-Path $dataDir 'runtime/recordings')) | Out-Null
    [IO.Directory]::CreateDirectory((Join-Path $dataDir 'recordings')) | Out-Null
    [IO.Directory]::CreateDirectory((Join-Path $dataDir 'logs')) | Out-Null
    Write-BirecorderJson (Join-Path $installRoot 'current.json') ([ordered]@{
        schemaVersion = 1; product = 'BiliRecorder'; version = '1.0.0'; installRoot = $installRoot; dataDir = $dataDir
    })
    Write-BirecorderJson (Join-Path $installRoot 'app/1.0.0/install-manifest.json') ([ordered]@{
        schemaVersion = 1; product = 'BiliRecorder'; version = '1.0.0'
    })
    $configPath = Join-Path $dataDir 'runtime/recordings/config.json'
    $configText = '{"global":{"cookie":"SESSDATA=MIGRATION-TEST-SECRET; bili_jct=MIGRATION-TEST-SECRET","token":"MIGRATION-TEST-TOKEN","workDirectory":"recordings"},"rooms":[]}'
    [IO.File]::WriteAllText($configPath, $configText, (New-Object Text.UTF8Encoding($false)))
    [IO.File]::WriteAllText((Join-Path $dataDir 'runtime/credentials.dpapi'), 'TEST-ONLY-DPAPI-PAYLOAD', (New-Object Text.UTF8Encoding($false)))
    [IO.File]::WriteAllText((Join-Path $dataDir 'logs/app.log'), '2026-11-29 INFO cookie=SESSDATA=LOG-TEST-SECRET; token=LOG-TEST-TOKEN user=test@example.invalid', (New-Object Text.UTF8Encoding($false)))
    [IO.File]::WriteAllText((Join-Path $dataDir 'recordings/private-media.bin'), 'MEDIA-MUST-NOT-BE-IN-DIAGNOSTICS', (New-Object Text.UTF8Encoding($false)))

    $script:CurrentStep = 'migration-dry-run'
    $beforeDryRun = Get-DataTreeHash $dataDir
    $dryOutput = Invoke-Ps 'migration-dry-run' (Join-Path $installerRoot 'migrate-data.ps1') @('-InstallRoot', $installRoot, '-DataDir', $dataDir, '-DryRun')
    $dryResult = $dryOutput | ConvertFrom-Json
    Assert-True ($dryResult.status -eq 'DRY_RUN') 'Dry-run did not report DRY_RUN.'
    Assert-True (-not (Test-Path -LiteralPath (Join-Path $dataDir 'data-manifest.json'))) 'Dry-run created data-manifest.json.'
    Assert-True (-not (Test-Path -LiteralPath (Join-Path $installRoot 'backups/data-migration'))) 'Dry-run created a backup.'
    Assert-True ((Get-DataTreeHash $dataDir) -eq $beforeDryRun) 'Dry-run changed data files.'

    $script:CurrentStep = 'migration-backup'
    $migrateOutput = Invoke-Ps 'migration-apply' (Join-Path $installerRoot 'migrate-data.ps1') @('-InstallRoot', $installRoot, '-DataDir', $dataDir)
    $migrateResult = $migrateOutput | ConvertFrom-Json
    Assert-True ($migrateResult.status -eq 'MIGRATED') 'Migration did not report MIGRATED.'
    Assert-True ($migrateResult.fromVersion -eq 0 -and $migrateResult.toVersion -eq 1) 'Unexpected migration version transition.'
    Assert-True (Test-Path -LiteralPath $migrateResult.backup.path) 'Migration backup is missing.'
    Assert-True ((Get-Content -LiteralPath (Join-Path $dataDir 'data-manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json).schemaVersion -eq 1) 'Data manifest was not written.'
    Assert-True (Test-Path -LiteralPath (Join-Path $dataDir 'logs/data-migration.log')) 'Migration log is missing.'
    $backupPath = $migrateResult.backup.path
    Test-BirecorderDataBackup -ArchivePath $backupPath | Out-Null

    $script:CurrentStep = 'migration-restore'
    $restoreDir = Join-Path $sandbox 'Migration Restored Data'
    Invoke-Ps 'migration-backup-restore' (Join-Path $installerRoot 'restore-data.ps1') @('-ArchivePath', $backupPath, '-DestinationDir', $restoreDir, '-RequireEmpty')
    Assert-True (-not (Test-Path -LiteralPath (Join-Path $restoreDir 'data-manifest.json'))) 'Pre-migration restore unexpectedly contains the new manifest.'
    Assert-True ((Get-FileHash -LiteralPath (Join-Path $restoreDir 'runtime/recordings/config.json') -Algorithm SHA256).Hash -eq (Get-FileHash -LiteralPath $configPath -Algorithm SHA256).Hash) 'Restored configuration hash differs.'

    $script:CurrentStep = 'migration-unknown-version'
    $futureManifest = Join-Path $dataDir 'data-manifest.json'
    Write-BirecorderJson $futureManifest ([ordered]@{ schemaVersion = 99; product = 'BiliRecorder'; kind = 'data'; migrationHistory = @() })
    $futureHash = (Get-FileHash -LiteralPath $futureManifest -Algorithm SHA256).Hash
    $backupCountBefore = @(Get-ChildItem -LiteralPath (Join-Path $installRoot 'backups/data-migration') -Filter '*.zip' -File).Count
    Invoke-Ps 'migration-refuses-newer-schema' (Join-Path $installerRoot 'migrate-data.ps1') @('-InstallRoot', $installRoot, '-DataDir', $dataDir) 3
    Assert-True ((Get-FileHash -LiteralPath $futureManifest -Algorithm SHA256).Hash -eq $futureHash) 'Rejected migration changed the future manifest.'
    $backupCountAfter = @(Get-ChildItem -LiteralPath (Join-Path $installRoot 'backups/data-migration') -Filter '*.zip' -File).Count
    Assert-True ($backupCountAfter -eq $backupCountBefore) 'Rejected migration created an unnecessary backup.'
    Write-BirecorderJson $futureManifest ([ordered]@{ schemaVersion = 1; product = 'BiliRecorder'; kind = 'data'; migrationHistory = @() })

    $script:CurrentStep = 'diagnostics-redaction'
    $diagnosticsDir = Join-Path $sandbox 'Diagnostics Output'
    $diagnosticsOutput = Invoke-Ps 'diagnostics-create' (Join-Path $installerRoot 'diagnostics.ps1') @('-InstallRoot', $installRoot, '-DataDir', $dataDir, '-OutputDirectory', $diagnosticsDir)
    $diagnosticsResult = $diagnosticsOutput | ConvertFrom-Json
    Assert-True ($diagnosticsResult.status -eq 'PASS') 'Diagnostics did not report PASS.'
    Assert-True ($diagnosticsResult.sha256 -match '^[0-9a-f]{64}$') 'Diagnostics SHA-256 is invalid.'
    Assert-True ((Get-BirecorderFileHash $diagnosticsResult.archivePath) -eq $diagnosticsResult.sha256) 'Diagnostics archive hash mismatch.'
    $archive = [IO.Compression.ZipFile]::OpenRead($diagnosticsResult.archivePath)
    $allText = New-Object Text.StringBuilder
    $entryNames = @()
    try {
        foreach ($entry in $archive.Entries) {
            $entryNames += $entry.FullName
            if ($entry.Length -eq 0) { continue }
            $reader = New-Object IO.StreamReader($entry.Open())
            try { [void]$allText.Append($reader.ReadToEnd()) } finally { $reader.Dispose() }
        }
    } finally { $archive.Dispose() }
    $diagnosticText = $allText.ToString()
    foreach ($sentinel in @('MIGRATION-TEST-SECRET', 'MIGRATION-TEST-TOKEN', 'LOG-TEST-SECRET', 'LOG-TEST-TOKEN', 'TEST-ONLY-DPAPI-PAYLOAD', 'MEDIA-MUST-NOT-BE-IN-DIAGNOSTICS', 'test@example.invalid')) {
        Assert-True (-not $diagnosticText.Contains($sentinel)) "Diagnostics leaked a test sentinel: $sentinel"
    }
    Assert-True (-not ($entryNames -match 'credentials\.dpapi|private-media\.bin|webview2-data')) 'Diagnostics included a prohibited file.'
    $archive = [IO.Compression.ZipFile]::OpenRead($diagnosticsResult.archivePath)
    try {
        $entry = $archive.GetEntry('configuration-keys.json')
        Assert-True ($null -ne $entry) 'configuration-keys.json is missing.'
        $reader = New-Object IO.StreamReader($entry.Open())
        try { $keysText = $reader.ReadToEnd() } finally { $reader.Dispose() }
    } finally { $archive.Dispose() }
    Assert-True ($keysText.Contains('global.cookie')) 'Configuration key names were not collected.'
    Assert-True (-not $keysText.Contains('MIGRATION-TEST-SECRET')) 'Configuration values leaked into key-name report.'

    $script:CurrentStep = 'installer-integration'
    $packageV1 = New-TestPackage (Join-Path $sandbox 'package-v1') '1.0.0'
    $packageV2 = New-TestPackage (Join-Path $sandbox 'package-v2') '1.1.0'
    $lifeInstall = Join-Path $sandbox 'Lifecycle Install'
    $lifeData = Join-Path $sandbox 'Lifecycle Data'
    $commonInstall = @('-InstallRoot', $lifeInstall, '-DataDir', $lifeData, '-NoRegister', '-NoShortcuts')
    Invoke-Ps 'fixture-install-v1' (Join-Path $installerRoot 'install.ps1') (@('-PackagePath', $packageV1) + $commonInstall)
    Assert-True (Test-Path -LiteralPath (Join-Path $lifeInstall 'diagnostics/diagnostics.ps1')) 'Install did not retain diagnostics.ps1.'
    [IO.File]::WriteAllText((Join-Path $lifeData 'legacy-settings.json'), '{"theme":"dark"}', (New-Object Text.UTF8Encoding($false)))
    $upgradeOutput = Invoke-Ps 'fixture-upgrade-v2-with-migration' (Join-Path $installerRoot 'install.ps1') (@('-PackagePath', $packageV2) + $commonInstall)
    $upgradeResult = $upgradeOutput | ConvertFrom-Json
    Assert-True ($upgradeResult.version -eq '1.1.0') 'Fixture upgrade did not select v2.'
    Assert-True ($upgradeResult.migration.status -eq 'MIGRATED') 'Upgrade did not invoke data migration.'
    Assert-True (Test-Path -LiteralPath (Join-Path $lifeData 'data-manifest.json')) 'Upgrade migration did not create the data manifest.'
    $oldVersionExists = Test-Path -LiteralPath (Join-Path $lifeInstall 'app/1.0.0') -PathType Container
    Assert-True $oldVersionExists 'Upgrade removed the previous application version.'
    Invoke-Ps 'fixture-uninstall-preserves-diagnostics' (Join-Path $installerRoot 'uninstall.ps1') $commonInstall
    Assert-True (Test-Path -LiteralPath (Join-Path $lifeInstall 'diagnostics/diagnostics.ps1')) 'Uninstall did not preserve diagnostics.ps1.'
    Assert-True (Test-Path -LiteralPath (Join-Path $lifeInstall 'diagnostics/last-install.json')) 'Uninstall did not preserve diagnostic installation context.'
    Assert-True (-not (Test-Path -LiteralPath (Join-Path $lifeInstall 'current.json'))) 'Uninstall left current.json.'
    Assert-True (Test-Path -LiteralPath (Join-Path $lifeData 'legacy-settings.json')) 'Uninstall did not preserve user data.'
    $retainedScript = Join-Path $lifeInstall 'diagnostics/diagnostics.ps1'
    $retainedArguments = @('-OutputDirectory', (Join-Path $sandbox 'Retained Diagnostics'))
    $retainedOutput = Invoke-Ps 'retained-diagnostics-after-uninstall' $retainedScript $retainedArguments
    $retainedResult = $retainedOutput | ConvertFrom-Json
    Assert-True ($retainedResult.status -eq 'PASS' -and $retainedResult.version -eq '1.1.0') 'Retained diagnostics could not use last-install context.'

    $script:Status = 'PASS'
    Add-Step 'overall' 'PASS' @{ sandbox = $sandbox; realBilibiliAccessed = $false; realCredentialsUsed = $false }
} catch {
    $script:Status = 'FAIL'
    Add-Step $script:CurrentStep 'FAIL' @{ error = $_.Exception.ToString() } 1
} finally {
    $report = [ordered]@{
        schemaVersion = 1; suite = 'BiliRecorder installer migration and diagnostics'; status = $script:Status
        startedContext = [ordered]@{ runId = $runId; powershell = $PSVersionTable.PSVersion.ToString(); os = [Environment]::OSVersion.ToString() }
        sandbox = $sandbox; evidenceDirectory = $evidenceDir; realBilibiliAccessed = $false; realCredentialsUsed = $false
        steps = $script:Steps; commands = $script:Commands; log = $researchLog; completedUtc = [DateTime]::UtcNow.ToString('o')
    }
    $json = ConvertTo-Json $report -Depth 40
    [IO.File]::WriteAllText($reportPath, $json, (New-Object Text.UTF8Encoding($false)))
    [IO.File]::WriteAllText($researchReport, $json, (New-Object Text.UTF8Encoding($false)))
    Write-Host "Report: $reportPath"
    Write-Host "Research report: $researchReport"
    if ($transcriptStarted) { Stop-Transcript | Out-Null }
    if ($script:Status -ne 'PASS') { exit 1 }
    exit 0
}
