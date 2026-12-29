# BiliRecorder 0.4.0 最终证据索引

- 日期：2026-11-29
- 原则：区分构建、组件运行、真实集成、合成流与真实服务；不以一种证据替代另一种

## 1. 最终通过证据

| 证据 | 实际证明 |
| --- | --- |
| `logs/offline-e2e-2026-11-29T08-26-54-249Z-result.json` | 真实壳/网关/官方 CLI/合成流端到端 13/13、文件哈希、FFmpeg 解码、仅回环 |
| `logs/package-0.4.0-installed-shell-real-gateway-selftest.json` | 最终安装包内桌面壳 + 包内真实网关/官方 CLI 35/35 |
| `logs/shell-ux-selftest-20261129-162358.json` | 桌面壳 mock 自测 31/31 |
| `logs/shell-ux-real-gateway-selftest-02.json` | 开发树桌面壳 + 真实网关/官方 CLI 35/35 |
| `../../project/birecorder-ui/.runtime/e2e/result.json` | 自定义 UI mock 生产构建 13/13 |
| `../../project/birecorder-ui/.runtime/gateway-ui-e2e/result.json` | 网关模式 UI 6/6 |
| `../stage-2/logs/gateway-selftest.json` | 安全网关 36/36，含真实官方 CLI、GraphQL WS、DPAPI、ACL、崩溃清理 |
| `../../project/birecorder-gateway/test/file-ops.test.mjs` | BackendHost/Node 文件操作 17 PASS、1 symlink 权限跳过 |
| `../../project/birecorder-gateway/test/ui-file-ops.test.mjs` | 文件操作适配器 5/5 |
| `logs/upstream-regression-20261129-07-core-tests-net8-release.log` | Core net8 156 PASS、1 manual skip |
| `logs/upstream-regression-20261129-08-core-tests-net48-release.log` | Core net4.8 156 PASS、1 manual skip |
| `logs/upstream-regression-20261129-04-flv-tests-release.log` | Flv.Tests 51/51 |
| `logs/upstream-regression-20261129-05-web-tests-release.log` | Web.Tests 7/7 |
| `logs/media-tests-final-02.log` | 包内 FFmpeg 媒体保护 12/12 |
| `logs/lifecycle-2026-11-29T06-48-35-925Z-result.json` | 30 分钟合成流 20/20、文件哈希、解码、进程清理 |
| `../../tests/stage-3/installer/results/installer-docs-20261129T082823989Z-abe3fb40/installer-docs-results.json` | 迁移诊断 11/11 |
| `../../tests/stage-3/installer/results/installer-20261129T091713789Z-319e7176/installer-results.json` | 0.3.5→0.4.0 安装、升级、迁移、回滚、卸载、备份恢复 PASS |
| `../../project/birecorder-installer/.staging/BiliRecorder-0.4.0/manifest.json` | 最终包版本、上游、工具版本和输入哈希 |
| `../../project/birecorder-installer/.staging/BiliRecorder-0.4.0/sha256.json` | 最终包逐文件 SHA-256 |

## 2. 保留的失败证据

- `logs/offline-e2e-2026-11-29T08-24-30-325Z-result.json`：harness 根路径计算错误。
- `logs/offline-e2e-2026-11-29T08-24-57-550Z-result.json`：停止 API 返回过早。
- `logs/offline-e2e-2026-11-29T08-25-50-669Z-result.json`：重新开始后增长检测误选旧文件。
- `../../tests/stage-3/installer/results/installer-20261129T083835180Z-cb4a5431/`：测试进程清理竞态。
- `../../tests/stage-3/installer/results/installer-20261129T084312021Z-476756fa/`：旧包兼容前置检查失败。
- `../../tests/stage-3/installer/results/installer-20261129T084504127Z-d88f4a4e/`：新版安装脚本安装旧包时缺少迁移脚本。
- `logs/package-0.4.0-shell-real-gateway-selftest.json`：应用版本与 Core 版本断言混用。
- `logs/shell-ux-20261129-170712-39884.log`：直接从 staging 布局运行包内壳的 runtime 布局不匹配；安装后验证通过。
- `logs/media-tests-final.log`：未设置包内 FFmpeg 环境变量导致 ENOENT。
- 阶段 2 的 UI/网关/桌面壳失败日志全部保留在 `research/stage-2/logs`。

## 3. 不能证明的事项

- 真实 B 站账号、Cookie、直播流和真实录制，统一 `WAITING_FOR_USER_AUTHORIZATION`；
- 真实磁盘耗尽、断电、数天生产 soak；
- 多屏多 DPI、代码签名、自动更新；
- Windows symlink（测试权限不足，仅 junction 实际验证）；
- 公开发布或 GPL 分发合规。
