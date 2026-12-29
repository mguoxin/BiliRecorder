# BiliRecorder 0.4.1 Git 与回滚记录

- 日期：2026-11-29
- 根仓分支：`stage-2`
- 正式 Core 分支：`birecorder/stage-2-runtime-cookie`
- 测试 Core 分支：`test/synthetic-stream-loopback`

## 1. 提交

| 提交 | 内容 |
| --- | --- |
| `57ac9ef` | 网关后端崩溃恢复 |
| `f95cb49` | 桌面壳网关监督与正常关闭 |
| `7b9b359` | Core FLV 磁盘满测试 |
| `0d40e35` | 独立 loopback Core 测试补丁 |
| `f883252` | 0.4.1 故障矩阵、soak、依赖与打包来源 |
| `60b24f9` | 窗口恢复测试修正 |

## 2. 回滚

- 根仓组件使用 `git revert <提交>`，不 reset、不改写历史。
- Core 在 `project/BililiveRecorder` 的正式分支 revert `7b9b359`；运行时 Cookie 补丁仍为 `3a81809`。
- 测试工作树 `project/BililiveRecorder-reliability` 可整体移除，不进入正式包。
- 安装版本使用 `installer/rollback.ps1`，数据目录不修改。
- 数据备份/恢复继续使用 `backup-data.ps1` 与 `restore-data.ps1`。

## 3. 安装包

- 0.4.0 ZIP：`d4dcb575195fc6f70523759f241d01db3b951a3d7ba2ef36bf921457d4c2fcc1`，保留。
- 0.4.1 ZIP：`c98e1fb987a57f0780c683263e88d2fee5c88ce7dc0d0bb2d508163a457f723c`。
- 0.4.1 TAR：`b9a45ee3293e53050fd41c42e45d8c9c2775cd53baf408b467aefb8599e07b9c`。
- 正式 Core CLI：`626a037299613a25da9762ec9ef0cbc0865987b9c56c801ca081865a9a368789`。
