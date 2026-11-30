# PowerShell 5.1 compatible shared installer helpers. No network or machine-wide writes.
Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

function Get-BirecorderFullPath([string]$Path, [string]$BasePath = (Get-Location).Path) {
    if ([string]::IsNullOrWhiteSpace($Path)) { throw 'Path cannot be empty.' }
    if (-not [IO.Path]::IsPathRooted($Path)) { $Path = Join-Path $BasePath $Path }
    return [IO.Path]::GetFullPath($Path)
}

function Test-BirecorderPathWithin([string]$Path, [string]$Root) {
    $fullPath = (Get-BirecorderFullPath $Path).TrimEnd('\', '/')
    $fullRoot = (Get-BirecorderFullPath $Root).TrimEnd('\', '/')
    return $fullPath.Equals($fullRoot, [StringComparison]::OrdinalIgnoreCase) -or
        $fullPath.StartsWith($fullRoot + '\', [StringComparison]::OrdinalIgnoreCase)
}

function Get-BirecorderFileHash([string]$Path) {
    return (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant()
}

function Write-BirecorderJson([string]$Path, $Value) {
    $parent = Split-Path -Parent $Path
    if ($parent) { [IO.Directory]::CreateDirectory($parent) | Out-Null }
    $json = ConvertTo-Json -InputObject $Value -Depth 32
    [IO.File]::WriteAllText($Path, $json, (New-Object Text.UTF8Encoding($false)))
}

function Read-BirecorderJson([string]$Path) {
    $value = Get-Content -LiteralPath $Path -Raw -Encoding UTF8 | ConvertFrom-Json
    # Expression output (unlike return in Windows PowerShell 5.1) enumerates root arrays.
    $value
}

function Get-BirecorderSafeRelativePath([string]$EntryPath) {
    if ($null -eq $EntryPath) { throw 'Archive contains a null path.' }
    $normalized = $EntryPath.Replace('\', '/').TrimStart('/')
    if ([string]::IsNullOrWhiteSpace($normalized)) { throw 'Archive contains an empty path.' }
    if ($normalized -match '^[A-Za-z]:' -or $normalized.Contains(':') -or $normalized.Contains("`0")) {
        throw "Archive path is unsafe: $EntryPath"
    }
    $segments = @($normalized.Split('/') | Where-Object { $_ -ne '' -and $_ -ne '.' })
    if (($segments | Where-Object { $_ -eq '..' } | Measure-Object).Count -gt 0) {
        throw "Archive path is unsafe: $EntryPath"
    }
    if ($segments.Count -eq 0 -and $normalized -ne '.' -and $normalized -ne './') { throw "Archive path is unsafe: $EntryPath" }
    return ($segments -join '/')
}

function Assert-BirecorderPackageHashes([string]$PackageRoot) {
    $manifestPath = Join-Path $PackageRoot 'manifest.json'
    $hashPath = Join-Path $PackageRoot 'sha256.json'
    if (-not (Test-Path -LiteralPath $manifestPath -PathType Leaf)) { throw "Package manifest not found: $manifestPath" }
    if (-not (Test-Path -LiteralPath $hashPath -PathType Leaf)) { throw "Package SHA-256 manifest not found: $hashPath" }
    $manifest = Read-BirecorderJson $manifestPath
    if ($manifest.schemaVersion -ne 1 -or $manifest.product -ne 'BiliRecorder') { throw 'Unsupported package manifest.' }
    if ($manifest.version -notmatch '^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$') { throw 'Unsafe package version in manifest.' }
    $hashes = Read-BirecorderJson $hashPath
    if ($hashes.algorithm -ne 'SHA256') { throw 'Only SHA-256 package manifests are accepted.' }
    $expected = @{}
    foreach ($property in $hashes.files.PSObject.Properties) {
        $relative = Get-BirecorderSafeRelativePath $property.Name
        if ($expected.ContainsKey($relative)) { throw "Duplicate package hash entry: $relative" }
        if ($property.Value.sha256 -notmatch '^[0-9a-fA-F]{64}$') { throw "Invalid SHA-256 for $relative" }
        $expected[$relative] = $property.Value
    }
    $actual = @{}
    Get-ChildItem -LiteralPath $PackageRoot -Recurse -Force -File | ForEach-Object {
        if ($_.FullName -eq $manifestPath -or $_.FullName -eq $hashPath) { return }
        $relative = Get-BirecorderSafeRelativePath $_.FullName.Substring($PackageRoot.TrimEnd('\').Length + 1)
        if ($actual.ContainsKey($relative)) { throw "Duplicate package file: $relative" }
        $actual[$relative] = $_
    }
    foreach ($relative in $expected.Keys) {
        $target = Join-Path $PackageRoot ($relative.Replace('/', '\'))
        if (-not (Test-BirecorderPathWithin $target $PackageRoot)) { throw "Hash entry escapes package: $relative" }
        if (-not $actual.ContainsKey($relative)) { throw "Package file missing: $relative" }
        $item = $actual[$relative]
        if ($item.Length -ne [long]$expected[$relative].size) { throw "Package size mismatch: $relative" }
        if ((Get-BirecorderFileHash $item.FullName) -ne $expected[$relative].sha256.ToLowerInvariant()) {
            throw "Package SHA-256 mismatch: $relative"
        }
    }
    $unexpected = @($actual.Keys | Where-Object { -not $expected.ContainsKey($_) })
    if ($unexpected.Count -gt 0) { throw "Package contains unlisted file(s): $($unexpected -join ', ')" }
    foreach ($relative in @(
        'app/birecorder-shell/birecorder-shell.exe',
        'app/birecorder-gateway/gateway.js',
        'app/birecorder-gateway/src/gateway.js',
        'app/birecorder-gateway/BackendHost/bin/Release/net8.0/BackendHost.dll',
        'app/birecorder-ui/dist-gateway/index.html',
        'app/birecorder-media/media-cli.mjs',
        'app/backend/BililiveRecorder.Cli.dll',
        'runtime/node.exe', 'runtime/dotnet.exe', 'runtime/ffmpeg/ffmpeg.exe',
        'runtime/shared/Microsoft.NETCore.App', 'runtime/shared/Microsoft.AspNetCore.App',
        'install.ps1', 'uninstall.ps1', 'rollback.ps1', 'backup-data.ps1', 'restore-data.ps1', 'common.ps1'
    )) {
        if (-not $expected.ContainsKey($relative) -and -not ($relative.StartsWith('runtime/shared/') -and (Test-Path -LiteralPath (Join-Path $PackageRoot ($relative.Replace('/', '\'))) -PathType Container))) {
            throw "Package layout is incomplete: $relative"
        }
    }
    # Maintenance tools were introduced in 0.4.0. Older packages remain valid
    # rollback/upgrade inputs and must not be rejected by the newer inspector.
    foreach ($relative in @('migrate-data.ps1', 'diagnostics.ps1')) {
        if ($expected.ContainsKey($relative) -and -not (Test-Path -LiteralPath (Join-Path $PackageRoot $relative) -PathType Leaf)) {
            throw "Package layout is incomplete: $relative"
        }
    }
    return $manifest
}

function Expand-BirecorderPackage([string]$PackagePath, [string]$WorkRoot) {
    $source = Get-BirecorderFullPath $PackagePath
    if (-not (Test-Path -LiteralPath $source)) { throw "Package not found: $source" }
    if (Test-Path -LiteralPath $source -PathType Container) {
        [void](Assert-BirecorderPackageHashes $source)
        return (Get-Item -LiteralPath $source).FullName
    }
    $extension = [IO.Path]::GetExtension($source).ToLowerInvariant()
    if ($extension -ne '.zip' -and $extension -ne '.tar') { throw "Package must be a directory, .zip or .tar: $source" }
    [IO.Directory]::CreateDirectory($WorkRoot) | Out-Null
    $destination = Join-Path $WorkRoot ('package-' + [Guid]::NewGuid().ToString('N'))
    [IO.Directory]::CreateDirectory($destination) | Out-Null
    try {
        if ($extension -eq '.zip') {
            $archive = [IO.Compression.ZipFile]::OpenRead($source)
            try {
                $seen = @{}
                foreach ($entry in $archive.Entries) {
                    $relative = Get-BirecorderSafeRelativePath $entry.FullName
                    if ($relative -and $seen.ContainsKey($relative)) { throw "ZIP contains duplicate path: $relative" }
                    $seen[$relative] = $true
                    $target = Join-Path $destination ($relative.Replace('/', '\'))
                    if (-not (Test-BirecorderPathWithin $target $destination)) { throw "ZIP path escapes extraction directory: $relative" }
                }
            } finally { $archive.Dispose() }
            [IO.Compression.ZipFile]::ExtractToDirectory($source, $destination)
        } else {
            $systemTar = Join-Path $env:SystemRoot 'System32/tar.exe'
            $tar = if (Test-Path -LiteralPath $systemTar -PathType Leaf) { Get-Command $systemTar -ErrorAction SilentlyContinue } else { $null }
            if (-not $tar) { $tar = Get-Command tar.exe -ErrorAction SilentlyContinue }
            if (-not $tar) { $tar = Get-Command tar -ErrorAction SilentlyContinue }
            if (-not $tar) { throw 'tar.exe is required to extract a .tar package.' }
            $tarVersion = & $tar.Source --version 2>&1
            $forceLocal = @()
            if (($tarVersion -join ' ') -match 'GNU tar') { $forceLocal = @('--force-local') }
            $listing = & $tar.Source @forceLocal -tf $source 2>&1
            if ($LASTEXITCODE -ne 0) { throw "Cannot list TAR package: $($listing -join ' ')" }
            $verboseListing = & $tar.Source @forceLocal -tvf $source 2>&1
            if ($LASTEXITCODE -ne 0) { throw "Cannot inspect TAR entry types: $($verboseListing -join ' ')" }
            if (@($verboseListing | Where-Object { ([string]$_).TrimStart() -match '^[lh]' }).Count -gt 0) {
                throw 'TAR packages containing symbolic links or hard links are not allowed.'
            }
            $seen = @{}
            foreach ($line in $listing) {
                $name = [string]$line
                if ([string]::IsNullOrWhiteSpace($name)) { continue }
                $relative = Get-BirecorderSafeRelativePath $name
                if ($relative -and $seen.ContainsKey($relative)) { throw "TAR contains duplicate path: $relative" }
                $seen[$relative] = $true
            }
            & $tar.Source @forceLocal -xf $source -C $destination
            if ($LASTEXITCODE -ne 0) { throw 'TAR extraction failed.' }
        }
        [void](Assert-BirecorderPackageHashes $destination)
        return $destination
    } catch {
        if (Test-Path -LiteralPath $destination) { Remove-Item -LiteralPath $destination -Recurse -Force }
        throw
    }
}

function Get-BirecorderRunningProcesses([string]$InstallRoot) {
    $root = (Get-BirecorderFullPath $InstallRoot).TrimEnd('\')
    $processes = @(Get-CimInstance Win32_Process -ErrorAction Stop | Where-Object {
        $executable = [string]$_.ExecutablePath
        $commandLine = [string]$_.CommandLine
        $name = [string]$_.Name
        $executableInside = $executable -and (Test-BirecorderPathWithin $executable $root)
        # A terminal or installer command line naturally contains InstallRoot in its arguments;
        # only service executables referenced by command line count, not the launching shell.
        $serviceCommandLine = $commandLine -and $commandLine.IndexOf($root, [StringComparison]::OrdinalIgnoreCase) -ge 0 -and
            $name -match '^(node|dotnet|BackendHost|birecorder-shell|BiliRecorder\.Shell|ffmpeg)\.exe$'
        $executableInside -or $serviceCommandLine
    })
    return $processes
}

function Assert-BirecorderNotRunning([string]$InstallRoot) {
    # CIM/Win32_Process can briefly retain a just-exited process. Retry only long
    # enough for normal termination propagation; never kill or ignore a live process.
    for ($attempt = 1; $attempt -le 3; $attempt++) {
        $processes = @(Get-BirecorderRunningProcesses $InstallRoot)
        if ($processes.Count -eq 0) { return }
        if ($attempt -lt 3) { Start-Sleep -Milliseconds 250 }
    }
    $details = ($processes | ForEach-Object { "PID=$($_.ProcessId) $($_.Name)" }) -join '; '
    throw "BiliRecorder process(es) are running under ${InstallRoot}: $details. Exit them normally; the installer will not kill processes."
}

function Get-BirecorderShortcutArguments([string]$DataDir) {
    $data = Get-BirecorderFullPath $DataDir
    if ($data.Contains('"')) { throw 'Data path cannot contain a double quote.' }
    return '--runtime-dir "{0}" --log-dir "{1}"' -f (Join-Path $data 'runtime'), (Join-Path $data 'logs')
}

function Set-BirecorderShortcuts([string]$InstallRoot, [string]$Version, [string]$DataDir, [string]$ShortcutRoot, [string]$DesktopShortcutDir) {
    $versionRoot = Join-Path (Join-Path $InstallRoot 'app') $Version
    $target = Join-Path $versionRoot 'birecorder-shell/birecorder-shell.exe'
    if (-not (Test-Path -LiteralPath $target -PathType Leaf)) { throw "Cannot create shortcut; executable not found: $target" }
    $arguments = Get-BirecorderShortcutArguments $DataDir
    $shell = New-Object -ComObject WScript.Shell
    try {
        foreach ($directory in @($ShortcutRoot, $DesktopShortcutDir)) {
            if ([string]::IsNullOrWhiteSpace($directory)) { continue }
            [IO.Directory]::CreateDirectory($directory) | Out-Null
            $shortcutPath = Join-Path $directory 'BiliRecorder.lnk'
            $shortcut = $shell.CreateShortcut($shortcutPath)
            $shortcut.TargetPath = $target
            $shortcut.Arguments = $arguments
            $shortcut.WorkingDirectory = Join-Path $versionRoot 'birecorder-shell'
            $shortcut.IconLocation = "$versionRoot\birecorder-shell\app.ico,0"
            $shortcut.Description = 'BiliRecorder'
            $shortcut.Save()
        }
    } finally { [Runtime.InteropServices.Marshal]::ReleaseComObject($shell) | Out-Null }
}

function Remove-BirecorderShortcuts([string]$ShortcutRoot, [string]$DesktopShortcutDir) {
    foreach ($directory in @($ShortcutRoot, $DesktopShortcutDir)) {
        if ([string]::IsNullOrWhiteSpace($directory)) { continue }
        $shortcutPath = Join-Path $directory 'BiliRecorder.lnk'
        if (Test-Path -LiteralPath $shortcutPath -PathType Leaf) { Remove-Item -LiteralPath $shortcutPath -Force }
    }
}

function Set-BirecorderUninstallRegistration([string]$InstallRoot, [string]$Version, [string]$DataDir) {
    $key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\BiliRecorder'
    $script = Join-Path (Join-Path $InstallRoot 'installer') 'uninstall.ps1'
    $command = 'powershell.exe -NoProfile -ExecutionPolicy Bypass -File "{0}" -InstallRoot "{1}" -DataDir "{2}"' -f $script, $InstallRoot, $DataDir
    New-Item -Path $key -Force | Out-Null
    New-ItemProperty -Path $key -Name DisplayName -Value 'BiliRecorder' -PropertyType String -Force | Out-Null
    New-ItemProperty -Path $key -Name DisplayVersion -Value $Version -PropertyType String -Force | Out-Null
    New-ItemProperty -Path $key -Name Publisher -Value 'BiliRecorder Project' -PropertyType String -Force | Out-Null
    New-ItemProperty -Path $key -Name InstallLocation -Value $InstallRoot -PropertyType String -Force | Out-Null
    New-ItemProperty -Path $key -Name DisplayIcon -Value (Join-Path (Join-Path (Join-Path $InstallRoot 'app') $Version) 'birecorder-shell/app.ico') -PropertyType String -Force | Out-Null
    New-ItemProperty -Path $key -Name UninstallString -Value $command -PropertyType String -Force | Out-Null
    New-ItemProperty -Path $key -Name QuietUninstallString -Value ($command + ' -NoShortcuts') -PropertyType String -Force | Out-Null
    New-ItemProperty -Path $key -Name NoModify -Value 1 -PropertyType DWord -Force | Out-Null
    New-ItemProperty -Path $key -Name NoRepair -Value 1 -PropertyType DWord -Force | Out-Null
}

function Remove-BirecorderUninstallRegistration {
    $key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\BiliRecorder'
    if (Test-Path -LiteralPath $key) { Remove-Item -LiteralPath $key -Recurse -Force }
}

function Get-BirecorderWebView2Status {
    $result = [ordered]@{ status = 'MISSING'; detectedBy = @(); message = '' }
    $locations = @(
        @{ scope = 'machine64'; path = 'HKLM:\SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}' },
        @{ scope = 'machine32'; path = 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}' },
        @{ scope = 'user'; path = 'HKCU:\SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}' }
    )
    foreach ($location in $locations) {
        try {
            $value = Get-ItemProperty -LiteralPath $location.path -ErrorAction Stop
            $version = [string]$value.pv
            if ($version -match '^\d+\.\d+\.\d+\.\d+$') {
                $result.detectedBy += "$($location.scope):$version"
                $result.status = 'PRESENT'
            }
        } catch { }
    }
    if ($result.status -eq 'PRESENT') {
        $result.message = 'WebView2 Runtime detected (read-only check).'
    } else {
        $result.message = 'WebView2 Runtime was not detected. Install Microsoft Edge WebView2 Runtime manually; BiliRecorder installer never downloads it.'
    }
    return [pscustomobject]$result
}

function New-BirecorderAppBackup([string]$SourceVersionRoot, [string]$Version, [string]$InstallRoot) {
    if (-not (Test-Path -LiteralPath $SourceVersionRoot -PathType Container)) { throw "Application backup source not found: $SourceVersionRoot" }
    $backupRoot = Join-Path $InstallRoot 'backups/app'
    $name = '{0}-{1}-{2}' -f (Get-Date).ToUniversalTime().ToString('yyyyMMddTHHmmssfffZ'), $Version, ([Guid]::NewGuid().ToString('N').Substring(0, 8))
    $destination = Join-Path $backupRoot $name
    $staging = Join-Path $InstallRoot ('.app-backup-' + [Guid]::NewGuid().ToString('N'))
    [IO.Directory]::CreateDirectory($backupRoot) | Out-Null
    [IO.Directory]::CreateDirectory($staging) | Out-Null
    try {
        $appStaging = Join-Path $staging 'app'
        Copy-Item -LiteralPath $SourceVersionRoot -Destination $appStaging -Recurse -Force
        $files = @{}
        Get-ChildItem -LiteralPath $appStaging -Recurse -Force -File | ForEach-Object {
            $relative = $_.FullName.Substring($appStaging.TrimEnd('\').Length + 1).Replace('\', '/')
            $files[$relative] = @{ sha256 = (Get-BirecorderFileHash $_.FullName); size = $_.Length }
        }
        Write-BirecorderJson (Join-Path $staging 'backup-manifest.json') ([ordered]@{
            schemaVersion = 1; product = 'BiliRecorder'; version = $Version; createdUtc = [DateTime]::UtcNow.ToString('o'); algorithm = 'SHA256'; files = $files
        })
        [IO.Directory]::CreateDirectory((Split-Path -Parent $destination)) | Out-Null
        Move-Item -LiteralPath $staging -Destination $destination
    } catch {
        if (Test-Path -LiteralPath $staging) { Remove-Item -LiteralPath $staging -Recurse -Force }
        throw
    }
    $record = [pscustomobject]@{ version = $Version; path = $destination; createdUtc = [DateTime]::UtcNow.ToString('o') }
    $indexPath = Join-Path $InstallRoot 'backups/rollback.json'
    $records = @()
    if (Test-Path -LiteralPath $indexPath) {
        $existing = Read-BirecorderJson $indexPath
        $records = @($existing | Where-Object { Test-Path -LiteralPath $_.path -PathType Container })
    }
    Write-BirecorderJson $indexPath (@($records + $record) | Sort-Object createdUtc)
    return $record
}

function Assert-BirecorderAppBackup([string]$BackupPath) {
    $manifestPath = Join-Path $BackupPath 'backup-manifest.json'
    if (-not (Test-Path -LiteralPath $manifestPath -PathType Leaf)) { throw "Application backup manifest not found: $manifestPath" }
    $manifest = Read-BirecorderJson $manifestPath
    if ($manifest.algorithm -ne 'SHA256') { throw 'Unsupported application backup hash algorithm.' }
    foreach ($property in $manifest.files.PSObject.Properties) {
        $relative = Get-BirecorderSafeRelativePath $property.Name
        $target = Join-Path (Join-Path $BackupPath 'app') ($relative.Replace('/', '\'))
        if (-not (Test-BirecorderPathWithin $target (Join-Path $BackupPath 'app')) -or -not (Test-Path -LiteralPath $target -PathType Leaf)) {
            throw "Application backup file missing or unsafe: $relative"
        }
        if ((Get-BirecorderFileHash $target) -ne $property.Value.sha256.ToLowerInvariant()) { throw "Application backup SHA-256 mismatch: $relative" }
    }
    return $manifest
}

function New-BirecorderDataBackup([string]$SourceDir, [string]$DestinationDirectory, [string]$Prefix = 'BiliRecorder-data') {
    $source = Get-BirecorderFullPath $SourceDir
    $destinationRoot = Get-BirecorderFullPath $DestinationDirectory
    if (-not (Test-Path -LiteralPath $source -PathType Container)) { throw "Data directory not found: $source" }
    if (Test-BirecorderPathWithin $destinationRoot $source) { throw 'Backup destination cannot be inside the data directory.' }
    Get-ChildItem -LiteralPath $source -Recurse -Force | ForEach-Object {
        if ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Data backup refuses reparse points: $($_.FullName)" }
    } | Out-Null
    [IO.Directory]::CreateDirectory($destinationRoot) | Out-Null
    $staging = Join-Path $destinationRoot ('.data-backup-' + [Guid]::NewGuid().ToString('N'))
    $temporaryZip = Join-Path $destinationRoot ('.data-backup-' + [Guid]::NewGuid().ToString('N') + '.tmp')
    [IO.Directory]::CreateDirectory($staging) | Out-Null
    try {
        $payload = Join-Path $staging 'payload'
        Copy-Item -LiteralPath $source -Destination $payload -Recurse -Force
        $files = @{}
        Get-ChildItem -LiteralPath $payload -Recurse -Force | ForEach-Object {
            if ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Data backup refuses reparse points: $($_.FullName)" }
            if (-not $_.PSIsContainer) {
                $relative = Get-BirecorderSafeRelativePath $_.FullName.Substring($payload.TrimEnd('\').Length + 1)
                $files[$relative] = @{ sha256 = (Get-BirecorderFileHash $_.FullName); size = $_.Length }
            }
        }
        $manifest = [ordered]@{
            schemaVersion = 1; product = 'BiliRecorder'; kind = 'data'; createdUtc = [DateTime]::UtcNow.ToString('o'); algorithm = 'SHA256'; sourceDirectory = $source; files = $files
        }
        Write-BirecorderJson (Join-Path $staging 'backup-manifest.json') $manifest
        [IO.Directory]::CreateDirectory((Join-Path $staging 'data')) | Out-Null
        Get-ChildItem -LiteralPath $payload -Force | ForEach-Object {
            Move-Item -LiteralPath $_.FullName -Destination (Join-Path (Join-Path $staging 'data') $_.Name)
        }
        Remove-Item -LiteralPath $payload -Force
        [IO.Compression.ZipFile]::CreateFromDirectory($staging, $temporaryZip, [IO.Compression.CompressionLevel]::Optimal, $false)
        $name = '{0}-{1}-{2}.zip' -f $Prefix, (Get-Date).ToUniversalTime().ToString('yyyyMMddTHHmmssfffZ'), ([Guid]::NewGuid().ToString('N').Substring(0, 8))
        $archivePath = Join-Path $destinationRoot $name
        Move-Item -LiteralPath $temporaryZip -Destination $archivePath
        $result = [pscustomobject]@{ path = $archivePath; sha256 = (Get-BirecorderFileHash $archivePath); fileCount = $files.Count }
        Test-BirecorderDataBackup -ArchivePath $archivePath | Out-Null
        return $result
    } catch {
        if (Test-Path -LiteralPath $temporaryZip) { Remove-Item -LiteralPath $temporaryZip -Force }
        throw
    } finally {
        if (Test-Path -LiteralPath $staging) { Remove-Item -LiteralPath $staging -Recurse -Force }
    }
}

function Test-BirecorderDataBackup([string]$ArchivePath) {
    $archive = [IO.Compression.ZipFile]::OpenRead((Get-BirecorderFullPath $ArchivePath))
    try {
        $manifestEntry = $archive.GetEntry('backup-manifest.json')
        if (-not $manifestEntry) { throw 'Data backup has no backup-manifest.json.' }
        $reader = New-Object IO.StreamReader($manifestEntry.Open())
        try { $manifest = $reader.ReadToEnd() | ConvertFrom-Json } finally { $reader.Dispose() }
        if ($manifest.algorithm -ne 'SHA256' -or $manifest.kind -ne 'data') { throw 'Unsupported data backup manifest.' }
        $expected = @{}
        foreach ($property in $manifest.files.PSObject.Properties) {
            $relative = Get-BirecorderSafeRelativePath $property.Name
            $expected[$relative.ToUpperInvariant()] = $relative
        }
        $seen = @{}
        foreach ($entry in $archive.Entries) {
            $entryName = $entry.FullName.Replace('\', '/')
            if ($entryName -eq 'backup-manifest.json' -or $entryName.EndsWith('/')) { continue }
            if (-not $entryName.StartsWith('data/')) { throw "Unexpected data backup entry: $($entry.FullName)" }
            $relative = Get-BirecorderSafeRelativePath $entryName.Substring(5)
            $key = $relative.ToUpperInvariant()
            if ($seen.ContainsKey($key)) { throw "Data backup contains case-insensitive duplicate: $relative" }
            $seen[$key] = $true
            if (-not $expected.ContainsKey($key)) { throw "Data backup contains unlisted file: $relative" }
        }
        $sha = [Security.Cryptography.SHA256]::Create()
        try {
            foreach ($property in $manifest.files.PSObject.Properties) {
                $relative = Get-BirecorderSafeRelativePath $property.Name
                $entry = $archive.GetEntry('data/' + $relative)
                if (-not $entry) { $entry = $archive.GetEntry(('data/' + $relative).Replace('/', '\')) }
                if (-not $entry) { throw "Data backup file missing: $relative" }
                if ($entry.Length -ne [long]$property.Value.size) { throw "Data backup size mismatch: $relative" }
                $stream = $entry.Open()
                try {
                    $hash = [BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-', '').ToLowerInvariant()
                    if ($hash -ne $property.Value.sha256.ToLowerInvariant()) { throw "Data backup SHA-256 mismatch: $relative" }
                } finally { $stream.Dispose() }
            }
        } finally { $sha.Dispose() }
        return [pscustomobject]@{ status = 'PASS'; fileCount = @($manifest.files.PSObject.Properties).Count; archivePath = (Get-BirecorderFullPath $ArchivePath) }
    } finally { $archive.Dispose() }
}

function Restore-BirecorderDataBackup([string]$ArchivePath, [string]$DestinationDir, [bool]$RequireEmpty) {
    $archivePath = Get-BirecorderFullPath $ArchivePath
    $destination = Get-BirecorderFullPath $DestinationDir
    Test-BirecorderDataBackup -ArchivePath $archivePath | Out-Null
    $archive = [IO.Compression.ZipFile]::OpenRead($archivePath)
    $staging = Join-Path (Split-Path -Parent $destination) ('.data-restore-' + [Guid]::NewGuid().ToString('N'))
    try {
        $entries = @()
        $directories = @()
        $seen = @{}
        $conflicts = @()
        foreach ($entry in $archive.Entries) {
            $entryName = $entry.FullName.Replace('\', '/')
            if ($entryName -eq 'backup-manifest.json') { continue }
            if (-not $entryName.StartsWith('data/')) { throw "Unexpected data backup entry: $($entry.FullName)" }
            $relative = Get-BirecorderSafeRelativePath $entryName.Substring(5)
            $key = $relative.ToUpperInvariant()
            if ($seen.ContainsKey($key)) { throw "Data backup contains case-insensitive duplicate: $relative" }
            $seen[$key] = $true
            $target = Join-Path $destination ($relative.Replace('/', '\'))
            if (-not (Test-BirecorderPathWithin $target $destination)) { throw "Data restore path escapes destination: $relative" }
            if ($entryName.EndsWith('/')) {
                if (Test-Path -LiteralPath $target -PathType Leaf) { $conflicts += $relative }
                $directories += $target
                continue
            }
            if (Test-Path -LiteralPath $target) { $conflicts += $relative }
            $entries += [pscustomobject]@{ Relative = $relative; Entry = $entry }
        }
        if ($RequireEmpty -and (Test-Path -LiteralPath $destination) -and @(Get-ChildItem -LiteralPath $destination -Force).Count -gt 0) {
            throw "Restore destination must be empty: $destination"
        }
        if ($conflicts.Count -gt 0) { throw "Restore refuses to overwrite existing file(s): $($conflicts -join ', ')" }
        [IO.Directory]::CreateDirectory($staging) | Out-Null
        foreach ($item in $entries) {
            $target = Join-Path $staging ($item.Relative.Replace('/', '\'))
            [IO.Directory]::CreateDirectory((Split-Path -Parent $target)) | Out-Null
            $input = $item.Entry.Open()
            try { $output = [IO.File]::Create($target); try { $input.CopyTo($output) } finally { $output.Dispose() } } finally { $input.Dispose() }
        }
        [IO.Directory]::CreateDirectory($destination) | Out-Null
        foreach ($item in $entries) {
            $from = Join-Path $staging ($item.Relative.Replace('/', '\'))
            $to = Join-Path $destination ($item.Relative.Replace('/', '\'))
            [IO.Directory]::CreateDirectory((Split-Path -Parent $to)) | Out-Null
            [IO.File]::Move($from, $to)
        }
        return [pscustomobject]@{ status = 'PASS'; destination = $destination; restoredFiles = $entries.Count }
    } finally {
        $archive.Dispose()
        if (Test-Path -LiteralPath $staging) { Remove-Item -LiteralPath $staging -Recurse -Force }
    }
}
