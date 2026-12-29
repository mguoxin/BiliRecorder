# BiliRecorder 0.4.1 离线可靠性交付报告

- 日期：2026-11-29
- 版本：0.4.1
- 结论：**可靠性候选包交付 PASS；24 小时 soak 仍 RUNNING；真实 B 站 `WAITING_FOR_USER_AUTHORIZATION`；整体 PARTIAL**
- 停止点：离线代码、测试、安装包和维护回归已完成；等待 24 小时 soak 完成或用户最终验收

## 1. 实际修改

1. 网关监督 BackendHost/Core 退出，使用有界指数退避重启后端，并原子更新会话/控制文件 PID。
2. 桌面壳监督网关退出，受控重启网关并重载 WebView2；正常退出优先调用认证关闭 API，避免误判崩溃。
3. 新增 Core、网关、桌面壳、ACL、中文长路径、junction、重复启动和孤儿进程故障矩阵。
4. 新增真实 24 小时 soak harness，含定时网络、壳、Core、网关中断。
5. 新增 Core FLV 磁盘满 HResult 与清理测试。
6. 修复媒体测试对外部项目 FFmpeg 的硬编码依赖。
7. 升级 Vue 3.5.46、Vite 7.3.8、ESLint 9.39.5、typescript-eslint 8.74.0；生产依赖审计 0。
8. 安装包 manifest 新增 root/Core 提交；0.4.1 正式包改用正式 Core 分支，不再使用实验工作树。
9. 新增窗口离屏恢复与最小尺寸回归。

## 2. 关键验证

| 项目 | 结果 |
| --- | --- |
| Core FLV | 52/52 PASS |
| Core UnitTests net8 | 156 PASS、1 manual skip |
| 媒体保护 | 12/12 PASS |
| 网关 | 36/36 PASS |
| 桌面壳 mock | 33/33 PASS |
| 安装后桌面壳 + 正式 Core | 37/37 PASS |
| 录制故障矩阵 | 5/5 PASS |
| 0.4.0→0.4.1 安装生命周期 | PASS |
| 生产 UI 依赖审计 | 0 漏洞 |
| 24 小时 soak | RUNNING |
| 多屏多 DPI | NOT TESTED |
| 真实 B 站 | WAITING_FOR_USER_AUTHORIZATION |

## 3. 安装包

- ZIP：`project/birecorder-installer/dist/BiliRecorder-0.4.1-win-x64.zip`
- ZIP SHA-256：`c98e1fb987a57f0780c683263e88d2fee5c88ce7dc0d0bb2d508163a457f723c`
- TAR SHA-256：`b9a45ee3293e53050fd41c42e45d8c9c2775cd53baf408b467aefb8599e07b9c`
- 940 个文件，解压约 543,229,621 字节。
- 正式 Core CLI SHA-256：`626a037299613a25da9762ec9ef0cbc0865987b9c56c801ca081865a9a368789`。
- 0.4.0 包保留，SHA-256 仍为 `d4dcb575195fc6f70523759f241d01db3b951a3d7ba2ef36bf921457d4c2fcc1`。

## 4. Git 回滚点

- `57ac9ef` 网关后端崩溃恢复
- `f95cb49` 桌面壳网关监督与正常关闭
- `7b9b359` Core FLV 磁盘满测试
- `0d40e35` 独立 loopback Core 测试分支
- `f883252` 0.4.1 故障矩阵、soak 与依赖整改
- `60b24f9` 窗口恢复测试修正

## 5. 证据

- 测试矩阵：`TEST_MATRIX.md`
- 长期稳定性：`SOAK_REPORT.md`
- 媒体安全：`MEDIA_SAFETY_REPORT.md`
- 已知问题：`KNOWN_ISSUES.md`
- 证据索引：`EVIDENCE_INDEX.md`
- Git 与回滚：`GIT_ROLLBACK.md`
- SHA-256：`SHA256SUMS.txt`

## 6. 限制

24 小时 soak 尚未完成，不能把当前候选包称为最终长期稳定性验收通过。真实磁盘耗尽、断电、数天 soak、多屏多 DPI、代码签名和自动更新未验证。真实 B 站测试继续等待用户授权。
