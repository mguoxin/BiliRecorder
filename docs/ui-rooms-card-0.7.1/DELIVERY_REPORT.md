# BiliRecorder 0.7.1 候选版 UI 精简与主播管理卡片改版交付报告

- 日期：2026-12-29
- 基线版本：0.7.0（源码 `01e1a6a`，文档 `f7528fe`、`4643c43`）
- 开发分支：`feat/ui-rooms-card-0.7.1`
- 候选版本：`0.7.1`
- 源码提交：`fad6a76131e68a7d33c5f24bf6347ca466f82675`
- 文档提交：见本文档所在提交
- 状态：候选版构建、隔离安装与自动化验证通过；等待国玺最终验收
- 未执行：Push、GitHub Release、公开分发、真实 B 站账号/Cookie 登录、真实直播间录制

---

## 1. 本次实际修改内容

### 1.1 顶部任务栏精简

- 移除顶部栏中重复的连接状态、录制数量、磁盘状态胶囊，降低视觉噪声。
- 保留刷新、主题切换、通知入口以及最小化、最大化/还原、关闭等窗口控制。
- 连接状态迁移到侧栏底部，仍可点击查看，不丢失功能入口。
- 统一顶栏图标、按钮尺寸、间距与悬停/禁用状态，保留窗口拖动、最小化、最大化、关闭和托盘驻留行为。

### 1.2 主播管理改为封面优先方块卡片网格

- 每个主播独立卡片，网格按窗口宽度自适应列数，支持大量主播滚动，不重叠、不溢出。
- 卡片结构严格为：
  1. 顶部 16:9 直播封面，统一 `object-fit: cover` 裁切与圆角，优先展示真实直播间封面，未开播使用明确默认占位；
  2. 封面下方左侧主播头像、右侧昵称，昵称下方显示直播状态与录制状态，头像不覆盖封面；
  3. 卡片操作入口：开始/停止录制、编辑、查看详情、更多操作菜单与移除。
- 覆盖状态：直播中未录制、直播中录制中、未开播、直播状态获取失败、封面加载失败、头像加载失败、网络暂时中断、主播已移除。
- 状态除颜色外同时使用文字、图标、线型（如禁用录制按钮虚线边框）区分，避免仅依赖颜色表达。
- 新增详情弹窗、更多操作菜单、模拟开播/下播、断网保留缓存和移除提示。

### 1.3 B 站直播封面自动读取与缓存

- 新增 Gateway `room-images.js` 图片服务：分别读取直播间封面与主播头像，不把头像当封面，不使用随机图。
- 使用公开 B 站接口（无登录、无 Cookie），遵守请求频率限制；封面/头像独立缓存到本地 `image-cache`，以内容哈希命名。
- 开播或封面变化时更新；未开播采用默认占位策略；失败保留旧缓存并在界面降级显示占位，不阻断监控或录播。
- 刷新任务可取消、可等待收尾；关闭服务时等待在途刷新结束再写索引，避免缓存目录清理竞态。
- 首次刷新进行中状态返回 `loading`，不再误报“封面加载失败”。
- 图片刷新完成且指纹变化时通知 UI 刷新，无需等待 15 秒兜底轮询。
- 移除主播时清理该主播封面/头像缓存并删除数据库房间记录；DELETE 路由兼容 Core objectId 与平台房间号。

### 1.4 版本与构建

- 版本号由 `0.7.0` 提升至 `0.7.1`，同步 UI、Gateway、Shell、Setup、安装清单与静默安装器内嵌包校验。
- 打包输入修正为真实官方 CLI 发布目录 `project/BililiveRecorder/.artifacts/backend-0.7.0`。
- Setup 构建日志改为 `artifacts/setup-071-build.json`，保留原 `artifacts/setup-070-build.json`。
- 未修改 0.7.0 交付目录、现有用户录播数据、数据库、配置与历史记录；未处理 `design/brand-logo/` 的既有删除状态。

## 2. 修改文件清单

### 2.1 源码与测试（提交 `fad6a76`）

- Gateway：`project/birecorder-gateway/src/gateway.js`、`src/product-service.js`、`src/ui-adapter.js`、`src/room-images.js`（新）、`test/selftest.js`、`test/room-images.test.mjs`（新）、`test/room-images-live.mjs`（新）
- Shell：`project/birecorder-shell/BiliRecorder.Shell.csproj`、`MainForm.cs`、`SelfTestRunner.cs`、`ShellBridgeProtocol.cs`、`ShellOptions.cs`
- Setup：`project/birecorder-setup/BiliRecorder.Setup.csproj`、`InstallerService.cs`、`SetupForm.cs`、`SilentInstaller.cs`、`build.mjs`
- UI：`project/birecorder-ui/package.json`、`package-lock.json`、`src/App.vue`、`src/main.ts`、`src/types.ts`、`src/api/mock.ts`、`src/components/AppIcon.vue`、`src/components/RoomImage.vue`（新）、`src/components/RoomDetailDialog.vue`（新）、`src/composables/useAppState.ts`、`src/pages/RoomsPage.vue`、`src/pages/AboutPage.vue`、`src/styles/rooms-cards.css`（新）、`public/mock-assets/*.svg`（14 个新素材）、`tests/e2e.mjs`、`tests/gateway-ui-e2e.mjs`、`tests/real-gateway-ui-e2e.mjs`、`tests/rooms-card-e2e.mjs`（新）
- 本报告：`docs/ui-rooms-card-0.7.1/DELIVERY_REPORT.md`

### 2.2 本地产物与证据（未提交，位于 `artifacts/` 或 `final-delivery-v0.7.1/`）

- `final-delivery-v0.7.1/`：ZIP、TAR、Setup EXE
- `artifacts/ui-rooms-card-0.7.1/`：测试日志、结果 JSON、19 张截图、安装与独立启动验证、备份
- `artifacts/shell-0.7.1/publish/`：Shell 0.7.1 自包含发布目录
- `artifacts/package-071-build.json`、`artifacts/setup-071-build.json`
- `project/birecorder-installer/.staging/BiliRecorder-0.7.1-final/`

## 3. 顶部任务栏优化前后对比

| 项目 | 优化前（0.7.0） | 优化后（0.7.1） |
| --- | --- | --- |
| 顶部信息密度 | 含连接、录制数量、磁盘状态等胶囊，重复且占用横向空间 | 移除重复胶囊，只保留常用操作与窗口控制 |
| 连接状态入口 | 顶部胶囊 | 侧栏底部可点击状态区，功能仍可访问 |
| 常用操作 | 刷新、主题、通知、窗口控制混排 | 统一尺寸、间距、图标与交互状态 |
| 视觉风格 | 信息偏多，层级分散 | 科技简约、现代专业，留白更充分 |
| 窗口行为 | 拖动/最小化/最大化/关闭/托盘驻留 | 保持不变，Shell 自检 36/36 通过 |

说明：本报告未生成 0.7.0 顶栏专门截图，前后对比以已提交 0.7.0 源码/交付文档与 0.7.1 实际界面截图为准。

## 4. 主播管理卡片布局截图

### 4.1 深色主题桌面（1440×1120）

![0.7.1 深色主题卡片网格](../../artifacts/ui-rooms-card-0.7.1/screenshots/01-rooms-cards-dark-1440x1120.png)

### 4.2 浅色主题桌面（1440×1120）

![0.7.1 浅色主题卡片网格](../../artifacts/ui-rooms-card-0.7.1/screenshots/09-rooms-cards-light-1440x1120.png)

### 4.3 中等窗口（1024×768）与窄屏（390×844）

![1024 宽度自适应](../../artifacts/ui-rooms-card-0.7.1/screenshots/10-rooms-cards-1024x768.png)

![390 窄屏自适应](../../artifacts/ui-rooms-card-0.7.1/screenshots/11-rooms-cards-390x844.png)

### 4.4 14 个主播滚动与详情/更多菜单

![14 个主播滚动](../../artifacts/ui-rooms-card-0.7.1/screenshots/12-rooms-scrolled-14-cards.png)

![主播详情弹窗](../../artifacts/ui-rooms-card-0.7.1/screenshots/13-room-detail-dialog-dark.png)

![更多操作菜单](../../artifacts/ui-rooms-card-0.7.1/screenshots/14-card-more-menu-dark.png)

## 5. 不同主播状态截图

- 直播中录制中：`02-state-live-recording.png`
- 直播中未录制：`03-state-live-idle.png`
- 未开播：`04-state-offline.png`
- 直播状态获取失败：`05-state-live-status-failed.png`
- 直播封面加载失败：`06-state-cover-failed.png`
- 主播头像加载失败：`07-state-avatar-failed.png`
- 网络暂时中断：`08-state-network-interrupted.png`
- 移除主播提示：`19-removed-state-notice-dark.png`
- 模拟开播封面更新：`15-recording-started-dark.png`、`16-mock-live-cover-updated.png`
- 模拟下播保留封面：`17-mock-offline-cover-retained.png`
- 断网保留缓存：`18-network-interrupted-cache-kept.png`

![直播中录制中](../../artifacts/ui-rooms-card-0.7.1/screenshots/02-state-live-recording.png)

![直播中未录制](../../artifacts/ui-rooms-card-0.7.1/screenshots/03-state-live-idle.png)

![未开播](../../artifacts/ui-rooms-card-0.7.1/screenshots/04-state-offline.png)

![直播状态获取失败](../../artifacts/ui-rooms-card-0.7.1/screenshots/05-state-live-status-failed.png)

![直播封面加载失败](../../artifacts/ui-rooms-card-0.7.1/screenshots/06-state-cover-failed.png)

![主播头像加载失败](../../artifacts/ui-rooms-card-0.7.1/screenshots/07-state-avatar-failed.png)

![网络暂时中断](../../artifacts/ui-rooms-card-0.7.1/screenshots/08-state-network-interrupted.png)

![移除主播提示](../../artifacts/ui-rooms-card-0.7.1/screenshots/19-removed-state-notice-dark.png)

## 6. 深色、浅色与跟随系统主题

- 深色主题：截图 `01-rooms-cards-dark-1440x1120.png`
- 浅色主题：截图 `09-rooms-cards-light-1440x1120.png`
- 跟随系统：`rooms-card-e2e.mjs` 覆盖 `dark → light → system` 主题切换断言，状态 PASS。
- 主题入口保留在顶栏，未改变既有点击切换顺序与外观设置。

## 7. 直播封面读取与缓存验证结果

证据：`artifacts/ui-rooms-card-0.7.1/real-public-cover-fetch.json`、`real-gateway-ui/result.json`、`gateway-unit-tests.log`。

| 项目 | 结果 |
| --- | --- |
| 真实公开 B 站房间 `room_id=1` 封面读取 | PASS，146,224 bytes，真实 `/bfs/live/...jpg` |
| 真实公开主播头像读取 | PASS，423,599 bytes，真实 `/bfs/face/...jpg` |
| 封面与头像区分 | PASS，SHA-256 不同，接口与缓存文件名独立 |
| 重复刷新缓存复用 | PASS，0 次二进制重复下载 |
| 本地缓存文件 | `cover-1-7465906e4cf48601.jpg`、`avatar-1-fbfd928decd28500.jpg` |
| 浏览器经真实 Gateway 获取封面/头像 | PASS，HTTP 200、`image/jpeg`、>10KB、`X-Content-Type-Options: nosniff`、`Cache-Control: private...`、ETag |
| 未认证 Node 请求 | 401/403 拒绝 |
| 移除主播后缓存清理 | PASS，`cache: no-store` 请求封面返回 404，`image-cache` 中 `cover-1-*`、`avatar-1-*` 删除 |
| 单元测试 | `room-images.test.mjs` 7/7 PASS，含关闭等待在途刷新与 `loading` 状态断言 |
| 无账号/无 Cookie | 全程未使用账号、Cookie 或登录操作 |

## 8. 自动化测试结果

| 测试 | 结果 | 证据 |
| --- | --- | --- |
| Gateway 单元测试 `node --test test/*.test.mjs` | 65 passed / 0 failed | `artifacts/ui-rooms-card-0.7.1/gateway-unit-tests.log` |
| Gateway 自检 `node test/selftest.js` | 37/37 PASS | `gateway-selftest.json` / `.log` |
| Shell 0.7.1 自检（`run-selftest.ps1`） | 36/36 PASS，含窗口最大化、托盘、关闭隐藏、单实例恢复 | `shell-selftest-071.json` / `.log` |
| 原 mock E2E | 26/26 PASS | `mock-e2e-result.json` |
| 卡片专项 E2E `rooms-card-e2e.mjs` | 15/15 PASS，19 张截图，0 console error | `screenshots/rooms-card-e2e-result.json` |
| Gateway UI E2E | 7/7 PASS | `gateway-ui-e2e/result.json` |
| 真实 Gateway UI E2E `real-gateway-ui-e2e.mjs` | 12/12 PASS | `real-gateway-ui/result.json` |
| 真实公开封面/头像抓取 `room-images-live.mjs` | PASS | `real-public-cover-fetch.json` |
| UI 构建 `npm run build` / `npm run build:gateway` | PASS | 产物位于 `project/birecorder-ui/dist-gateway` |
| Shell 0.7.1 Release 发布 | PASS，0 警告 0 错误 | `build-shell-071.log` |
| Setup Release 构建 | PASS | `artifacts/setup-071-build.json` |

覆盖范围：卡片布局、1024/390/1440 窗口适配、14 卡片滚动、真实公开封面读取、头像/封面区分、缓存更新与清理、图片失败、断网、开播/下播、录制/未录制、深/浅/跟随系统主题、移除主播、原有 mock 与 Gateway 功能回归。

## 9. 真实环境测试结果

| 测试 | 结果 | 说明 |
| --- | --- | --- |
| 0.7.1 静默安装到隔离目录 | PASS | 安装目录 `artifacts/ui-rooms-card-0.7.1/install-071/Install`，数据目录隔离；WebView2 只读检测 PRESENT；未注册系统、未启动程序；日志 `install-071.log` |
| 安装产物独立启动 | PASS | `standalone-verify-071.json`：使用安装目录内 Node、dotnet、真实 Core CLI 与 Gateway 启动；`/health` 200、`/ui/` 200、`installedVersion` 0.7.1、数据库与迁移报告生成、长路径守卫存在 |
| 真实 Gateway 进程 + 真实 SQLite + 真实公开 B 站图片 | PASS | `real-gateway-ui-e2e.mjs` 12/12；真实渲染公开房间封面与头像并截图 `real-gateway-ui/real-gateway-real-cover-room1.png` |
| 真实 B 站账号登录 / Cookie / 真实直播间录制 | 未执行 | 按约束未登录、未扫码、未使用真实账号或直播间；无真实录播验证 |
| WebView2 真实桌面窗口人工走查 | 未执行（NOT TESTED） | Shell 自检使用隔离 mock gateway 在真实 Windows Shell 中验证窗口/托盘/单实例；未对安装版窗口做人工截图走查 |

独立启动验证中的 `/api/v1/status` 与 `/api/snapshot` 未附带会话令牌返回 401，证明未授权 API 被拒绝；`/health`、`/ui/`、安装清单、数据库与迁移文件均正常。

## 10. 原有功能回归结果

- Gateway 全量单测 65/65、Gateway 自检 37/37、原 mock E2E 26/26 通过，未发现房间管理、配置、通知、队列等既有能力回归。
- Shell 自检 36/36 通过，窗口最大化/还原、关闭隐藏到托盘、托盘退出、单实例恢复等行为保持。
- 真实 Gateway UI E2E 12/12 通过，包含添加/展示/移除房间与录制入口状态。
- 真实 B 站录制核心未在本次执行真实推流录制（受账号/直播间授权约束），录播核心真实链路仍需后续授权验收；离线安装包内真实 Core CLI 可正常启动并由 Gateway 拉起。

## 11. 构建产物及 SHA-256

目录：`C:\Users\kglpl\Desktop\BiliRecorder\final-delivery-v0.7.1\`

| 文件 | 大小（bytes） | SHA-256 |
| --- | ---: | --- |
| `BiliRecorder-Setup-0.7.1.exe` | 387,083,877 | `3cf1bb503ee74b1c1e0b130f84477a1e269147b4c649b745a17272d6cb4bfe05` |
| `BiliRecorder-0.7.1-win-x64.zip` | 224,919,703 | `33f71f8f0be6e2b09c542181009d8dfb8eeea9385215c0a76f659e6082bf3cb3` |
| `BiliRecorder-0.7.1-win-x64.tar` | 553,931,776 | `54c32190e875f4f785f8f0340032dbbd3cd720159cb7272fc15d761f2f50a32c` |

- ZIP 内容审计：1,510 entries，`manifest.json` 版本 0.7.1，含 `install.ps1`、`manifest.json`、`app\backend\...` 等；`uncompressedBytes=552,678,526`。
- 安装器内嵌 ZIP：224,919,703 bytes，SHA-256 与独立 ZIP 一致。
- 0.7.0 产物完好保留，未覆盖或重建。

## 12. Git 提交记录

- 分支：`feat/ui-rooms-card-0.7.1`
- 源码/测试/构建脚本提交：`fad6a76131e68a7d33c5f24bf6347ca466f82675`
  - 提交信息：`feat(ui): refine top bar and add cover-first room cards for 0.7.1`
  - 变更统计：48 files changed, 2959 insertions(+), 157 deletions(-)
- 文档提交：本报告所在提交（见 `git log -1 -- docs/ui-rooms-card-0.7.1/DELIVERY_REPORT.md`）
- 未暂存/未提交：`design/brand-logo/` 既有删除状态、`research/stage-2/logs/` 测试日志、`final-delivery-v0.6.x/0.7.0/0.7.1`、`artifacts/`、构建缓存。
- 打包时 `manifest.json` 记录的 `sourceCommits.root` 为打包前基线 `4643c434a85d4c3c455c0a5007b3f27c16ae9be2`，对应本地改动即提交 `fad6a76`；`sourceCommits.core` 为 `7b9b359d8bf8f6bc277af1319dc5a92a9b07cfd8`。

## 13. 未解决问题与已知限制

1. 未执行真实 B 站账号登录、Cookie 使用与真实直播间录制，按用户约束留待授权后验收。
2. 未对安装版 WebView2 真实桌面窗口做人工截图走查；已有真实 Shell 自检 36/36、安装产物独立启动验证与真实 Gateway 浏览器端到端证据。
3. 打包清单 `sourceCommits.root` 记录的是打包时 HEAD 基线 `4643c43`，候选代码实际提交为之后的 `fad6a76`。
4. `room-images` 已对公开 B 站房间验证真实抓取与缓存；若 B 站接口、图片域名或访问策略变化，仍可能触发占位降级，需要持续观察。
5. 未执行 Push、Release、公开分发与正式版本替换。
6. 镜像/便携包体积较大（Setup 约 369 MB、ZIP 约 215 MB），属于自包含 .NET/Node/FFmpeg 运行时的既有体积。

## 14. 回滚方案

1. 源码回滚：切换到分支 `feat/ui-rooms-card-0.7.1` 后执行 `git revert fad6a76`（及文档提交）；若需完全回到 0.7.0，可基于 `4643c43` 创建恢复分支，不强制重置或清理未提交的 `design/brand-logo/` 状态。
2. 原始备份：修改前备份位于 `artifacts/ui-rooms-card-0.7.1/backup-src-pre/`。
3. 安装回滚：0.7.1 安装到隔离目录且使用独立 Data 目录，直接保留或删除 `artifacts/ui-rooms-card-0.7.1/install-071/` 即可；0.7.0 安装目录、数据和 `final-delivery-v0.7.0/` 均未被改动。
4. 发布物回滚：删除或移走 `final-delivery-v0.7.1/` 即恢复 0.7.0 交付状态；旧版产物与哈希保持原样。
5. 数据保护：本次未迁移、覆盖或删除任何现有用户录制文件、数据库、配置与历史记录；卸载/清理隔离验证目录前确认仅位于 `artifacts/` 下。