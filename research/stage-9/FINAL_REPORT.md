# BiliRecorder 阶段 9：核验、整理与发布准备报告

- 日期：2026-11-30
- 基线：根仓库 `133f740a250d6ef85579b3b4b21d6b60521dafbb`；官方 `v2.20.0` / `a27640a33bcc35e09c76111c14e1d3627805e483`；Core HEAD `7b9b359d8bf8f6bc277af1319dc5a92a9b07cfd8`
- 范围：soak 误判定因、生产包加固、WebView2 线程竞态、目录边界、安全/隐私/许可证审查、GitHub 与网站发布材料
- 公开动作：未创建公开仓库、未 Push、未发布 Release、未上传安装包
- 真实 B 站：`WAITING_FOR_USER_AUTHORIZATION`

## 1. 总结

本轮完成了实际代码修复、包加固、安装回归、目录与发布边界建立，以及安全/许可证材料准备。当前推荐本地候选为 `artifacts/packaging-fixed-thread/BiliRecorder-0.5.0-win-x64.zip`，但它仍是候选，不是可公开分发的稳定版。

最重要的两项产品/测试修复：

1. soak 的 `media-growth-stalled` 来自 harness 只跟踪历史最大单文件，不能识别 Core 分段轮转；已改为任一文件增长或新分段出现即更新活性，并增加回归测试。
2. 最终候选自测发现网关重启事件从线程池访问 WebView2；已将重连封送到 WinForms UI 线程。旧失败证据保留，修复后安装后自测连续 4 次 37/37 PASS。

## 2. 基线核验

| 项目 | 结果 |
| --- | --- |
| 根仓库 | `stage-2`，HEAD `133f740`，无远程 |
| 官方仓库 | 独立 Git，分支 `birecorder/stage-2-runtime-cookie`，HEAD `7b9b359` |
| 上游标签 | `v2.20.0^{}` = `a27640a` |
| WebUI 子模块 | `08fd0be31c7d4a496f9202199ff3b4a9e05e8d56` |
| test-data 子模块 | `28aa6c68ae6abf3242e42db703ef1676ecbb22fd` |
| 关联工作树 | lifecycle、npm-worktree、reliability 三个工作树边界完整 |
| 原始 0.5.0 ZIP | SHA-256 `ecacca1334e76d0fa7c96dee418e81e9de4f0d299e860c8f1450b0fb31537473`，未覆盖 |

## 3. soak 误判定因与新运行

### 3.1 根因

Core 每约 193 秒生成新 FLV 分段。旧监控用 `maxBytes` 记录历史最大单文件，新分段从较小尺寸开始，永远不会立刻超过旧最大值，因此 `lastGrowthAt` 停止更新并误报停滞。实际目录持续增长并不断出现新分段。

### 3.2 修复

- 新增 `observeMediaGrowth(media, previous)`。
- 同文件大小或 mtime 增长、新文件出现均视为增长。
- 记录 `totalBytes`、`observedFiles`、`newFiles`、`grew`。
- 新增 `media-growth.test.mjs`，覆盖同文件增长、较小新分段、累计字节和空闲检测。

### 3.3 当前状态

新运行：`soak-2026-11-30T01-20-47-985Z`。

快照时间 `2026-11-30T03:20:22Z`：

- 状态：`RUNNING`
- elapsed：7,174 秒
- samples：238
- observedFiles：62
- totalBytes：1,083,753,959
- lastGrowthAt：`2026-11-30T03:20:22.253Z`
- failures：0

旧运行继续保留：旧有限源和旧循环流分别有 1,228 和 1,018 条失败记录，其中包含真实源结束与 harness 假停滞；不得改写为 PASS。

## 4. 生产包加固

### 4.1 原始 0.5.0 审计

- ZIP 952 项，内部 950 项 SHA-256 全部匹配：PASS。
- 5 个 Core PDB、4 个 MockGateway 文件：FAIL。
- Node、WebView2、FFmpeg 许可证缺失：FAIL。
- 文本凭据模式、文本本机用户路径：PASS。

原始失败报告：`research/stage-9/release-audit/original-050-package-audit.json`。

### 4.2 修复

- 构建器排除 PDB 和 MockGateway。
- 自动打包 `licenses/`。
- 收集 Node、WebView2、.NET、FFmpeg、上游 GPL 许可证。
- 生成 npm/NuGet 依赖清单。
- 自研 npm 包许可元数据统一为 GPL-3.0。
- 新增 `scripts/audit-package.mjs`。

### 4.3 最终候选

| 文件 | 字节数 | SHA-256 |
| --- | ---: | --- |
| `artifacts/packaging-fixed-thread/BiliRecorder-0.5.0-win-x64.zip` | 223,555,960 | `cfe0db17e662334398f6dcc424fdcb0902d107c48cbd151c8e2c74df340b8379` |
| `artifacts/packaging-fixed-thread/BiliRecorder-0.5.0-win-x64.tar` | 543,938,560 | `eb4f6df790e0724af31ce9ac1c901a127fc9b5fb94216110646d61580a6471fe` |

最终包审计：PASS，953 个文件，951 项内部 SHA-256 全部匹配，禁用文件 0，必需许可证齐全，文本凭据/本机路径 0。

## 5. WebView2 线程竞态

### 5.1 失败证据

最终候选安装后自测出现：

- `shell-settings-persisted`：FAIL。
- `reconnect-failed`：`CoreWebView2 can only be accessed from the UI thread`。

日志：`research/stage-9/release-audit/selftest-logs/shell-ux-20261130-103542-17184.log`。

### 5.2 修复

`MainForm` 不再在 `GatewayProcess.Restarted` 回调中直接执行 `ReconnectAsync`，改为 `QueueReconnect` 通过 `BeginInvoke` 封送到 WinForms UI 线程。

### 5.3 回归

- 隔离构建：PASS。
- 最终包审计：PASS。
- 0.4.4 → 0.5.0 安装、升级、回滚、卸载、备份恢复：PASS。
- 安装后真实网关壳自测：37/37，连续 4 次 PASS。
- 修复后日志未再出现跨线程 WebView2 异常。

## 6. 回归矩阵

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| UI typecheck | PASS | `npm run typecheck` |
| UI lint | PASS | `npm run lint` |
| Gateway syntax | PASS | 24 个 JS 文件 |
| Gateway unit | PASS | 8/8 |
| Gateway full selftest | PASS | 36/36 |
| Media protection | PASS | 12/12 |
| Soak monitor rotation | PASS | `media-growth.test.mjs` |
| Shell isolated build | PASS | `shell-thread-fix-build.log` |
| Final package audit | PASS | `packaging-thread-fix-audit.json` |
| Final installer lifecycle | PASS | `installer-final-thread/installer-results.json` |
| Final installed shell selftest | PASS | `packaging-final-exact-shell-selftest.json`，37/37 |
| Release local links | PASS | 12 个 Markdown 文件，缺失链接 0 |
| Release SHA-256 | PASS | `sha256-verify.log` |
| 24h soak | RUNNING | 7,174 秒，0 failures |
| 真实 B 站 | WAITING_FOR_USER_AUTHORIZATION | 未执行 |

## 7. 安全、隐私与许可证

### 7.1 Secret 扫描

- 根仓库：890 个文本文件、39 个可达提交，凭据规则命中 0。
- 本机用户路径：9,857 处工作树/历史候选，公开前必须干净导入和脱敏。
- 上游仓库：404 个文本文件、1,010 个可达提交，凭据规则 0、本机路径 0。
- 自定义正则扫描不能证明零泄露；公开前仍需专业 secret scanner。

### 7.2 依赖清单

- 自研 UI npm：222 项。
- 官方 WebUI npm：333 项。
- CLI NuGet：163 项，其中 4 项为项目自身程序集。
- 外部未知许可 2 项：
  - `HierarchicalPropertyDefault/0.1.4-beta-g75fdf624b1`
  - `StructLinq/0.28.1`

### 7.3 剩余合规项

- 完整 Corresponding Source ZIP 未生成。
- FFmpeg 对应源码或重链接材料未验证。
- Authenticode 签名未完成。
- 组合作品、LGPL、Installation Information 法律审查未完成。
- 干净仓库完整历史专业扫描未执行。

## 8. 目录整理

- 新建 `assets/`、`scripts/`、`licenses/`、`release/`、`artifacts/`、`research/stage-9/`。
- 新建 `src/`、`upstream/` 目标边界说明。
- 新建 `PROJECT_LAYOUT.md`、`release/0.5.0/DIRECTORY_MAP.md`。
- 原始审计、安装日志、自测日志、secret scan 和目录盘点移入 `research/stage-9/release-audit/`，不进入公开 release 目录。
- `.gitignore` 增加 artifacts、stage-9 原始审计、测试运行目录和 reliability 工作树。
- 工作树约 78 GiB；installer 62G、stage-4 测试 13G、shell 3.0G。
- `src/` 与 `upstream/` 的物理迁移明确延期到 soak 完成，避免破坏运行中的重启/故障注入和嵌套 Git 工作树。

## 9. 发布材料

已准备：

- 根 `README.md`
- `docs/BUILD.md`
- `release/0.5.0/README.md`
- `RELEASE_NOTES.md`
- `UPSTREAM_AND_MODIFICATIONS.md`
- `PUBLIC_EXCLUSIONS.md`
- `PUBLIC_RELEASE_CHECKLIST.md`
- `SECURITY_PRIVACY_REPORT.md`
- `DIRECTORY_MAP.md`
- `FILE_MANIFEST.md`
- `WEBSITE_COPY.md`
- `SHA256SUMS.txt`
- 品牌图标和 7 张截图

## 10. 未完成与停止条件

| 项目 | 状态 |
| --- | --- |
| 24 小时 soak | RUNNING |
| 真实 B 站录制 | WAITING_FOR_USER_AUTHORIZATION |
| 多屏、多 DPI | NOT TESTED |
| 真实磁盘耗尽 | NOT TESTED |
| 断电 | NOT TESTED |
| Authenticode 签名 | NOT TESTED |
| Corresponding Source | BLOCKED |
| FFmpeg 源码/重链接 | BLOCKED |
| 2 个未知 NuGet 许可 | BLOCKED |
| 公开仓库、Push、Release | NOT AUTHORIZED IN THIS ROUND |

不得把本报告表述为最终产品验收通过。只有 soak、真实授权录制、P0/P1、安装/升级/卸载/恢复、签名、合规和文档全部收口后，才可申请最终公开发布。

## 11. 主要证据路径

- `research/stage-9/release-audit/packaging-thread-fix-build.log`
- `research/stage-9/release-audit/packaging-thread-fix-audit.json`
- `research/stage-9/release-audit/installer-final-thread/installer-results.json`
- `research/stage-9/release-audit/packaging-final-exact-shell-selftest.json`
- `research/stage-9/release-audit/packaging-thread-fix-shell-selftest-repeat-1.json`
- `research/stage-9/release-audit/packaging-thread-fix-shell-selftest-repeat-2.json`
- `research/stage-9/release-audit/security-scan.json`
- `research/stage-9/release-audit/upstream-security-scan.json`
- `research/stage-9/release-audit/dependency-inventory-summary.json`
- `research/stage-9/release-audit/directory-sizes.txt`
- `research/stage-9/release-audit/sha256-verify.log`
- `research/stage-4/logs/soak-2026-11-30T01-20-47-985Z-progress.json`
