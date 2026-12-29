# BiliRecorder 0.4.2 可用性交付报告

- 日期：2026-11-30
- 版本：0.4.2
- 结论：**软件实现层面离线功能完整，候选安装包可交付；24 小时 soak 运行中；真实 B 站 `WAITING_FOR_USER_AUTHORIZATION`；整体 PARTIAL**

## 1. 本轮实际新增

1. 修复 UI 添加的房间在 Core 重启后丢失：网关持久化 `runtime/rooms.json`，后端重启自动恢复。
2. 补齐录制库播放入口：BackendHost `file-play` 使用 Windows 默认关联程序打开已完成媒体，路径仍限制在录制根目录。
3. 新增端到端验证：通过 UI API 创建房间后强杀 Core，房间和录制自动恢复。
4. 升级产品版本至 0.4.2，保留 0.4.0、0.4.1 安装包。

## 2. 当前产品能力

- 安装、启动、托盘、单实例、窗口恢复和异常重连。
- 房间添加、编辑、删除、直播状态、自动/手动录制、停止、分段。
- UI 房间配置跨 Core/网关/桌面壳重启恢复。
- 凭据 DPAPI、回环认证网关、Origin/CSRF/CSP、路径与回收站保护。
- 文件扫描、历史、打开目录、默认播放器播放、回收站移除。
- Remux、完整性验证、失败原件保护。
- 安装、升级、回滚、卸载、备份恢复、迁移和诊断。
- 中文/长路径、junction、ACL 写失败、Core/网关/壳崩溃恢复。

## 3. 关键结果

| 项目 | 结果 |
| --- | --- |
| UI 房间跨 Core 重启 | PASS |
| 录制故障矩阵 | 6/6 PASS |
| 网关 | 36/36 PASS |
| 安装后桌面壳 | 37/37 PASS |
| 媒体保护 | 12/12 PASS |
| Core FLV | 52/52 PASS |
| Core 单测 | 156 PASS、1 skip |
| 0.4.1→0.4.2 安装生命周期 | PASS |
| 生产 UI 依赖审计 | 0 漏洞 |
| 24 小时 soak | RUNNING |
| 真实 B 站 | WAITING_FOR_USER_AUTHORIZATION |

## 4. 安装包

- ZIP：`project/birecorder-installer/dist/BiliRecorder-0.4.2-win-x64.zip`
- ZIP SHA-256：`2f43b9c7dab0d09ba551c93cc55205fad9b4dcccaec925bec9ccf085c0ac8385`
- TAR SHA-256：`f553cbb2b6f01d1f4d57ff86ab44ae468d93a50504990f03415627037beeedd4`
- 940 个文件，解压约 543,235,108 字节。
- 正式 Core 分支 `birecorder/stage-2-runtime-cookie`，提交 `7b9b359`。

## 5. Git 回滚点

- `57ac9ef` 网关后端恢复
- `f95cb49` 桌面壳网关监督
- `f883252` 0.4.1 可靠性 harness
- `60b24f9` 窗口恢复测试修正
- `9747326` 0.4.1 候选交付
- `b8ec8af` 房间持久化与安全播放

## 6. 未完成与限制

- 24 小时 soak 尚未完成，不得宣称最终长期稳定性 PASS。
- 真实 B 站未测试。
- 真实磁盘耗尽、断电、数天 soak、多屏多 DPI、代码签名、自动更新未验证。
- 开发链仍有 3 个 moderate 公告，生产依赖为 0。

## 7. 交付材料

- 测试矩阵：`TEST_MATRIX.md`
- 稳定性状态：`SOAK_REPORT.md`
- 媒体安全：`MEDIA_SAFETY_REPORT.md`
- 已知问题：`KNOWN_ISSUES.md`
- Git 回滚：`GIT_ROLLBACK.md`
- SHA-256：`SHA256SUMS.txt`
- 用户指南：`../../docs/USER_GUIDE.md`
