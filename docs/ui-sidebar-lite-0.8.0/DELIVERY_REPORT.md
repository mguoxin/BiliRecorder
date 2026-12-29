# BiliRecorder 0.8.0 专项交付报告

- 版本：0.8.0 候选版
- 日期：2026-12-29（UTC+8）
- 分支：`feat/ui-sidebar-lite-0.8.0`
- 基线：0.7.1 候选版（源码/测试/构建 `fad6a76131e68a7d33c5f24bf6347ca466f82675`，文档 `0edd2665a9c0ae3eabc270c989f13d12a923e461`）
- 源码/测试/构建提交：`375010cd73fce2ff8fd11727f477c18bd18017c5`
- 最终结论：**CONDITIONAL_PASS**

> 结论说明：侧边栏统一改造、菜单元数据/导航交互、深色/浅色/窄屏/竖屏、Gateway/Core 轻量化、全量自动化回归、0.8.0 构建、隔离安装/升级/卸载/回滚、独立启动和短时内存 soak 均已真实执行并通过。未执行项为真实 B 站账号/Cookie/真实直播间录制、活跃录播 CPU/内存、真实 WebView2 安装版窗口人工截图走查、数小时/24 小时长期 soak；依赖与安装包体积未取得下降。上述未测项不标记 PASS，因此最终结论为 `CONDITIONAL_PASS`。

---

## 1. 项目审计（Phase 0）

### 1.1 Git 基线核实

| 项目 | 实际结果 |
| --- | --- |
| 仓库 | `C:\Users\kglpl\Desktop\BiliRecorder` |
| 开工分支 | `feat/ui-rooms-card-0.7.1` |
| 开工 HEAD | `0edd2665a9c0ae3eabc270c989f13d12a923e461`（与给定基线一致） |
| 0.8.0 工作分支 | 新建并切换至 `feat/ui-sidebar-lite-0.8.0` |
| 0.7.1 基线提交 | `fad6a76`（源码/测试/构建），`0edd266`（交付文档） |
| 保护目录 | `final-delivery-v0.7.1/`、0.7.1 隔离安装与测试证据均未修改或覆盖 |
| 未混入提交 | `design/brand-logo/` 既有删除状态、`research/stage-2/logs/` 测试日志、`final-delivery-v0.6.x/0.7.0/0.7.1/0.8.0/`、`artifacts/` 构建缓存均未进入 0.8.0 提交 |

### 1.2 架构审计发现

- BiliRecorder 不使用 Electron；实际结构为 **C# Shell（WinForms + WebView2）+ Node Gateway + BackendHost + 官方 BililiveRecorder Core CLI**，另有 FFmpeg 运行时与隔离的 Node/.NET 运行时。报告按该真实结构区分组件，不套用 Electron 术语。
- 空闲状态 Gateway 进程树实测 5 个进程：1 个 Node Gateway、2 个 dotnet（BackendHost 与 Core CLI）、2 个 conhost；Shell/WebView2 在仅启动 Gateway 性能基准时未计入。
- 0.7.1 已具备：Gateway 产品控制面、SQLite 数据库与迁移、SSE/快照、公开封面/头像缓存与降级、自动封装队列、Shell 单实例/托盘/关闭隐藏、BackendHost 监督重启。
- 轻量化重点定位到三类真实放大点：①每 4 秒轮询把未变化房间重复 `UPDATE` 写库；②每 4 秒递归扫描录制目录并 reconcile；③封装队列空闲时仍高频轮询 SQLite；④页面隐藏后 UI 15 秒兜底轮询和 SSE 防抖刷新未暂停；⑤设置每次读取重复解析数据库行。

### 1.3 性能基线

0.7.1 基线在隔离安装副本 `artifacts/ui-rooms-card-0.7.1/install-071/Install/app/0.7.1` 上实测，Gateway 采样 20 秒、Chrome headless 1440×1000 mock 8 房间；原始数据保存于 `artifacts/ui-sidebar-lite-0.8.0/perf-0.7.1.json`、`perf-ui-0.7.1.json`。

---

## 2. DouyinLiveRecorder 侧边栏参考分析（只读）

- 参考工程：`C:\Users\kglpl\Desktop\DouyinLiveRecorder\01-Project\DouyinLiveRecorder-Desktop`；`VERSION.txt=1.2.2`；Git 分支 `feat/stage9-ui3-brand`、HEAD `c8f18db`；技术栈 Python + PySide6。
- 本次实际检查方式：读取 1.2.2 源码 `src/dlrecorder/presentation/pages.py`、`theme.py`、`main_window.py`，并查看发布包实际运行截图 `docs/screenshots/release-1.2.1/01-overview-light.png`、`02-overview-dark.png`。**未启动或修改 DouyinLiveRecorder 的生产程序、配置、安装包与数据，未触碰 Live Sentinel。**未在本次重新启动 1.2.2 GUI 逐项点击验证，因此其当前 1.2.2 源码与实际 1.2.1 截图的菜单分组差异如实记录如下。
- 源码常量与结构（`pages.py` 的 `Sidebar`）：
  - 展开宽度 `LAYOUT.SIDEBAR_WIDTH=232`，收起宽度 `SIDEBAR_COLLAPSED_WIDTH=56`，紧凑断点 `COMPACT_BREAKPOINT=1100`（窗口宽度低于 1100 自动收起）。
  - 品牌区：24px Logo + 标题（无副标题）+ 28×28 折叠按钮。
  - 顶部主操作：`SidebarPrimaryAction`“添加主播”。
  - 导航按钮：`min-height:38px`、左侧 3px 选中条、8px 圆角、13px 字号/500 字重；分组标题、图标+文字排列。
  - 底部：状态 pill + 三态外观切换（跟随系统/浅色/深色）。
  - 收起行为：`_apply_collapsed_visuals` 隐藏品牌文字与 Logo、主题行与全局状态 pill，仅保留折叠按钮、添加按钮、图标导航。
- 版本差异说明：1.2.2 源码 HEAD 只有 5 个一级栏目；`docs/screenshots/release-1.2.1/` 的实际运行截图显示 3 个分组、约 12 项入口。本次 BiliRecorder 统一的是**侧边栏设计语言、尺寸、图标/字体、选中/悬停、折叠、底部区域、主题与响应式行为**；菜单内容仍按 B 站录播业务精简，不照搬抖音业务菜单。

---

## 3. 侧边栏统一改造（Phase 1）

### 3.1 改造前后对比

| 维度 | 0.7.1（改造前） | 0.8.0（改造后） |
| --- | --- | --- |
| 导航组织 | 3 组 8 个一级菜单（含“关于”） | 3 组 7 个一级菜单 + 底部“关于”入口 |
| 分组 | 直播与录制 / 媒体与数据 / 系统 | 直播（主播管理、录制管理）/ 媒体（自动封装、媒体管理、数据统计）/ 系统（运行日志、设置） |
| 宽度 | 原自定义宽度 | 展开 232px / 收起 56px |
| 品牌区 | 有副标题 | 仅 Logo + 标题，副标题隐藏；折叠时品牌文字与 Logo 隐藏 |
| 顶部主动作 | 无 | “添加主播”：主播管理页内直接打开新增表单；其他页跳转并自动打开表单 |
| 菜单项 | 原样式 | 38px 高、8px 圆角、13px 字号、左 3px 选中条，图标+文字间距统一 |
| 底部区域 | 连接状态按钮 | 状态 pill（保留“网关已连接”/“Mock 数据”）+ 三态外观切换（跟随系统/浅色/深色）+ 关于入口 |
| 主题 | 深浅切换 | 保留并扩展为三态外观切换；深色侧栏 `#19191B`，浅色 `#F5F5F4` |
| 自动紧凑 | 无 | `window.innerWidth < 1100` 跨阈值自动收起；手动按钮仍可切换并写入 localStorage |
| 窄屏/竖屏 | 原有基础适配 | <=860px 改为离屏抽屉，展开时完整 232px 布局（修复 `.app-shell--collapsed` 导致移动端宽度仍为 56px 的问题），无横向溢出 |
| 路由兼容 | 支持 about/design-system | 保留 `#/about`、`#/design-system` 兼容，7 个一级菜单 + 关于入口均可达 |

### 3.2 业务完整性

- 未删除任何业务功能：主播管理、录制管理、自动封装、媒体管理、数据统计、运行日志、设置、关于全部保留可达。
- 0.7.1 主播卡片布局完整保留：16:9 直播封面、封面下方左侧头像、右侧主播昵称、直播/录制状态、自适应网格、详情弹窗、更多操作菜单、录制控制入口；`rooms-card-e2e.mjs` 15/15 通过。
- 公开封面、头像、缓存、更新、失败降级沿用 0.7.1 实现，`real-gateway-ui-e2e.mjs` 12/12 通过（含公开 B 站图片缓存与移除清理）。

### 3.3 UI/交互真实运行验收

- 真实运行方式：生产构建 `dist-gateway` 由 Vite preview 托管，Chrome headless CDP 实际渲染、点击、悬停、折叠、切换主题与缩放窗口。**不是真实 WebView2 窗口人工走查**（该限制在已知限制中说明）。
- 侧边栏专项 `tests/sidebar-unified-e2e.mjs`：**9/9 PASS，0 console error**，覆盖：
  1. 展开态 232px、3 组 7 菜单、顶部添加主播、底部状态/三态外观/关于、封面卡片网格正常；
  2. 三态外观切换可直接切换浅色/深色并更新 `aria-pressed`，产出深浅截图；
  3. 鼠标悬停菜单背景色实际变化；
  4. 232px/56px 收起展开，收起保留展开按钮、图标菜单、状态点、主题循环按钮、关于入口；
  5. 主播管理页点击“添加主播”直接打开新增直播间表单；
  6. 设置页点击“添加主播”跨页导航并自动打开表单；
  7. 7 个一级菜单与底部“关于”均可达，`aria-current`/active 同步；
  8. 1000px 自动收起为 56px 图标栏，主内容无横向溢出；
  9. 390×844 竖屏默认离屏、打开为 232px 完整抽屉，文字/主操作/主题/关闭按钮可见且无横向溢出。
- 截图（已按 0.8.0 构建重跑刷新）：
  - `artifacts/ui-sidebar-lite-0.8.0/screenshots/08-sidebar-dark-expanded-1440x1000.png`
  - `artifacts/ui-sidebar-lite-0.8.0/screenshots/09-sidebar-light-expanded-1440x1000.png`
  - `artifacts/ui-sidebar-lite-0.8.0/screenshots/10-sidebar-dark-collapsed-1440x1000.png`
  - `artifacts/ui-sidebar-lite-0.8.0/screenshots/11-sidebar-narrow-1000x800.png`
  - `artifacts/ui-sidebar-lite-0.8.0/screenshots/12-sidebar-portrait-390x844-drawer.png`
- 改造前参考截图：`artifacts/ui-rooms-card-0.7.1/screenshots/01-rooms-cards-dark-1440x1120.png`、`09-rooms-cards-light-1440x1120.png`。
- DouyinLiveRecorder 参考截图：`C:\Users\kglpl\Desktop\DouyinLiveRecorder\01-Project\DouyinLiveRecorder-Desktop\docs\screenshots\release-1.2.1\01-overview-light.png`、`02-overview-dark.png`（只读引用，未修改）。

---

## 4. 底层架构轻量化（Phase 2/3）

### 4.1 进程结构与生命周期

- 保留真实分层：C# Shell（WinForms/WebView2）→ 启动 Node Gateway → Gateway 启动/监督 BackendHost → BackendHost 拉起官方 Core CLI；FFmpeg 由媒体管线按需使用。
- **未强行合并独立生命周期组件**：Shell、Gateway、BackendHost、Core CLI 各自保持独立进程与退出/重启边界，避免破坏录制隔离与崩溃恢复。
- Shell 单实例、托盘、关闭隐藏等生命周期能力由 0.8.0 Shell 自检 36/36 PASS 验证。
- Gateway 优雅关闭、BackendHost 重启、会话/ACL/凭据隔离等由 Gateway selftest 37/37 PASS 验证。
- 未发现 0.8.0 新增常驻进程或额外渲染进程；未引入 Electron 运行时。

### 4.2 Gateway 与 Core 优化记录

| 文件 | 优化内容 | 验证 |
| --- | --- | --- |
| `project/birecorder-gateway/src/product-service.js` | `upsertRoomFromCore` 先比较 `display_name/title/auto_record/default_quality/core_sync_state`，无变化跳过 UPDATE，消除每 4 秒轮询写库放大 | Gateway 单元测试 65/65、selftest 37/37 |
| `project/birecorder-gateway/src/product-service.js` | `getSettings()` 增加内存缓存并返回浅拷贝；`seedDefaultSettings`、`updateSettings`、`migrateLegacyJson` 失效缓存；修正 `updateSettings` 先清空缓存再读顺序 | 单元测试/selftest/真实 Gateway E2E 设置往返 PASS |
| `project/birecorder-gateway/src/ui-adapter.js` | `fileScanIntervalMs` 默认 10,000ms；`syncCoreWithPipeline` 仅首次、活跃录制房间集合变化或到间隔才全目录 `fileIndex.scan + reconcileArtifacts`，否则复用上次结果；活跃状态切换立即强制扫描 | Gateway 单元测试 65/65、selftest 37/37 |
| `project/birecorder-gateway/src/remux-queue.js` | 空闲自适应退避 800ms→最大 5s；`schedule` 支持按 `dueAt` 抢占更早定时器；`lastTickWorked` 识别本轮无任务减少 SQLite 查询 | Gateway 单元测试 65/65、selftest 37/37 |
| `project/birecorder-gateway/src/gateway.js` | 版本号更新为 0.8.0 | health/selftest 通过 |
| `project/birecorder-ui/src/composables/useAppState.ts` | 页面隐藏（`document.visibilityState !== 'visible'`）时跳过 15s 兜底快照轮询与 SSE 防抖刷新；重新可见立即刷新一次；清理 visibilitychange 监听 | UI 构建/typecheck/lint/E2E 通过 |

### 4.3 网络、磁盘、缓存与 CPU 说明

- **磁盘**：写库放大与全目录递归扫描已按上述逻辑降低；soak 中空闲 SQLite WAL 增量 0（20 秒基准）；未触碰用户录制文件、数据库、配置或历史。
- **网络**：未新增 B 站接口调用；公开封面/头像缓存与失败降级保持 0.7.1 行为（真实 Gateway E2E 通过）；页面隐藏时不再触发兜底刷新。真实 B 站直播状态请求数量未单独埋点计数，见限制。
- **缓存**：设置读取内存缓存带显式失效；未简单删除封面/头像缓存；图片缓存容量/淘汰策略沿用 0.7.1，无新增无界集合。
- **CPU**：Gateway 空闲抽样 CPU 下降；UI 后台隐藏暂停轮询；未降低直播检测/录制 watchdog 的必要频率。Chrome headless 软件渲染 CPU 不代表真实 WebView2 CPU，未作为优化结论。
- **渲染/组件**：未重写现有业务组件，仅侧边栏与 visibility 逻辑调整；未做 React 重渲染专项分析（本项目为 Vue，报告如实以 Vue 运行时与实测为准）。

---

## 5. 性能基线与优化对比（Phase 5）

测试环境：同一 Windows 主机、同一日期、隔离安装/暂存副本、无真实 B 站账号/Cookie。Gateway 数据由 `perf-benchmark.mjs` 采样 20 秒；UI 数据由 `perf-ui-benchmark.mjs` 在 headless Chrome 1440×1000 对生产 mock 8 房间采样。原始 JSON：`perf-0.7.1.json` / `perf-0.8.0.json` / `perf-ui-0.7.1.json` / `perf-ui-0.8.0.json`。

| 性能指标 | 0.7.1 实测 | 0.8.0 实测 | 说明 |
| --- | --- | --- | --- |
| 冷启动耗时 | Gateway ready 16,291 ms | Gateway ready 12,533 ms（-23.1%） | 指 Gateway 就绪并通过 IPC 通知耗时；Shell/WebView2 完整冷启动未单独计时 |
| 空闲 CPU | 0.441%（Gateway+Backend 树，20s） | 0.369%（-16.3%） | 不含 Shell/WebView2；单次采样，存在环境波动 |
| 空闲内存 | 207.41 MB Working Set / 106.99 MB Private | 203.77 MB Working Set / 102.85 MB Private | Gateway+BackendHost+Core+conhost 进程树；不含 Shell/WebView2 |
| 活跃录播 CPU | 未执行 | 未执行 | 受真实 B 站账号/直播间授权约束，未用模拟数据冒充 |
| 活跃录播内存 | 未执行 | 未执行 | 同上 |
| 后台进程数量 | 5（Gateway 树）/ 11（Chrome UI） | 5（Gateway 树）/ 11（Chrome UI） | 未新增常驻进程；Chrome 为基准工具树，不是 WebView2 进程数 |
| 安装包体积 | Setup 387,083,877 bytes；ZIP 224,919,703；TAR 553,931,776 | Setup 387,085,977（+2,100）；ZIP 224,921,803（+2,100）；TAR 553,945,088（+13,312） | 体积基本持平（+0.0005% Setup/ZIP），未以缩小包体冒充优化 |
| 页面切换耗时 | avg 35.36 ms / p50 31.9 / p95 68.3 / max 72.4 | avg 34.73 ms / p50 32.5 / p95 57.8 / max 60.5 | 28 采样，headless Chrome mock，非 WebView2 |
| 主播列表加载耗时 | avg 45.36 ms / p50 47.6 / max 49.5 | avg 43.12 ms / p50 42.5 / max 48.2 | 5 采样，mock 8 房间 |
| 长时间运行内存变化 | 基线未做长时 soak | Gateway 5.5 分钟：WS 207.88→209.02 MB（+1.14，峰值 210.23），Node +2.14，Backend -1.23，健康检查 0 失败；UI 3.7 分钟路由切换：JSHeap 2.58→3.84 MB（峰值 6.99 后回落），节点 537→249，0 console error | 见第 7 节；非 24 小时 soak |
| 图片缓存命中情况 | 0.7.1 真实 Gateway E2E：缓存复用 0 重复二进制下载、移除后清理 | 0.8.0 真实 Gateway E2E 12/12 PASS，含缓存复用、SHA 区分、移除清理 | 沿用既有缓存实现，无新增重复下载 |
| 网络请求数量 | UI churn 521 次；空闲 15s 0 次 | UI churn 524 次；空闲 16s 0 次 | mock 路由切换期累计请求，基本持平；真实 B 站直播状态请求未单独计数 |
| 附加：UI 首屏 8 卡可见 | 外部耗时 1,067 ms；DCL 687.6 ms；load 738.2 ms | 外部耗时 964 ms；DCL 609.8 ms；load 649.2 ms | 约 -9.7% 首屏可见耗时；headless Chrome |
| 附加：JS 堆/节点 | 3.03 MB / 935 节点；churn 后 3.17 MB / 506 | 3.06 MB / 966；churn 后 3.20 MB / 535 | 小幅上升，处于同量级，未据此宣称内存大幅下降 |

---

## 6. 完整测试报告

| 测试项 | 结果 | 证据 |
| --- | --- | --- |
| UI `npm run typecheck` | PASS | `artifacts/ui-sidebar-lite-0.8.0/ui-typecheck.log` |
| UI `npm run build` / `npm run build:gateway` | PASS | `ui-build.log` / `ui-build-gateway.log` |
| UI `npm run lint` | PASS（修复 2 个未使用 import 后） | `ui-lint.log` |
| Gateway 单元测试 `node --test test/*.test.mjs` | 65 passed / 0 failed | `gateway-unit-tests.log` |
| Gateway selftest `node test/selftest.js` | 37/37 PASS | `gateway-selftest.log`、`research/stage-2/logs/gateway-selftest.json` |
| Shell 0.8.0 自检（发布版 EXE `--selftest`，隔离 mock gateway） | 36/36 PASS，`status=PASS` | `shell-selftest-080.json` |
| 原 mock E2E | 26/26 PASS | `e2e-unified/result.json` |
| 0.7.1 卡片回归 `rooms-card-e2e.mjs` | 15/15 PASS | `rooms-card-e2e/rooms-card-e2e-result.json` |
| Gateway UI E2E | 7/7 PASS | `gateway-ui-e2e/result.json` |
| 真实 Gateway UI E2E `real-gateway-ui-e2e.mjs` | 12/12 PASS（真实 SQLite、公开 B 站封面/头像、记录/停止、设置往返、移除清理） | `real-gateway-ui/result.json` |
| 0.8.0 侧边栏专项 `sidebar-unified-e2e.mjs` | 9/9 PASS，0 console error | `sidebar-unified-e2e.json` |
| 真实 B 站账号登录 / Cookie / 真实直播间录制 | 未执行（WAITING_FOR_USER_AUTHORIZATION） | 按约束未登录、未扫码、未使用真实账号或直播间 |

UI 测试覆盖：侧边栏菜单、7 页导航+关于、菜单收缩/展开、三态外观、悬停、深浅主题、卡片网格、1000px 窄屏、390×844 竖屏抽屉、弹窗（新增主播表单）、下拉/更多操作、滚动、键盘快捷键（既有 E2E）、DPI 说明（浏览器模拟缩放，未见真实 Windows DPI 人工走查）。Gateway/Shell 测试覆盖：进程生命周期、Core CLI 启动退出、BackendHost 重启、Gateway 通信、IPC/快照、资源释放、SQLite、异常恢复、文件读写、长时间 soak。未执行：真实 B 站活跃录制链路、真实 WebView2 安装版窗口人工截图、真实多 DPI 人工走查。

---

## 7. 长时间运行测试（Soak）

| 测试 | 条件 | 结果 | 证据 |
| --- | --- | --- | --- |
| Gateway/Backend 短时 soak | 隔离安装 0.8.0 组件，空闲 + 每 30s `/health` 探测，持续 330.1 秒（5.5 分钟，12 采样） | PASS，健康检查 0 失败；总 WS 207.88→209.02 MB（+1.14 MB，峰值 210.23，谷值 203.71）；Node 71.13→73.27 MB（+2.14），Backend（dotnet 合计）120.37→119.14 MB（-1.23）；Private 103.61 MB，进程数 5 | `artifacts/ui-sidebar-lite-0.8.0/soak-gateway-080.json` |
| UI 路由切换短时 soak | 生产 mock 8 房间，headless Chrome 1440×1000，每 2 秒切换 7 个一级路由，持续 221.4 秒（3.7 分钟，12 采样） | PASS，0 console error；JSHeap 2.58→3.84 MB（+1.26，峰值 6.99 后回落，呈 GC 锯齿）；节点 237–550 区间波动（起 537、末 249）；累计请求 987 | `artifacts/ui-sidebar-lite-0.8.0/soak-ui-080.json` |

说明：以上为分钟级短时稳定性观测，不能替代数小时/24 小时长期 soak，也不能证明无长期内存泄漏；最终结论按 `CONDITIONAL_PASS` 保留。

---

## 8. 安装、升级、卸载与恢复验证（Phase 6）

全部在 `artifacts/ui-sidebar-lite-0.8.0/` 下隔离目录执行，未注册系统、未写入真实桌面快捷方式、未替换生产版本、未触碰用户真实数据。

| 测试 | 结果 | 证据/说明 |
| --- | --- | --- |
| 0.8.0 Setup 静默安装到隔离目录 | PASS | `install-080.log`：安装目录 `install-080/Install`，数据目录 `install-080/Data`，WebView2 只读检测 PRESENT，`version=0.8.0`，未注册系统、未启动程序 |
| 安装产物独立启动 | PASS | `standalone-verify-080.json`：使用安装目录内 `node.exe`/`dotnet.exe`/真实 Core CLI/Gateway 启动；`/health` 200、`/ui/` 200（2,282 bytes）；安装 manifest 与 `install-manifest.json` 均为 0.8.0；`AboutPage` 构建文案含“品牌统一版 0.8.0”；数据库与迁移报告生成，长路径守卫存在；未带会话令牌的 `/api/v1/status`、`/api/snapshot` 返回 401（与 0.7.1 一致，证明未授权拒绝） |
| 0.7.1 → 0.8.0 覆盖升级 | PASS | `upgrade-080-step1-install-071.log`、`upgrade-080-step2-install-080.log`：隔离目录先装 0.7.1 并写入哨兵文件，再装 0.8.0；`current.json version=0.8.0`，旧版 0.7.1 应用备份保留在 `Install/backups/app/...`，0.7.1/0.8.0 应用目录共存，`Data/recordings/upgrade-sentinel.txt` 与 `Data/user-config-sentinel.json` 均保留 |
| 卸载并保留数据 | PASS | `uninstall-080.log`：`uninstall.ps1` 返回 `status=PASS, dataPreserved=true, dataRemoved=false, backupsPreserved=true`；`Install/app` 与 `current.json` 移除，两个用户哨兵文件仍存在 |
| 升级失败/回滚恢复 | PASS | `rollback-080.log`：0.7.1→0.8.0 后执行安装目录内 `rollback.ps1`，返回 `status=PASS, version=0.7.1, rolledBackFrom=0.8.0`；生成 0.8.0 安全备份；数据哨兵保留，当前版本恢复为 0.7.1 |
| 全新安装/隔离安装/独立启动/覆盖升级/卸载/数据保留/回滚 | 全部 PASS | 均为隔离安装验证；安装失败恢复以回滚脚本真实执行验证，未测试损坏包/磁盘满场景 |

---

## 9. 依赖与构建体积审计（Phase 4）

- UI `package.json`/`package-lock.json`：本次仅版本号 `0.7.1 → 0.8.0`，生产依赖仍为单一 `vue 3.5.46`，开发依赖未增删；未发现重复运行时依赖或可安全移除的未使用依赖。**未删除任何依赖**，避免破坏动态加载/插件调用。
- Gateway：`project/birecorder-gateway/package.json` 无第三方运行时依赖，`node_modules` 目录数量 0（使用 Node 内置模块/SQLite）；未新增依赖。
- Shell/Setup：.NET 目标/发布参数未变；Shell 0.8.0 自包含发布 254 个文件，使用项目内隔离 .NET SDK 8.0.100 与本地 NuGet 缓存发布成功。
- 构建体积：Setup +2,100 bytes，ZIP +2,100 bytes，TAR +13,312 bytes；安装包解压前后约 1,510 个文件、552,691,823 bytes，与 0.7.1（552,678,526 bytes）基本持平。**本次未取得包体下降**，体积主要来自既有自包含 .NET/Node/FFmpeg 运行时；如实记录为“未明显优化”。
- 未移除任何静态资源或运行时组件；未改变许可证材料与 03-A 品牌资源。

---

## 10. 构建产物及 SHA-256

目录：`C:\Users\kglpl\Desktop\BiliRecorder\final-delivery-v0.8.0\`

| 文件 | 大小（bytes） | SHA-256 |
| --- | ---: | --- |
| `BiliRecorder-Setup-0.8.0.exe` | 387,085,977 | `8031c5da1b0de64480c41e84848dff4abb91c28b53ef1e36926e8c613ea030c2` |
| `BiliRecorder-0.8.0-win-x64.zip` | 224,921,803 | `fe04326c9083e3eeb183212a9c7083d599a3039e6d7970a6a2d955b9c1c2e35d` |
| `BiliRecorder-0.8.0-win-x64.tar` | 553,945,088 | `734b2ce941c224f20e82ce111dfcfb1a0bd44f33c2e0a21c084455c86b9b5031` |

- 0.8.0 ZIP 打包记录：1,510 文件，`uncompressedBytes=552,691,823`，`package-080-build.log`；Setup 内嵌 ZIP 与独立 ZIP 的 SHA-256 一致（`fe04326c...`）。
- 0.8.0 staging：`project/birecorder-installer/.staging/BiliRecorder-0.8.0-final/`。
- 0.7.1 交付物 `final-delivery-v0.7.1/` 保持原样，未覆盖或重建。
- 打包清单 `manifest.json` 的 `sourceCommits.root` 记录为打包时 HEAD `0edd266...`（基线）；候选实际源码提交为之后的 `375010c...`，与 0.7.1 报告同样如实披露。

---

## 11. Git 分支及提交记录

- 分支：`feat/ui-sidebar-lite-0.8.0`
- 源码/测试/构建提交：`375010cd73fce2ff8fd11727f477c18bd18017c5`
  - 提交信息：`feat(ui,gateway): unify sidebar with DouyinLiveRecorder and lightweight 0.8.0 runtime`
  - 变更统计：25 files changed, 581 insertions(+), 63 deletions(-)
- 文档提交：本报告所在提交（见 `git log -1 -- docs/ui-sidebar-lite-0.8.0/DELIVERY_REPORT.md`）
- 未提交/未纳入：`design/brand-logo/` 既有删除状态、`research/stage-2/logs/` 测试日志、`final-delivery-v0.6.x/0.7.0/0.7.1/0.8.0/`、`artifacts/`、`project/birecorder-installer/.staging/`、构建缓存。
- 未执行 Git Push、GitHub Release、公开分发、正式生产版本替换。

---

## 12. 22 项交付内容对照

| # | 交付要求 | 本报告/证据位置 | 状态 |
| ---: | --- | --- | --- |
| 1 | 完整项目审计报告 | 第 1 节 | PASS |
| 2 | DouyinLiveRecorder 侧边栏参考分析 | 第 2 节（1.2.2 源码 + 1.2.1 实际截图，只读） | PASS（未重启 1.2.2 GUI） |
| 3 | 侧边栏改造前后对比 | 第 3.1 节表格 + 0.7.1/0.8.0 截图 | PASS |
| 4 | 新版深色主题截图 | `screenshots/08-...png`、`10-...png` | PASS（Chrome 实渲染，非 WebView2） |
| 5 | 新版浅色主题截图 | `screenshots/09-...png` | PASS（Chrome 实渲染，非 WebView2） |
| 6 | 窄屏和竖屏截图 | `screenshots/11-...png`、`12-...png` | PASS（Chrome 实渲染，非 WebView2） |
| 7 | 菜单实际交互测试报告 | 第 3.3 节、`sidebar-unified-e2e.json` 9/9 | PASS |
| 8 | 底层架构优化报告 | 第 4 节 | PASS |
| 9 | Electron 进程结构说明 | 第 4.1 节（实际无 Electron，按 C# Shell/WebView2+Node Gateway+BackendHost+Core CLI 说明） | PASS |
| 10 | Core CLI 和 Gateway 优化记录 | 第 4.2 节 | PASS |
| 11 | 内存优化前后数据 | 第 5 节 + 第 7 节 soak | PASS（有限范围；活跃录播未测） |
| 12 | CPU 优化前后数据 | 第 5 节 | PASS（仅空闲 Gateway 树；活跃录播未测） |
| 13 | 网络优化记录 | 第 4.3 节 + 第 5 节 | PASS（真实 B 站请求未单独计数） |
| 14 | 依赖清理清单 | 第 9 节 | PASS（无依赖增删；包体未下降） |
| 15 | 构建体积对比 | 第 5/9/10 节 | PASS（实测基本持平） |
| 16 | 全量测试报告 | 第 6 节 | PASS（真实 B 站录制未执行） |
| 17 | 长时间运行测试报告 | 第 7 节 | CONDITIONAL_PASS（分钟级短时 soak，非 24h） |
| 18 | 安装与升级验证 | 第 8 节 | PASS（隔离目录） |
| 19 | Git 分支及提交记录 | 第 11 节 | PASS |
| 20 | 所有交付文件 SHA-256 | 第 10 节 + `docs/ui-sidebar-lite-0.8.0/SHA256SUMS.txt` | PASS |
| 21 | 已知问题和限制 | 第 13 节 | 已披露 |
| 22 | 最终验收结论 | 第 14 节 | **CONDITIONAL_PASS** |

---

## 13. 已知问题与限制

1. 未执行真实 B 站账号登录、Cookie 使用与真实直播间录制；真实推流录制、活跃录播 CPU/内存、直播状态变化/自动开录真实链路均未验证，统一为 `WAITING_FOR_USER_AUTHORIZATION` / 未执行。Mock、合成与源码分析不代表真实服务验证。
2. UI 截图与性能/e2e 使用生产构建在 headless Chrome 中真实渲染，非安装版 WebView2 窗口；Shell 0.8.0 自检在真实 Windows Shell 中用隔离 mock gateway 验证 36/36，但未对安装版真实窗口做人工截图走查。
3. 性能样本量有限：Gateway ready/空闲 CPU 为单次 20 秒采样，UI 页切换 28 采样、列表加载 5 采样；CPU/内存受本机负载波动影响，未做统计显著性检验。Chrome headless 空闲 CPU（约 53%）为软件渲染值，不代表真实 WebView2，未用作优化结论。
4. 长时 soak 仅 5.5 分钟 Gateway + 3.7 分钟 UI 路由切换；不能替代数小时/24 小时长期内存泄漏与稳定性验收，UI JSHeap 末值较初值高 1.26 MB 但峰值后回落，不足以判定泄漏或无泄漏。
5. 安装包体积未下降（Setup/ZIP +2,100 bytes，TAR +13,312 bytes）；依赖审计未发现可安全移除项，未删除依赖或静态资源。
6. DouyinLiveRecorder 参考基于其 1.2.2 源码与 1.2.1 实际发布截图，未在本次重启 1.2.2 桌面程序重新逐项点击；其源码 5 个一级栏目与 1.2.1 截图多分组存在版本差异，已如实说明。
7. 升级安装后 `Install/app` 同时保留 0.7.1 与 0.8.0 目录并备份旧版，属现有安装器策略；占用一定磁盘，未在本次修改安装器保留策略。
8. 打包清单 `sourceCommits.root` 记录的是打包前 HEAD `0edd266`，候选实际源码提交为之后的 `375010c`。
9. 未执行 Git Push、GitHub Release、公开分发、正式生产版本替换；未修改 DouyinLiveRecorder 生产文件与 Live Sentinel。
10. 真实 Windows 多 DPI 人工走查、损坏安装包/磁盘满等安装失败场景未单独执行；回滚恢复以真实升级后回滚成功验证。

---

## 14. 回滚方案

1. 源码回滚：执行 `git checkout feat/ui-rooms-card-0.7.1` 可回到 0.7.1 基线；如需撤销 0.8.0 提交，执行 `git revert 375010cd73fce2ff8fd11727f477c18bd18017c5`（及文档提交），不强制重置，不触碰既有 `design/brand-logo/` 删除状态。
2. 0.7.1 交付物：`final-delivery-v0.7.1/` 完整保留，可作为回退安装包；0.8.0 产物位于独立 `final-delivery-v0.8.0/`，移走即可恢复旧交付状态。
3. 安装回滚：隔离验证目录位于 `artifacts/ui-sidebar-lite-0.8.0/install-080/`、`upgrade-080/`、`rollback-080/`，均未注册系统/未改生产数据；删除对应隔离目录即可清理。已实测升级后 `rollback.ps1` 恢复 0.7.1 且数据保留。
4. 用户数据：本次未迁移、覆盖或删除任何真实用户录制文件、数据库、配置与历史记录；所有安装测试均为隔离目录和哨兵文件。

---

**最终验收结论：CONDITIONAL_PASS**