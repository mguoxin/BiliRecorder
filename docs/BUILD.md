# BiliRecorder 构建说明

本文记录 0.5.1 最终交付版的复现路径。构建不访问真实 B 站账号，不执行真实直播录制。

## 1. 固定输入

| 输入 | 值 |
| --- | --- |
| OS | Windows 10 / 11 x64 |
| .NET SDK | 8.0.100 或兼容 8.0 SDK |
| Node.js | 24.22.3 |
| npm | 与 Node.js 24 配套 |
| FFmpeg | `n9.0.2-61-gd59078794d-20261121` |
| WebView2 SDK | `1.0.4370.26` |
| 上游标签 | `v2.20.0` |
| 上游提交 | `a27640a33bcc35e09c76111c14e1d3627805e483` |
| WebUI 子模块 | `08fd0be31c7d4a496f9202199ff3b4a9e05e8d56` |
| test-data 子模块 | `28aa6c68ae6abf3242e42db703ef1676ecbb22fd` |
| Core 补丁 HEAD | `7b9b359d8bf8f6bc277af1319dc5a92a9b07cfd8` |

不要把本地 `experiments/`、`.nuget/`、`.nuget-packages/`、`.runtime/`、`bin/`、`obj/`、`dist/` 或 `.staging/` 当作源码输入提交。

## 2. 目录边界

当前开发快照的自研源码位于 `project/birecorder-*`，官方源码位于 `project/BililiveRecorder`。`src/` 和 `upstream/` 是公开仓库干净导入后的目标边界；在 24 小时 soak 结束前不移动运行中的源码路径。

## 3. 构建组件

以下命令在仓库根目录执行。若使用项目隔离 SDK，可先将 `dotnet` 替换为 `experiments/tools/dotnet/dotnet.exe`。

### 3.1 品牌图标

```bash
node project/birecorder-brand/build-icons.mjs
```

输出 SVG、四尺寸 PNG 和 ICO。图标生成脚本只使用 Node.js 内置能力。

### 3.2 自定义 UI

```bash
cd project/birecorder-ui
npm ci
npm run typecheck
npm run lint
npm run build
npm run build:gateway
```

发布包使用 `dist-gateway/`，不是 `dist/`。

### 3.3 BackendHost

```bash
node project/birecorder-gateway/scripts/build.mjs
```

输出位于 `project/birecorder-gateway/BackendHost/bin/Release/net8.0/`。

### 3.4 官方 CLI/Core

在 `project/BililiveRecorder` 中确认当前分支为 `birecorder/stage-2-runtime-cookie`，HEAD 为 `7b9b359d8bf8f6bc277af1319dc5a92a9b07cfd8`，然后执行：

```bash
dotnet build BililiveRecorder.Cli/BililiveRecorder.Cli.csproj -c Release -o .artifacts/backend-0.4.1
```

发布包要求该输出为 framework-dependent，不能包含 `includedFrameworks`。

### 3.5 Windows 桌面壳

```bash
dotnet publish project/birecorder-shell/BiliRecorder.Shell.csproj -c Release -r win-x64 --self-contained true -o artifacts/shell-fix/publish --artifacts-path artifacts/shell-fix/artifacts
```

发布包构建器会排除 PDB 和 MockGateway 测试文件。

## 4. 打包

设置以下变量指向实际本地输入：

```bash
SHELL=artifacts/shell-fix/publish
BACKEND=project/BililiveRecorder/.artifacts/backend-0.4.1
NODE=project/birecorder-installer/.staging/BiliRecorder-0.5.1-final-release/runtime/node.exe
DOTNET=project/birecorder-installer/.staging/BiliRecorder-0.5.1-final-release/runtime/dotnet.exe
FFMPEG=project/birecorder-installer/.staging/BiliRecorder-0.5.1-final-release/runtime/ffmpeg/ffmpeg.exe
```

执行：

```bash
node project/birecorder-installer/build-package.mjs \
  --version 0.5.1 \
  --shell "$SHELL" --backend "$BACKEND" \
  --gateway project/birecorder-gateway \
  --ui project/birecorder-ui/dist-gateway \
  --media project/birecorder-media \
  --node "$NODE" --dotnet "$DOTNET" --ffmpeg "$FFMPEG" \
  --output final-delivery \
  --staging project/birecorder-installer/.staging/BiliRecorder-0.5.1-final \
  --upstream-commit a27640a33bcc35e09c76111c14e1d3627805e483 \
  --core-commit 7b9b359d8bf8f6bc277af1319dc5a92a9b07cfd8
```

构建器自动打包 `licenses/` 下的许可证和依赖清单，生成 ZIP、TAR、`manifest.json` 和 `sha256.json`。不要覆盖已验收的稳定包；为新候选使用独立输出目录。

## 5. 图形化 EXE 安装器

```bash
node project/birecorder-setup/build.mjs
```

脚本会发布自包含 WinForms 安装器，把 0.5.1 ZIP 追加到 EXE 末尾，并生成：

```text
final-delivery/BiliRecorder-Setup-0.5.1.exe
```

安装器复用 `install.ps1` 的安装、升级、回滚、快捷方式和数据保护逻辑。普通用户双击 EXE 即可安装。

## 6. 验证

```bash
node scripts/audit-package.mjs final-delivery/BiliRecorder-0.5.1-win-x64.zip --json artifacts/package-audit.json
ZIP_SHA=$(sha256sum final-delivery/BiliRecorder-0.5.1-win-x64.zip | cut -d' ' -f1)
node scripts/audit-setup.mjs final-delivery/BiliRecorder-Setup-0.5.1.exe "$ZIP_SHA" artifacts/setup-audit.json
node scripts/build-source-bundle.mjs
node scripts/scan-secrets.mjs artifacts/security-scan.json
node scripts/generate-dependency-inventory.mjs
node tests/stage-4/reliability/media-growth.test.mjs
```

安装生命周期：

```bash
powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass \
  -File tests/stage-3/installer/run-installer-test.ps1 \
  -PackageV1 artifacts/packaging-fixed-thread/BiliRecorder-0.5.0-win-x64.zip \
  -PackageV2 final-delivery/BiliRecorder-0.5.1-win-x64.zip \
  -EvidenceDir artifacts/installer-results
```

短时录制冒烟（长期 soak 不是交付前置条件）：

```bash
SOAK_SECONDS=60 SOAK_SCOPE='0.5.1 60-second synthetic recording smoke' node tests/stage-4/reliability/run-soak.mjs
```

默认运行 24 小时；交付验收使用 `SOAK_SECONDS=60` 的短时合成流 smoke。该测试使用本地 mock B 站 API 和循环合成 FLV，不访问真实 B 站。

## 7. 公开分发前置条件

本地构建成功不等于公开发布合规。公开前必须完成：

- 干净仓库导入和完整历史 secret scan；
- 精确 Corresponding Source 打包及干净机器重建；
- NuGet/npm 通知文本和许可人工审查；两个原未知 NuGet 包已确认 MIT，npm 运行时通知文本已补齐；
- FFmpeg 精确对应源码、BtbN 构建脚本和重链接材料已包含；
- Authenticode 签名；
- 真实 B 站授权验收；
- 多屏、多 DPI、真实磁盘耗尽和断电测试；
- 负责人批准公开仓库、Release 和安装包。

长期 soak 已按负责人决定取消作为交付前置条件，但长期稳定性仍标记为未验证。
