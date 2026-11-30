[CmdletBinding()]
param(
    [string]$SourceDir = $(if ($env:DOCUMENTS) { Join-Path $env:DOCUMENTS 'BiliRecorder' } elseif ($env:USERPROFILE) { Join-Path $env:USERPROFILE 'Documents\BiliRecorder' } else { throw 'Documents path is unavailable; specify -SourceDir.' }),
    [Parameter(Mandatory = $true)][string]$DestinationDirectory,
    [string]$Prefix = 'BiliRecorder-data'
)

. (Join-Path $PSScriptRoot 'common.ps1')
try {
    $result = New-BirecorderDataBackup $SourceDir $DestinationDirectory $Prefix
    Write-Output (ConvertTo-Json $result -Depth 8)
    exit 0
} catch {
    Write-Error ("DATA BACKUP FAILED: " + $_.Exception.Message)
    exit 1
}
