# BiliRecorder 新品牌资源部署脚本（可重复执行）
# 1) 备份将被覆盖的既有文件到 backup-pre-logo/ 并记录 SHA-256
# 2) 按集成映射复制新资源；不触碰 final-delivery* / artifacts / .staging
$ErrorActionPreference = 'Stop'
$repo = 'C:\Users\kglpl\Desktop\BiliRecorder'
$src  = Join-Path $repo 'design\brand-logo'
$bak  = Join-Path $src 'backup-pre-logo'
New-Item -ItemType Directory -Force -Path $bak | Out-Null

$hashLog = @()
function Backup-File([string]$target) {
  if (Test-Path -LiteralPath $target) {
    $rel = $target.Substring($repo.Length + 1)
    $dest = Join-Path $bak $rel
    New-Item -ItemType Directory -Force -Path (Split-Path $dest) | Out-Null
    if (Test-Path -LiteralPath $dest) {
      # 保留首次备份（原始旧资源），重复执行不覆盖
      $h = (Get-FileHash -LiteralPath $dest -Algorithm SHA256).Hash
    } else {
      Copy-Item -LiteralPath $target -Destination $dest -Force
      $h = (Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash
    }
    $script:hashLog += [pscustomobject]@{ path = $rel; sha256_before = $h }
  }
}
function Deploy([string]$from, [string]$to) {
  if (-not (Test-Path -LiteralPath $from)) { throw "missing source: $from" }
  Backup-File $to
  New-Item -ItemType Directory -Force -Path (Split-Path $to) | Out-Null
  Copy-Item -LiteralPath $from -Destination $to -Force
  Write-Host "deployed: $($to.Substring($repo.Length+1))"
}

$ico = Join-Path $src 'ico\bili-recorder.ico'
$fullSvg = Join-Path $src 'svg\mark-full.svg'
$smallSvg = Join-Path $src 'svg\mark-small.svg'

# --- 1. 品牌母版 birecorder-brand ---
$brand = Join-Path $repo 'project\birecorder-brand\assets'
Deploy $fullSvg (Join-Path $brand 'app.svg')
Deploy $ico     (Join-Path $brand 'app.ico')
foreach ($s in 16,24,32,40,48,64,128,256) {
  Deploy (Join-Path $src "png\mark-$s.png") (Join-Path $brand "png\app-$s.png")
}
# 完整品牌套件（组合标/单色/深色/SVG 源）
$kit = Join-Path $brand 'kit'
New-Item -ItemType Directory -Force -Path (Join-Path $kit 'svg'),(Join-Path $kit 'png') | Out-Null
Get-ChildItem (Join-Path $src 'svg') -Filter *.svg | ForEach-Object {
  Copy-Item $_.FullName (Join-Path $kit "svg\$($_.Name)") -Force
}
foreach ($n in 'lockup-light.png','lockup-dark.png','mark-on-dark-512.png','mark-on-light-512.png','mark-mono-ink-512.png','mark-mono-white-512.png') {
  Copy-Item (Join-Path $src "png\$n") (Join-Path $kit "png\$n") -Force
}

# --- 2. 桌面壳 EXE/窗口/托盘 ---
Deploy $ico (Join-Path $repo 'project\birecorder-shell\assets\app.ico')

# --- 3. Web UI public（favicon / 构建拷贝） ---
$pub = Join-Path $repo 'project\birecorder-ui\public\brand'
Deploy $fullSvg (Join-Path $pub 'app.svg')
Deploy $smallSvg (Join-Path $pub 'favicon.svg')
Deploy $ico (Join-Path $pub 'app.ico')
Deploy (Join-Path $src 'png\mark-256.png') (Join-Path $pub 'app-256.png')
foreach ($s in 16,24,32,48,64,128,256) {
  Copy-Item (Join-Path $src "png\mark-$s.png") (Join-Path $pub "app-$s.png") -Force
}

# --- 4. Web UI 源码资源（侧栏/标题栏/关于页） ---
$uiAssets = Join-Path $repo 'project\birecorder-ui\src\assets\brand'
Deploy $smallSvg (Join-Path $uiAssets 'app.svg')
Deploy $fullSvg  (Join-Path $uiAssets 'about-mark.svg')
Copy-Item (Join-Path $src 'svg\lockup-light.svg') (Join-Path $uiAssets 'lockup-light.svg') -Force
Copy-Item (Join-Path $src 'svg\lockup-dark.svg')  (Join-Path $uiAssets 'lockup-dark.svg') -Force

# --- 5. 根 assets 镜像 ---
$rootAssets = Join-Path $repo 'assets\brand'
Deploy $fullSvg (Join-Path $rootAssets 'app.svg')
Deploy $ico (Join-Path $rootAssets 'app.ico')
Deploy (Join-Path $src 'png\mark-256.png') (Join-Path $rootAssets 'app-256.png')

$hashLog | ConvertTo-Json -Depth 3 | Set-Content -Encoding UTF8 (Join-Path $bak 'hashes-before.json')
Write-Host "`nBackup hash log: design\brand-logo\backup-pre-logo\hashes-before.json ($($hashLog.Count) files)"
