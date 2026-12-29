# 04 设计令牌与组件规范

- 测试版本：0.7.0
- 结论：**PASS**

## 1. 设计令牌（`src/design-system/tokens.css`）

正式品牌基线（不得改动）：

| 令牌 | 值 | 用途 |
| --- | --- | --- |
| 品牌粉 | `#FB7299` | 品牌识别、Logo 强调、活跃态辅助 |
| 玫红辅助色 | `#E84A74` | 渐变/强调、图表与选中辅助 |
| 交互主色 | `#D23A66` | 主要按钮、链接、选中边框、焦点强调 |

语义色保持独立：成功（绿）、警告（琥珀）、错误（红）、信息（中性/蓝灰辅助），不将品牌粉用于成功/警告/错误语义。

令牌覆盖：背景/表面色、文字层级（主/次/弱/反色）、边框与分隔线、圆角（小/中/大/胶囊）、间距（4px 基准梯度）、阴影（深/浅主题分级）、字体（Microsoft YaHei UI + 等宽栈）、字号层级、动效时长/缓动、图表配色。

主题机制：`html[data-theme="dark"]` / `html[data-theme="light"]`；支持 `dark`、`light`、`system` 三态，首次默认深色，跟随系统时响应 `prefers-color-scheme`。

## 2. 可复用组件

| 组件/样式 | 文件 | 规范 |
| --- | --- | --- |
| 全局样式与历史兼容 | `src/styles/main.css` | 清除旧品牌蓝硬编码，统一品牌/中性令牌 |
| 统一页面覆盖层 | `src/styles/ui-unified.css` | shell/侧栏/标题栏、KPI、筛选 chips、房间卡片、表格、自动封装步骤、统计图表、通知抽屉、关于页、设置、日志、响应式与 DPI 适配 |
| KPI 条 | `src/components/KpiStrip.vue` | 紧凑指标条，替代重复 MetricCard；用于主播管理、录制管理、自动封装、媒体管理、数据统计 |
| 通知抽屉 | `src/components/NotificationDrawer.vue` | 严重度统计、全部/重要/未读筛选、未读优先 + 严重度排序、层级标签、空态与脚注 |
| 房间表单/确认框/对话框 | 既有 `RoomFormDialog.vue`、`ConfirmDialog.vue`、`BaseDialog.vue` 等 | 复用统一 `.btn`、`.field`、`.dialog`、`.switch-row`、`.inline-alert` 样式 |
| 状态徽章 | 既有 `StatusBadge.vue` | 统一语义 tone：success/warning/danger/neutral/accent |
| 图表 | 数据统计页 | 使用 chart token 配色；数值列 `min-width: 58px` 且不换行，避免 GB 数值断行 |

## 3. 组件行为规范

- 按钮：主要操作 `btn--primary`（交互主色），次操作 `btn--secondary`，轻操作 `btn--ghost`，危险操作 `btn--danger` 且需二次确认。
- 输入框/下拉：统一 `.input` / `.select` 圆角、边框、焦点环；错误提示与保存 toast 明确。
- 卡片/面板：克制边框与阴影，减少重复标题；页面主标题只出现一次。
- 状态：直播/录制/录制中/已完成/异常/等待使用语义色与中文标签；录制中显示 REC 条。
- 表格：右对齐操作列、等宽数值；移动/窄屏折叠为卡片或紧凑布局。
- 无障碍：图标按钮具备 `aria-label`/title；筛选组和导航具备可读名称；E2E 断言所有图标按钮可访问名。

## 4. 尚存风险

- 设计令牌以 CSS 自定义属性实现，未引入独立 Storybook/组件文档站；组件规范通过源码与 `ui-unified.css` 维护。
- 图表仅覆盖当前统计页所需柱状/占比展示，未建立完整图表组件库。