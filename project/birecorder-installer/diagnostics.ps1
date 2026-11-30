[CmdletBinding()]
param(
    [string]$InstallRoot,
    [string]$DataDir,
    [string]$OutputDirectory,
    [int]$MaxLogFiles = 10,
    [int]$MaxLogBytesPerFile = 262144,
    [int]$MaxTotalLogBytes = 2097152
)

. (Join-Path $PSScriptRoot 'common.ps1')
try {
    if (-not $InstallRoot) {
        if ((Split-Path -Leaf $PSScriptRoot) -ieq 'diagnostics') { $InstallRoot = Split-Path -Parent $PSScriptRoot }
        elseif ((Split-Path -Leaf $PSScriptRoot) -ieq 'installer') { $InstallRoot = Split-Path -Parent $PSScriptRoot }
        else { $InstallRoot = $(if ($env:LOCALAPPDATA) { Join-Path $env:LOCALAPPDATA 'BiliRecorder' } else { throw 'LOCALAPPDATA is not set; specify -InstallRoot.' }) }
    }
    $InstallRoot = Get-BirecorderFullPath $InstallRoot
    if ($MaxLogFiles -lt 1 -or $MaxLogFiles -gt 50) { throw 'MaxLogFiles must be between 1 and 50.' }
    if ($MaxLogBytesPerFile -lt 1024 -or $MaxLogBytesPerFile -gt 4194304) { throw 'MaxLogBytesPerFile must be between 1024 and 4194304.' }
    if ($MaxTotalLogBytes -lt 1024 -or $MaxTotalLogBytes -gt 16777216) { throw 'MaxTotalLogBytes must be between 1024 and 16777216.' }

    $currentPath = Join-Path $InstallRoot 'current.json'
    $lastInstallPath = Join-Path $InstallRoot 'diagnostics/last-install.json'
    $statePath = if (Test-Path -LiteralPath $currentPath -PathType Leaf) { $currentPath } elseif (Test-Path -LiteralPath $lastInstallPath -PathType Leaf) { $lastInstallPath } else { $null }
    $state = $null
    if ($statePath) { $state = Read-BirecorderJson $statePath }
    if (-not $DataDir -and $state -and $state.dataDir) { $DataDir = [string]$state.dataDir }
    if (-not $DataDir) {
        $DataDir = $(if ($env:DOCUMENTS) { Join-Path $env:DOCUMENTS 'BiliRecorder' } elseif ($env:USERPROFILE) { Join-Path $env:USERPROFILE 'Documents\BiliRecorder' } else { $null })
    }
    if ($DataDir) { $DataDir = Get-BirecorderFullPath $DataDir }
    if (-not $OutputDirectory) { $OutputDirectory = Join-Path $InstallRoot 'diagnostics/output' }
    $OutputDirectory = Get-BirecorderFullPath $OutputDirectory

    $sensitiveKey = '(?i)(cookie|set-cookie|sessdata|bili_jct|csrf|token|authorization|password|passwd|secret|credential|webhook|user[_-]?script|live[_-]?api[_-]?host|private[_-]?key)'
    function Protect-BirecorderDiagnosticText([string]$Text) {
        $value = $Text
        $value = [regex]::Replace($value, '(?i)"(cookie|set-cookie|sessdata|bili_jct|csrf|token|authorization|password|passwd|secret|credential|webhook|user[_-]?script|live[_-]?api[_-]?host|private[_-]?key)"\s*:\s*"(?:\\.|[^"\\])*"', {
            param($match)
            return '"' + $match.Groups[1].Value + '":"[redacted]"'
        })
        $value = [regex]::Replace($value, '(?i)\b(SESSDATA|bili_jct|csrf|token|authorization|password|passwd|secret|credential)\s*=\s*[^;\s,]+', '$1=[redacted]')
        $value = [regex]::Replace($value, '(?i)\bBearer\s+[A-Za-z0-9._~+/=-]+', 'Bearer [redacted]')
        $value = [regex]::Replace($value, '(?i)\b(authorization|password|passwd|token|secret|credential)\s*[=:]\s*[^\s,;]+', '$1=[redacted]')
        $value = [regex]::Replace($value, '(?i)([?&](?:token|csrf|code|session|secret|key)=)[^&\s]+', '$1[redacted]')
        $value = [regex]::Replace($value, '(?i)\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b', '[redacted-email]')
        $value = [regex]::Replace($value, '(?i)([A-Z]:\\Users\\)[^\\/\s]+', '$1<USER>')
        return $value
    }

    function Protect-BirecorderDiagnosticValue($Value, [int]$Depth = 0) {
        if ($Depth -gt 24) { return '[depth-limit]' }
        if ($null -eq $Value) { return $null }
        if ($Value -is [string]) { return Protect-BirecorderDiagnosticText $Value }
        if ($Value -is [bool] -or $Value -is [byte] -or $Value -is [sbyte] -or $Value -is [int16] -or $Value -is [uint16] -or $Value -is [int] -or $Value -is [uint32] -or $Value -is [int64] -or $Value -is [uint64] -or $Value -is [float] -or $Value -is [double] -or $Value -is [decimal]) { return $Value }
        if ($Value -is [System.Collections.IEnumerable]) {
            $items = @()
            foreach ($item in $Value) { $items += (Protect-BirecorderDiagnosticValue $item ($Depth + 1)) }
            return ,$items
        }
        $result = [ordered]@{}
        foreach ($property in $Value.PSObject.Properties) {
            if ($property.Name -match $sensitiveKey) { $result[$property.Name] = '[redacted]' }
            else { $result[$property.Name] = Protect-BirecorderDiagnosticValue $property.Value ($Depth + 1) }
        }
        return [pscustomobject]$result
    }

    function Get-BirecorderDiagnosticKeyNames($Value, [string]$Prefix, [System.Collections.Generic.List[string]]$Keys, [int]$Depth = 0) {
        if ($Depth -gt 24 -or $null -eq $Value) { return }
        if ($Value -is [System.Collections.IEnumerable] -and $Value -isnot [string]) {
            $index = 0
            foreach ($item in $Value) {
                Get-BirecorderDiagnosticKeyNames $item ($Prefix + '[' + $index + ']') $Keys ($Depth + 1)
                $index++
            }
            return
        }
        foreach ($property in $Value.PSObject.Properties) {
            $path = if ($Prefix) { $Prefix + '.' + $property.Name } else { [string]$property.Name }
            $Keys.Add($path)
            Get-BirecorderDiagnosticKeyNames $property.Value $path $Keys ($Depth + 1)
        }
    }

    function Read-BirecorderDiagnosticTail([string]$Path, [int]$MaximumBytes) {
        $stream = [IO.File]::Open($Path, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::ReadWrite)
        try {
            $length = $stream.Length
            $offset = [Math]::Max(0L, $length - [long]$MaximumBytes)
            [void]$stream.Seek($offset, [IO.SeekOrigin]::Begin)
            $reader = New-Object IO.StreamReader($stream, [Text.Encoding]::UTF8, $true)
            try {
                $text = $reader.ReadToEnd()
                if ($offset -gt 0) {
                    $newline = $text.IndexOf("`n")
                    if ($newline -ge 0) { $text = $text.Substring($newline + 1) }
                }
                return $text
            } finally { $reader.Dispose() }
        } finally { $stream.Dispose() }
    }

    $generatedUtc = [DateTime]::UtcNow.ToString('o')
    $staging = Join-Path $OutputDirectory ('.diagnostics-' + [Guid]::NewGuid().ToString('N'))
    $archivePath = $null
    $temporaryArchive = $null
    [IO.Directory]::CreateDirectory($OutputDirectory) | Out-Null
    [IO.Directory]::CreateDirectory($staging) | Out-Null
    try {
        $system = [ordered]@{
            generatedUtc = $generatedUtc
            os = [ordered]@{
                caption = [string](Get-CimInstance Win32_OperatingSystem -ErrorAction SilentlyContinue).Caption
                version = [Environment]::OSVersion.Version.ToString()
                architecture = $env:PROCESSOR_ARCHITECTURE
                is64BitOperatingSystem = [Environment]::Is64BitOperatingSystem
            }
            powershell = $PSVersionTable.PSVersion.ToString()
            processArchitecture = $env:PROCESSOR_ARCHITECTURE
            webView2 = Get-BirecorderWebView2Status
            webView2UserDataPresent = $(if ($DataDir) { Test-Path -LiteralPath (Join-Path $DataDir 'runtime/webview2-data') -PathType Container } else { $false })
        }
        Write-BirecorderJson (Join-Path $staging 'system.json') (Protect-BirecorderDiagnosticValue $system)

        $installation = [ordered]@{
            installRoot = $InstallRoot
            stateSource = if ($statePath) { $statePath } else { $null }
            state = $(if ($state) { Protect-BirecorderDiagnosticValue $state } else { $null })
            installManifest = $null
            dataManifest = $null
        }
        if ($state -and $state.version) {
            $installManifestPath = Join-Path (Join-Path (Join-Path $InstallRoot 'app') ([string]$state.version)) 'install-manifest.json'
            if (Test-Path -LiteralPath $installManifestPath -PathType Leaf) {
                $installation.installManifest = Protect-BirecorderDiagnosticValue (Read-BirecorderJson $installManifestPath)
            }
        }
        if ($DataDir -and (Test-Path -LiteralPath (Join-Path $DataDir 'data-manifest.json') -PathType Leaf)) {
            $installation.dataManifest = Protect-BirecorderDiagnosticValue (Read-BirecorderJson (Join-Path $DataDir 'data-manifest.json'))
        }
        Write-BirecorderJson (Join-Path $staging 'installation.json') $installation

        $configFiles = @()
        if ($DataDir) {
            foreach ($relative in @('config.json', 'settings.json', 'ui-settings.json', 'runtime/ui-settings.json', 'runtime/recordings/config.json', 'recordings/config.json')) {
                $candidate = Join-Path $DataDir ($relative.Replace('/', '\'))
                if (Test-Path -LiteralPath $candidate -PathType Leaf) { $configFiles += $candidate }
            }
        }
        $configReports = @()
        foreach ($configPath in ($configFiles | Select-Object -Unique)) {
            $report = [ordered]@{ file = [IO.Path]::GetFileName($configPath); keyNames = @(); valueCollection = 'disabled'; parseStatus = 'PASS' }
            try {
                $item = Get-Item -LiteralPath $configPath
                if ($item.Length -gt 2097152) { throw 'Configuration file exceeds the 2 MiB diagnostic limit.' }
                $parsed = Read-BirecorderJson $configPath
                $keys = [System.Collections.Generic.List[string]]::new()
                Get-BirecorderDiagnosticKeyNames $parsed '' $keys
                $report.keyNames = @($keys | Sort-Object -Unique)
            } catch {
                $report.parseStatus = 'FAIL'
                $report.error = Protect-BirecorderDiagnosticText $_.Exception.Message
            }
            $configReports += [pscustomobject]$report
        }
        Write-BirecorderJson (Join-Path $staging 'configuration-keys.json') ([ordered]@{
            generatedUtc = $generatedUtc; valuesIncluded = $false; files = $configReports
            excluded = @('credentials.dpapi', 'gateway-session.json', 'gateway-control.json', 'webview2-data', 'recordings media')
        })

        $logReports = @()
        $totalLogBytes = 0
        if ($DataDir -and (Test-Path -LiteralPath (Join-Path $DataDir 'logs') -PathType Container)) {
            $logs = @(Get-ChildItem -LiteralPath (Join-Path $DataDir 'logs') -File | Where-Object {
                $_.Extension -in @('.log', '.txt', '.jsonl')
            } | Sort-Object LastWriteTimeUtc -Descending)
            $logDirectory = Join-Path $staging 'logs'
            [IO.Directory]::CreateDirectory($logDirectory) | Out-Null
            $index = 0
            foreach ($log in $logs) {
                if ($index -ge $MaxLogFiles -or $totalLogBytes -ge $MaxTotalLogBytes) { break }
                $allowed = [Math]::Min([long]$MaxLogBytesPerFile, [long]$MaxTotalLogBytes - $totalLogBytes)
                if ($allowed -le 0) { break }
                $text = Read-BirecorderDiagnosticTail $log.FullName $allowed
                $safeName = '{0:D2}-{1}' -f $index, ($log.Name -replace '[^A-Za-z0-9._-]', '_')
                if ($safeName -notmatch '\.[^.]+$') { $safeName += '.txt' }
                [IO.File]::WriteAllText((Join-Path $logDirectory $safeName), (Protect-BirecorderDiagnosticText $text), (New-Object Text.UTF8Encoding($false)))
                $bytes = (Get-Item -LiteralPath (Join-Path $logDirectory $safeName)).Length
                $totalLogBytes += $bytes
                $logReports += [pscustomobject]@{
                    sourceName = $log.Name; archivedAs = 'logs/' + $safeName; lastWriteUtc = $log.LastWriteTimeUtc.ToString('o')
                    sourceBytes = $log.Length; archivedBytes = $bytes; redacted = $true
                }
                $index++
            }
        }
        Write-BirecorderJson (Join-Path $staging 'logs-index.json') ([ordered]@{
            generatedUtc = $generatedUtc; files = $logReports; totalArchivedBytes = $totalLogBytes
            note = 'Only recent bounded tails are included; sensitive labels and common secret formats are redacted.'
        })

        $summary = [ordered]@{
            schemaVersion = 1; product = 'BiliRecorder'; kind = 'diagnostics'; generatedUtc = $generatedUtc
            installRoot = Protect-BirecorderDiagnosticText $InstallRoot
            dataDir = if ($DataDir) { Protect-BirecorderDiagnosticText $DataDir } else { $null }
            version = if ($state -and $state.version) { [string]$state.version } else { $null }
            limits = [ordered]@{ maxLogFiles = $MaxLogFiles; maxLogBytesPerFile = $MaxLogBytesPerFile; maxTotalLogBytes = $MaxTotalLogBytes }
            privacy = [ordered]@{
                configurationValuesIncluded = $false; credentialsIncluded = $false; webView2ProfileIncluded = $false
                recordingsIncluded = $false; logsRedacted = $true; systemUserIdentityIncluded = $false
            }
            warnings = @(
                'Diagnostics are intended for local troubleshooting. Review the ZIP before sharing.',
                'Configuration files contribute key names only; credential files and browser profiles are never copied.'
            )
        }
        Write-BirecorderJson (Join-Path $staging 'summary.json') $summary

        $archiveName = 'BiliRecorder-diagnostics-{0}-{1}.zip' -f (Get-Date).ToUniversalTime().ToString('yyyyMMddTHHmmssfffZ'), ([Guid]::NewGuid().ToString('N').Substring(0, 8))
        $archivePath = Join-Path $OutputDirectory $archiveName
        $temporaryArchive = $archivePath + '.tmp'
        [IO.Compression.ZipFile]::CreateFromDirectory($staging, $temporaryArchive, [IO.Compression.CompressionLevel]::Optimal, $false)
        Move-Item -LiteralPath $temporaryArchive -Destination $archivePath -Force
        $hash = Get-BirecorderFileHash $archivePath
        $hashPath = $archivePath + '.sha256'
        [IO.File]::WriteAllText($hashPath, ($hash + '  ' + [IO.Path]::GetFileName($archivePath) + [Environment]::NewLine), (New-Object Text.UTF8Encoding($false)))
        $result = [ordered]@{
            status = 'PASS'; operation = 'diagnostics'; archivePath = $archivePath; sha256 = $hash
            sha256Path = $hashPath; version = $summary.version; dataDir = $summary.dataDir
            logFiles = $logReports.Count; configFiles = $configReports.Count; generatedUtc = $generatedUtc
        }
        Write-Output (ConvertTo-Json $result -Depth 8)
        exit 0
    } finally {
        if (Test-Path -LiteralPath $staging -PathType Container) { Remove-Item -LiteralPath $staging -Recurse -Force -ErrorAction SilentlyContinue }
        if ($temporaryArchive -and (Test-Path -LiteralPath $temporaryArchive -PathType Leaf)) { Remove-Item -LiteralPath $temporaryArchive -Force -ErrorAction SilentlyContinue }
    }
} catch {
    Write-Error ("DIAGNOSTICS FAILED: " + $_.Exception.Message)
    exit 1
}
