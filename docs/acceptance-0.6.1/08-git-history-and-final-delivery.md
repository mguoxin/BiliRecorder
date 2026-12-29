# BiliRecorder 0.6.1 Git 提交记录与最终版本交付报告

- 报告编号：08
- 生成日期：2026-12-28（UTC+8）
- 当前分支：`feat/brand-logo`
- 最终交付版本：0.6.1（Windows x64 Setup + ZIP + TAR）
- 最终验收结论：**CONDITIONAL_PASS**（详见第 6 节；24 小时连续 soak 未执行，为唯一阻断“完全 PASS”的硬性验收项；真实 B 站测试按授权边界 WAITING_FOR_USER_AUTHORIZATION）

## 1. 最终交付物 SHA-256

| 文件 | SHA-256 | 字节数 |
| --- | --- | ---: |
| `final-delivery-v0.6.1\BiliRecorder-Setup-0.6.1.exe` | `D13625EC925D775FE479B740A28096961919A27AF7CD785B902720186AED8197` | 387,327,044 |
| `final-delivery-v0.6.1\BiliRecorder-0.6.1-win-x64.zip` | `A4831DD62FEF888488A46DBE484C8C63CFF14182A4CA76B64065D761DDFD5E2B` | 225,121,910 |
| `final-delivery-v0.6.1\BiliRecorder-0.6.1-win-x64.tar` | `38143CF92D23CA80030C07321CDAA07212114E61789134F418CF4A39BDF43245` | 553,800,704 |

旧候选包（Setup `7A5344DA…` / `89ee29cb…`、ZIP `6051A488…` / `7e9efba7…`、TAR `8AF36F3F…` 等）全部作废。0.6.0 基线保留在 `final-delivery-v0.6.0\`；0.5.1 正式目录 `final-delivery\` 未触碰。

## 2. Git 提交记录

| 提交 ID | 说明 | 类型 |
| --- | --- | --- |
| `30f5572f822c068d31c76463e86ef7f70d58a33a` | `fix(gateway): honor shutdown requested while startup ACL hardening is completing` — 最终包构建对应源码提交；修复网关启动窗口收到 `/__shutdown` 被静默丢弃导致 selftest/重启子进程网关卡留 | 代码修复 |
| `9a4634a2cada1d73a5574afcaae54a14734c8ee2` | `test(gateway): verify MP4 remux failure falls back to MKV and preserves source` — 新增 MP4→MKV 回退回归（真实 FFmpeg） | 测试 |
| `3fa4ff2` | `feat(brand): unify BiliRecorder logo across shell, installer and web` — 既有品牌提交（本轮之前已在历史中） | 既有 |
| `7d9d6a5b55fa95b8fd8ae77535581f82a493494f` | `fix(gateway): exit promptly after HTTP shutdown cleanup` — HTTP 关闭清理完成后显式退出，消除 16–20s keep-alive 滞后 | 代码修复 |
| `0c22435` | 早前关闭退出相关修复提交 | 既有 |
| `d8e3be0ab3b7d735ae36cda1ff1f09370b0cdb17` | `docs(acceptance): deliver 0.6.1 validation reports 01-07` — 本轮最终验收报告 01–07 | 文档 |
| 本报告提交（`HEAD`） | `docs(acceptance): add 0.6.1 git and final delivery report (08)` — 报告自身所在提交无法在文件内容中预写自身哈希，最终 `HEAD` 以交付回复或 `git rev-parse HEAD` 为准 | 文档 |

说明：

- 最终安装包在 `30f5572` 上构建（manifest `sourceCommits.root=30f5572...`，`builtUtc=2026-12-28T12:12:28Z`）。报告提交 `d8e3be0...` 及本报告提交仅改文档，不改变二进制。
- 构建时工作区存在用户已有的未提交 `design\brand-logo\...` 与 UI 品牌资源（不属本次代码修改），未提交、未回退；最终包使用当前工作区 UI 构建产物。若要干净仓库复现同一哈希，需先将该 UI 品牌工作纳入版本管理或重新构建比对。
- 最终包、中间包、`artifacts\`、日志等未纳入 Git 跟踪（交付物位于工作区目录）。
- 保留的 0.6.0 基线包与最终 0.6.1 包目录为未跟踪交付目录。

## 3. 最终包真实运行与验收摘要

| 验收 | 结果 | 关键证据 |
| --- | --- | --- |
| 全量网关自动化 `node --test test/*.test.mjs` | **58/58 PASS**，0 fail、0 skipped，85.5s | `artifacts\acceptance-060\gateway-tests-final5.log` |
| MP4 失败回退 MKV 专项 | 6/6 PASS（源 FLV SHA 不变、独立校验 verified） | `artifacts\acceptance-060\remux-fallback-test.log` |
| 最终 Setup 静默安装到隔离目录 | PASS（exit 0，version 0.6.1，WebView2 PRESENT） | `artifacts\final-install3\current.json` |
| 独立运行（仅安装目录 runtime/backend/UI） | PASS（health 200、UI 200 HTML、未认证 401、shutdown 200 且 2233ms 退出、DB+迁移报告生成） | `artifacts\final-standalone-verification.json` |
| 最终安装版真实 WebView2 桌面壳 | PASS（12 视图逐页、三态主题、通知中心空态、closeToTray 隐藏存活、强制杀 Shell 后新 Shell 接管同一 Gateway PID 54000、正常退出 3.69s 无残留） | 报告 02、`research\stage-2\logs\shell-ux-20261228-201801-53832.log` |
| 最终源码安装生命周期（0.6.0→0.6.1→selftest→备份恢复→回滚→卸载→重装→删除数据前备份） | **23/23 PASS**；真实桌面壳+生产网关 selftest **39/39** PASS，退出后零进程残留 | `artifacts\installer-acceptance-final4\installer-results.json`、沙箱 `selftest-v2.json` |
| 最终精确包 90s 请求（实际 120s）增强 soak | PASS，5 次故障注入全部恢复，解码 exit 0 | `research\stage-4\logs\soak-2026-12-28T12-18-43-487Z-result.json` |
| 前一候选 900s 请求（实际 926s）增强 soak | PASS，45 样本，5 次故障注入全部恢复，解码 exit 0 | `research\stage-4\logs\soak-2026-12-28T11-35-05-881Z-result.json` |
| 系统集成（隔离数据） | 5/5 PASS（真实回收站、Explorer 定位、默认播放器、文件占用 WRITER_OPEN→NO_WRITER、无真实录播） | `artifacts\system-integration-061\system-integration.json` |
| 故障注入 | 6/6 PASS（0.6.1 早前候选） | `research\stage-4\logs\faults-2026-12-28T10-27-51-069Z-result.json` |

## 4. 八类正式验收报告清单

| 编号 | 报告 | 文件 | 状态 |
| --- | --- | --- | --- |
| 01 | 独立运行验证报告 | `docs\acceptance-0.6.1\01-standalone-run-verification.md` | 已交付 |
| 02 | WebView2 桌面实机验收报告 | `docs\acceptance-0.6.1\02-webview2-desktop-acceptance.md` | 已交付 |
| 03 | 核心录播链路测试报告 | `docs\acceptance-0.6.1\03-core-recording-chain-test.md` | 已交付 |
| 04 | 长时间稳定性与 soak 测试报告 | `docs\acceptance-0.6.1\04-soak-stability-test.md` | 已交付；24h 项 NOT TESTED |
| 05 | 数据备份、恢复、升级及卸载报告 | `docs\acceptance-0.6.1\05-data-backup-restore-upgrade-uninstall.md` | 已交付；23/23 PASS |
| 06 | 完整功能清单与未解决问题清单 | `docs\acceptance-0.6.1\06-feature-and-issue-inventory.md` | 已交付 |
| 07 | 最终 SHA-256 校验清单 | `docs\acceptance-0.6.1\07-final-sha256-manifest.md` | 已交付 |
| 08 | Git 提交记录与最终版本交付报告 | 本文件 | 已交付 |

## 5. 最终日常使用验收标准逐条判定

| 标准 | 判定 | 依据 |
| --- | --- | --- |
| 1. 完整测试套件通过 | PASS | 网关 58/58、回退 6/6、生命周期 23/23 + selftest 39/39、系统集成 5/5、故障注入 6/6 |
| 2. 最新源码已提交 Git | PASS | 代码 `30f5572`；文档 `d8e3be0` 与本报告提交；未提交项仅为用户自有 design/交付目录/日志 |
| 3. 最新安装包重新构建完成 | PASS | `30f5572` 后重建 Setup/ZIP/TAR，日志 exit 0；manifest 1490 文件 / 552,563,129 解压字节 |
| 4. SHA-256 已核实 | PASS | 报告 07 实际计算；Setup 内嵌 ZIP 哈希一致 |
| 5. WebView2 桌面实机走查完成 | PASS（覆盖项内） | 最终安装版 12 视图、三态主题、通知中心、托盘隐藏、重启接管、正常退出；多 DPI/多屏矩阵与 DevTools console 未测（见报告 06 U4/U6） |
| 6. 核心录播链路验收通过 | PASS（隔离 + 模拟源） | 真实 FFmpeg/BackendHost 自动化 + 最终包 90s/前候选 926s soak + 回退/关闭探测/恢复；真实 B 站 WAITING_FOR_USER_AUTHORIZATION |
| 7. 至少 24 小时连续 soak 通过 | **NOT TESTED（未达）** | 最长连续 926s（前候选构建）与 120s（最终精确包）；未进行 24h/48h，且 926s 非最终精确哈希构建；不得记为 PASS |
| 8. 升级、回滚、备份和卸载验收通过 | PASS | 最终 `installer-acceptance-final4` 23/23 PASS（含真实 selftest 39/39、回滚、卸载、删除数据前备份校验） |
| 9. 八类报告全部交付 | PASS | 01–08 已生成并提交（08 为当前 HEAD） |
| 10. 不存在未披露的阻断性问题 | PASS（已披露） | 真实网关关闭竞态缺陷已修复并回归；未披露阻断问题为 0；U1 未完成项已明确披露 |

## 6. 最终验收结论

**CONDITIONAL_PASS（有条件通过，未达到完全“日常使用验收 PASS”）**。

- 软件本身在已完成验证的范围内可安装、可独立启动、可正常连接并退出、可完成隔离/模拟源录制与自动封装链路、文件操作与系统集成正常、安装生命周期与回滚备份恢复完整；最终包不再携带此前已修复的网关关闭滞后/启动窗口丢失关闭请求缺陷，最终安装验收 23/23 + 39/39 且零进程残留。
- 唯一硬性未达项是“至少 24 小时连续 soak”：已完成短时增强 soak 与故障注入，但不能冒充 24h。此外多 DPI/多屏、真实 WebView2 缺失环境、WebView2 console 全量采集、非空数据 UI 行级操作与托盘通知气泡等已作为 U4–U8 披露为 PARTIAL/NOT TESTED。
- 真实 B 站账号/Cookie/直播录制保持 `WAITING_FOR_USER_AUTHORIZATION`，Mock 结果未冒充真实服务验证。
- 建议后续：完成 24h soak 后将本结论升级；并安排非空测试数据 UI 走查与多屏/缺失 WebView2 环境验证。

## 7. 尚存风险与未解决问题

详见报告 06 第 2 节 U1–U12。重点：U1 24h 连续 soak 未执行；U2 真实 B 站测试未授权；U4/U6 桌面矩阵与 console 未测；U7/U8 部分 UI/托盘气泡交互仅代码与自动化覆盖；U9 构建含用户未提交 UI 品牌资源；U10 旧构建记录 JSON 与最终哈希不一致（以报告 07 为准）；U11 未签名、未 GitHub 发布；U12 未在另一干净物理 Windows 机验证。

## 8. 保护边界遵守情况

- 未修改 `final-delivery\`（0.5.1 正式目录）；未删除用户真实录播文件；未修改其他项目；未读取真实 B 站 Cookie、未登录真实 B 站账号、未进行真实直播录制；未执行 GitHub Release；未进行 Authenticode 付费签名。
- 所有破坏性测试（回收站、删除数据卸载、备份迁移、故障注入）仅在隔离沙箱/测试数据目录进行。