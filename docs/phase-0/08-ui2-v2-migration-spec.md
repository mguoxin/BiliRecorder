# 08 UI2 v2 统一迁移规范

- 日期：2026-12-28
- 状态：[设计决策建议]（D3 落地规范；Phase 3 实施 UI 迁移，Phase 0 不改代码）
- 设计标杆：`DouyinLiveRecorder-Desktop` 的 UI 2.0 v2（只读研究其 `src/dlrecorder/presentation/theme.py`、`components.py`、`widgets.py`、`pages.py`、`v2_pages.py` 与相关发布说明）
- 技术栈（已确认 D3）：BiliRecorder 保留 **Vue 3 + TypeScript + Vite + WebView2**；不迁移到 PySide6；不复制抖音业务代码；只共享设计规范与前端设计系统实现
- 目标：让 B 站与抖音软件成为“同一产品体系中的两个平台版本”——共享视觉语言、组件语义、主题与交互习惯，但各平台的录制业务逻辑完全独立。

## 1. 从 DouyinLiveRecorder UI2 v2 提炼的设计体系（[已验证事实] 源码行号）

| 维度 | 抖音源码证据/值 | 对 BiliRecorder 的采用 |
| --- | --- | --- |
| 主题键与模式 | `theme.py:39-50`：`THEME_SETTING_KEY = "appearance.theme"`；`MODE_SYSTEM/LIGHT/DARK`；`DEFAULT_MODE = MODE_DARK`（首启深色，手动选择锁定，`system` 才跟随 Windows） | 完全一致：设置键 `appearance.theme`；首启深色；三态切换；Windows 主题变化仅在 `system` 模式响应 |
| 字体 | `theme.py:52-54`：`UI_FONT_FAMILY="Microsoft YaHei UI"`，`UI_FONT_SIZE_PT=9.5`，等宽 `Cascadia Mono` | CSS 字体栈 `"Microsoft YaHei UI","Segoe UI","PingFang SC",system-ui,sans-serif`；等宽 `"Cascadia Mono",Consolas,monospace`；字号见 1.2 |
| 间距 | `theme.py:57-71`：`SPACE` = 2/4/8/12/16/20/24/32（4px 基线） | CSS 变量 `--space-2..32` 同名值；布局遵循 4px 栅格 |
| 圆角 | `theme.py:74-86`：`RADIUS` = 4/6/8/10/12/999 | CSS 变量；卡片用 11px（`Layout.CARD_RADIUS`）或 12px 统一决定为 `--radius-card:11px` |
| 布局常量 | `theme.py:107-126`：`SIDEBAR_WIDTH=212`、`SIDEBAR_COLLAPSED_WIDTH=64`、`STATUS_HEIGHT=28`、`PAGE_MARGIN_X=26`、`PAGE_MARGIN_COMPACT_X=16`、`PAGE_MARGIN_TOP=22`、`PAGE_MARGIN_BOTTOM=34`、`CARD_RADIUS=11`、`CONTROL_RADIUS=8`、`CONTROL_HEIGHT=32`、`ROW_HEIGHT=48`、`HEADER_HEIGHT=36`、`COMPACT_BREAKPOINT=1100` | 采用同值；Web 端额外保留 `meta viewport` 与窄屏抽屉导航；标题栏高 44px（`main_window.py:374`：v2 不显示底栏，全局状态由 44px 标题栏胶囊承载；`pages.py:196` 品牌标识移至 44px 融合标题栏） |
| 阴影/层级 | `theme.py:89-104`：`CARD_BLUR=18`、`CARD_OFFSET_Y=4`、`DIALOG_BLUR=32`、`DIALOG_OFFSET_Y=10`、`OVERLAY_ALPHA=0.68`；注释说明 QSS 不支持 `box-shadow`，用背景明度 + 1px 边框 + 柔和悬停表达层级 | 在 WebView2/CSS 中保留“中性层级 + 1px 边框 + 轻阴影”的克制观感，不堆叠重投影；弹层用 overlay token 与 elevated surface |
| 导航结构 | `pages.py:97-127`：12 个业务视图分三组：直播（总览/主播管理/直播监控/录制任务/录制历史）、媒体（自动封装/录制库/自动化/统计）、系统（运行日志/设置/关于） | BiliRecorder 采用同构三组导航与中文名称；无对应平台能力项见第 3 节标注“未支持”，不伪造功能 |
| 通用组件类 | `components.py`：`ThemedDialog`(L75)、`PageHeader`(L86)、`SectionCard`(L128)、`StatCard`(L193)、`StatusBadge`(L271)、`StatusPillDelegate`(L300)、`Spinner`(L380)、`Toast`(L425)、`ConfirmDialog`(L517)、`IconButton`(L637) | 在 Vue 共享包实现同名语义组件：`ThemedDialog`, `PageHeader`, `SectionCard`, `StatCard`, `StatusBadge`, `Spinner`, `Toast`, `ConfirmDialog`, `IconButton` |
| 业务组件 | `widgets.py`：`RoomListWidget`(L604)、`LogWidget`(L983)、`RecordingHistoryDialog`(L1500)、`PostProcessDetailDialog`(L1540)、`AddRoomDialog`(L1616)、`ResolveResultDialog`(L2180)、`RoomEditDialog`(L2272)、`ToggleSwitch`(L2328)、`SettingsPanel`(L2397)、`SettingsDialog`(L2888)、`EmptyState`(L3006) | 在 Vue 中对应实现语义组件；只共享通用模式（列表/筛选/详情/空态/开关/设置面板），具体字段与操作由 B 站业务决定 |
| 页面 | `v2_pages.py`：`CoverView`(L48)、`AvatarView`(L105)、`MonitorPage`(L202)、`PostProcessPage`(L303)、`AboutPage`(L474) 等 | 页面实现独立（Vue）；结构节奏与信息分组参考，不复制抖音业务逻辑 |

## 2. 设计令牌（Design Tokens）

### 2.1 颜色令牌（深色 `:root[data-theme="dark"]` 与浅色）

来源：`theme.py:188-259`。所有页面/组件必须通过语义变量引用，禁止在业务组件内写死颜色（除图表/品牌渐变等受控资产）。

| Token | 深色（首次默认） | 浅色 | 典型用途 |
| --- | --- | --- | --- |
| `--bg` | `#0F1115` | `#F4F5F7` | 页面底色 |
| `--bg-alt` | `#0B0D11` | `#ECEEF1` | 页面/内容区次级底 |
| `--sidebar` | `#121419` | `#ECEEF1` | 侧栏背景 |
| `--surface` | `#171A20` | `#FFFFFF` | 卡片/面板 |
| `--surface-alt` | `#1C2028` | `#F7F8FA` | 表头/次级面板 |
| `--elevated` | `#1C2028` | `#FFFFFF` | 弹层/Toast/悬浮层 |
| `--input` | `#12151A` | `#FFFFFF` | 输入框底 |
| `--border` | `#262B34` | `#E2E5EA` | 常规描边/分隔线 |
| `--border-strong` | `#343B47` | `#CDD3DC` | 强调描边/聚焦前状态 |
| `--text` | `#EDF0F4` | `#171B22` | 主文字 |
| `--text-secondary` | `#A6AEBB` | `#5B6472` | 次文字/正文辅助 |
| `--text-muted` | `#707988` | `#8A93A1` | 弱提示/占位/时间戳 |
| `--accent` | `#3B7BEF` | `#2F6FE4` | 主操作/选中强调 |
| `--accent-hover` | `#528BF5` | `#235FD0` | 悬停 |
| `--accent-pressed` | `#2F66CC` | `#2459BD` | 按下 |
| `--accent-fg` | `#8AB4FF` | `#1F5FCC` | 强调色文字/图标（深色底上升亮） |
| `--accent-soft` | `#1A2A44` | `#E8F0FD` | 选中底色/柔和强调底 |
| `--selection` | `#1E2A3C` | `#E8F0FD` | 多选/表格选中 |
| `--hover` | `#1D2129` | `#F0F2F5` | 行/菜单悬停 |
| `--success` | `#3BA55D` | `#1F9D55` | 成功/在线/已完成 |
| `--success-soft` | `#183224` | `#E3F4EA` | 成功徽标底 |
| `--warning` | `#D29922` | `#B07412` | 警告/重试等待/离线异常 |
| `--warning-soft` | `#33290F` | `#FBF0DA` | 警告徽标底 |
| `--danger` | `#D94A43` | `#D5433C` | 错误/失败/危险操作 |
| `--danger-soft` | `#3A1B19` | `#FBEAE9` | 错误徽标底 |
| `--info` | `#3B7BEF` | `#2F6FE4` | 信息/提示 |
| `--info-soft` | `#1A2A44` | `#E8F0FD` | 信息底 |
| `--overlay` | `rgba(5, 7, 10, 0.62)` | `rgba(18, 24, 34, 0.36)` | 弹窗遮罩/浮层背景 |
| `--chart-1` | `#3B7BEF` | `#2F6FE4` | 图表主色 |
| `--chart-2` | `#3BA55D` | `#1F9D55` | 图表第二色 |
| `--chart-3` | `#D29922` | `#B07412` | 图表第三色 |
| `--chart-4` | `#5FA6F5` | `#4E8DEE` | 图表第四色 |
| `--chart-5` | `#EF5368` | `#DC3E52` | 图表第五色 |

对比 BiliRecorder 当前令牌（`project/birecorder-ui/src/styles/tokens.css`）：`--bg:#071426`、`--surface:#0d2138`、`--accent:#168bff`、`--cyan:#22d3ee`、`--sidebar-width:232px`、`--radius-lg:16px` 等为旧深蓝品牌风，Phase 3 将整体替换为上述 UI2 v2 令牌；品牌 Logo/图标可继续使用 BiliRecorder 品牌资产，但配色以语义令牌为准（如强调色使用 `--accent`）。

### 2.2 间距、圆角、阴影、布局

| Token 组 | 值（px） | CSS 变量建议 |
| --- | --- | --- |
| 间距 | 2, 4, 8, 12, 16, 20, 24, 32 | `--space-2`, `--space-4`, `--space-8`, `--space-12`, `--space-16`, `--space-20`, `--space-24`, `--space-32` |
| 圆角 | 4, 6, 8, 10, 12, 999；卡片 11、控件 8 | `--radius-xs:4px`, `--radius-sm:6px`, `--radius-md:8px`, `--radius-lg:10px`, `--radius-xl:12px`, `--radius-card:11px`, `--radius-control:8px`, `--radius-pill:999px` |
| 布局 | 侧栏 212 / 收起 64；标题栏 44；页边距 x=26（紧凑 16）、top=22、bottom=34；控件高 32；行高 48；区块头高 36；紧凑断点 1100 | `--sidebar-width:212px`, `--sidebar-collapsed-width:64px`, `--titlebar-height:44px`, `--page-margin-x:26px`, `--page-margin-compact-x:16px`, `--page-margin-top:22px`, `--page-margin-bottom:34px`, `--control-height:32px`, `--row-height:48px`, `--section-header-height:36px`；媒体查询 `@media (max-width: 1100px)` 进入紧凑模式（页边距 16、部分表格列收起/横向滚动） |
| 阴影 | 卡片 `0 4px 18px` 柔和中性阴影；弹窗 `0 10px 32px`；overlay 见上 | CSS 中按需使用低透明度 `rgb(0 0 0 / 18%)` 等；弹层/Toast 用 elevated + border + 适中阴影，避免旧版强发光/重投影 |

### 2.3 字体与字号层级

| 语义 | 字号（px，来源 `Typography`） | 字重建议 | 用途 |
| --- | ---: | --- | --- |
| Page Title | 20 | 650 | 页面标题（`PageHeader` 主标题） |
| Page Subtitle | 12 | 400 | 页面说明/副标题 |
| Section Title | 14 | 600 | 区块/卡片组标题 |
| Card Title | 13 | 600 | 卡片/对话框小标题 |
| Body | 13 | 400 | 正文、表格内容 |
| Caption | 11 | 400 | 辅助说明/时间/单位 |
| Table | 12 | 400 | 表格单元格（数值用等宽/`font-variant-numeric: tabular-nums`） |
| Table Header | 11 | 600 | 表头（可配合弱化色/大写英文 eyebrow） |
| Metric | 22 | 650 | `StatCard` 主数值 |
| Eyebrow | 10 | 600 | 英文小标题/分组标签，字距 +0.4–1px |

字体族：`Microsoft YaHei UI` 为主（Windows 中文界面）；英文/数字回退 `Segoe UI`，再退系统字体；等宽 `Cascadia Mono`（文件大小/码率/路径/时间戳/哈希）。正文最小 11px，不使用低于 10px 的信息文本（旧版 UI 曾用 9px，迁移时提升到 10–11px 以改善可读性）。

## 3. BiliRecorder UI2 v2 信息架构（12 视图，三组）

与抖音同构的三组导航，但页面内容与数据全部由 BiliRecorder Gateway `/api/v1` 提供：

| 组 | 序号 | 导航名称 | 路由/页面 key | BiliRecorder 页面职责（V1 目标） | 与抖音的关系 |
| --- | --- | --- | --- | --- | --- |
| 直播 | 1 | 总览 | `overview` | 今日录制/活跃房间/正在封装/最近历史/磁盘/服务健康总览 | 结构参考；指标独立 |
| 直播 | 2 | 主播管理 | `rooms` | 直播间列表、添加/编辑/移除、开播状态、自动录制开关、开始/停止/分段命令 | 同模式；字段按 B 站实际能力 |
| 直播 | 3 | 直播监控 | `monitor` | 实时开播/录制状态卡片墙（封面/头像可后续接入；无真实数据时显示占位/未知，不伪造） | `v2_pages.py MonitorPage` 交互参考 |
| 直播 | 4 | 录制任务 | `recordings-active` | 当前录制会话/活动分段/实时时长与码率（官方真实字段；不可得显示 `—`） | 同模式 |
| 直播 | 5 | 录制历史 | `history` | 持久化历史列表/筛选/详情；状态仅 `recording/completed/interrupted/failed` | 同模式；Phase 1 先修现有 HistoryPage 映射 |
| 媒体 | 6 | 自动封装 | `autoproc` | 队列总览、运行/排队/失败/完成列表、重试/取消、错误原因、日志 tail、设置入口 | 参考 `v2_pages.py PostProcessPage` + `PostProcessDetailDialog`；数据来自 RemuxQueue |
| 媒体 | 7 | 录制库 | `library` | 文件/资产列表（原始分段/封装输出/修复输出/孤儿/附属）、筛选、校验、播放、打开目录、回收站删除、重新定位 | 参考库页面；`integrity` 真实状态取代旧伪统计 |
| 媒体 | 8 | 自动化 | `automation` | 自动 Remux、重试策略、通知规则、保留策略（只展示官方支持的录制配置，不支持项禁用并说明） | 同模式；不造假开关 |
| 媒体 | 9 | 统计 | `stats` | 录制/完成/失败趋势、总时长、存储占用、封装耗时（本地聚合，可空态） | 同模式；数据本地 |
| 系统 | 10 | 运行日志 | `logs` | 结构化日志筛选（来源/级别/关键词）、实时 tail、日志下载/诊断导出入口 | 参考 `LogWidget` |
| 系统 | 11 | 设置 | `settings` | 外观（主题三态）、常规、录制质量/分段（仅官方支持项）、存储/数据管理（备份/打开数据目录/诊断）、凭据设置、关于/更新提示；使用 `SettingsPanel` 分组布局 | 参考 `SettingsPanel`；不复制业务项 |
| 系统 | 12 | 关于 | `about` | 版本/上游基线（v2.20.0/webui/test-data 提交）、许可与修改说明、组件版本、更新检查开关（若做） | 参考 `AboutPage`；展示 B 站软件真实版本信息 |

导航实现：左侧侧栏 212px（可收起到 64px，图标+tooltip），品牌标识在 44px 融合标题栏左侧/顶部区域（参考 `main_window.py:374`、`pages.py:196`）；侧栏内分组标签（直播/媒体/系统，10px 大写/字距或中文小标签）与导航项（高 40–44px、圆角 8px、选中 `accent-soft` 底 + `accent-fg` 字/图标、hover `hover` 底）；标题栏包含当前页面标题/面包屑、连接状态胶囊、录制中计数、通知铃铛、主题快捷切换（设置页也有）、窗口控制区（WebView2 宿主提供拖拽区/按钮时）；不再使用当前 `main.css` 中固定 57px topbar + 31px 底部状态栏的双层结构，合并为 44px 标题栏承载全局状态。

## 4. 组件规范（Vue 共享设计系统）

### 4.1 共享基础组件（Phase 3 实现，供 B 站/未来抖音 Vue 版本复用）

包布局建议（Phase 3 冻结具体目录名；先以仓库内 `project/birecorder-ui/src/design-system/` 实现，保持无业务依赖，未来可抽为独立包）：

| 组件 | Props/状态 | 交互/视觉要点 | 无障碍 |
| --- | --- | --- | --- |
| `AppButton`（含 `IconButton`） | `variant: primary\|secondary\|ghost\|danger`；`size: sm/md`；`loading`、`disabled`、`iconOnly`、`aria-label` | 主按钮 `--accent` 填充/白字；次按钮 `--surface` + border；ghost 透明 hover；危险按钮 `--danger`/`danger-soft`；控件高 32px（小号 28）；圆角 8px；焦点环 2px `--accent-fg`/outline | 键盘可操作、图标按钮必须有 aria-label、禁用态不可点且视觉可辨 |
| `PageHeader` | `title`（20px）、`subtitle`（12px）、`eyebrow`（10px）、`actions` slot | 顶部留白 22px、下方 16–20px 间距；动作右对齐，小屏换行 | 标题层级 `h1`、副标题 |
| `SectionCard` | `title`、`description`、`actions` slot、`dense` | `--surface` 底 + 1px `--border` + 11px 圆角 + 轻阴影；标题 13px 600；内边距 16–20px；卡与卡间距 16px | 语义化 `section`、标题关联 |
| `StatCard` | `label`（11px）、`value`（22px 等宽数值）、`hint`、`icon`、`tone`（默认/accent/success/warning/danger） | 顶部标签+图标、主数值突出、底部说明；可点击时整卡 hover 边框/底色但避免过度动效 | 数值用文本、不用仅颜色传达状态 |
| `StatusBadge` | `tone`（neutral/info/success/warning/danger/recording）、`label`、`dot` | 高约 22–24px 胶囊/圆角 999 或 6；背景用 `*-soft`、文字用对应语义色、左侧 6px 点（recording 可脉冲但不强闪） | 状态文本必须存在（不能只靠颜色/点） |
| `StatusPill`（表格单元格） | 同 `StatusBadge`，表格内紧凑版 | 行高 48px 内垂直居中；长状态允许截断 tooltip | — |
| `Spinner` | `size`、`label` | 旋转弧/圆环，`prefers-reduced-motion` 时降低/停止动画 | `aria-busy`/文本替代 |
| `Toast` / `ToastStack` | `tone`、`title`、`message`、自动消失时长、操作按钮 | 右上角或顶部居中堆叠，最多 3–4 条；`--elevated` 底 + 边框 + 阴影；成功 3s / 信息 4s / 错误需手动或 8s；不遮挡主操作 | `role=status`/`alert`，关闭按钮可键盘 |
| `ThemedDialog` | `open`、`title`、`size`、`onClose`、`closeOnOverlay=false`（危险确认禁用点遮罩关闭） | overlay token 遮罩；`elevated` 面板、11–12px 圆角、最大宽 480–560px（详情可 720px）；头部 16–20px padding、底部操作右对齐（取消左侧/次按钮，主操作右侧）；支持 Esc 关闭（非破坏性） | 焦点捕获/初始聚焦/关闭后返回触发元素；`aria-modal` |
| `ConfirmDialog` | `title`、`message`、`confirmLabel`、`tone`、`requireTyping?` | 危险操作（删除/回收站）默认焦点在取消；确认按钮 danger；高破坏操作可要求二次确认但避免过度打扰 | 明确后果文案，不用模糊“确定吗” |
| `EmptyState` | `icon`、`title`、`description`、`action` slot | 居中、弱化图标/文字、主操作最多一个；用于无房间/无历史/无任务/筛选空 | 文本可为屏幕阅读器读取 |
| `ToggleSwitch` | `checked`、`disabled`、`label`、`description`、`busy` | 32×18 或 36×20 开关，选中 `--accent`；切换异步时先禁用/乐观失败回滚并 toast 说明 | `role=switch`、`aria-checked`；整行可点击但 label 正确关联 |
| `FormField` / `TextInput` / `Select` / `SearchBox` | label、error、hint、required、size | 输入高 32–36px，`--input` 底、1px border、聚焦 `--accent` 2px 外环/边框；错误 `--danger` + 文本；搜索框左侧图标；表格筛选条与搜索并列 | label 关联、错误 `aria-describedby`/`aria-invalid` |
| `DataTable`（表格） | columns、rows、rowKey、dense、排序、空态 slot、loading、分页/cursor | 表头 11px 600、`surface-alt`/透明底、表头高 36–40px；行高 48px；细分割线 `--border`；hover `--hover`；选中 `--selection`；横向滚动 `overflow-x:auto`；操作列右对齐/`row-actions` 始终可键盘访问；加载用骨架行或 Spinner 不跳动布局 | `<table>` 语义、`aria-sort`、按钮 aria-label 含行名 |
| `Tabs` / `SegmentedControl` | items、active、onChange | 用于详情/筛选；选中有 `--surface`/`--accent-soft` 标识；不滥用 | `role=tablist` 等（如实现） |
| `Tooltip` / `Popover` | content、placement | 仅辅助信息，不承载必须操作；`title` 仅补充 | hover/focus 均可达 |
| `NotificationCenter`（组合） | 铃铛按钮 + 未读数 + 抽屉/弹层 | 见 4.3 | — |

### 4.2 图标与品牌

- 延续当前 `AppIcon.vue` 的单色线性/填充图标体系，按 UI2 v2 导航补齐：总览（dashboard）、主播管理（rooms）、直播监控（activity）、录制任务（record）、录制历史（history）、自动封装（sparkles/auto）、录制库（library）、自动化（automation）、统计（stats）、运行日志（logs）、设置（settings）、关于（info）；应用图标/品牌使用现有 `birecorder-brand` 资产，不采用抖音 Logo/资产。
- 图标默认 16–18px，与文字间距 8–10px；侧栏收起仅显图标时显示 tooltip；禁止用 emoji 作为功能图标。

### 4.3 通知样式与通知中心

| 类型 | 位置/形态 | 视觉 | 行为 |
| --- | --- | --- | --- |
| 轻 Toast（操作反馈） | 右上角（避开标题栏控件），堆叠 | `Toast`：elevated 底 + border；左侧语义色图标/细条；标题 13px 600、信息 12px；成功/信息自动消失，错误保留更久或手动关闭 | 操作成功/失败/复制/保存等即时反馈；不进入通知中心历史（除非业务需要） |
| 通知中心（持久） | 标题栏铃铛 + 未读数；点击打开右侧抽屉（窄屏为全屏/底部 sheet） | 列表项：未读圆点 `--accent`、标题 13px 600、正文 12px 次要色、时间 11px muted；按 `info/success/warning/error` 对应图标色/左边条；顶部“全部已读”，底部“查看全部/清空已读” | 数据来自 `/api/v1/notifications` + 事件 `notification.created`；点击项可跳转到对应房间/历史/封装任务；只展示脱敏消息 |
| 系统/托盘通知 | 后续由 Shell 或 Web Notification 触发 | 标题+简短正文，不显示秘密/完整路径 | 仅在应用后台/最小化到托盘时有意义；开关遵循 `ui.notifications_enabled`；失败不阻塞业务流程 |
| 未读角标 | 铃铛右上或侧栏 | 数字胶囊 `--accent` 白字（>99 显示 99+），无未读不显示 | 事件驱动，读后更新 |

### 4.4 弹窗与页面交互

- **弹窗规格**：遮罩 `--overlay` + blur 可选；面板最大宽 480（表单）/560（普通）/720（详情/日志）；内边距 20–24px；标题 14–16px 600；关闭按钮右上 `IconButton`；底部操作区右对齐；主操作在前？按 Windows/常见桌面：取消在左、主按钮在右；危险确认主按钮 danger 且默认焦点取消。
- **页面结构模板**：`PageHeader`（eyebrow + 标题 + 副标题 + 右侧主/次操作）→ 可选指标行（`StatCard` 2–4 个，栅格 `repeat(auto-fit,minmax(180px,1fr))`，间距 16px）→ 筛选/工具条（搜索、筛选 Select、刷新、计数）→ 内容卡片/表格/空态/加载骨架 → 可选分页/加载更多。
- **加载反馈**：首屏加载用骨架/卡片占位或页面级 `Spinner` + 文本；按钮异步操作用按钮内联 spinner + disabled；表格刷新保留旧数据并显示轻量刷新指示，避免布局跳动；超过 10 秒（封装/校验等异步）不阻塞页面，转为任务状态/通知。
- **错误反馈**：区分“页面级不可用”（服务离线/数据库迁移中：顶部横幅/居中错误状态+重试）、“区块错误”（卡片内联错误+重试）、“操作错误”（Toast + 表单内联字段错误）、“后台任务失败”（通知中心 + 队列红色状态+详情）；错误文案使用中文，附错误码可复制（不暴露堆栈/秘密）。
- **空态**：无房间→引导添加直播间；无历史→说明完成录制后出现；无封装任务→说明自动封装默认开启；筛选无结果→一键清除筛选；文件缺失→显示“文件缺失”并提供重新定位入口。
- **危险操作**：回收站删除文件、凭据清除、移除房间、取消封装等必须 `ConfirmDialog` 明确说明后果（例如“将把文件移入系统回收站，不删除历史记录”）；默认焦点在取消；确认按钮文案动词化（“移入回收站”“清除凭据”）。
- **键盘与可达性**：焦点可见（2px focus ring）；Tab 顺序符合视觉；弹窗焦点捕获；所有图标按钮 aria-label；表格操作按钮含上下文 aria-label（如“分段 主播名”）；颜色对比满足 WCAG AA 目标（浅色文字 `#171B22` on `#FFFFFF`/`#F4F5F7`；深色 `#EDF0F4` on `#171A20`）；动效遵守 `prefers-reduced-motion`。
- **响应式/紧凑布局**：断点 1100px 以下：侧栏可收为 64px（<900px 可选抽屉）、页边距 16px、指标卡每行 2 个（<720px 1 个）、表格横向滚动、顶部操作换行；WebView2 最小窗口建议 1024×700（支持缩到 900×640 时可用）；不因窄屏隐藏关键状态/操作。

### 4.5 深浅主题切换与持久化

- `:root` 默认深色令牌；`[data-theme="light"]` 覆盖浅色；`body`/根背景/原生滚动条 `color-scheme` 匹配。
- 设置键 `appearance.theme` 默认 `dark`；三态按钮/分段控件显示“跟随系统 / 浅色 / 深色”；手动选择后即使 Windows 主题变化也不切换；选择 `system` 时监听 `matchMedia('(prefers-color-scheme: dark)')`/WebView2 `prefers-color-scheme` 同步。
- 首次启动（无该设置）按 `dark` 初始化并写入数据库 `updated_by='default'`（或系统默认值由 API 返回，不提前写用户设置）；升级迁移时尊重旧用户已选主题（见 05）。
- 过渡：主题切换可加 120–160ms 背景/边框颜色过渡（尊重 reduced-motion）；避免刷新闪烁（首屏加载前先在 HTML/JS 内联应用已缓存主题，或由 Shell 注入初始主题，防浅色闪白；Phase 3 实现并测试）。

## 5. 共享规范 vs 平台专属边界

| 层级 | 共享（B 站/抖音 UI 体系） | BiliRecorder 专属（独立实现/数据） | Douyin 专属（不复制、不修改） |
| --- | --- | --- | --- |
| 设计令牌 | 颜色语义、间距、圆角、字号、布局常量、overlay、图表色 | 品牌 Logo/应用图标、品牌渐变可局部 | 抖音品牌资产/窗口 QSS 实现 |
| 基础组件 | `PageHeader/SectionCard/StatCard/StatusBadge/Spinner/Toast/ConfirmDialog/ThemedDialog/IconButton/ToggleSwitch/EmptyState/DataTable/SearchBox` 的视觉与交互契约 | B 站页面组合与文案 | PySide6 控件实现（不导入/不复制） |
| 页面框架 | 212px 侧栏、44px 标题栏、三组导航结构、页边距/卡片节奏、主题切换位置 | 12 视图的路由、字段、API 与业务动作 | 抖音 12 视图业务内容 |
| 业务功能 | 无（不共享实现） | B 站主播管理、B 站开播/录制状态、官方 Core 配置映射、B 站历史/文件/封装/通知/设置 | 抖音平台解析、录制、自动封装、数据库、业务服务 |
| 数据/接口 | 仅设计规范文档 | Gateway `/api/v1`、SQLite、事件流、RemuxQueue | 抖音后端/DB/API |

**具体复用方案**：

1. Phase 3 先在 `project/birecorder-ui/src/design-system/` 落地纯 Vue 3 + CSS 变量设计系统（tokens.css、base.css、primitives、patterns），零业务依赖；组件通过组合式 API/props 适配桌面 WebView2。
2. 若后续抖音端也迁移到 Vue（长期选项，需负责人批准），可把该包抽为独立内部 npm 包（`@bili-product/design-system` 或同类命名）供两端使用；当前阶段**不修改抖音项目、不提前抽库**，只确保 CSS 变量/组件 props 语义可跨框架对齐（颜色表与尺寸表是跨端契约）。
3. 平台页面（`src/pages/*`、`src/api/*`、`src/types.ts`）不放入共享包；B 站业务类型（LiveRoom/RecordingHistory/MediaArtifact/RemuxJob/Notification）独立定义，按 06 契约校验。
4. 共享规范版本化：在 `design-system/tokens.css` 头部注释版本与来源（Douyin UI2 v2 @ 读取日期/文件路径）；每次改 token 需同步更新对照文档与两端评审，避免静默漂移。

## 6. 当前 BiliRecorder UI 到目标 UI2 v2 的迁移映射

| 当前（0.5.1） | 目标（UI2 v2） | 具体动作 | 阶段 |
| --- | --- | --- | --- |
| 5 页：房间/历史/录制库/运行日志/设置（`App.vue:43-51`） | 12 视图三组导航 | 新增总览/直播监控/录制任务/自动封装/自动化/统计/关于；改造现有 5 页并迁移 | Phase 3（页面骨架与设计系统可 Phase 1 先建立基础组件） |
| `styles/tokens.css` 深蓝 `#071426` + cyan | UI2 v2 令牌表（2.1/2.2） | 替换变量；业务样式逐页去除硬编码色；保持 B 站 Logo 资产 | Phase 3 |
| 232px 侧栏 + 57px topbar + 31px 底部状态栏 | 212/64px 侧栏 + 44px 融合标题栏（无底部状态栏） | 重构 `App.vue` 布局；全局状态迁移到标题栏胶囊（连接、录制数、磁盘、通知铃铛） | Phase 3（Shell 标题栏融合需 Windows 实机验证，失败回退原生标题栏不影响 Web 内容布局） |
| 当前 `PageHeader`/`MetricCard`/`StatusBadge`/`ConfirmDialog`/`EmptyState`/`ToastStack`/`RoomFormDialog` | 共享设计系统组件（`SectionCard`/`StatCard`/`StatusBadge`/`ThemedDialog`/`ConfirmDialog`/`EmptyState`/`Toast`/`ToggleSwitch` 等） | 保留组件文件名可渐进替换，统一样式来源与 props 语义；补齐 loading/disabled/aria | Phase 3（Phase 1 可先修 P0 相关 UI 状态） |
| 当前 `HistoryPage.vue` 状态映射/筛选、`LibraryPage.vue` 校验统计 | 真实状态/校验数据 | 随 P0 修复一起更新为 4 状态与 `integrity` 四态；组件层适配 UI2 v2 徽标 | Phase 1（逻辑修复）+ Phase 3（视觉迁移） |
| 当前 `RoomsPage.vue` 分段动作 `segment` | `split` | P0 契约修复；按钮视觉/确认交互按 UI2 v2 | Phase 1 |
| 当前 `AppIcon.vue` 图标集 | UI2 v2 导航图标集 | 补齐 12 视图/通知/自动化等图标，保持单色线性风格 | Phase 3 |
| 无通知中心 | 标题栏铃铛 + 抽屉 + Toast | Phase 4 完整通知中心（Phase 3 可先预留容器/角标） | Phase 4 |
| 无自动封装页 | `autoproc` 队列页 + 详情弹窗 | 随 Phase 2 后端队列/接口，Phase 3 页面完整落地，Phase 4 完善 | Phase 2/3/4 |

## 7. 前端工程与接口对接规范

- 目录建议：`src/design-system/`（tokens、base、components、icons）、`src/api/`（v1 client、SSE client、类型从 06 契约生成/手写校验）、`src/features/<domain>/` 或 `src/pages/*`（按业务域组织，共享组件不导入业务模块）、`src/stores` 或 composables（状态管理保持轻量；若引入 Pinia 等需依赖审查，Phase 3 再定，不在 Phase 0）。
- API 客户端：统一错误解析为 `ApiError{code,message,details,requestId,status}`；超时（常规 15s，导出/长操作异步）；所有写请求带 CSRF；Token 仅由 Shell/同源 bootstrap 流程获取，不写入 localStorage 明文/日志；SSE 断线重连后刷快照。
- 状态刷新：收到 `snapshot.invalidated` 或具体事件后按需拉取（页面可见时），窗口隐藏到托盘时降低刷新频率/暂停轮询（但保持 SSE 或低频心跳）；避免当前 0.5.1 固定轮询的无效开销，同时保留轮询兜底。
- 无 mock 冒充：生产模式禁用 `api/mock.ts`；开发/测试可用 mock 驱动 UI 但不得用于验收真实链路；当前 `gateway-ui-e2e.mjs` 的合成 `completed` 数据必须整改（见 06 P0-2）。
- 国际化：V1 中文优先，文案常量集中管理便于后续扩展；日期时间按本地时区展示、数据存储 UTC；数字/文件大小用等宽工具函数（当前 `utils/format.ts` 可保留并补测试）。
- 构建与打包：沿用 Vite 产出静态资源到网关静态目录；离线缓存（当前 `static.js` 离线 UI 缓存）保持并测试主题切换/离线壳不 crash；CSP 保持不放宽 inline script（必要内联样式/nonce 按现有静态服务机制处理）。

## 8. UI2 v2 迁移验收标准（Phase 3/4 执行）

- [ ] 设计令牌逐项对照本文件第 2 节：DARK/LIGHT 颜色值、间距/圆角/布局常量、字体族与 10 级字号一致；业务 CSS 中无旧深蓝硬编码（抽查 + stylelint 规则）。
- [ ] 首启默认深色（无设置时）；手动选浅色/深色后刷新/重启保持；选跟随系统后随 Windows/`prefers-color-scheme` 变化；主题切换无闪烁/无不可读对比。
- [ ] 12 视图导航按三组顺序显示，可折叠侧栏（212↔64）并记忆状态；44px 标题栏承载全局状态与通知铃铛；≤1100px 紧凑布局无横向溢出/关键操作丢失。
- [ ] 共享设计系统组件在隔离演示页或 Storybook 等价页（可用简单路由/测试）覆盖所有状态：默认/hover/focus/disabled/loading/error/空态/危险确认；键盘可达与 aria 检查通过。
- [ ] 页面真实链路（Gateway `/api/v1`，非 mock）：直播间添加/编辑/移除/开始/停止/分段（`split`）；历史四状态筛选；录制库 `integrity` 四态与校验操作；自动封装队列八状态/失败原因/重试；通知中心未读/已读；设置主题/自动封装/保留原件开关（不可用项禁用说明）。
- [ ] Windows WebView2 实机（多 DPI 若可测）：字体清晰不糊、44px 标题栏拖拽/窗口控制可用（如启用融合标题栏）、最小窗口布局可用；若融合标题栏实机失败，回退原生标题栏并记录，不阻塞 Web 内容。
- [ ] 可访问性：页面主标题 h1、表单 label、按钮 aria-label、弹窗焦点捕获/返回、Toast role、对比度检查；键盘可完成主要流程。
- [ ] 性能：首屏快照 + 12 视图切换无明显卡顿（目标：首屏可交互 < 2s 在测试机，无据不宣称）；无内存泄漏（事件订阅在组件卸载时清理）。
- [ ] 不复制抖音业务逻辑/代码：源码审查确认 `design-system` 无业务 API/平台特定逻辑；B 站 `types.ts`/页面不出现抖音录制引擎或数据表概念。
- [ ] 截图/人工走查记录保留（深/浅两套、关键页面与弹窗），作为 Phase 3 验收证据；未做 Windows 实机截图不得写“已通过”。