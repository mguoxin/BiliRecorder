# BiliRecorder 0.4.0 最终验收矩阵

- 版本：v0.2
- 日期：2026-11-29
- 总体结论：**PARTIAL — 离线完整版交付 PASS；真实 B 站 `WAITING_FOR_USER_AUTHORIZATION`**
- 停止条件：离线功能已完成；真实服务和生产长稳项不得伪称通过

## 1. 最终完成条件映射

| # | 条件 | 结论 | 实际证据与限制 |
| --- | --- | --- | --- |
| 1 | 正常安装和启动 | PASS | 最终 0.4.0 ZIP 隔离安装、启动、包内真实网关桌面壳 35 项自测 |
| 2 | 自定义 UI 与真实后端完整连接 | PASS（离线真实后端） | 官方 CLI/Core/Web、房间/设置/命令/文件 API、WebView2 和合成房间端到端通过；真实 B 站数据待授权 |
| 3 | 真实 B 站授权环境录制 | WAITING_FOR_USER_AUTHORIZATION | 2026 年 11 月不进行真实账号、Cookie、直播间测试 |
| 4 | 录制、停止、重连和异常恢复 | PASS（合成） | 端到端 13/13、30 分钟 soak 20/20、壳崩溃/重启、断流恢复、手动停止/开始 |
| 5 | 文件正确保存和播放 | PASS（合成） | FLV 增长、SHA-256、FFmpeg 完整解码通过；真实 B 站媒体待授权 |
| 6 | 媒体保护失败场景 | PASS | 12/12，禁覆盖、Remux、轨道、解码、原子发布、ENOSPC、截断、竞态、强杀 |
| 7 | 安全网关无已知未处理 P0/P1 | PASS | 36/36；HTTP/WS、Origin/CSRF/CSP、路径、限流、DPAPI、崩溃清理 |
| 8 | 关键自动化测试通过 | PASS | UI 13/13、UI 网关 6/6、Core 156/1 skip、网关 36/36、壳 35/35、媒体 12/12 |
| 9 | 安装、升级、卸载和恢复 | PASS | 0.3.5→0.4.0 全生命周期、迁移、备份恢复、回滚、卸载保留数据、删除前备份 |
| 10 | 文档、源码、依赖和回滚材料 | PASS | 源码、许可证/notices、用户/安装/维护文档、ADR、SHA-256、独立提交 |
| 11 | 合理时长持续运行 | PASS（合成） | 1800 秒请求、1817 秒实际、360 次 API 采样、文件 146,421,427 字节 |
| 12 | 真实磁盘耗尽、断电、长期生产 soak | NOT TESTED | 仅 ENOSPC 模拟与进程强杀 |
| 13 | 多显示器、多 DPI 视觉 | PARTIAL | PerMonitorV2、当前 96 DPI、390px 浏览器布局；多屏视觉未执行 |
| 14 | 代码签名、自动更新、商店发布 | NOT TESTED | 本阶段未授权也未实现 |
| 15 | 公开发布/商业分发 | 禁止 | 最高授权明确不包含公开发布；GPL 合规仍需审查 |

## 2. 关键量化结果

- 离线端到端：13/13 PASS；最终文件 234,759 字节，SHA-256 `5b5a6d72a4d37f169be3b181d938aa9197fad532c1333ce6db5ec662fa83e355`，FFmpeg 解码退出码 0。
- 30 分钟 soak：20/20 PASS；文件 `939115 → 146421427` 字节；API 360/360 正常。
- 优雅文件：146,421,427 字节，SHA-256 `04ce6e4e08cf4e683b1da13de89e1b38d89a8fc3b43876e1038d77e1ed3ec54f`，FFmpeg 解码 0 警告。
- 强杀文件：350,248 字节，SHA-256 `79d466047e3a1e18bd8d13e8e3861bf314afe11dbfaecccf6e939342ce3c4f04`，解码退出码 0，保留 keyframes 警告。
- Core net8/net4.8：各 156 PASS、1 manual skip；Flv 51/51；Web 7/7。
- 网关：36/36 PASS；最终安装包内桌面壳：35/35 PASS。
- 文件操作：BackendHost/Node 17 PASS、1 symlink 权限跳过；适配器 5/5。
- 迁移诊断：11/11 PASS。
- 安装器：0.3.5→0.4.0 升级、迁移、回滚、卸载、数据备份恢复全流程 PASS。

## 3. 本地安装包

- `project/birecorder-installer/dist/BiliRecorder-0.4.0-win-x64.zip`
- SHA-256：`d4dcb575195fc6f70523759f241d01db3b951a3d7ba2ef36bf921457d4c2fcc1`
- TAR SHA-256：`1bbe33d6d3c9254335fb507340b4d51014d5b6fe839aec89d7c623a9a969b7ab`
- 940 个文件，解压约 541,734,937 字节。
- 包内含自包含桌面壳、官方 CLI/Core/Web、安全网关、BackendHost、自定义 UI、Node、.NET 8、FFmpeg、媒体 CLI、迁移诊断工具、许可证与 notices。
- 0.3.5 稳定包保留：SHA-256 `7d13f8cdaa5edc2ac1745961abf74c2d8578d2490f3c9e5a7d157e86d0b725b3`。

## 4. 残余风险

1. 真实 B 站接口、账号权限、反爬/风控和实际流媒体行为未验证。
2. 真实磁盘耗尽、断电、系统关机、数天 soak 未验证。
3. UI 历史/文件状态来自目录扫描推断，完整性未经逐文件解码；回收站行为依赖 Windows。
4. 多 DPI、WebView2 资源长期归属、代码签名和自动更新未验证。
5. Windows symlink 测试权限不足，仅 junction 实际验证。
6. WPF .NET Framework 4.7.2 构建仍 BLOCKED，不影响自定义桌面路线。
7. GPL Corresponding Source、组合作品与分发方式待发布前合规审查。

## 5. 结论

**[已验证事实]** 0.4.0 源码可构建、可本地安装、可启动；离线录制闭环、文件管理、原生桌面桥接、安全网关、媒体保护、迁移诊断、升级/回滚/数据恢复和长时合成流均通过既定测试。

**[待验证事项]** 真实 B 站录制是最终完成条件的必要项，状态为 `WAITING_FOR_USER_AUTHORIZATION`。负责人开放测试后按 `docs/REAL_ENVIRONMENT_TESTING.md` 执行；在此之前不宣布正式开发完成，不公开发布。
