# 08 构建产物与 SHA-256 校验

- 构建环境：Windows 10.0.26300 x64、Node.js v24.22.3、.NET SDK 8.0.100、FFmpeg n9.0.2-61-gd59078794d-20261121
- 构建版本：0.7.0
- 构建时间：2026-12-28 21:55–21:56（UTC+8）
- 源码提交：`01e1a6ab7be0481daa65cce72397d372bf937f49`
- 结论：**PASS（构建完整性、Setup 内嵌校验、独立启动校验）**

## 1. 最终交付产物

目录：`final-delivery-v0.7.0/`

| 产物 | 字节数 | SHA-256 |
| --- | ---: | --- |
| `BiliRecorder-Setup-0.7.0.exe` | 387058759 | `86a2ca0a20d1357fddb88412fe297c452039e53a6da56d3152771603b3308dba` |
| `BiliRecorder-0.7.0-win-x64.zip` | 224894585 | `b2023e7d883cbd893f3c302c7d78d6977985d8f29957f367ab6817420b0b2141` |
| `BiliRecorder-0.7.0-win-x64.tar` | 553841664 | `f2d286b22efd8a4d17473a57e5dea4ae5b9296ef7788dd97abc95d3ad6ee7831` |

完整表格副本：`artifacts/ui-brand-unification/final-sha256-table.md`
构建报告：`artifacts/package-070-build.json`、`artifacts/setup-070-build.json`
Setup 审计：`artifacts/ui-brand-unification/setup-audit-070.json`（PASS；PE MZ 头、尾标 `BRECSET1`、内嵌 ZIP 哈希一致）
包构建日志：`artifacts/ui-brand-unification/package-070-build.log`、`setup-070-build.log`

## 2. 构建组件

| 组件 | 构建方式 | 结果 |
| --- | --- | --- |
| UI | `npm run typecheck`、`npm run build`、`npm run build:gateway`（输出 `dist-gateway`） | PASS |
| Gateway | `node project/birecorder-gateway/scripts/build.mjs` 重建 BackendHost；源码随包复制 | PASS |
| Core | `dotnet build BililiveRecorder.Cli/BililiveRecorder.Cli.csproj -c Release -o .artifacts/backend-0.7.0`（HEAD `7b9b359...`） | PASS |
| Shell | `dotnet publish project/birecorder-shell/BiliRecorder.Shell.csproj -c Release -r win-x64 --self-contained true -o artifacts/shell-0.7.0/publish` | PASS |
| Setup | `node project/birecorder-setup/build.mjs`（嵌入 0.7.0 ZIP） | PASS |
| Windows x64 ZIP/TAR | `node project/birecorder-installer/build-package.mjs --version 0.7.0 ...` 输出新目录 | PASS |

构建日志：`artifacts/ui-brand-unification/build-{backendhost,core,shell}-070.log`。

## 3. 包内容与版本核对

- 包 `manifest.json`：
  - `version: 0.7.0`
  - `platform: win-x64`
  - `upstream.commit: a27640a33bcc35e09c76111c14e1d3627805e483`
  - `sourceCommits.root: 01e1a6ab7be0481daa65cce72397d372bf937f49`
  - `sourceCommits.core: 7b9b359d8bf8f6bc277af1319dc5a92a9b07cfd8`
  - `packageFileCount: 1495`、`uncompressedBytes: 552602292`
- ZIP 内含 `manifest.json`、`sha256.json`、`app/birecorder-ui/dist-gateway/index.html`、`app/birecorder-gateway/src/product-db.js`、`app/birecorder-shell/birecorder-shell.exe`、`runtime/node.exe`、`runtime/dotnet.exe`、`licenses/`。
- 长路径 SQLite 修复已进入最终包：`app/birecorder-gateway/src/product-db.js` 包含 `\\?\` 路径归一化（Windows 盘符、UNC、长路径保护）。
- 构建产物无临时构建路径引用：`dist-gateway/index.html` 无 `5173/localhost/127.0.0.1` 硬编码。
- 旧候选安装包未复用，旧交付目录未覆盖。

## 4. 安装与独立运行验证

- 安装包静默安装到隔离目录：退出码 0，`status=PASS`，版本 0.7.0，WebView2 存在。
- 独立启动验证（不依赖开发目录）：启动安装目录内 `runtime/node.exe` + `birecorder-gateway/gateway.js` + 安装目录内 `backend/BililiveRecorder.Cli.dll` 与 `runtime/dotnet.exe`；`/health` 200、`/ui/` 200（2282 bytes）、生成 `birecorder.db` 与迁移报告、无 stderr。
- 证据：`artifacts/ui-brand-unification/standalone-verify-070.json`、`standalone-verify-070.log`。
- 说明：独立校验中 `/api/v1/status` 与 `/api/snapshot` 直接访问返回 401 属于网关认证设计要求（需引导 bootstrap/会话令牌），UI 通过 bootstrap 已正常访问。

## 5. 尚存风险

- 产物未做 Authenticode 代码签名；未执行公开分发前的完整许可证/Corresponding Source 合规重建。
- `artifacts/ui-brand-unification/package-audit-070.json` 因本机缺少 `unzip` 可执行文件未生成 PASS 报告；已用 .NET ZipFile 核对包条目、Setup 审计（PASS）、隔离安装与独立启动验证替代。