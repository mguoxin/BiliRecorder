# 04 目标架构图（D+ 定版建议）

- 日期：2026-12-28
- 路线：D+（保留有价值模块、重新组织产品架构、Core 紧贴官方上游）
- 状态：[设计决策建议]，等待负责人按 00-README 第 5 节确认；本阶段不实施
- 设计目标：职责单一、依赖单向无环、跨进程通信最少、录制核心与 GUI/封装解耦、任何产品层崩溃不破坏录制文件与原始媒体。

## 1. 总体架构图

```mermaid
flowchart TB
  subgraph UserSpace["用户桌面会话（Windows 当前用户）"]
    subgraph ShellProc["Shell 进程（.NET 8 WinForms + WebView2）"]
      Tray["托盘 / 单实例 / 生命周期"]
      WebHost["WebView2 宿主"]
    end
    subgraph UI["Vue 3 前端（WebView2 内，仅同源访问 Gateway）"]
      SharedUI["共享设计系统 Package<br/>tokens / primitives / patterns"]
      BiliPages["B 站平台页面<br/>12 视图"]
    end
  end

  subgraph GatewayProc["Gateway 进程（Node.js，127.0.0.1 随机端口，唯一产品控制面）"]
    Sec["安全层<br/>Origin/Host/Token/CSRF/限流/CSP"]
    API["API 层<br/>/api/v1 + 兼容 /api/*"]
    Events["Event Bus<br/>SSE /api/v1/events"]
    subgraph Product["Product Service（Gateway 进程内模块）"]
      Rooms["RoomService<br/>LiveRoom 同步/命令"]
      Rec["RecorderBridge<br/>会话/历史归一化"]
      Art["ArtifactService<br/>文件登记/校验/缺失"]
      Queue["RemuxQueue<br/>单任务调度/恢复"]
      Notify["NotificationService<br/>持久通知/去重"]
      Settings["SettingsService<br/>应用设置"]
      Logs["DiagnosticsService<br/>结构化日志/导出"]
    end
    DB[("SQLite（WAL）<br/>唯一写入者 Gateway")]
    Cred["CredentialStore<br/>credentials.dpapi"]
  end

  subgraph BH["BackendHost 进程（.NET 8）"]
    Supervisor["官方 CLI 监督者<br/>启动/存活/重启上限/Job Object/命名管道"]
    FileOps["受控文件操作<br/>打开/播放/回收/文件关闭探测"]
  end

  subgraph CoreProc["官方 BililiveRecorder CLI + Core（未重写）"]
    Core["官方录制引擎<br/>开播检测/录制/分段/断线恢复/API+GraphQL"]
    FLV["录制分段文件<br/><数据目录>/recordings/..."]
  end

  subgraph MediaProc["Media CLI 子进程（Node.js，受 Gateway 队列串行调用）"]
    Remux["Remux / 媒体修复<br/>FFprobe + FFmpeg -c copy<br/>临时文件/校验/哈希/硬链接发布"]
    Lock["单目标协作锁 + manifest"]
  end

  subgraph Disk["持久磁盘（数据目录可配置）"]
    Recordings["recordings/ 原始录播（永不自动删除/覆盖）"]
    DBFile["runtime/birecorder.db + -wal/-shm"]
    LogsDir["logs/ 结构化日志与导出"]
    Runtime["runtime/<br/>gateway-session/control, credentials.dpapi"]
  end

  WebHost --> UI
  SharedUI --> BiliPages
  UI -- "REST /api/v1 + SSE（同源、Token+CSRF）" --> Sec
  Sec --> API
  API --> Rooms & Rec & Art & Queue & Notify & Settings & Logs
  API --> Events
  Product --> DB
  Product --> Cred
  Sec -- "代理官方 HTTP/GraphQL（兼容）" --> Core
  API -- "受控 HTTP（仅走 BackendHost 提供的端口/生命周期）" --> Core
  GatewayProc -- "启动/监控（子进程）" --> Supervisor
  Supervisor -- "Job Object + 管道 + BREC_COOKIE" --> Core
  API -- "受控文件操作 stdin/stdout 协议" --> FileOps
  Queue -- "子进程（windowsHide, 单任务）" --> Remux
  Remux --> Lock
  Core --> FLV
  FLV --> Recordings
  Remux -- "读取源 / 写临时输出 / 原子发布到同目录" --> Recordings
  DB --> DBFile
  Logs --> LogsDir
  Cred --> Runtime

  Tray -- "启动/接管/优雅停止（session/control + 命名管道）" --> GatewayProc
  BiliPages -. "不直连 Core / BackendHost / Media CLI / 数据库" .-> BiliPages
```

> 图中“←/→”为逻辑调用关系；Gateway→官方 CLI 的 HTTP 请求由 Gateway 自身发起，但官方 CLI 的进程生命周期、端口获取、Job 归属、优雅停止全部由 BackendHost 独占管理。Vue UI、Shell 不直接连接官方 CLI。

## 2. 各进程/模块职责边界

| 层/模块 | 负责 | 不负责（硬边界） | 运行位置/通信 |
| --- | --- | --- | --- |
| 官方 CLI + BililiveRecorder.Core | 唯一录制核心：开播检测、录制、分段、断线恢复、官方 HTTP/GraphQL、官方配置解析 | 不感知产品 SQLite/队列/通知；不承担 UI；不重写官方既有能力 | BackendHost 子进程；仅暴露回环端口给 Gateway/受信代理；Cookie 仅经 `BREC_COOKIE` 环境注入 |
| BackendHost（.NET 8） | 官方 CLI 子进程监督、Job Object 清理、以网关 PID 作为存活约束、stdout/stderr 有界轮转、秘密输入不落盘、文件打开/播放/回收的沙箱操作、**文件已关闭只读探测（新增）**、命名管道优雅停止 | 不写 SQLite；不调度 Remux；不生成通知；不读用户文件内容（除播放目标的安全校验）；不代理业务 HTTP 路由 | Gateway 的子进程；stdin/stdout JSON 行协议用于文件操作；环境变量/命名管道仅用于受控秘密与停止；不监听公网 |
| Gateway 进程 | 回环安全网关；产品控制面；SQLite 唯一写者；房间/会话/历史/文件/Remux 队列/通知/设置/诊断服务；`/api/v1` + 迁移期 `/api/*`；事件总线；凭据 DPAPI 存储与 `BREC_COOKIE` 传递；调用 BackendHost 与 Media CLI；兼容代理官方 API/GraphQL | 不实现录制协议、不直接读写 FLV、不自行修改官方 Core 配置绕过官方 API、不让 UI/媒体进程直接访问数据库 | Node.js（≥20）；`127.0.0.1` 随机端口；session/control 文件受 ACL 保护 |
| Shell（WinForms + WebView2，.NET 8） | 单实例；托盘；窗口；WebView2 宿主；启动/接管 Gateway；正常退出时请求优雅停止；异常退出不杀服务；显示版本；后续 UI2 v2 窗口外观适配 | 不写 SQLite；不调度 Remux；不解析录制事件；不直接调用 BackendHost/官方 CLI；不做网络监听 | 进程内嵌 WebView2；通过 `gateway-session.json` 连接 Gateway；通过命名管道请求停止 |
| Vue UI | 展示与交互；UI2 v2 布局/主题/组件；调用 `/api/v1`；订阅 SSE；错误/加载/空状态反馈；通知中心与设置页 | 不保存业务真相（仅本地 UI 缓存）；不读文件系统；不直连 Core/BackendHost/Media CLI；不硬编码状态映射 | 运行于 WebView2；同源 HTTP/SSE 到 Gateway；所有写操作带 Token+CSRF |
| Media CLI（Node.js） | 单次媒体作业：FFprobe 探测、容器决策（由上层传参/确认）、`-c copy` Remux、临时文件、解码/流/时长/大小验证、SHA-256、同卷硬链接原子发布、manifest、协作锁；媒体修复同源流程 | 不管理持久队列；不扫描目录；不写 SQLite；不发通知；不改变录制引擎；不删除/覆盖源；不做安装包打包 | Gateway 子进程（windowsHide）；默认单任务；输入/输出路径由 Gateway 解析并校验在录制根内 |
| SQLite 数据库 | LiveRoom/RecordingSession/RecordingHistory/MediaArtifact/RemuxJob/Notification/ApplicationSettings 唯一真相；迁移版本、约束、索引 | 不存 Cookie/Token/密码/文件二进制；不替代官方 Core 配置 | 位于数据目录 runtime（具体文件名迁移时定，如 `runtime/birecorder.db`）；Gateway 进程独占连接；WAL；备份走备份脚本/在线快照 |
| Remux 队列 | 持久化 D5 队列、单任务调度、启动恢复、去重、重试、状态发布 | 不执行 FFmpeg；不绕过源保护；不在录制结束前入队 | Gateway 进程内 `RemuxQueue` + 子进程调用 Media CLI；默认 concurrency=1 |
| 通知中心 | 持久存储 + 去重 + 未读状态 + UI 事件发布 + 托盘/系统提醒（后续） | 不做第三方推送（V1）；不把秘密/完整 Cookie 写进消息 | Gateway `NotificationService` + UI 通知中心组件；事件 `notification.created` |
| 安装/升级机制 | 校验、安装、升级备份、回滚、卸载、数据备份/恢复/迁移、诊断；保持程序与数据目录分离 | 不改写产品数据库结构（结构迁移由 Gateway 启动迁移器执行）；不修改用户录制内容 | 安装器脚本/EXE 在安装时运行；应用内只读展示版本/更新提示（V1 不做自动更新） |
| 持久化数据管理 | Gateway 内的 SQLite migrations、WAL checkpoint、备份前一致性处理、损坏检测与恢复建议 | 不允许其他进程直接打开数据库文件（备份工具只读/停服务后复制或调用 Gateway 在线快照） | Gateway 启动时迁移；卸载/备份脚本需识别 DB/WAL 文件 |
| 日志与诊断 | 结构化 JSONL；来源/级别/任务 ID；脱敏；轮转；只读查询与导出 | 不写秘密；不无限增长；不采集用户媒体内容 | Gateway 统一日志接口 + BackendHost/Media CLI 通过标准输出上报 |

## 3. 跨进程通信清单（最小化）

| 通道 | 调用方 → 被调方 | 协议/保护 | 用途 | 为什么不能省/为什么不多加 |
| --- | --- | --- | --- | --- |
| 1 | Vue UI（WebView2）→ Gateway | 同源 HTTP `127.0.0.1:<port>`；Bearer token / Cookie + CSRF（沿用现有安全模型）；SSE 事件流 | 全部产品 API、状态订阅 | UI 不得直连 Core 或数据库，统一收口便于校验与演进 |
| 2 | Shell → Gateway | `runtime/gateway-session.json`（origin/pids/shutdownPipe）+ `gateway-control.json`（秘密，ACL）；命名管道 shutdown secret（仅当前用户，当前上限 512 字节） | 发现、接管、正常退出优雅停止 | 复用已验证的 Shell 异常退出不杀服务语义；不引入额外 IPC 框架 |
| 3 | Shell → WebView2 | WebView2 运行时内部消息/导航；不落业务数据 | 加载 UI、主题/窗口状态 | 同进程边界，无需新协议 |
| 4 | Gateway → BackendHost | 启动参数 + stdin/stdout JSON 行（文件操作/事件）、Job Object、退出码 | 启动/监督官方 CLI；受控文件操作；文件已关闭探测 | 保留现有安全边界；文件操作不暴露通用 shell |
| 5 | BackendHost → 官方 CLI | 启动参数/env（`BREC_COOKIE` 等）+ 回环端口；named pipe/控制台事件停止；Job Object 清理 | 提供录制核心进程 | 官方 CLI 不改造成嵌入库；进程隔离保护录制与产品层崩溃互不影响（Shell/Gateway 生命周期见下） |
| 6 | Gateway → 官方 CLI | 回环 HTTP（`/api/version`、房间/录制控制/配置/日志、GraphQL WS 代理）；Origin/host 精确匹配 | 状态查询、开始/停止/分段命令、官方配置同步 | 使用官方接口而非改 Core；Gateway 自己代理，UI 不直接调 |
| 7 | Gateway → Media CLI | `spawn(process.execPath, [media-cli, ...], {windowsHide, shell:false})`；stdin 关闭；stdout JSON/manifest；stderr 有上限 | 单次 Remux/修复；按队列串行 | 保留现有 CLI 单次模型与测试资产；队列与状态机在 Gateway，避免 Media CLI 管持久队列 |
| 8 | Gateway ↔ SQLite | 仅 Gateway 进程内打开连接；WAL、外键、busy_timeout；不跨进程共享 | 所有持久状态 | 单一写者避免锁竞争/损坏；备份用 SQLite 在线备份或停服务一致快照 |
| 9 | BackendHost → Core 日志 | stdout/stderr 捕获、有界、轮转、脱敏 | 诊断与 UI 日志 | 保留现有管道；不改官方日志格式，仅在 Gateway 侧结构化适配 |

**明确不存在的通道**：UI→Core、UI→BackendHost、UI→Media CLI、UI→SQLite、Shell→SQLite、Media CLI→SQLite、BackendHost→SQLite、Gateway→官方 CLI 进程创建（由 BackendHost 独占）、任何公网监听/上传。

## 4. 关键数据流

### 4.1 应用启动与接管

```text
用户启动 Shell
  → Shell 单实例检查
  → 读取 <runtime>/gateway-session.json：若存在且 gatewayPid 存活 → 接管已有服务（不重启录制）
  → 否则启动 Gateway 子进程（传入 --runtime-dir/--log-dir 等）
  → Gateway 取实例锁 → 启动/重连 BackendHost → BackendHost 启动官方 CLI（设置 Job Object、注入运行时 Cookie）
  → Gateway 打开 SQLite，执行迁移检查，恢复未完成任务（见 07），启动 RemuxQueue 调度器
  → Gateway 写 gateway-control.json（ACL）与 gateway-session.json → 就绪
  → Shell 加载 WebView2 → UI GET /api/v1/status + GET /api/v1/snapshot → 订阅 /api/v1/events
```

异常语义：

- **Shell 崩溃/被关**：不发关闭请求；Gateway、BackendHost、官方 Core 继续运行；下次启动 Shell 按 `gateway-session.json` 接管。既有实现与测试证据见 01、03。
- **Gateway 崩溃**：BackendHost 以网关 PID 监控为约束清理官方 CLI（现有监督语义），Gateway 重启后：SQLite 中 `recording` 活跃会话在启动恢复时关闭为 `interrupted` 历史（不伪装为完成）；未完成 Remux 任务进入恢复流程（07）。**不能**让 Gateway 崩溃后旧 Core 无人监管继续写入而产品失联。
- **BackendHost 崩溃**：Gateway 检测到并可在受限次数/退避内重启（现有 `gateway.js` `backendRestartMax=3`、10 分钟窗口、指数退避）；重启后通过官方 API 重新同步房间/会话，不伪造成功历史。

### 4.2 直播间添加/监控/录制

```text
UI POST /api/v1/rooms {roomId, autoRecord}
  → Gateway 校验（正整数、去重）
  → 调官方 CLI POST /api/room {roomId, autoRecord}
  → Gateway 写 LiveRoom（事务；platform_room_id 唯一）
  → 返回房间 DTO；事件 room.updated
开播检测/录制进行中：Gateway RecorderBridge 周期/事件读取官方房间状态（streaming、recording、recordingStats、ioStats）
  → 更新 LiveRoom 快照字段（不覆盖官方标题/主播名事实）
  → 开播/停播/录制开始/结束生成归一化事件与必要通知；活动会话与历史入库
手动开始/停止/分段：POST /api/v1/rooms/{id}/commands {command: "start"|"stop"|"split"}
  → Gateway 校验状态后调官方 CLI /api/room/{id}/{command}
  → 返回 202 + commandId（或 200 + 房间 DTO，按 06 契约）；UI 根据事件/刷新收敛状态
```

### 4.3 录制结束 → 自动封装（概要，详细见 07）

```text
RecorderBridge 观察到房间 recording=false（且对应会话/文件已关闭）
  → 等待稳定性门禁（默认：核心停止 + 无活动会话引用 + 文件 stat 稳定窗 + BackendHost 文件关闭探测通过）
  → ArtifactService 登记/确认源 MediaArtifact（role=original_segment, integrity 不猜）
  → RemuxQueue.enqueueAuto(sourceArtifactId)
      去重键检查（已存在排队/运行/验证/重试/中断/完成/失败任务均不重复新建）
      → 写 RemuxJob(state=Pending)（事务）
  → RemuxQueue 单 worker 取出 Pending（按创建时间/优先级 FIFO）
      → Running：Media CLI 单次 Remux（临时文件、-c copy）
      → Verifying：独立校验链（输出/流/时长/解码/源未变/哈希）→ 原子硬链接发布 → 再核对最终哈希
      → Completed：写 MediaArtifact(role=remux_output, sha256, integrity=verified)，通知 remux.completed
      → 失败：记录 error_code/exit_code/日志，按策略 Failed 或 RetryPending（见 07）
  → 所有状态变化写库 + 事件 remux.updated + 必要通知；UI 显示队列/状态/失败原因
```

### 4.4 媒体修复/手动 Remux

- 媒体修复与手动 Remux 都走统一 `RemuxJob`（`job_type=repair|remux`），由同一单任务队列串行执行，避免并发 FFmpeg 抢占磁盘/CPU 影响正在录制；媒体修复参数（`--audio allow`、容器选择等）由请求校验后固化进任务。
- 修复输出为目标文件旁边的新文件（沿用 `media-repair.js` 的 `.repaired-<timestamp>.mp4` 安全命名与禁止覆盖），源永不修改；完成后作为新 `MediaArtifact(role=repair_output)` 入库。

### 4.5 文件校验（checksumVerified 真实来源）

```text
用户在文件库点击“校验”或后台低优先级校验任务
  → Gateway 校验文件位于录制根内且不是活跃写入文件
  → 计算 SHA-256（可复用已有哈希，或读取文件流；大文件流式）
  → 写 artifact_verification（sha256, size, mtime, verified_at）到 SQLite
  → MediaArtifact.integrity_state=verified/failed；校验读取失败=missing/failed
  → UI 展示“未校验 / 已校验（SHA-256 前缀+时间）/ 校验失败”，统计真实数量
```

### 4.6 通知中心

- 领域事件（录制开始/结束/失败、Remux 完成/失败、磁盘空间低、Backend 重启、更新提示等）由 Gateway 服务写入 `Notification` 并发布 `notification.created` SSE；UI 通知中心读取未读列表，`POST /api/v1/notifications/{id}/read` 或 `read-all`；托盘提醒由 UI/Shell 在收到事件后触发系统通知（具体实现 Phase 4；本阶段只定义机制）。
- 通知消息只含安全路径摘要/房间标识/错误码与用户可读原因，不含 Cookie/Token/完整命令行敏感参数。

### 4.7 安装/升级/回滚/卸载

- 程序文件与数据目录保持分离（01 第 4 节）；安装器不执行数据库结构迁移；新版本首次启动由 Gateway 迁移器做 schema 升级，失败时保留旧程序与数据备份并进入可诊断状态。
- 升级前安装器调用/等待服务优雅停止；若程序仍在运行则拒绝升级（沿用现有策略）；应用回滚只恢复程序目录与快捷方式，不改数据；数据库回滚需使用升级前备份（由用户显式恢复至新目录或经批准流程），不静默覆盖。
- 备份脚本需包含 SQLite 数据库及 `-wal/-shm` 一致性处理（建议：优先调用 Gateway 的只读导出/checkpoint 或停服务后备份；备份 ZIP 保留逐文件 SHA-256 清单）；恢复仍默认只允许空目录、不覆盖。

## 5. 数据目录建议布局（[设计决策建议]）

在保持 0.5.1 现有默认根（`%DOCUMENTS%\BiliRecorder`）与兼容的前提下，Phase 1/2 目标：

```text
<数据目录>/
  recordings/                         # 原始录播（按现有官方目录习惯与房间目录；不移动旧文件）
    <房间目录>/...
  logs/
    gateway-*.log / gateway-backendhost-events.jsonl / gateway-backend-stdout.log
    media/<jobId>.log                 # Remux 作业日志（脱敏、单文件有上限）
  runtime/
    birecorder.db (+ -wal/-shm)       # 产品 SQLite（Phase 1/2 引入；文件名待 Phase 1 定）
    gateway-session.json              # 非秘密，Shell 发现
    gateway-control.json              # 秘密，ACL 仅当前用户
    credentials.dpapi                 # DPAPI 加密的 B 站 Cookie
    rooms.json / ui-settings.json     # 旧版遗留，仅迁移只读/备份；新版本不再双写
  backups/                            # 安装/数据备份（沿用现有位置约定）
```

约束：

- 旧数据目录中的 `recordings/`、`logs/`、`runtime/` 不被升级过程移动或删除；新增 DB 文件属于数据目录，必须纳入备份/恢复/诊断/卸载保留逻辑（卸载默认保留全部数据）。
- 数据根由启动参数 `--runtime-dir` 决定（`ui-adapter.js:129-131` 当前为 `<runtime-dir>/recordings`）；SQLite 与旧 JSON 同处 runtime 目录，确保相对路径解析与现有安装器备份覆盖范围一致；若未来允许自定义存储路径，必须只允许绝对本地路径、禁止 UNC/重解析点并迁移后校验，Phase 1 仅保持默认/现有校验策略，不扩大攻击面。

## 6. 安全模型沿用与扩展

- 沿用现有：仅绑定 `127.0.0.1`；Host/Origin 精确校验；API 需要 token；状态变更（POST/PUT/PATCH/DELETE）需要 CSRF；WebSocket 需要 Cookie token + 协议 + 路径 `/graphql`；CSP/nonce 静态资源；文件操作仅经 BackendHost 沙箱和录制根限制；秘密文件 ACL；日志脱敏；`BREC_COOKIE` 不进入 config/日志。
- 新增要求：
  - `/api/v1/events` SSE 与 API 同等认证；不把 token 放在 URL 查询串。
  - SQLite 文件权限限定当前用户；不向任何远程地址发送数据；错误响应不回显秘密或绝对敏感路径（可按 `details` 提供受控字段）。
  - Remux/修复路径解析拒绝符号链接/重解析点/越界路径；临时文件与最终文件均限定在录制根/明确允许的子目录；输出文件名禁止覆盖，遇到同名生成安全后缀。
  - 诊断导出需用户主动触发，内容写入选定目录；导出文件不含秘密文件；导出前展示包含的内容类别。

## 7. 部署与运行时组成（V1 建议）

- 发布包继续包含：自包含 Shell（.NET 8）、Gateway（Node 运行时与 node_modules 精简体）、BackendHost（.NET 8）、官方 CLI/Core（net8.0）、官方 Web 程序集、Vue 静态资源、Media CLI、FFmpeg/FFprobe、许可证与 notices。
- SQLite 引擎选择需在 Phase 1 冻结：优先评估 Node 内置 SQLite（需确认随包 Node 版本支持与稳定性）或经许可审查的原生绑定；无论选型如何，**不得在 Phase 1 未经负责人批准安装新依赖**——Phase 0 不安装；Phase 1 若需依赖变更，先提交依赖/许可证/打包影响说明与回滚方案，再经批准执行。
- 不新增公网服务、云依赖或付费资源；更新检查（若未来实现）必须可选且明确隐私说明，V1 不默认联网检查更新。

## 8. 架构验收清单（目标架构定版标准）

- [ ] 每个职责只有一个归属进程/模块：录制→Core；进程监督/文件操作→BackendHost；生命周期→Shell；产品状态/队列/API→Gateway；展示→Vue UI；媒体单次处理→Media CLI；安装→安装器。
- [ ] 依赖单向：UI→Gateway；Shell→Gateway；Gateway→BackendHost/Media CLI/官方 CLI/SQLite；BackendHost→官方 CLI；无循环、无 UI 直连 Core/DB、无 Media CLI 直连 DB。
- [ ] 录制核心未被重写：Core 改动仍仅 2 个本地提交；生产基线锁定官方 `v2.20.0`。
- [ ] 崩溃隔离：Shell 崩溃不停止服务；Gateway 崩溃由 BackendHost 清理 Core 且重启后不伪造 Completed/历史；Remux/校验崩溃可恢复。
- [ ] 数据保护：原始文件不被覆盖/删除；临时输出/失败产物可追踪；回滚/备份覆盖新 DB 文件。
- [ ] 与 01 基线、02 上游策略、03 模块取舍、05 数据模型、06 接口契约、07 状态机、08 UI 规范、09 阶段计划、10 验收标准一致。