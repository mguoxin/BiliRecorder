# BiliRecorder 0.8.1 专项交付报告

- 版本：0.8.1 候选版（基于 0.8.0 `CONDITIONAL_PASS` 候选版）
- 日期：2026-12-29（UTC+8）
- 分支：`feat/ui-ux-lite-0.8.1`
- 开工基线：`f4c2e808314ae8e5a98a081b4c4f0a8a43b39d8c`（0.8.0 文档提交；0.8.0 源码提交 `375010cd73fce2ff8fd11727f477c18bd18017c5`，分支 `feat/ui-sidebar-lite-0.8.0`）
- 0.8.1 源码/测试提交：`5adc5c1ee0ce1636431e10546c1984f080cc2089`（功能与轻量化）；补充测试提交 `51469ebc6116511e7feba5aa5d01e87999dd2d28`（Gateway selftest 版本断言对齐 0.8.1）
- 最终结论：**CONDITIONAL_PASS**

> **结论说明**：UI/UX 设计语言统一、侧边栏精简优化、Gateway 底层轻量化、全量自动化回归、最终 0.8.1 候选包构建与隔离安装、真实安装版 WebView2 视觉验收（11/11）、静态缓存 HTTP 头验证（7/7）、合成 FLV 文件索引/校验/真实 FFmpeg remux（11/11）和约 16 分钟（983 秒，目标 15 分钟）安装版全栈稳定性实测均已真实执行并通过。**真实 B 站账号/Cookie/真实直播间录制未获授权，保持 `WAITING_FOR_USER_AUTHORIZATION`；活跃录播 CPU/内存未取得；数小时/24 小时长期 soak 未执行（仅完成约 16 分钟/983 秒）；安装版 390×844 竖屏与 125% DPI 为 WebView2 视口仿真；非真人肉眼走查；安装包体积未下降、Gateway Private Memory 与 UI 列表加载小幅回退、没有删除依赖。** 未执行项均不标记 PASS，因此最终结论为 `CONDITIONAL_PASS`。

---

## 1. 交付物清单

| 类别 | 路径 |
| --- | --- |
| 最终候选安装包 | `final-delivery-v0.8.1/BiliRecorder-Setup-0.8.1.exe`（387,086,410 bytes） |
| 便携 ZIP | `final-delivery-v0.8.1/BiliRecorder-0.8.1-win-x64.zip`（224,922,236 bytes） |
| 便携 TAR | `final-delivery-v0.8.1/BiliRecorder-0.8.1-win-x64.tar`（553,946,624 bytes） |
| 哈希清单 | `docs/ui-ux-lite-0.8.1/SHA256SUMS.txt` |
| 主报告 | 本文件 |
| UI/UX 一致性报告 | `docs/ui-ux-lite-0.8.1/UI_UX_CONSISTENCY_REPORT.md` |
| 架构优化报告 | `docs/ui-ux-lite-0.8.1/ARCHITECTURE_OPTIMIZATION_REPORT.md` |
| 性能对比报告 | `docs/ui-ux-lite-0.8.1/PERFORMANCE_COMPARISON_REPORT.md` |
| 进程结构说明 | `docs/ui-ux-lite-0.8.1/PROCESS_ARCHITECTURE.md` |
| 依赖清理清单 | `docs/ui-ux-lite-0.8.1/DEPENDENCY_CLEANUP.md` |
| 完整测试报告 | `docs/ui-ux-lite-0.8.1/TEST_REPORT.md` |
| 真实安装版验收报告 | `docs/ui-ux-lite-0.8.1/INSTALLED_ACCEPTANCE_REPORT.md` |
| 真实录播测试报告/未授权说明 | `docs/ui-ux-lite-0.8.1/REAL_RECORDING_REPORT.md` |
| 长时间运行报告 | `docs/ui-ux-lite-0.8.1/LONG_RUN_SOAK_REPORT.md` |
| 回滚方案 | `docs/ui-ux-lite-0.8.1/ROLLBACK_PLAN.md` |
| 已知限制 | 本文件第 7 节 + 各专项报告 |
| 新版界面截图（安装版 WebView2） | `artifacts/ui-ux-lite-0.8.1/screenshots/`（01–13） |
| 全部原始证据 | `artifacts/ui-ux-lite-0.8.1/`（不在 Git 跟踪，保留本地） |

0.8.0 受保护交付 `final-delivery-v0.8.0/`、`docs/ui-sidebar-lite-0.8.0/` 未修改；本次未 Push、未创建 Release、未公开分发、未替换正式生产版本，未修改 DouyinLiveRecorder、Live Sentinel 或其他项目。

## 2. 执行阶段与结果

| 阶段 | 工作内容 | 状态 |
| --- | --- | --- |
| Phase 0 | 审查 0.8.0 基线、代码/版本号/打包链路、遗留验收缺口；确认 0.8.1 分支 | PASS |
| Phase 1 | 统一 UI/UX 设计语言：底部分隔线、收起状态圆点与无障碍名称、页面 token 间距、封面/头像 `force-cache` + `decoding=async`、哈希静态资源缓存 | PASS |
| Phase 2 | 侧边栏精简成果保留与交互完善：分组/宽度/菜单高度、状态提示、窄屏/竖屏抽屉、7 页+关于导航 | PASS（390×844 为视口仿真） |
| Phase 3 | 底层轻量化：静态缓冲按实际大小分配、图片修剪每小时节流、版本元数据统一；保留 0.8.0 优化 | PASS |
| Phase 4 | 内存/CPU/网络/磁盘审查与复测；安装版全栈约 16 分钟 soak | PASS（983 秒）；数小时/24h NOT TESTED；真实录制 CPU/内存 NOT TESTED |
| Phase 5 | 依赖与构建审计：无可安全删除依赖；最终重建 ZIP/TAR/Setup 与隔离安装 | PASS（包体微增，如实记录） |
| Phase 6 | 真实 Windows 安装版 WebView2 视觉验收（CDP + 原生窗口 PrintWindow） | PASS（11/11；限制见报告） |
| Phase 7 | 真实录播授权边界；合成 FLV→文件索引→校验→remux 隔离验证 | 合成链路 PASS；真实录播 **BLOCKED / WAITING_FOR_USER_AUTHORIZATION** |
| Phase 8 | 完整回归、最终重建、隔离安装、哈希、文档与提交 | PASS（见第 3、8 节） |

## 3. 关键修复与最终重建

1. **版本显示缺陷**：首轮 0.8.1 隔离安装后侧栏显示 `v0.8.0`，定位为 `project/birecorder-gateway/src/gateway.js` 默认 `appVersion` 硬编码，修复为 `0.8.1` 并统一 Gateway/UI/Setup 版本文案；重建包并安装到 `install-081-release`，最终截图显示 `v0.8.1 关于 BiliRecorder`。旧现场 `install-081`、`visual-runtime`、`visual-logs` 保留。
2. **最终 UI 构建**：`RoomImage.vue` 最终改为 `cache:'force-cache'`，并新增图片 `decoding="async"`；`dist`（`index-BgW7gAdK.js` 243,614 bytes、`index-CvS9dgec.css` 105,723 bytes）与 `dist-gateway`（`index-Cgg8l0ns.js` 229,077 bytes、`index-CvS9dgec.css` 105,723 bytes）重建完成。
3. **最终包重建**：使用最终 `dist-gateway` 与现有 `shell-0.8.1` 发布、后端 0.7.0、Gateway、媒体 CLI、内置 Node/.NET/FFmpeg 重建 `final-delivery-v0.8.1/`，并由最终 Setup 重新静默安装到 `install-081-release`；随后重跑安装版视觉验收并生成最终截图。
4. **最终哈希（详表见 `SHA256SUMS.txt`）**：Setup `BiliRecorder-Setup-0.8.1.exe`、ZIP `BiliRecorder-0.8.1-win-x64.zip`、TAR `BiliRecorder-0.8.1-win-x64.tar` 均由 `Get-FileHash` 重新计算并写入 `SHA256SUMS.txt`；不得使用此前旧 `cache:'default'` 候选包哈希。

## 4. 0.8.1 核心验收结果

| 验收项 | 结果 | 证据 |
| --- | --- | --- |
| UI 类型检查/构建/lint、Gateway 构建 | PASS | `npm run typecheck`、`npm run build`、`npm run build:gateway`、`npm run lint` |
| Gateway 单元测试 | 65/65 PASS | `project/birecorder-gateway/test/*.test.mjs`，日志 `artifacts/ui-ux-lite-0.8.1/` |
| Gateway selftest | 37/37 PASS | Gateway selftest |
| Shell selftest | 36/36 PASS | `artifacts/ui-ux-lite-0.8.1/shell-selftest-081.json` |
| 侧栏 E2E | 10/10 PASS | `sidebar-unified-e2e/` |
| 主播卡片 E2E | 15/15 PASS | `rooms-card-e2e/` |
| 主 mock E2E | 26/26 PASS | `e2e-unified/` |
| Gateway-UI E2E | 7/7 PASS | `gateway-ui-e2e/` |
| 真实 Gateway-UI E2E（含公开图片缓存/失效、重启） | 12/12 PASS | `real-gateway-ui/` |
| 真实安装版 WebView2 视觉验收 | 11/11 PASS，0 console error | `installed-visual-081-release-result.json` + `screenshots/01–13` |
| 静态缓存 HTTP 头（隔离安装版 Gateway） | 7/7 PASS | `static-cache-081-result.json` |
| 合成 FLV 索引/校验/remux | 11/11 PASS | `synthetic-remux-081-result.json` |
| 安装版全栈稳定性 soak | 983 秒完成，健康检查 0 失败，DB `integrity_check=ok` | `soak-installed-081-result.json` |
| 真实 B 站录制 | **BLOCKED / WAITING_FOR_USER_AUTHORIZATION** | `REAL_RECORDING_REPORT.md` |
| 数小时/24 小时 soak | **NOT TESTED** | 仅约 16 分钟（983 秒）；见 `LONG_RUN_SOAK_REPORT.md` |

## 5. 性能对比摘要（同机同脚本）

| 指标 | 0.8.0 基线 | 0.8.1 实测 | 变化 |
| --- | ---: | ---: | --- |
| Gateway 就绪时间 | 12,533 ms | 11,333 ms | -1,200 ms（约 -9.6%） |
| 空闲 CPU | 0.369% | 0.221% | -0.148 pt |
| 空闲 Working Set | 203.77 MB | 197.68 MB | -6.09 MB（-2.99%） |
| 空闲 Private Memory | 102.85 MB | 105.17 MB | +2.32 MB（未改善） |
| UI 首屏 8 卡 | 964 ms | 952 ms | -12 ms |
| UI 页面切换 p95 | 57.8 ms | 56.3 ms | -1.5 ms |
| Setup 包体积 | 387,085,977 bytes | 387,086,410 bytes | +433 bytes（未下降） |
| 长时间内存变化 | 仅短时 | 约 16 分钟全栈实测 | 未达数小时/24h |

- 数据来源与分组件资源占用、作废首轮样本说明见 `PERFORMANCE_COMPARISON_REPORT.md` 与 `PROCESS_ARCHITECTURE.md`。所有数据来自真实测量，未编造。

## 6. 保护与安全核查

- 0.8.0 分支、提交、`final-delivery-v0.8.0/`、`docs/ui-sidebar-lite-0.8.0/` 保持原样；0.8.1 使用独立分支、独立交付目录与独立隔离安装/runtime。
- 提交只包含明确列出的 0.8.1 源码/测试与文档；未 `git add -A`，未混入既有 `design/brand-logo` 删除状态、`final-delivery-*`、`artifacts/` 或日志。
- 真实账号/Cookie/令牌未使用、未落盘日志或报告；Gateway 控制文件令牌不写入报告。
- 未执行 Push、Release、公开分发、正式生产版本替换。

## 7. 已知限制（不得视为 PASS）

1. **真实 B 站录制未授权**：真实录制任务创建、实际视频录制、文件保存、结束、断线恢复、录制完成自动封装触发均未执行；不能把 Core CLI 成功启动或公开房间状态检测当作真实录播成功。
2. **长时稳定性未达要求**：只完成约 16 分钟（983 秒，目标 900 秒）安装版全栈后台运行；未完成数小时或 24 小时 soak，也未执行真实录播负载 soak。
3. **安装版视觉验证边界**：原生窗口最小宽度 860×560，390×844 竖屏与 125% DPI 为安装版 WebView2 视口仿真；原生窗口 PrintWindow 仅捕获左上可见区域；未由真实用户肉眼逐项走查，未测试多显示器/高对比度/读屏。
4. **未取得活跃录播 CPU/内存**：分组件空闲数据与安装版空闲 soak 已记录，但不覆盖录制解码/封装并发负载。
5. **性能未改善项**：Gateway Private Memory +2.32MB、UI 列表加载 +3.38ms、安装包体积微增 +433 bytes（Setup）；未删除依赖。
6. **合成链路范围**：合成 FLV 验证的是文件索引→SHA-256 校验→手动 remux 任务→输出解码校验，不是自动录制完成触发 `enqueueForHistory` 的自动入队路径，也不是真实 B 站流。
7. **既有工作区**：`design/brand-logo` 等既有未提交删除/未跟踪改动不属于本次，未清理；`artifacts/ui-sidebar-lite-0.8.0` 部分测试截图曾被我方旧脚本覆盖，0.8.0 交付包/报告/哈希未受影响，已如实披露。

## 8. Git 提交记录

- 工作分支：`feat/ui-ux-lite-0.8.1`
- 开工 HEAD：`f4c2e808314ae8e5a98a081b4c4f0a8a43b39d8c`
- 源码/测试提交：`5adc5c1ee0ce1636431e10546c1984f080cc2089`（`feat(0.8.1): unify sidebar refinements and lightweight gateway runtime`，20 files changed，105 insertions，42 deletions）
- 补充测试提交：`51469ebc6116511e7feba5aa5d01e87999dd2d28`（`test(0.8.1): align gateway selftest app version expectation`，1 file changed；首次 selftest 因旧断言 `0.8.0` 为 36/37 FAIL，修正后 37/37 PASS，见 `TEST_REPORT.md`）
- 文档提交：`git log -1 --format=%H -- docs/ui-ux-lite-0.8.1` 可查询最新提交（不重写历史、不 Push）
- 未跟踪保留：`final-delivery-v0.8.1/` 安装包与 `artifacts/ui-ux-lite-0.8.1/` 证据；既有 `design/brand-logo` 等未提交内容未纳入。

## 9. 回滚方案摘要

- 保留 0.8.0 受保护基线；代码回滚可使用 `git revert 5adc5c1ee0ce1636431e10546c1984f080cc2089`（及文档提交）而不重写历史。
- 隔离安装 `install-081-release` 可整体保留或删除，不影响用户数据；如已安装 0.8.1，使用安装器卸载并重装 0.8.0 Setup，保留 `data` 目录。
- 完整步骤、数据保护与验证要求见 `ROLLBACK_PLAN.md`。

## 10. 最终结论判定表

| 维度 | 判定 |
| --- | --- |
| UI/UX 统一与侧边栏完善 | PASS |
| 底层架构轻量化 | PASS（已实施项）；包体/部分内存未改善如实记录 |
| 自动化回归与最终候选包 | PASS |
| 真实安装版 WebView2 视觉验收 | PASS（附仿真/非真人目检限制） |
| 合成媒体封装链路 | PASS（限定范围） |
| 真实 B 站录播 | BLOCKED / WAITING_FOR_USER_AUTHORIZATION |
| 长时稳定性（数小时/24h） | NOT TESTED（仅 983 秒） |
| **总判定** | **CONDITIONAL_PASS** |

> 0.8.1 可作为本地候选版本继续日常试用与后续授权验收；在真实录播授权与长时稳定性完成前，不标记为最终完整 PASS，不执行 Push/Release/公开分发/正式生产版本替换。

