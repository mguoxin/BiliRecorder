# BiliRecorder 0.4.1 证据索引

- 日期：2026-11-29

## 1. 通过证据

| 证据 | 证明范围 |
| --- | --- |
| `logs/core-flv-tests-041.log` | Core FLV 52/52，含磁盘满 HResult |
| `logs/core-unit-tests-041.log` | Core 156 PASS、1 manual skip |
| `logs/media-tests-041.log` | 媒体保护 12/12 |
| `logs/gateway-selftest-041-final.json` | 网关 36/36，含 Core 崩溃恢复 |
| `logs/shell-mock-041-final.json` | 桌面壳 mock 33/33 |
| `logs/shell-real-gateway-041-02.json` | 真实壳/网关/Core 崩溃恢复与干净关闭 |
| `logs/faults-2026-11-29T15-16-53-558Z-result.json` | 录制故障矩阵 5/5 |
| `logs/package-0.4.1-installed-shell-selftest-final.json` | 最终包内桌面壳 + 正式 Core 37/37 |
| `logs/installer-lifecycle-041.json` | 最终包安装、升级、回滚、卸载、备份恢复 |
| `logs/ui-audit-prod.json` | 生产 UI 依赖 0 漏洞 |
| `logs/ui-audit-all.json` | 开发链剩余 3 moderate |
| `logs/soak-2026-11-29T15-23-44-677Z-result.json` | soak harness 90 秒冒烟 |
| `logs/display-topology.json` | 当前单屏 96 DPI 环境证据 |

## 2. 运行中证据

| 证据 | 状态 |
| --- | --- |
| `logs/soak-2026-11-29T15-46-51-209Z-progress.json` | 24 小时 soak 实时进度，RUNNING |
| `logs/soak-2026-11-29T15-46-51-209Z-result.json` | 完成后生成，当前不存在 |

## 3. 保留的失败证据

- `logs/faults-2026-11-29T14-38-28-528Z-result.json`：壳崩溃后文件增长检测过于严格。
- `logs/faults-2026-11-29T14-40-11-699Z-result.json`：增长检测未考虑文件轮转。
- `logs/faults-2026-11-29T14-43-25-506Z-result.json`：ACL 错误匹配缺少 DirectoryNotFound。
- `logs/faults-2026-11-29T14-46-09-783Z-result.json`：壳崩溃恢复等待不足。
- `logs/faults-2026-11-29T14-49-52-512Z-result.json`：ACL 拒绝时机导致网关启动前失败。
- `logs/faults-2026-11-29T14-53-22-419Z-result.json`：长路径清理等待误判。
- `logs/faults-2026-11-29T14-56-19-902Z-result.json`：长路径测试清理路径错误。
- `logs/package-0.4.1-installed-shell-selftest.json`：窗口恢复测试输入不合法。
- `research/stage-3/logs` 与 `research/stage-2/logs` 保留 0.4.0 及更早失败证据。

## 4. 不能证明的事项

真实 B 站、真实磁盘耗尽、断电、数天 soak、多屏多 DPI、symlink、代码签名、自动更新和公开发布合规。
