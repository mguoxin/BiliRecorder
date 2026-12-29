# 从编译产物提取嵌入图标（真实 PE 资源），并验证快捷方式 IconLocation。
$ErrorActionPreference = 'Stop'
$repo = 'C:\Users\kglpl\Desktop\BiliRecorder'
$out  = Join-Path $repo 'design\brand-logo\verify'
New-Item -ItemType Directory -Force -Path $out | Out-Null

Add-Type -AssemblyName System.Drawing
$cs = @"
using System;
using System.Runtime.InteropServices;
public class IconExtract {
  [DllImport("user32.dll", CharSet=CharSet.Unicode)]
  public static extern uint PrivateExtractIcons(string file, int index, int cx, int cy,
    IntPtr[] phicon, uint[] piconid, uint nIcons, uint flags);
  [DllImport("user32.dll")] public static extern bool DestroyIcon(IntPtr h);
}
"@
Add-Type -TypeDefinition $cs

function Extract-Icon([string]$exe, [int]$size, [string]$pngOut) {
  $h = New-Object IntPtr[] 1
  $id = New-Object uint[] 1
  $n = [IconExtract]::PrivateExtractIcons($exe, 0, $size, $size, $h, $id, 1, 0)
  if ($h[0] -eq [IntPtr]::Zero) { throw "no icon extracted: $exe @${size}" }
  $icon = [System.Drawing.Icon]::FromHandle($h[0])
  $bmp = $icon.ToBitmap()
  $bmp.Save($pngOut, [System.Drawing.Imaging.ImageFormat]::Png)
  # 统计：近黑旧砖像素 vs 蓝色机身像素
  $b = New-Object System.Drawing.Bitmap($bmp)
  $dark=0; $blue=0; $red=0; $total=0
  for ($y=0; $y -lt $b.Height; $y++) {
    for ($x=0; $x -lt $b.Width; $x++) {
      $p = $b.GetPixel($x,$y)
      if ($p.A -lt 30) { continue }
      $total++
      if ($p.R -lt 35 -and $p.G -lt 45 -and $p.B -lt 70) { $dark++ }
      if ($p.B -gt 150 -and $p.R -lt 130 -and $p.B -gt $p.R+40) { $blue++ }
      if ($p.R -gt 190 -and $p.G -lt 120 -and $p.B -lt 130) { $red++ }
    }
  }
  $b.Dispose(); $bmp.Dispose(); $icon.Dispose()
  [IconExtract]::DestroyIcon($h[0]) | Out-Null
  [pscustomobject]@{
    file = Split-Path $exe -Leaf; requested = $size; png = (Split-Path $pngOut -Leaf)
    visible = $total; darkPct = [math]::Round(100*$dark/[math]::Max(1,$total),1)
    bluePct = [math]::Round(100*$blue/[math]::Max(1,$total),1); redPx = $red
  }
}

$shellExe = Join-Path $repo 'project\birecorder-shell\bin\Release\net8.0-windows\BiliRecorder.Shell.exe'
$setupExe = Join-Path $repo 'project\birecorder-setup\bin\Release\net8.0-windows\win-x64\BiliRecorder.Setup.exe'

$results = @()
$results += Extract-Icon $shellExe 256 (Join-Path $out 'shell-exe-256.png')
$results += Extract-Icon $shellExe 32  (Join-Path $out 'shell-exe-32.png')
$results += Extract-Icon $setupExe 256 (Join-Path $out 'setup-exe-256.png')
$results += Extract-Icon $setupExe 32  (Join-Path $out 'setup-exe-32.png')

# 快捷方式验证（临时目录，指向真实编译 EXE，IconLocation 与 common.ps1 一致）
$lnkPath = Join-Path $out 'BiliRecorder-verify.lnk'
$ws = New-Object -ComObject WScript.Shell
$sc = $ws.CreateShortcut($lnkPath)
$sc.TargetPath = $shellExe
$icoPath = Join-Path $repo 'project\birecorder-shell\assets\app.ico'
$sc.IconLocation = "$icoPath,0"
$sc.Save()
$sc2 = $ws.CreateShortcut($lnkPath)
$results += [pscustomobject]@{ file='shortcut'; requested=0; png=''; visible=0; darkPct=0; bluePct=0; redPx=0;
  iconLocation = $sc2.IconLocation; targetExists = (Test-Path $sc2.TargetPath) }

$results | Format-List
$results | ConvertTo-Json -Depth 3 | Set-Content -Encoding UTF8 (Join-Path $out 'pe-icon-verify.json')
Write-Host "Evidence saved to $out"
