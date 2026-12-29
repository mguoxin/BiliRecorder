# BiliRecorder 项目布局（V0.8.3 Portable 正式版基线）

## 当前有效交付

- `release/v0.8.3-portable/`：当前正式应用交付目录。
  - `BiliRecorder-V0.8.3-Portable.zip`：正式便携版压缩包（唯一应用交付形式）。
  - `BiliRecorder-V0.8.3-Portable/`：解压后的应用目录。
  - `SHA256SUMS.txt`、`RELEASE-MANIFEST.json`、`RELEASE-NOTES.md`、`TEST_RESULTS.md`、`BUILD_RECORD.md`：正式发布材料与验收证据。
- `release/0.8.2-portable/`：历史受保护交付，只读保留，不覆盖。
- `scripts/build-portable.mjs`：便携版可复现构建脚本。
- `scripts/verify-portable.mjs`：便携版独立环境解压/启动/单实例/优雅退出/重启验收脚本。

## 源码与核心

- `project/birecorder-shell/`：C# Windows 桌面壳（WinForms + WebView2，无边框窗口，便携版入口 `BiliRecorder.exe`）。
- `project/birecorder-gateway/`：Node.js 安全网关、产品 API、录制索引、自动封装队列；含运行所需 `BackendHost` 发布文件。
- `project/birecorder-ui/`：Vue 3 + Vite 前端源码与 `dist-gateway` 构建产物。
- `project/birecorder-media/`：媒体处理 CLI（校验/Remux）。
- `project/birecorder-brand/`：正式 03-A 品牌素材。
- `project/BililiveRecorder/`：官方 v2.20.0 基线及本地 Core 补丁工作树；含 `BackendHost` 源码。
- `project/birecorder-installer/`、`project/birecorder-setup/`：历史安装器/Setup 源码与打包脚本（当前不作为应用交付形式；保留用于维护与回滚）。
- `project/BililiveRecorder-*`：官方关联工作树/研究副本（保留，未清理）。

## 文档与脚本

- `docs/`：需求、架构、决策、安全、用户、维护、构建、安装与便携版说明（`docs/PORTABLE.md`）。
- `scripts/`：便携版构建/验收、包审计、secret scan、依赖清单、存储生命周期等脚本。
- `tests/`、`artifacts/`：自动化与回归测试、当前有效构建验收产物。
- `licenses/`：GPL、Node、WebView2、.NET、FFmpeg 和依赖许可材料。

## 归档

- `archive/legacy-deliveries-20261229/`：0.5.1–0.8.2 历史交付目录（含原始受保护 0.8.2 三件套与 93 份报告证据），保留 SHA-256 与清单，不再与当前有效交付混淆。
- `archive/history-notes-20261229/`：旧项目汇报、旧清理/稳定性报告等历史文档。
- `archive/`：无法判断用途的历史材料；先归档，不直接销毁证据。

## 规则

1. 不删除唯一一份历史证据；有保留价值的历史交付先归档并登记哈希。
2. 不覆盖原始受保护 0.8.1/0.8.2 证据。
3. 不把源码、Core、锁文件、必要依赖或用户数据当作构建垃圾。
4. 当前正式应用交付位于 `release/v0.8.3-portable/`；不覆盖受保护的 `release/0.8.2-portable/` 与历史归档。
5. 真实 B 站账号、Cookie、真实录播文件仍按授权边界保护。