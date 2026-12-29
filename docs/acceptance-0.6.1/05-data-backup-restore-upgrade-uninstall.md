# BiliRecorder 0.6.1 数据备份、恢复、升级及卸载报告

- 报告编号：05
- 测试版本：0.6.1 最终候选（Setup SHA-256 `D13625EC925D775FE479B740A28096961919A27AF7CD785B902720186AED8197`，ZIP `A4831DD6...`），与 0.6.0 基线 `final-delivery-v0.6.0\BiliRecorder-0.6.0-win-x64.zip` 对比执行
- 测试时间：2026-12-28 20:14:12 – 20:25:14（UTC+8，sandbox 时间戳 `20261228T121412123Z`）
- 结论：**PASS**（最终安装生命周期脚本 23/23 步 PASS，真实安装版桌面壳 selftest v2 39/39 checks PASS；全程仅在隔离 sandbox 操作，未触碰用户真实录播、未触碰 0.5.1 正式目录 `final-delivery\`、`/noregister` 未写系统注册表）

## 1. 测试环境

| 项目 | 值 |
| --- | --- |
| 系统 | REDMIBOOKPRO202，Windows NT 10.0.26300.0 |
| 执行器 | PowerShell 5.1（`$env:PSModulePath=$null` 以使用正常 `Get-FileHash`），脚本 `tests\stage-3\installer\run-installer-test.ps1` |
| V1 基线包 | `final-delivery-v0.6.0\BiliRecorder-0.6.0-win-x64.zip` |
| V2 最终包 | `final-delivery-v0.6.1\BiliRecorder-0.6.1-win-x64.zip` |
| 隔离目录 | `artifacts\installer-sandbox-final4\installer-20261228T121412123Z-ee968e4d\`（Install Root / Data Root / Shortcut 等全部位于沙箱内；`/noregister` 强制生效） |
| 真实账户 | 未登录真实 B 站、未读取 Cookie；`realBilibiliVerified=false` |

## 2. 生命周期步骤逐项结果（23/23 PASS）

| 序号 | 步骤 | 状态 | 验证内容/结果 |
| ---: | --- | --- | --- |
| 1 | `package-preflight` | PASS | 校验 0.6.0/0.6.1 ZIP 可读、哈希与清单匹配 |
| 2 | `running-process-rejected-without-kill` | PASS | 安装根存在运行中进程时安装器明确拒绝，且不杀该进程 |
| 3 | `initial-install-v1` | PASS | 静默安装 0.6.0 到隔离 Install Root，不写注册表 |
| 4 | `create-user-data-sentinel` | PASS | 写入用户数据哨兵（隔离 Data Root） |
| 5 | `repeat-install-v1` | PASS | 重复安装 0.6.0 成功 |
| 6 | `repeat-install-data-preserved` | PASS | 重复安装未丢失用户数据哨兵 |
| 7 | `upgrade-install-v2` | PASS | 覆盖升级安装最终 0.6.1 成功 |
| 8 | `upgrade-data-and-old-version-preserved` | PASS | 升级后用户数据保留，旧版 0.6.0 安装目录保留以支持回滚；升级数据迁移前自动生成备份 `Install Root\backups\data-migration\BiliRecorder-pre-migration-20261228T121848393Z-e56c78ba.zip`（SHA-256 `9452f2b95a73ee8eb5557b329f628677bd078e0663e3465ca447781ae9eb1756`，2 个文件，记录于 `Data Root\data-manifest.json` 与 `logs\data-migration.log`） |
| 9 | `real-gateway-selftest-v2` | PASS | 用升级后的最终 0.6.1 桌面壳 + 生产 Gateway + 官方 Core CLI 跑真实 selftest：退出码 0，39/39 checks PASS，`productionGatewayVerified=true`，耗时 59.687s，Shell PID 30008、Gateway PID 14804、Backend PID 29188，origin `http://127.0.0.1:10125/`，DPI 模式 PerMonitorV2/当前 144；**本次未再出现网关残留**，后续回滚/卸载未被进程占用阻断 |
| 10 | `shortcuts-after-upgrade` | PASS | 升级后隔离快捷方式指向 0.6.1 |
| 11 | `backup-data` | PASS | 数据备份成功并生成哈希 |
| 12 | `restore-data-to-empty` | PASS | 备份完整恢复到空的数据根 |
| 13 | `restore-refuses-overwrite` | PASS | 恢复拒绝覆盖非空目标，避免破坏现有数据 |
| 14 | `backup-restore-hash-and-no-overwrite` | PASS | 备份/恢复后内容哈希一致且无覆盖行为 |
| 15 | `remove-data-requires-confirmation` | PASS | 卸载/删除数据必须显式确认，默认保留 |
| 16 | `rollback-to-v1` | PASS | 从 0.6.1 回滚到 0.6.0 成功（此前网关残留导致失败的问题已修复） |
| 17 | `rollback-and-shortcut-update` | PASS | 回滚后快捷方式与版本状态正确更新 |
| 18 | `uninstall-preserve-data` | PASS | 卸载程序并保留用户数据 |
| 19 | `uninstall-preserve-data-and-no-register` | PASS | 保留数据卸载且未写系统注册表 |
| 20 | `reinstall-for-remove-data-test` | PASS | 重新安装 0.6.1 用于删除数据分支测试 |
| 21 | `uninstall-remove-data-with-backup` | PASS | 选择删除数据时先创建备份再移除 |
| 22 | `uninstall-remove-data-creates-verified-backup` | PASS | 删除数据卸载生成可独立验证的备份（文件数/哈希校验通过） |
| 23 | `overall` | PASS | 汇总通过，脚本退出 0 |

## 3. 自动化安全回归支撑（与备份/恢复/迁移/文件保护直接相关）

| 测试项 | 结果 | 证据 |
| --- | --- | --- |
| SQLite schema 幂等迁移 + WAL + 7 个产品实体 | PASS（#24） | `artifacts\acceptance-060\gateway-tests-final5.log` |
| VACUUM INTO 备份一致、有哈希、拒绝覆盖已有目标 | PASS（#29） | 同上 |
| 数据库 schema 版本过新时拒绝迁移/写入（防降级破坏） | PASS（#30） | 同上 |
| 长中文路径（>260）下打开数据库/迁移/VACUUM INTO/备份校验 | PASS（#28） | 同上 |
| 回收站只接受完整、已索引、未变更媒体；拒绝录制中/不完整/sidecar/未知文件 | PASS（#52/#53 + 系统集成） | `artifacts\system-integration-061\system-integration.json` |
| 永久删除没有 BackendHost 模式或 Node API（不提供绕过回收站的永久删除） | PASS（#21） | `artifacts\acceptance-060\gateway-tests-final5.log` |
| 原始录播文件保护（封装/修复/失败路径源哈希不变） | PASS | 报告 03/04 |
| 隔离沙箱退出后无进程残留 | PASS（`NO_SANDBOX_PROCESSES`） | 2026-12-28 12:25 UTC 后查询 |

## 4. 证据位置

- 生命周期结果 JSON：`artifacts\installer-acceptance-final4\installer-results.json`
- 生命周期详细日志：`artifacts\installer-acceptance-final4\installer-test.log`
- 控制台/错误日志：`artifacts\acceptance-060\installer-final4-console.log`、`artifacts\acceptance-060\installer-final4-err.log`
- 最终 0.6.1 桌面壳真实 selftest 报告：`artifacts\installer-sandbox-final4\installer-20261228T121412123Z-ee968e4d\selftest-v2.json`
- 升级迁移备份与日志：沙箱 `Install Root\backups\data-migration\BiliRecorder-pre-migration-20261228T121848393Z-e56c78ba.zip`、`Data Root\data-manifest.json`、`Data Root\logs\data-migration.log`

## 5. 尚存风险与未覆盖项

1. 本测试是隔离 sandbox + `/noregister` 生命周期验证，未在真实干净物理 Windows 机器验证默认开始菜单/注册表卸载项路径及安全软件拦截行为（NOT TESTED）。
2. 测试以 0.6.0→0.6.1 单次相邻版本为主，未覆盖跨较大版本或更老数据库 schema 的历史升级路径。
3. WebView2 Runtime 缺失环境下的安装/启动未实机演练（本机 PRESENT）；代码与安装器存在探测与报错逻辑。
4. 真实用户数据迁移（包含大量真实录制与历史媒体）未参与测试；仅使用隔离哨兵数据，真实迁移耗时与磁盘峰值需后续确认。
5. 安装生命周期测试期间桌面壳以自检模式运行 59.7s，未在安装脚本中逐页走查 UI；UI 实机见报告 02。