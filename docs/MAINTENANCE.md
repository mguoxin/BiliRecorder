# BiliRecorder 维护手册

- 文档版本：v1.0
- 更新日期：2026-11-29
- 面向对象：项目维护者、发布与验收人员
- 原则：数据保护、可回滚、证据可复核、不伪造测试结果

## 1. 维护范围

本项目以官方 BililiveRecorder `v2.20.0` 为唯一核心技术基线。正式源码位于 `project/BililiveRecorder`，桌面壳、网关、UI、媒体管线和安装器分别维护。维护时应保留：

- 上游仓库、标签、完整 commit 和子模块 commit；
- 本地补丁、构建输入和工具版本；
- 首次失败日志与最终通过证据；
- 数据备份、应用备份及其 SHA-256；
- 真实服务测试与模拟测试的边界。

不得把源码分析、模拟测试或文档调研当作真实 B 站录制验收。

## 2. 目录与数据布局

默认安装目录：

```text
%LOCALAPPDATA%\BiliRecorder\
├─ app\<版本>\                 程序与安装 manifest
├─ installer\                  安装、卸载、回滚、备份、迁移、诊断脚本
├─ diagnostics\                卸载后仍保留的诊断工具和 last-install.json
├─ backups\app\                应用回滚备份
├─ backups\data\              卸载/迁移等数据备份
├─ backups\data-migration\     migrate-data.ps1 自动备份
└─ current.json                当前安装状态
```

默认数据目录：

```text
%DOCUMENTS%\BiliRecorder\
├─ recordings\                 官方 Core 工作目录和录制媒体
├─ runtime\
│  ├─ recordings\config.json  官方 Core 配置
│  ├─ ui-settings.json        UI 偏好
│  ├─ shell-state.json        桌面壳窗口与托盘偏好
│  ├─ credentials.dpapi       Windows 当前用户 DPAPI 密文
│  └─ webview2-data\          WebView2 用户配置
├─ logs\                      桌面壳、网关、Core、迁移日志
└─ data-manifest.json         数据 schema 与迁移历史
```

不同版本的路径可能由安装参数决定，应以 `current.json` 和 `diagnostics\last-install.json` 为准。

## 3. 数据 manifest 与迁移契约

当前数据 manifest 结构要点：

```json
{
  "schemaVersion": 1,
  "product": "BiliRecorder",
  "kind": "data",
  "createdAtUtc": "...",
  "updatedAtUtc": "...",
  "migrationHistory": []
}
```

`migrate-data.ps1` 规则：

1. 读取 `current.json` 确定安装版本和数据目录。
2. 读取 `data-manifest.json`；不存在时按 legacy schema `0` 处理。
3. schema 等于当前支持版本时返回 `NOOP`，不创建备份。
4. schema 高于支持版本时返回退出码 `3`，拒绝静默降级。
5. `-DryRun` 只输出计划，不修改数据、不创建备份。
6. 实际迁移前调用 `New-BirecorderDataBackup`，生成 ZIP 并校验逐文件 SHA-256。
7. 迁移采用“接纳 legacy 数据但不重写用户配置值”的策略，只创建/更新 manifest 和迁移日志。
8. 日志位于 `<数据目录>\logs\data-migration.log`。

新增 schema 时：

- 先增加从旧版本到新版本的明确转换步骤；
- 保留旧版本读取和回退说明；
- 更新本手册、用户指南和隔离测试；
- 不得通过删除历史字段或直接修改版本号“修复”不兼容数据；
- 每个转换必须可备份、可恢复、可审计。

## 4. 备份与恢复

### 4.1 数据备份

```powershell
.\backup-data.ps1 -SourceDir "<数据目录>" -DestinationDirectory "<备份目录>"
```

备份 ZIP 包含 `backup-manifest.json` 和 `data/` 载荷。工具拒绝 reparse point，生成后立即校验。备份可能包含 DPAPI 密文和录制媒体，必须按敏感数据存储。

### 4.2 数据恢复

```powershell
.\restore-data.ps1 -ArchivePath "<备份 ZIP>" -DestinationDir "<空目录>" -RequireEmpty
```

恢复拒绝覆盖已有文件。推荐流程：

1. 退出 BiliRecorder；
2. 恢复到新的空目录；
3. 校验文件数量、关键配置和抽样媒体；
4. 保留原数据目录直到新目录确认可用；
5. 涉及 DPAPI 时确认 Windows 用户和计算机未变化。

不要直接在运行中的数据目录上恢复。

## 5. 升级流程

1. 冻结验收项并记录当前基线。
2. 构建新安装包，确认包内包含：
   - `migrate-data.ps1`
   - `diagnostics.ps1`
   - `common.ps1`
   - 安装、卸载、回滚和备份恢复脚本
3. 校验 `manifest.json` 和 `sha256.json`。
4. 在隔离目录执行首次安装、重复安装和升级。
5. 升级时确认 `migrate-data.ps1` 在应用替换前执行。
6. 确认迁移前备份存在且通过校验。
7. 确认旧版本目录、数据目录、快捷方式和卸载注册项符合预期。
8. 保存安装输出、退出码和结果 JSON。

任何迁移失败都应视为升级失败，不得继续替换程序或弱化校验。

## 6. 回滚流程

应用回滚：

```powershell
.\rollback.ps1
```

维护注意：

- 应用回滚不等于数据回滚；
- 回滚前确认没有录制任务；
- 回滚会备份当前应用版本；
- 数据 schema 已升级时，必须先评估旧程序兼容性；
- 必要时把迁移前数据备份恢复到空目录进行验证；
- 不得手工混用不同版本的应用目录和安装 manifest。

## 7. 诊断工具与隐私

运行：

```powershell
.\diagnostics.ps1 -InstallRoot "<安装目录>" -DataDir "<数据目录>" -OutputDirectory "<输出目录>"
```

输出：

- `BiliRecorder-diagnostics-*.zip`
- 同名 `.sha256`

ZIP 内容设计：

| 文件 | 内容 |
| --- | --- |
| `summary.json` | 工具版本、隐私声明、限制 |
| `system.json` | OS、PowerShell、WebView2 状态 |
| `installation.json` | 脱敏安装 state、安装 manifest、数据 manifest |
| `configuration-keys.json` | 配置键名和解析状态，不含值 |
| `logs-index.json` | 收集的日志清单和大小 |
| `logs/*` | 有大小上限的最近日志尾部，已脱敏 |

明确排除：

- `credentials.dpapi`；
- `gateway-session.json`、`gateway-control.json`；
- `webview2-data`；
- 录制媒体；
- 配置值。

诊断脱敏不能替代人工复核。对外或跨信任边界分享前，必须检查 ZIP 并重新计算 SHA-256。

## 8. 卸载与工具保留

默认卸载保留：

- 数据目录；
- `backups`；
- `diagnostics` 目录。

`diagnostics\last-install.json` 只保存版本、路径、时间和数据保留状态，不保存 Cookie 或令牌。只有同时指定 `-RemoveData -ConfirmRemoveData` 才会删除数据，且必须先完成并验证数据备份。

若安装目录位于磁盘根目录、数据目录位于受保护路径或安装目录在数据目录内，卸载器应拒绝危险操作。

## 9. 自动化测试

PowerShell 5.1 隔离测试：

```powershell
powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File `
  tests\stage-3\installer\test-migration-diagnostics.ps1
```

覆盖：

- PowerShell 5.1 环境；
- 迁移 dry-run 不写数据；
- 迁移前自动备份与 SHA-256 校验；
- 迁移备份恢复；
- 拒绝未知新 schema，退出码 `3`；
- 诊断 ZIP 与 SHA-256；
- Cookie/token/邮箱等测试哨兵脱敏；
- 不收集 DPAPI、会话文件和录制媒体；
- 升级调用迁移；
- 安装和卸载保留诊断工具；
- 卸载后诊断工具可用。

测试只使用隔离目录和虚构字符串，不访问真实 B 站，不使用真实凭据。结果 JSON 同时保存在：

- `tests/stage-3/installer/results/<run-id>/`
- `research/stage-3/logs/installer-docs-tests-*.json`

测试失败时必须保留首次失败结果，修正后创建新的运行目录，不得覆盖失败证据。

## 10. 日志与证据管理

推荐证据：

- 命令、工作目录、退出码；
- PowerShell、Windows、Node、.NET、FFmpeg 版本；
- 安装包 SHA-256；
- 迁移备份 SHA-256；
- 诊断 ZIP SHA-256；
- 测试 JSON 和原始日志；
- 真实服务测试的授权边界和未执行项。

日志命名可使用 `installer-docs-` 前缀，便于筛选。不得把真实 Cookie、令牌、完整会话文件或未脱敏诊断包写入仓库。

## 11. 构建与依赖注意事项

- 安装器不联网下载依赖。
- WebView2 只检测，不自动安装。
- 包内 Node、.NET、FFmpeg 和官方 Core 的版本与哈希应记录在 manifest 中。
- 修改安装脚本后必须重新构建安装包；旧 ZIP 不会自动获得新脚本。
- `sha256.json` 由构建器在 manifest 最终确定前生成，维护手工测试包时必须遵循同一规则。
- 不得跳过包哈希校验来让测试通过。

## 12. 常见维护风险

| 风险 | 控制措施 |
| --- | --- |
| 迁移覆盖用户配置 | 只写 manifest；先备份并校验；dry-run |
| 新数据被旧程序读取 | 未知 schema 退出码 `3`；文档明确应用/数据回滚区别 |
| 诊断泄露秘密 | 配置只收键名；排除敏感文件；日志脱敏；人工复核 |
| 卸载删除数据 | 默认保留；双参数确认；先备份 |
| 卸载后无法诊断 | 保留 diagnostics 和 last-install.json |
| 旧安装包缺新脚本 | 包布局校验增加脚本；重新构建 |
| 测试误用真实服务 | 隔离 fixture；明确 `realBilibiliAccessed=false` |

## 13. 待验证与限制

- 真实 B 站账号、真实直播和长时生产环境尚未完成最终验收。
- 未完成代码签名和商店发布。
- 未完成真实断电、磁盘硬件故障和长时间 soak。
- DPAPI 跨用户/跨计算机可移植性不作为支持能力。
- 诊断脱敏覆盖常见格式，但不能保证识别所有未来日志中的秘密。
- 对外分发前必须完成 GPL-3.0、Corresponding Source、修改说明和第三方许可证审查。
