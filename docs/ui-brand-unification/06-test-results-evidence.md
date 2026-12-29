# 06 测试结果与证据

- 测试环境：Windows 10.0.26300 x64、Node.js v24.22.3、npm、.NET SDK 8.0.100、Chrome headless、WebView2 Runtime 159.0.4402.78
- 测试版本：0.7.0（源码提交 `01e1a6ab7be0481daa65cce72397d372bf937f49`）
- 测试时间：2026-12-28（UTC+8）
- 结论：**PASS（UI 品牌统一与真实网关 UI 数据流范围）**

## 1. 自动化测试汇总

| 测试 | 命令/入口 | 结果 | 证据文件 |
| --- | --- | --- | --- |
| UI 类型检查 | `npm run typecheck` | PASS | `artifacts/ui-brand-unification/typecheck-final.log` |
| UI mock 生产构建 | `npm run build` | PASS | `artifacts/ui-brand-unification/build-mock-final.log` |
| UI Gateway 生产构建 | `npm run build:gateway` | PASS | `artifacts/ui-brand-unification/build-gateway-final.log` |
| UI mock E2E | `node tests/e2e.mjs` | **26/26 PASS** | `artifacts/ui-brand-unification/e2e-mock-final/result.json` + 19 张截图 |
| 合成 Gateway 契约 E2E | `node tests/gateway-ui-e2e.mjs` | **7/7 PASS** | `artifacts/ui-brand-unification/e2e-gateway-final/result.json` |
| 真实 Gateway + SQLite + 合成后端 UI 数据流 | `node tests/real-gateway-ui-e2e.mjs` | **10/10 PASS** | `artifacts/ui-brand-unification/real-gateway-ui-final/result.json` + 3 张截图 |
| Gateway selftest | `npm test` | **37/37 PASS** | `artifacts/ui-brand-unification/gateway-selftest-final.log`；`research/stage-2/logs/gateway-selftest.json` |
| Gateway 全部单测 | `node --test test/*.test.mjs` | **58/58 PASS** | `artifacts/ui-brand-unification/gateway-all-tests-final.log` |

## 2. UI mock E2E 覆盖要点（26 项）

- 品牌令牌（`#FB7299` / `#E84A74` / `#D23A66`）与默认首页主播管理。
- 8 页面逐页导航 + 7 个旧 hash 别名重定向。
- 主播管理数据流（新增/编辑/删除/筛选/监控/录制/分段）、录制管理状态筛选与历史、自动封装四阶段与筛选、媒体管理原件保护与 KPI、数据统计中文标签与数值列不换行、日志导出标题。
- 通知中心严重度统计、层级区分、全部/重要/未读筛选。
- 设置页自动封装字段保存与重载恢复。
- 1440×1000、390×844、1024×768、1280×800@125%、1920×1080 无横向溢出；每页深/浅主题截图。
- 图标按钮可访问名称；无未捕获异常/console.error；无 `[object Object]` 泄漏。

## 3. 真实 Gateway UI 数据流 E2E（10 项 PASS）

使用真实 `project/birecorder-gateway/gateway.js` 进程、隔离 runtime 目录（真实 SQLite 产品库与迁移报告）、构建后的 `dist-gateway`、测试用回环合成后端；**不连接真实 B 站**：

1. 真实 gateway 启动，隔离 runtime 目录。
2. `dist-gateway` 经一次性 bootstrap 换取会话，连接真实 `/api/snapshot`。
3. UI 表单添加房间 7654321，卡片与 `/api/snapshot` 的 roomId/anchor 一致。
4. 隔离 runtime 创建 `birecorder.db` 与 `migration-v1-report.json`。
5. 正常关闭并重启 gateway，同 runtime 房间 7654321 自动恢复。
6. UI 点击录制 → 后端进入 recording，卡片显示 REC 且 KPI 计数与 `/api/snapshot` 一致。
7. UI 停止录制（二次确认）→ 卡片退出 REC。
8. 设置修改默认清晰度/分段时长/自动封装最大尝试次数 → `/api/snapshot` 持久化且重载回读一致。
9. 录制/自动封装/媒体/统计/日志/关于页面空数据渲染无 `[object Object]`。
10. 全程无 console.error / 未捕获异常。

## 4. 真实缺陷修复记录

| 缺陷 | 根因 | 修复 | 回归 |
| --- | --- | --- | --- |
| 媒体管理 KPI 显示 `[object Object] 个已校验` | 模板直接把对象 `verified` 插值 | 改为 `verified.value` | e2e-mock 截图与断言 PASS |
| mock 设置缺自动封装字段，设置页开关为关/数字为空 | mock 初始 settings 未补全字段 | mock 补齐字段；SettingsPage 合并 `defaultSettings` 初始化/同步 | 设置保存/恢复 E2E PASS |
| 统计柱状图 GB 数值换行 | 数值列未禁止换行 | 数值列 `min-width: 58px; white-space: nowrap` | 截图与布局断言 PASS |
| `gateway.js --external-backend <port>` 启动失败 | 端口被 `path.resolve` 解析为路径，`Number` 得 NaN | 新增 `externalBackendPort()` 数字校验 | real-gateway-ui 10/10 PASS；gateway 全部测试 PASS |
| 版本号残留 0.6.1 | package/gateway/shell/setup 多处硬编码 | 统一 0.7.0 并更新版本断言 | 构建、独立启动、安装版 UI 显示 v0.7.0 |

## 5. 尚存风险与未执行项

- 未执行真实 B 站账号、Cookie、直播间、真实直播录制（按边界禁止）。
- 本次未重新执行 24/48 小时 soak、真实升级/回滚/备份恢复全链路回归；这些属于 0.6.1 整体验收遗留项，状态不因本 UI 报告变为 PASS。
- Chrome E2E 与 WebView2 实机渲染内核版本不同；WebView2 已做 8 页真实导航、主题、通知、设置保存、托盘关闭重开与正常退出实测，但未做 WebView2 下每个按钮的穷举点击。