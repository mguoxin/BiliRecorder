# BiliRecorder 0.4.0 最终交付报告

- 报告版本：v0.2
- 日期：2026-11-29
- 授权：最高研发授权持续执行
- 交付版本：0.4.0
- 总体结论：**离线完整版交付 PASS；真实 B 站验收 `WAITING_FOR_USER_AUTHORIZATION`；整体 PARTIAL**
- 停止点：离线可实现功能已完成，停止新增功能，等待负责人真实服务授权或最终验收

## 1. 交付摘要

**[已验证事实]** BiliRecorder 0.4.0 已形成可本地安装、启动、升级、回滚、卸载和恢复数据的 Windows 桌面软件。自定义 Vue UI、WebView2 桌面壳、安全网关、官方 CLI/Core/Web、DPAPI 凭据、媒体保护、文件管理、迁移诊断和用户文档均已实现。

**[已验证事实]** 真实桌面壳、真实网关、官方 CLI 与本地 mock Bilibili 合成流端到端测试 13/13 PASS，覆盖自动录制、文件增长、UI 连接、壳崩溃后继续录制、壳重启接管、断流恢复、手动停止/开始、FFmpeg 完整解码、SHA-256、仅回环路由和优雅关闭。

**[已验证事实]** 最终 ZIP 包含 940 个文件，解压约 541,734,937 字节；ZIP SHA-256 为 `d4dcb575195fc6f70523759f241d01db3b951a3d7ba2ef36bf921457d4c2fcc1`，TAR SHA-256 为 `1bbe33d6d3c9254335fb507340b4d51014d5b6fe839aec89d7c623a9a969b7ab`。

**[待验证事项]** 2026 年 11 月未使用真实 B 站账号、Cookie 或直播流。真实录制、真实磁盘耗尽、断电、数天 soak、多屏多 DPI 视觉、代码签名和自动更新未完成，不宣称正式开发完成。

## 2. 基线与源码关系

- 上游：`BililiveRecorder/BililiveRecorder`
- 上游标签：`v2.20.0`
- 上游 commit：`a27640a33bcc35e09c76111c14e1d3627805e483`
- WebUI 子模块：`08fd0be31c7d4a496f9202199ff3b4a9e05e8d56`
- test-data 子模块：`28aa6c68ae6abf3242e42db703ef1676ecbb22fd`
- 根仓分支：`stage-2`
- Core 补丁分支：`birecorder/stage-2-runtime-cookie`
- Core 补丁提交：`3a81809590251f338673602356f18548036b36ed`

Core 本地补丁仅包括运行时 Cookie 加载、配置序列化排除 Cookie 和停止记录原始配置 JSON，不重写录制核心。GitVersion 将本地补丁构建报告为 2.20.x；上游基线仍为 v2.20.0。

## 3. 0.4.0 新增能力

### 3.1 原生桌面体验

- WebMessage 桥接支持最小化、关闭、托盘策略、就绪和状态查询。
- 页面首个文档创建前注入只读 `window.__BILIRECORDER_SHELL__` 标记。
- 窗口边界和托盘策略原子保存到 `runtime/shell-state.json`。
- 关闭窗口默认驻留托盘；可在设置页调整关闭/最小化策略。
- 安装后的桌面壳优先使用包内网关、UI、Node、.NET 和 BackendHost，不依赖源码工作树。

### 3.2 文件历史与任务管理

- 文件和历史来自录制根目录安全扫描，明确标记状态为推断。
- 打开目录通过 BackendHost 调用 Windows Explorer，允许打开录制根目录或选中根目录内文件。
- 文件移除仅允许已完成媒体，使用 Windows 回收站，不提供永久删除接口。
- 越界、父目录穿越、junction/symlink、未知 ID、录制中、不完整、附属文件和已变化文件均拒绝。
- 开始/停止录制 API 等待官方核心确认状态后再返回，避免界面短暂显示错误状态。

### 3.3 迁移、诊断与文档

- `migrate-data.ps1` 支持 dry-run、迁移前完整备份、未知新 schema 拒绝和迁移日志。
- `diagnostics.ps1` 输出脱敏 ZIP 与 SHA-256，排除 DPAPI、会话秘密、WebView2 数据和录制媒体。
- 新增 `docs/USER_GUIDE.md`、`docs/TROUBLESHOOTING.md`、`docs/MAINTENANCE.md`。
- 新版安装器可安装旧包；旧包缺少迁移/诊断工具时按实际能力跳过，升级到 0.4.0 时再执行迁移。

## 4. 功能与验证结果

| 范围 | 结果 | 证据 |
| --- | --- | --- |
| 自定义 UI mock E2E | 13/13 PASS | `project/birecorder-ui/.runtime/e2e/result.json` |
| 自定义 UI 网关模式 | 6/6 PASS | `project/birecorder-ui/.runtime/gateway-ui-e2e/result.json` |
| 桌面壳 mock 自测 | 31/31 PASS | `research/stage-3/logs/shell-ux-selftest-20261129-162358.json` |
| 桌面壳真实网关自测 | 35/35 PASS | `research/stage-3/logs/shell-ux-real-gateway-selftest-02.json` |
| 最终安装包内桌面壳 | 35/35 PASS | `research/stage-3/logs/package-0.4.0-installed-shell-real-gateway-selftest.json` |
| 安全网关 | 36/36 PASS | `research/stage-2/logs/gateway-selftest.json` |
| BackendHost/Node 文件操作 | 17 PASS、1 symlink 权限跳过 | `project/birecorder-gateway/test/file-ops.test.mjs` |
| 文件操作适配器 | 5/5 PASS | `project/birecorder-gateway/test/ui-file-ops.test.mjs` |
| 离线端到端录制 | 13/13 PASS | `research/stage-3/logs/offline-e2e-2026-11-29T08-26-54-249Z-result.json` |
| 迁移与诊断 | 11/11 PASS | `tests/stage-3/installer/results/installer-docs-20261129T082823989Z-abe3fb40/installer-docs-results.json` |
| 媒体保护 | 12/12 PASS | `research/stage-3/logs/media-tests-final-02.log` |
| 30 分钟合成流 soak | 20/20 PASS | `research/stage-3/logs/lifecycle-2026-11-29T06-48-35-925Z-result.json` |
| Core net8 | 156 PASS、1 manual skip | `research/stage-3/logs/upstream-regression-20261129-07-core-tests-net8-release.log` |
| Core net4.8 | 156 PASS、1 manual skip | `research/stage-3/logs/upstream-regression-20261129-08-core-tests-net48-release.log` |
| Flv.Tests | 51/51 PASS | `research/stage-3/logs/upstream-regression-20261129-04-flv-tests-release.log` |
| Web.Tests | 7/7 PASS | `research/stage-3/logs/upstream-regression-20261129-05-web-tests-release.log` |
| WPF net472 | BLOCKED | 缺 .NET Framework 4.7.2 引用程序集，错误 MSB3644 |
| 0.3.5→0.4.0 安装生命周期 | PASS | `tests/stage-3/installer/results/installer-20261129T091713789Z-319e7176/installer-results.json` |

### 4.1 离线端到端量化

- 官方房间自动录制、文件持续增长、自定义 UI 显示真实房间和录制状态均通过。
- 强杀桌面壳后网关和官方后端存活，文件继续增长。
- 桌面壳重启后接管原会话，未重启 Core。
- mock 网络暂停/恢复后文件继续增长。
- 手动停止和重新开始均等待核心确认。
- 最终文件 234,759 字节，SHA-256 `5b5a6d72a4d37f169be3b181d938aa9197fad532c1333ce6db5ec662fa83e355`，FFmpeg 完整解码退出码 0。
- mock 请求 11 次，0 意外路由，未访问真实 B 站。

### 4.2 安装与维护

- 运行进程拒绝且不强杀。
- 首次/重复安装、升级保留旧版本、快捷方式更新、数据备份/恢复、拒绝覆盖、回滚均通过。
- 默认卸载保留数据；确认删除数据前生成并验证备份。
- 升级 0.3.5 到 0.4.0 自动迁移数据 schema 0→1。
- 0.3.5 稳定安装包保留不动。

## 5. Git 提交与回滚

主要根仓提交：

- `96c4466` 自定义 Vue UI
- `a41e8d7` WebView2 桌面壳
- `96398b1` 媒体保护
- `5983feb` 最高研发授权
- `bab0c1a` 单房间 UI 业务闭环
- `37dcfa5` 网关业务适配与 P1 hardening
- `94463e6` DPAPI 凭据
- `f295d08` UI 凭据设置
- `14d3834` 包内 FFmpeg 路径
- `944ea90` Windows 安装器
- `ad458ce` 凭据 UI 回归
- `dbf2889` 官方 CLI 凭据生命周期回归
- `f5aff5b` 0.3.5 最终交付
- `45d48a8` 0.4.0 离线完整版、原生桥接、文件操作、迁移诊断与端到端验证

Core 独立提交 `3a81809` 可单独 revert；npm 使用 `4617d5b`/`45a8819` 独立回滚。安装器回滚使用版本备份，不修改数据目录。0.4.0 组件提交在最终验收提交中登记。

## 6. 失败与修复记录

- 离线 harness 首次路径计算错误，证据误写桌面目录；已移回项目并修正路径，保留首次失败。
- 停止 API 首次返回过早；改为轮询官方核心确认状态。
- 重新开始录制的增长检测误选旧文件；改为比较所有 FLV 文件增长。
- 新版安装器首次安装旧包时强制要求新迁移脚本；改为按包内能力启用。
- 安装测试的测试-owned `cmd.exe` 子进程清理存在竞态；改为清理整个测试进程树并等待退出。
- 包内壳直接从 staging 布局运行时找不到 runtime；确认安装布局与 staging 布局不同，改为安装后验证。安装后壳优先使用包内网关和 UI，35/35 PASS。
- Windows symlink 测试权限不足，明确跳过；junction 实际通过。
- WPF 4.7.2 构建仍因本机缺引用程序集 BLOCKED，不伪称通过。

## 7. 未完成与残余风险

1. 真实 B 站账号、直播、API 风控和真实流媒体未验证，状态为 `WAITING_FOR_USER_AUTHORIZATION`。
2. 真实磁盘耗尽、断电、系统关机、数天 soak 未执行。
3. 文件状态来自目录扫描推断，完整性未经逐文件完整解码；回收站行为依赖 Windows。
4. 多屏多 DPI、WebView2 长期资源、代码签名、自动更新未验证。
5. Windows symlink 权限不足，仅 junction 实际验证。
6. WPF .NET Framework 4.7.2 构建仍 BLOCKED，不影响自定义桌面路线。
7. GPL Corresponding Source、组合作品和分发方式待发布前合规审查；未发布、未推送公开远程。

## 8. 交付入口

- 最终 ZIP：`project/birecorder-installer/dist/BiliRecorder-0.4.0-win-x64.zip`
- 最终 TAR：`project/birecorder-installer/dist/BiliRecorder-0.4.0-win-x64.tar`
- 安装说明：`docs/INSTALLATION.md`
- 用户指南：`docs/USER_GUIDE.md`
- 故障排查：`docs/TROUBLESHOOTING.md`
- 维护指南：`docs/MAINTENANCE.md`
- 验收矩阵：`research/stage-3/ACCEPTANCE_MATRIX.md`
- 证据索引：`research/stage-3/EVIDENCE_INDEX.md`
- Git 与回滚：`research/stage-3/GIT_ROLLBACK.md`
- SHA-256：`research/stage-3/SHA256SUMS.txt`

当前离线研发完成并停止新增功能。真实 B 站测试等待负责人授权；未进入公开发布或商业分发。
