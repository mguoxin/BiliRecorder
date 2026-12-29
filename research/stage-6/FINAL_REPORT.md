# BiliRecorder 0.4.3 日常使用流程收尾报告

- 日期：2026-11-30
- 版本：0.4.3
- 结论：**日常使用流程离线验收 PASS；24 小时 soak 仍 RUNNING；真实 B 站 `WAITING_FOR_USER_AUTHORIZATION`；整体 PARTIAL**

## 1. 本轮实际修改

1. `rooms.json` 损坏时隔离为 `rooms.json.corrupt-*`，网关继续启动，不再因单个配置文件失败。
2. 房间恢复跳过非法条目和重复房间；UI 重复添加返回明确 409 提示。
3. 新增媒体修复/转封装入口：认证 API 调用项目内 `media-cli.mjs`，生成新 MP4，保留原件，失败不发布、不覆盖。
4. UI 增加修复二次确认、成功/失败反馈和修复按钮。
5. 用户指南补充播放、修复、回收站和房间持久化说明。

## 2. 日常流程验收

| 流程 | 结果 |
| --- | --- |
| 添加、编辑、删除房间 | PASS |
| 房间配置持久化与 Core 重启恢复 | PASS |
| 配置损坏安全处理 | PASS |
| 重复/无效房间处理 | PASS |
| 升级、回滚配置保留 | PASS |
| 自动/手动录制、停止、重连 | PASS（合成） |
| 文件播放 | PASS |
| 文件定位、信息、回收站 | PASS |
| 媒体修复成功与失败 | PASS，2/2 |
| 修复失败原件保护、禁覆盖 | PASS |
| UI 反馈、加载/空/失败状态 | PASS |
| 0.4.2→0.4.3 安装生命周期 | PASS |
| 24 小时 soak | RUNNING |
| 真实 B 站 | WAITING_FOR_USER_AUTHORIZATION |

## 3. 关键证据

- `logs/daily-flow-unit-tests-043.log`：11/11。
- `logs/gateway-selftest-043.log`：36/36。
- `logs/package-0.4.3-shell-selftest.json`：37/37。
- `logs/installer-lifecycle-043.json`：安装、升级、回滚、卸载、备份恢复 PASS。
- `../stage-4/logs/faults-2026-11-29T16-06-02-613Z-result.json`：房间跨 Core 重启恢复。

## 4. 安装包

- ZIP：`project/birecorder-installer/dist/BiliRecorder-0.4.3-win-x64.zip`
- ZIP SHA-256：`6df392f66d2632b626ccb241cc42286112b16bb0bd3eb38607af9825429236d2`
- TAR SHA-256：`871f6fc1f7c70151cbae2b4d0044ea39fac63bee9046167ae5a99eabeae7fe2d`
- 941 个文件，解压约 543,242,600 字节。

## 5. Git 回滚点

- `b8ec8af` 房间持久化与安全播放
- `86f87c8` 0.4.2 交付
- `770fdf5` 房间配置加固与媒体修复

## 6. 限制

24 小时 soak 尚未完成；真实 B 站、真实磁盘耗尽、断电、数天 soak、多屏多 DPI、代码签名和自动更新未验证。开发链仍有 3 moderate，生产依赖 audit 0。
