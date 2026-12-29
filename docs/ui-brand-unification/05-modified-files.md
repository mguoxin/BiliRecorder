# 05 修改文件清单

- 测试版本：0.7.0
- 源码提交：`01e1a6ab7be0481daa65cce72397d372bf937f49`
- 基线提交：`6e31dbda9ed4b785c18ffcfb26b2be49ec4702a0`
- 分支：`feat/ui-brand-unification-0.7.0`
- 结论：**PASS（修改范围限定在 BiliRecorder 项目内）**

## 1. UI 源码（`project/birecorder-ui`）

| 类型 | 文件 | 说明 |
| --- | --- | --- |
| 修改 | `package.json` | 版本号 0.6.1 → 0.7.0 |
| 修改 | `src/App.vue` | 8 页面/3 组导航、默认主播管理、旧 hash 别名重定向、精简标题栏、移除重复标题；修复 typecheck 未使用变量/重复 route |
| 修改 | `src/design-system/tokens.css` | 统一品牌/语义令牌、间距/圆角/阴影/字体/动效/图表色 |
| 新增 | `src/components/KpiStrip.vue` | 可复用紧凑 KPI 条 |
| 新增 | `src/pages/RecordingManagementPage.vue` | 统一录制管理页（活动录制、等待开播、历史、异常筛选、详情面板） |
| 修改 | `src/pages/RoomsPage.vue` | 重写为主播管理首页：KPI、筛选 chips、卡片/表格视图、监控/录制/分段/添加/编辑/删除 |
| 修改 | `src/pages/AutoprocPage.vue` | 重写：真实四阶段步骤、状态筛选、重试/取消、日志面板 |
| 修改 | `src/pages/LibraryPage.vue` | 改名「媒体管理」、KpiStrip、紧凑磁盘条、按钮提示；修复已验证 KPI `[object Object]` 显示缺陷 |
| 修改 | `src/pages/StatsPage.vue` | 标题「数据统计」、KpiStrip、中文状态标签、chart token、数值列换行修复 |
| 修改 | `src/pages/SettingsPage.vue` | 新增「自动封装与通知」分区、`section=automation` 定位、默认值合并初始化与校验 |
| 修改 | `src/pages/AboutPage.vue` | 03-A 正式 Logo（about-mark + 深浅 lockup）、品牌色板、版本「品牌统一版 0.7.0」 |
| 修改 | `src/pages/LogsPage.vue` | 导出标题品牌化 |
| 修改 | `src/components/NotificationDrawer.vue` | 严重度统计、筛选、未读优先/严重度排序、层级标签、空态/脚注 |
| 修改 | `src/styles/main.css` | 清除旧品牌蓝硬编码，统一令牌 |
| 新增 | `src/styles/ui-unified.css` | 全站统一视觉覆盖层 |
| 修改 | `src/main.ts` | 末尾导入 `ui-unified.css` |
| 修改 | `src/api/mock.ts` | 补齐自动封装/通知字段；新增 error/warning 通知样本（测试通知层级） |
| 修改 | `tests/e2e.mjs` | 8 页面与 7 旧别名、品牌令牌/默认首页、状态展示、通知层级、设置保存恢复、窗口尺寸/DPI125、全页深浅截图；26 项 PASS |
| 修改 | `tests/gateway-ui-e2e.mjs` | 合成设置补齐自动封装字段、8 页面与设置保存断言；7 项 PASS |
| 新增 | `tests/real-gateway-ui-e2e.mjs` | 真实 `gateway.js` + 隔离 runtime SQLite + 合成外部后端数据流 E2E；10 项 PASS |

## 2. Gateway / 版本与缺陷修复

| 类型 | 文件 | 说明 |
| --- | --- | --- |
| 修改 | `project/birecorder-gateway/gateway.js` | 修复 `--external-backend <port>` 被 `path.resolve` 误当目录解析为 NaN 的真实 CLI 参数缺陷；补充端口范围校验 |
| 修改 | `project/birecorder-gateway/src/gateway.js` | 默认 `appVersion` 0.7.0 |
| 修改 | `project/birecorder-gateway/src/product-service.js` | 默认 `appVersion` 0.7.0 |
| 修改 | `project/birecorder-gateway/src/ui-adapter.js` | 默认 `appVersion` 0.7.0 |
| 修改 | `project/birecorder-gateway/test/selftest.js` | 版本断言更新为 0.7.0（版本号统一后同步） |

> 未重写 Core、SQLite、录制业务逻辑；Gateway 仅修复外部后端 CLI 参数解析并统一版本号。完整 Gateway 测试：selftest 37/37 PASS、`node --test test/*.test.mjs` 58/58 PASS。

## 3. Shell / Setup / 打包

| 类型 | 文件 | 说明 |
| --- | --- | --- |
| 修改 | `project/birecorder-shell/BiliRecorder.Shell.csproj` | Version 0.7.0 |
| 修改 | `project/birecorder-setup/BiliRecorder.Setup.csproj` | Version 0.7.0 |
| 修改 | `project/birecorder-setup/InstallerService.cs` | 内嵌包名/解压提示/版本校验/默认版本 0.7.0 |
| 修改 | `project/birecorder-setup/SetupForm.cs` | 安装器标题/完成文案 0.7.0 |
| 修改 | `project/birecorder-setup/SilentInstaller.cs` | 静默安装完成日志 0.7.0 |
| 修改 | `project/birecorder-setup/build.mjs` | 输出目录 `final-delivery-v0.7.0`、Setup 文件名 0.7.0、日志 `setup-070-build.json` |

## 4. 新增文档与证据（本次交付，未混入基线历史目录）

- `docs/ui-brand-unification/01..12-*.md`（12 类交付文档）
- `artifacts/ui-brand-unification/`：备份、E2E 结果与截图、真实网关结果、安装/独立启动/WebView2 证据、构建日志、审计 JSON、SHA-256 表
- `final-delivery-v0.7.0/`：Setup EXE、Windows x64 ZIP、TAR
- `artifacts/package-070-build.json`、`artifacts/setup-070-build.json`

## 5. 未改动/受保护范围

- 未改动 `final-delivery/`（0.5.1）、`final-delivery-v0.6.0/`、`final-delivery-v0.6.1/`。
- 未修改其他项目（盐崎糖奈、白云小狐、云枢、DouyinLiveRecorder）。
- 未执行 GitHub push、未创建 Release、未改真实桌面快捷方式。
- 未读取真实 B 站 Cookie、未登录真实 B 站账号、未进行真实 B 站直播录制。
- 工作区存在与本次无关的既有 `design/brand-logo/` 删除记录（未暂存、未提交、未恢复/覆盖）。