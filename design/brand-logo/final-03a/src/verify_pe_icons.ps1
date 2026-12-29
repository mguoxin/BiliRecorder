# 从真实编译产物提取 PE 图标；只在验证目录创建临时快捷方式，不触碰真实桌面。
$ErrorActionPreference = 'Stop'
$repo = 'C:\Users\kglpl\Desktop\BiliRecorder'
$out  = Join-Path $repo 'design\brand-logo\final-03a\verify'
New-Item -ItemType Directory -Force -Path $out | Out-Null

Add-Type -AssemblyName System.Drawing
$cs = @"
using System;
using System.Runtime.InteropServices;
public class IconExtract03A {
  [DllImport("user32.dll", CharSet=CharSet.Unicode)]
  public static extern uint PrivateExtractIcons(string file, int index, int cx, int cy,
    IntPtr[] phicon, uint[] piconid, uint nIcons, uint flags);
  [DllImport("user32.dll")] public static extern bool DestroyIcon(IntPtr h);
}
"@
Add-Type -TypeDefinition $cs

function Extract-Icon([string]$exe, [int]$size, [string]$pngOut) {
  $h = New-Object IntPtr[] 1
  $id = New-Object 'System.UInt32[]' 1
  $n = [IconExtract03A]::PrivateExtractIcons($exe, 0, $size, $size, $h, $id, 1, 0)
  if ($h[0] -eq [IntPtr]::Zero) { throw "no icon extracted: $exe @${size}px" }
  $icon = [System.Drawing.Icon]::FromHandle($h[0])
  $bmp = $icon.ToBitmap()
  $bmp.Save($pngOut, [System.Drawing.Imaging.ImageFormat]::Png)

  $b = New-Object System.Drawing.Bitmap($bmp)
  $visible = 0; $pink = 0; $rose = 0; $oldBlue = 0
  for ($y = 0; $y -lt $b.Height; $y++) {
    for ($x = 0; $x -lt $b.Width; $x++) {
      $p = $b.GetPixel($x, $y)
      if ($p.A -lt 30) { continue }
      $visible++
      if ($p.R -ge 230 -and $p.G -ge 90 -and $p.G -le 150 -and $p.B -ge 130 -and $p.B -le 185) { $pink++ }
      if ($p.R -ge 205 -and $p.G -ge 55 -and $p.G -le 105 -and $p.B -ge 105 -and $p.B -le 155) { $rose++ }
      if ($p.B -gt 150 -and $p.R -lt 130 -and $p.B -gt ($p.R + 40)) { $oldBlue++ }
    }
  }
  $b.Dispose(); $bmp.Dispose(); $icon.Dispose()
  [IconExtract03A]::DestroyIcon($h[0]) | Out-Null

  [pscustomobject]@{
    file = Split-Path $exe -Leaf
    requestedSize = $size
    extractedPng = Split-Path $pngOut -Leaf
    visiblePixels = $visible
    pinkPixels = $pink
    rosePixels = $rose
    oldBluePixels = $oldBlue
    pinkOrRosePct = [math]::Round(100 * ($pink + $rose) / [math]::Max(1, $visible), 2)
  }
}

$shellExe = Join-Path $repo 'project\birecorder-shell\bin\Release\net8.0-windows\BiliRecorder.Shell.exe'
$setupExe = Join-Path $repo 'project\birecorder-setup\bin\Release\net8.0-windows\win-x64\BiliRecorder.Setup.exe'
$results = @()
$results += Extract-Icon $shellExe 256 (Join-Path $out 'shell-exe-256.png')
$results += Extract-Icon $shellExe 32  (Join-Path $out 'shell-exe-32.png')
$results += Extract-Icon $setupExe 256 (Join-Path $out 'setup-exe-256.png')
$results += Extract-Icon $setupExe 32  (Join-Path $out 'setup-exe-32.png')

$lnkPath = Join-Path $out 'BiliRecorder-verify-only.lnk'
$ws = New-Object -ComObject WScript.Shell
$sc = $ws.CreateShortcut($lnkPath)
$sc.TargetPath = $shellExe
$icoPath = Join-Path $repo 'project\birecorder-shell\assets\app.ico'
$sc.IconLocation = "$icoPath,0"
$sc.Save()
$sc2 = $ws.CreateShortcut($lnkPath)
$shortcut = [pscustomobject]@{
  file = 'temporary-verify-shortcut'
  requestedSize = 0
  iconLocation = $sc2.IconLocation
  targetExists = Test-Path $sc2.TargetPath
  realDesktopShortcutModified = $false
}

$payload = [pscustomobject]@{
  status = 'PASS'
  extractedAt = (Get-Date).ToString('o')
  shellExe = $shellExe
  setupExe = $setupExe
  icons = $results
  shortcut = $shortcut
}
$payload | ConvertTo-Json -Depth 5 | Set-Content -Encoding UTF8 (Join-Path $out 'pe-icon-verify.json')
$results | Format-Table -AutoSize
$shortcut | Format-List
