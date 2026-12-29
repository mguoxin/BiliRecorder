# BiliRecorder 最终 Git 与回滚记录

- 日期：2026-11-29
- 版本：v0.2
- 根仓分支：`stage-2`
- 正式 Core 分支：`birecorder/stage-2-runtime-cookie`

## 1. 提交清单

| 提交 | 内容 |
| --- | --- |
| `3a81809` | Core 运行时 Cookie、配置排除与日志安全补丁（独立源码仓） |
| `5983feb` | 最高研发授权治理 |
| `bab0c1a` | 单房间 UI 业务闭环 |
| `37dcfa5` | UI 适配器与安全 P1 收口 |
| `a2f6dce` | 桌面壳打包运行时定位 |
| `94463e6` | 网关 DPAPI 凭据 |
| `f295d08` | UI 凭据设置 |
| `14d3834` | 包内 FFmpeg 路径 |
| `944ea90` | Windows 安装/升级/卸载/恢复 |
| `ad458ce` | 凭据 UI 浏览器回归 |
| `dbf2889` | 官方 CLI 凭据生命周期回归 |
| `f5aff5b` | 0.3.5 最终交付 |
| `45d48a8` | 0.4.0 离线完整版、原生桥接、文件操作、迁移诊断与端到端验证 |
| `4617d5b` | 官方 WebUI npm 子模块整改 |
| `45a8819` | npm 隔离根工作树 gitlink |

## 2. 回滚方式

- 根仓组件：`git revert <提交>`，不 reset、不改写历史。
- Core：在 `project/BililiveRecorder` 的 `birecorder/stage-2-runtime-cookie` 分支 `git revert 3a81809`。
- npm：先 revert `45a8819`，再在 WebUI 子模块 revert `4617d5b`。
- 安装版本：运行安装目录 `installer/rollback.ps1`，校验备份 SHA-256 后恢复旧版本并更新快捷方式。
- 数据：`backup-data.ps1` 生成带逐文件 SHA-256 的 ZIP；`restore-data.ps1` 只恢复到空目录或不覆盖已有文件。
- 删除数据：必须 `-RemoveData -ConfirmRemoveData`，且先完成并验证备份。

## 3. 安装包

- 0.3.4 ZIP SHA-256：`3e01a0b2fa498b70c01dcd143571b355ea03d5e914906f19b55fae7b6c71c12a`
- 0.3.5 ZIP SHA-256：`7d13f8cdaa5edc2ac1745961abf74c2d8578d2490f3c9e5a7d157e86d0b725b3`
- 0.4.0 ZIP SHA-256：`d4dcb575195fc6f70523759f241d01db3b951a3d7ba2ef36bf921457d4c2fcc1`
- 0.4.0 TAR SHA-256：`1bbe33d6d3c9254335fb507340b4d51014d5b6fe839aec89d7c623a9a969b7ab`

包内 `manifest.json` 和 `sha256.json` 记录上游、工具版本和文件哈希。安装包位于本地 `project/birecorder-installer/dist`，未推送或发布。
