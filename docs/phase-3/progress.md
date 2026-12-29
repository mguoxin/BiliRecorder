# Phase 3：UI 2.0（UI2 v2）迁移记录

- 日期：2026-12-28
- 状态：**Web/桌面前端迁移与自动化验收完成**；Windows WebView2 实机走查与安装器集成在 Phase 5 继续。

## 完成的代码变更

- **设计令牌**：新增 `src/design-system/tokens.css`，实现 UI2 v2 深浅语义色（`#0F1115` / `#F4F5F7`、`#3B7BEF` 等）、间距、圆角、布局（侧栏 212/64、标题栏 44、控件 32、行高 48）、字号与兼容别名。
- **界面重写**：`App.vue` 三组 12 视图导航（直播/媒体/系统）、可折叠侧栏并持久化、44px 融合标题栏（品牌、连接状态、录制计数、磁盘、主题循环、通知铃铛、刷新、窗口控制）、移除旧底栏；`ui2.css` 响应式与 `prefers-reduced-motion`。
- **新增视图**：总览、直播监控、录制任务、自动封装（8 状态筛选/手动封装/重试/取消/脱敏日志）、自动化（自动封装/通知/保留原件强制开关）、统计、关于、设计系统演示。
- **新组件**：`NotificationDrawer.vue`（未读点、单条已读、全部已读、清空、删除、Esc 关闭）。
- **主题**：首次启动默认深色，标题栏循环深/浅/跟随系统，设置页 `.theme-option` 同步；localStorage 在挂载前应用避免首屏闪烁。
- **前后端 API 对齐**：`types.ts`/`api/client.ts`/`api/mock.ts`/`useAppState.ts` 新增 RemuxJob、通知、计数、文件索引状态及 retry/cancel/create/log/read/clear/backup/subscribeEvents（SSE，250ms 去抖 + 15s 兜底轮询）。
- **生产构建默认非 mock**：`api/index.ts` 仅 `VITE_USE_MOCK==='true'` 时启用 mock；`.env`（mock 测试构建）为 true，`.env.gateway` 为 false。
- **设置/录制库**：设置页新增数据库备份按钮；录制库支持 `mkv/m4v` 可回收判定。

## 验证证据

- `npm run typecheck`：通过（0 错误）。
- `npm run build`（`dist/`，mock 测试构建）与 `npm run build:gateway`（`dist-gateway/`，网关模式）：通过。
- `npm run test:e2e`（独立 Chrome + 隔离 mock）：**15/15 通过**，覆盖 12 视图逐页导航与截图、三态主题切换与重载持久化、侧栏 212/64 折叠、通知抽屉全部已读、移动端 390px 无横向溢出、图标按钮可访问名称、无控制台异常。证据：`evidence/e2e-result.json` 与 `evidence/ui2-screenshots/`（12 张真实运行截图）。
- `npm run test:gateway`（隔离网关前端构建）：通过。证据：`evidence/gateway-ui-e2e-result.json`。
- 未使用真实 B 站账号或真实直播；上述为隔离 mock/本机网关自动化证据，不冒充真实服务验收。

## 后续（Phase 4/5）

- 文件管理剩余能力（relink、孤儿文件扫描/回收站、打开目录）、通知与数据管理完整验证、备份恢复演练、Windows WebView2 实机走查、安装/升级/卸载与独立运行验证。