[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$PackageV1,
    [Parameter(Mandatory = $true)][string]$PackageV2,
    [string]$SandboxRoot,
    [string]$EvidenceDir
)

$ErrorActionPreference = 'Stop'
$repoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../../..'))
$script:InstallerRoot = Join-Path $repoRoot 'project/birecorder-installer'
$script:Steps = [Collections.Generic.List[object]]::new()
$script:Commands = [Collections.Generic.List[object]]::new()
$script:CurrentStep = '<preflight>'
$script:OverallStatus = 'FAIL'
$script:Transcript = $null
$runId = 'installer-' + (Get-Date).ToUniversalTime().ToString('yyyyMMddTHHmmssfffZ') + '-' + [Guid]::NewGuid().ToString('N').Substring(0, 8)
if (-not $EvidenceDir) { $EvidenceDir = Join-Path $PSScriptRoot ("results/$runId") }
if (-not $SandboxRoot) { $SandboxRoot = Join-Path $script:InstallerRoot '.runtime' }
$EvidenceDir = [IO.Path]::GetFullPath($EvidenceDir)
$SandboxRoot = [IO.Path]::GetFullPath($SandboxRoot)
$Sandbox = Join-Path $SandboxRoot $runId
$ReportPath = Join-Path $EvidenceDir 'installer-results.json'
$LogPath = Join-Path $EvidenceDir 'installer-test.log'
$CommandLogPath = Join-Path $EvidenceDir 'installer-commands.log'
[IO.Directory]::CreateDirectory($EvidenceDir) | Out-Null
[IO.Directory]::CreateDirectory($SandboxRoot) | Out-Null
if (Test-Path -LiteralPath $Sandbox) { throw "Sandbox already exists: $Sandbox" }
[IO.Directory]::CreateDirectory($Sandbox) | Out-Null

function Add-Step([string]$Name, [string]$Status, $Data = $null, [int]$ExitCode = 0) {
    $script:Steps.Add([pscustomobject]@{ name = $Name; status = $Status; exitCode = $ExitCode; data = $Data })
    Write-Host "[$Status] $Name"
}

function Invoke-Recorded([string]$Name, [string]$FilePath, [string[]]$Arguments, [bool]$ExpectFailure = $false) {
    $script:CurrentStep = $Name
    $previousPreference = $ErrorActionPreference
    $ErrorActionPreference = 'Continue' # Native stderr must not become a terminating PS5.1 error before exit-code capture.
    try {
        $output = & $FilePath @Arguments 2>&1
        $code = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $previousPreference
    }
    $text = ($output | ForEach-Object { [string]$_ }) -join "`n"
    Add-Content -LiteralPath $CommandLogPath -Encoding UTF8 -Value ("`n=== $Name (exit $code) ===`n$FilePath $($Arguments -join ' ')`n$text")
    $script:Commands.Add([pscustomobject]@{ name = $Name; file = $FilePath; arguments = $Arguments; exitCode = $code })
    if ($ExpectFailure) {
        if ($code -eq 0) { throw "$Name unexpectedly succeeded." }
        Add-Step $Name 'PASS' @{ expectedExitCode = 1; actualExitCode = $code; output = $text } $code
    } else {
        if ($code -ne 0) { throw "$Name failed with exit code ${code}: $text" }
        Add-Step $Name 'PASS' @{ output = $text } $code
    }
    return $text
}

function Invoke-PowerShellScript([string]$Name, [string]$Path, [string[]]$ScriptArguments, [bool]$ExpectFailure = $false) {
    $arguments = @('-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', $Path) + $ScriptArguments
    return Invoke-Recorded $Name 'powershell.exe' $arguments $ExpectFailure
}

function Assert-True([bool]$Condition, [string]$Message) {
    if (-not $Condition) { throw $Message }
}

function Read-CurrentState([string]$InstallRoot) {
    return Get-Content -LiteralPath (Join-Path $InstallRoot 'current.json') -Raw -Encoding UTF8 | ConvertFrom-Json
}

function Get-Shortcut([string]$Path) {
    $shell = New-Object -ComObject WScript.Shell
    try { return $shell.CreateShortcut($Path) } finally { [Runtime.InteropServices.Marshal]::ReleaseComObject($shell) | Out-Null }
}

$blocker = $null
try {
    Start-Transcript -Path $LogPath -Append | Out-Null
    $script:Transcript = $true
    Write-Host "Installer test run: $runId"
    Write-Host "Sandbox: $Sandbox"
    Assert-True ($PSVersionTable.PSVersion.Major -eq 5) 'This acceptance script must run under Windows PowerShell 5.1.'
    $script:CurrentStep = 'package-preflight'
    . (Join-Path $script:InstallerRoot 'common.ps1')
    $inspectRoot = Join-Path $Sandbox 'Package Inspection'
    $v1Root = Expand-BirecorderPackage $PackageV1 (Join-Path $inspectRoot 'v1')
    $v1Manifest = Assert-BirecorderPackageHashes $v1Root
    $v2Root = Expand-BirecorderPackage $PackageV2 (Join-Path $inspectRoot 'v2')
    $v2Manifest = Assert-BirecorderPackageHashes $v2Root
    Assert-True ([string]$v1Manifest.version -ne [string]$v2Manifest.version) 'PackageV1 and PackageV2 must have different versions for upgrade/rollback.'
    $v1 = [string]$v1Manifest.version
    $v2 = [string]$v2Manifest.version
    Add-Step 'package-preflight' 'PASS' @{ v1 = $v1; v2 = $v2; sandbox = $Sandbox }

    $InstallRoot = Join-Path $Sandbox 'Install Root'
    $DataDir = Join-Path $Sandbox 'Data Root'
    $StartMenu = Join-Path $Sandbox 'Start Menu'
    $Desktop = Join-Path $Sandbox 'Desktop'
    $registrationPath = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\BiliRecorder'
    $registrationBefore = if (Test-Path -LiteralPath $registrationPath) { (Get-ItemProperty -LiteralPath $registrationPath).DisplayVersion } else { $null }

    # Prove install refuses a live process and does not kill it. The blocker is test-owned.
    $script:CurrentStep = 'running-process-rejected-without-kill'
    $blockerPath = Join-Path $InstallRoot 'process-blocker.exe'
    [IO.Directory]::CreateDirectory($InstallRoot) | Out-Null
    Copy-Item -LiteralPath $env:ComSpec -Destination $blockerPath -Force
    $blocker = Start-Process -FilePath $blockerPath -ArgumentList '/c', 'ping -n 30 127.0.0.1 >nul' -PassThru -NoNewWindow
    Start-Sleep -Milliseconds 400
    try {
        Invoke-PowerShellScript 'running-process-rejected-without-kill' (Join-Path $script:InstallerRoot 'install.ps1') @(
            '-PackagePath', $PackageV1, '-InstallRoot', $InstallRoot, '-DataDir', $DataDir,
            '-ShortcutRoot', $StartMenu, '-DesktopShortcutDir', $Desktop, '-NoRegister'
        ) $true
        Assert-True (-not (Get-Process -Id $blocker.Id -ErrorAction SilentlyContinue).HasExited) 'Installer killed the running test process.'
    } finally {
        # The blocker is test-owned. Stop its whole trivial process tree so no
        # copied cmd.exe child can race the following installation check.
        & taskkill.exe /PID $blocker.Id /T /F *> $null
        if (-not $blocker.HasExited) { Stop-Process -Id $blocker.Id -Force }
        $blocker.WaitForExit()
        $blocker.Dispose()
        $blocker = $null
        $deadline = (Get-Date).AddSeconds(5)
        do {
            $remaining = @(Get-BirecorderRunningProcesses $InstallRoot)
            if ($remaining.Count -eq 0) { break }
            Start-Sleep -Milliseconds 100
        } while ((Get-Date) -lt $deadline)
        Assert-True ($remaining.Count -eq 0) 'Test-owned blocker process tree did not exit cleanly.'
    }

    $commonInstall = @('-InstallRoot', $InstallRoot, '-DataDir', $DataDir, '-ShortcutRoot', $StartMenu, '-DesktopShortcutDir', $Desktop, '-NoRegister')
    Invoke-PowerShellScript 'initial-install-v1' (Join-Path $script:InstallerRoot 'install.ps1') (@('-PackagePath', $PackageV1) + $commonInstall)
    $state = Read-CurrentState $InstallRoot
    Assert-True ($state.version -eq $v1) 'Initial installation did not select v1.'
    Assert-True (Test-Path -LiteralPath (Join-Path $DataDir 'runtime')) 'Runtime directory was not created.'
    Assert-True (Test-Path -LiteralPath (Join-Path $DataDir 'logs')) 'Log directory was not created.'

    $script:CurrentStep = 'create-user-data-sentinel'
    $sentinel = Join-Path $DataDir 'recordings/preserve-me.bin'
    [IO.File]::WriteAllBytes($sentinel, [byte[]](1, 2, 3, 4, 5, 250))
    [IO.File]::WriteAllText((Join-Path $DataDir 'settings.json'), '{"preserve":true}', (New-Object Text.UTF8Encoding($false)))
    Add-Step 'create-user-data-sentinel' 'PASS' @{ path = $sentinel }

    Invoke-PowerShellScript 'repeat-install-v1' (Join-Path $script:InstallerRoot 'install.ps1') (@('-PackagePath', $PackageV1) + $commonInstall)
    Assert-True (Test-Path -LiteralPath $sentinel) 'Repeat installation removed user data.'
    $rollbackIndex = Join-Path $InstallRoot 'backups/rollback.json'
    Assert-True (Test-Path -LiteralPath $rollbackIndex) 'Repeat installation did not create a rollback backup.'
    Add-Step 'repeat-install-data-preserved' 'PASS' @{ currentVersion = (Read-CurrentState $InstallRoot).version }

    Invoke-PowerShellScript 'upgrade-install-v2' (Join-Path $script:InstallerRoot 'install.ps1') (@('-PackagePath', $PackageV2) + $commonInstall)
    $state = Read-CurrentState $InstallRoot
    Assert-True ($state.version -eq $v2) 'Upgrade did not select v2.'
    Assert-True (Test-Path -LiteralPath $sentinel) 'Upgrade removed user data.'
    Assert-True (Test-Path -LiteralPath (Join-Path $InstallRoot "app/$v1")) 'Upgrade did not retain the old version directory.'
    Add-Step 'upgrade-data-and-old-version-preserved' 'PASS' @{ currentVersion = $v2; oldVersion = $v1 }

    $script:CurrentStep = 'real-gateway-selftest-v2'
    $executable = Join-Path $InstallRoot "app/$v2/birecorder-shell/birecorder-shell.exe"
    $selftestPath = Join-Path $Sandbox 'selftest-v2.json'
    $argumentLine = '--selftest-real-gateway --runtime-dir "{0}" --log-dir "{1}" --selftest-results "{2}" --gateway-script "{3}" --node "{4}" --cli "{5}" --dotnet "{6}"' -f `
        (Join-Path $DataDir 'runtime'), (Join-Path $DataDir 'logs'), $selftestPath, `
        (Join-Path $InstallRoot "app/$v2/birecorder-gateway/gateway.js"), (Join-Path $InstallRoot "app/$v2/runtime/node.exe"), `
        (Join-Path $InstallRoot "app/$v2/backend/BililiveRecorder.Cli.dll"), (Join-Path $InstallRoot "app/$v2/runtime/dotnet.exe")
    $startInfo = New-Object System.Diagnostics.ProcessStartInfo
    $startInfo.FileName = $executable
    $startInfo.Arguments = $argumentLine
    $startInfo.WorkingDirectory = Split-Path -Parent $executable
    $startInfo.UseShellExecute = $false
    $startInfo.CreateNoWindow = $true
    $env:BILIRECORDER_BACKGROUND = '1'
    $process = [System.Diagnostics.Process]::Start($startInfo)
    $script:Commands.Add([pscustomobject]@{ name = 'real-gateway-selftest-v2'; file = $executable; arguments = @($argumentLine); exitCode = $null })
    if (-not $process.WaitForExit(270000)) {
        throw "Real gateway selftest timed out after 270 seconds; PID $($process.Id) was left running for diagnosis."
    }
    $selftestExit = $process.ExitCode
    $process.Dispose()
    Remove-Item Env:\BILIRECORDER_BACKGROUND -ErrorAction SilentlyContinue
    $script:Commands[$script:Commands.Count - 1].exitCode = $selftestExit
    Assert-True (Test-Path -LiteralPath $selftestPath) "Real gateway selftest did not produce its JSON report (process exit $selftestExit)."
    $selftest = Get-Content -LiteralPath $selftestPath -Raw -Encoding UTF8 | ConvertFrom-Json
    Assert-True ($selftestExit -eq 0 -and $selftest.status -eq 'PASS') "Real gateway selftest failed (process $selftestExit, report $($selftest.status))."
    Assert-True ($selftest.scope -eq 'desktop-shell-with-real-gateway-and-official-cli') 'Selftest did not exercise the real gateway and official CLI.'
    Assert-True (-not $selftest.realBilibiliVerified) 'Selftest must not claim real Bilibili verification.'
    Add-Step 'real-gateway-selftest-v2' 'PASS' @{ exitCode = $selftestExit; status = $selftest.status; scope = $selftest.scope; checks = @($selftest.checks).Count; report = $selftestPath }

    $script:CurrentStep = 'shortcuts-after-upgrade'
    foreach ($shortcutPath in @((Join-Path $StartMenu 'BiliRecorder.lnk'), (Join-Path $Desktop 'BiliRecorder.lnk'))) {
        $shortcut = Get-Shortcut $shortcutPath
        Assert-True ($shortcut.TargetPath -eq (Join-Path $InstallRoot "app/$v2/birecorder-shell/birecorder-shell.exe")) "Shortcut target is not v2: $shortcutPath"
        Assert-True ($shortcut.Arguments -eq (Get-BirecorderShortcutArguments $DataDir)) "Shortcut arguments are incorrect: $shortcutPath"
    }
    Add-Step 'shortcuts-after-upgrade' 'PASS' @{ startMenu = $StartMenu; desktop = $Desktop; arguments = (Get-BirecorderShortcutArguments $DataDir) }

    $backupOutput = Invoke-PowerShellScript 'backup-data' (Join-Path $script:InstallerRoot 'backup-data.ps1') @('-SourceDir', $DataDir, '-DestinationDirectory', (Join-Path $Sandbox 'Data Backups'))
    $dataBackup = $backupOutput | ConvertFrom-Json
    Assert-True ($dataBackup.sha256 -match '^[0-9a-f]{64}$') 'Data backup did not return a SHA-256 hash.'
    $restoreDir = Join-Path $Sandbox 'Restored Data'
    Invoke-PowerShellScript 'restore-data-to-empty' (Join-Path $script:InstallerRoot 'restore-data.ps1') @('-ArchivePath', $dataBackup.path, '-DestinationDir', $restoreDir, '-RequireEmpty')
    Assert-True ((Get-FileHash -LiteralPath (Join-Path $restoreDir 'recordings/preserve-me.bin') -Algorithm SHA256).Hash -eq (Get-FileHash -LiteralPath $sentinel -Algorithm SHA256).Hash) 'Restored sentinel hash differs.'
    Invoke-PowerShellScript 'restore-refuses-overwrite' (Join-Path $script:InstallerRoot 'restore-data.ps1') @('-ArchivePath', $dataBackup.path, '-DestinationDir', $restoreDir) $true
    Assert-True ((Get-FileHash -LiteralPath (Join-Path $restoreDir 'recordings/preserve-me.bin') -Algorithm SHA256).Hash -eq (Get-FileHash -LiteralPath $sentinel -Algorithm SHA256).Hash) 'Failed overwrite attempt changed restored data.'
    Add-Step 'backup-restore-hash-and-no-overwrite' 'PASS' @{ backup = $dataBackup; restored = $restoreDir }

    Invoke-PowerShellScript 'remove-data-requires-confirmation' (Join-Path $script:InstallerRoot 'uninstall.ps1') ($commonInstall + @('-RemoveData')) $true
    Assert-True (Test-Path -LiteralPath $sentinel) 'Unconfirmed -RemoveData deleted user data.'
    Assert-True (Test-Path -LiteralPath (Join-Path $InstallRoot 'current.json')) 'Unconfirmed -RemoveData changed installation state.'

    Invoke-PowerShellScript 'rollback-to-v1' (Join-Path $script:InstallerRoot 'rollback.ps1') $commonInstall
    $state = Read-CurrentState $InstallRoot
    Assert-True ($state.version -eq $v1) 'Rollback did not restore v1.'
    Assert-True (Test-Path -LiteralPath $sentinel) 'Rollback changed user data.'
    $shortcut = Get-Shortcut (Join-Path $StartMenu 'BiliRecorder.lnk')
    Assert-True ($shortcut.TargetPath -eq (Join-Path $InstallRoot "app/$v1/birecorder-shell/birecorder-shell.exe")) 'Rollback did not update shortcut target.'
    Add-Step 'rollback-and-shortcut-update' 'PASS' @{ version = $v1; rolledBackFrom = $state.rolledBackFrom }

    Invoke-PowerShellScript 'uninstall-preserve-data' (Join-Path $script:InstallerRoot 'uninstall.ps1') $commonInstall
    Assert-True (Test-Path -LiteralPath $sentinel) 'Default uninstall did not preserve user data.'
    Assert-True (-not (Test-Path -LiteralPath (Join-Path $InstallRoot 'app'))) 'Default uninstall left application files.'
    Assert-True (Test-Path -LiteralPath (Join-Path $InstallRoot 'backups')) 'Default uninstall deleted rollback backups.'
    Assert-True (-not (Test-Path -LiteralPath (Join-Path $StartMenu 'BiliRecorder.lnk'))) 'Default uninstall left Start Menu shortcut.'
    Assert-True (-not (Test-Path -LiteralPath (Join-Path $Desktop 'BiliRecorder.lnk'))) 'Default uninstall left desktop shortcut.'
    $registrationAfter = if (Test-Path -LiteralPath $registrationPath) { (Get-ItemProperty -LiteralPath $registrationPath).DisplayVersion } else { $null }
    Assert-True ($registrationBefore -eq $registrationAfter) '-NoRegister test modified the HKCU uninstall item.'
    Add-Step 'uninstall-preserve-data-and-no-register' 'PASS' @{ dataPreserved = $true; backupsPreserved = $true; registrationUnchanged = $true }

    # Exercise the destructive opt-in on a fresh isolated installation only.
    Invoke-PowerShellScript 'reinstall-for-remove-data-test' (Join-Path $script:InstallerRoot 'install.ps1') (@('-PackagePath', $PackageV1) + $commonInstall)
    Invoke-PowerShellScript 'uninstall-remove-data-with-backup' (Join-Path $script:InstallerRoot 'uninstall.ps1') ($commonInstall + @('-RemoveData', '-ConfirmRemoveData'))
    Assert-True (-not (Test-Path -LiteralPath $DataDir)) '-RemoveData did not remove the isolated data directory.'
    $removeBackups = @(Get-ChildItem -LiteralPath (Join-Path $InstallRoot 'backups/data') -Filter 'BiliRecorder-uninstall-data-*.zip' -File)
    Assert-True ($removeBackups.Count -gt 0) '-RemoveData did not leave a data backup.'
    Test-BirecorderDataBackup -ArchivePath $removeBackups[-1].FullName | Out-Null
    Add-Step 'uninstall-remove-data-creates-verified-backup' 'PASS' @{ backup = $removeBackups[-1].FullName; dataRemoved = $true }

    $script:OverallStatus = 'PASS'
    Add-Step 'overall' 'PASS' @{ sandbox = $Sandbox; realBilibiliVerified = $false }
} catch {
    $script:OverallStatus = 'FAIL'
    Add-Step $script:CurrentStep 'FAIL' @{ error = $_.Exception.ToString() } 1
} finally {
    if ($blocker) {
        if (-not $blocker.HasExited) { Stop-Process -Id $blocker.Id -Force -ErrorAction SilentlyContinue }
        $blocker.Dispose()
    }
    $report = [ordered]@{
        schemaVersion = 1; suite = 'BiliRecorder Windows installer lifecycle'; status = $script:OverallStatus
        startedContext = @{ runId = $runId; powershell = $PSVersionTable.PSVersion.ToString(); os = [Environment]::OSVersion.ToString(); platform = 'win32' }
        sandbox = $Sandbox; evidenceDirectory = $EvidenceDir; noRegisterEnforced = $true; realBilibiliVerified = $false
        steps = $script:Steps; commands = $script:Commands; log = $LogPath; commandLog = $CommandLogPath
        completedUtc = [DateTime]::UtcNow.ToString('o')
    }
    [IO.File]::WriteAllText($ReportPath, (ConvertTo-Json $report -Depth 32), (New-Object Text.UTF8Encoding($false)))
    Write-Host "Report: $ReportPath"
    if ($script:Transcript) { Stop-Transcript | Out-Null }
    if ($script:OverallStatus -ne 'PASS') { exit 1 }
    exit 0
}
