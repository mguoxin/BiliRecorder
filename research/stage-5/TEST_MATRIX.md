# BiliRecorder 0.4.2 功能与可靠性验收矩阵

- 日期：2026-11-30

| 功能 | 结果 | 证据 |
| --- | --- | --- |
| 安装、启动、卸载 | PASS | 0.4.2 隔离安装与包内壳自测 |
| UI 与官方后端连接 | PASS（离线） | 房间、设置、命令、文件 API |
| 房间添加/编辑/删除 | PASS | UI E2E 与故障矩阵 |
| 房间跨 Core 重启恢复 | PASS | `../stage-4/logs/faults-2026-11-29T16-06-02-613Z-result.json` |
| 自动/手动录制、停止、重连 | PASS（合成） | 故障矩阵与 soak |
| Core/网关/壳崩溃恢复 | PASS | 故障矩阵 6/6 |
| 重复启动与孤儿进程 | PASS | 故障矩阵与进程检查 |
| 中文/长路径/junction | PASS | 279 字符路径、junction 拒绝 |
| 文件打开、播放、回收站 | PASS | BackendHost/适配器 20 PASS、1 symlink skip |
| 媒体保护与 Remux | PASS | 12/12 |
| 磁盘满模拟 | PASS | Core FLV + 媒体 ENOSPC 模拟 |
| 真实磁盘耗尽 | NOT TESTED | 未填满真实卷 |
| 安装、升级、回滚、备份恢复 | PASS | `logs/installer-lifecycle-042.json` |
| 生产依赖安全 | PASS | audit 0 |
| 开发依赖安全 | PARTIAL | 3 moderate，仅开发链 |
| 24 小时 soak | RUNNING | `../stage-4/logs/soak-2026-11-29T16-26-05-463Z-progress.json` |
| 多屏多 DPI | NOT TESTED | 当前单屏 96 DPI |
| 真实 B 站 | WAITING_FOR_USER_AUTHORIZATION | 未访问真实服务 |
