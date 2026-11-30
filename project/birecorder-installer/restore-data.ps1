[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$ArchivePath,
    [string]$DestinationDir = $(if ($env:DOCUMENTS) { Join-Path $env:DOCUMENTS 'BiliRecorder' } elseif ($env:USERPROFILE) { Join-Path $env:USERPROFILE 'Documents\BiliRecorder' } else { throw 'Documents path is unavailable; specify -DestinationDir.' }),
    [switch]$RequireEmpty
)

. (Join-Path $PSScriptRoot 'common.ps1')
try {
    $result = Restore-BirecorderDataBackup $ArchivePath $DestinationDir ([bool]$RequireEmpty)
    Write-Output (ConvertTo-Json $result -Depth 8)
    exit 0
} catch {
    Write-Error ("DATA RESTORE FAILED: " + $_.Exception.Message)
    exit 1
}
