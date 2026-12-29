# BiliRecorder 0.4.1 可靠性测试矩阵

- 日期：2026-11-29
- 范围：离线可靠性、进程恢复、媒体安全、路径与安装维护
- 真实 B 站：`WAITING_FOR_USER_AUTHORIZATION`，未执行

| 编号 | 项目 | 结果 | 证据与限制 |
| --- | --- | --- | --- |
| P0-01 | Core FLV 写盘满模拟 | PASS | `logs/core-flv-tests-041.log`，52/52；注入 `0x80070070`，验证 HResult 与关闭清理 |
| P0-02 | 媒体 Remux ENOSPC 模拟 | PASS | `logs/media-tests-041.log`，12/12；`SIMULATED_ENOSPC` 不启动 Remux、不生成目标 |
| P0-03 | 录制目录写拒绝 | PASS | `logs/faults-2026-11-29T15-16-53-558Z-result.json`；ACL 拒绝写后网关存活，恢复 ACL 后录制恢复 |
| P0-04 | Core 强制退出与恢复 | PASS | 同上；旧 PID 退出，网关重启 Core，会话 PID 更新，录制恢复 |
| P0-05 | 转换失败与原件保护 | PASS | 媒体 12/12，含损坏输入、验证失败、强制终止、源哈希不变 |
| P0-06 | 覆盖与并发竞争 | PASS | 媒体 12/12，含目标存在、锁竞争、提交前竞态 |
| P0-07 | 真实磁盘耗尽 | NOT TESTED | 未对真实卷执行破坏性填盘；使用 Core/媒体两层模拟与 ACL 写拒绝 |
| P1-01 | 网关崩溃恢复 | PASS | `logs/shell-real-gateway-041-02.json`；壳重启网关、UI 重连、旧后端清理 |
| P1-02 | Core 崩溃恢复 | PASS | `logs/gateway-selftest-041-final.json`；网关保持在线并重启 Core |
| P1-03 | 桌面壳崩溃恢复 | PASS | `logs/faults-2026-11-29T15-16-53-558Z-result.json`；壳退出不影响服务，重启接管会话 |
| P1-04 | 重复启动 | PASS | 第二壳进程退出码 0，原实例不受影响 |
| P1-05 | 孤儿进程 | PASS | 故障矩阵与安装后自测结束后仅保留系统编译服务器，无项目服务进程 |
| P1-06 | 中文路径 | PASS | 279 字符中文/长路径完成录制与 FFmpeg 解码 |
| P1-07 | 长路径 | PASS | 同上，路径长度 279 字符 |
| P1-08 | junction/符号链接 | PASS（junction） | junction 目标被文件索引拒绝；symlink 因权限不足跳过 |
| P1-09 | 窗口边界与最小尺寸 | PASS | `logs/shell-mock-041-final.json`、安装后 37 项自测 |
| P1-10 | 多屏、多 DPI | NOT TESTED | 当前仅单屏 1920×1080、96 DPI，见 `logs/display-topology.json` |
| P1-11 | 24 小时 soak | RUNNING | `logs/soak-2026-11-29T15-46-51-209Z-progress.json`；不得标记 PASS |
| P2-01 | 安装、升级、回滚、卸载、备份恢复 | PASS | `tests/stage-3/installer/results/installer-20261129T154245476Z-b650f7b8/installer-results.json` |
| P2-02 | 安装后桌面壳与正式 Core | PASS | `logs/package-0.4.1-installed-shell-selftest-02.json`，37/37 |
| P2-03 | 生产 UI 依赖审计 | PASS | `logs/ui-audit-prod.json`，0 漏洞 |
| P2-04 | 开发依赖审计 | PARTIAL | `logs/ui-audit-all.json`，3 moderate，仅 vue-tsc/minimatch 开发链 |
| P2-05 | 安装包运行时完整性 | PASS | 940 文件；Node/.NET/FFmpeg/WebView2 检测；正式 Core 哈希一致 |
| P2-06 | WPF net472 | BLOCKED | 缺 .NET Framework 4.7.2 引用程序集，与 0.4.1 改动无关 |
