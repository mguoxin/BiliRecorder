# 07 自动封装（媒体 Remux）状态机设计

- 日期：2026-12-28
- 状态：[设计决策建议]（D5 的落地设计；Phase 2 实施，Phase 0 不写代码）
- 术语边界：本文的“封装”仅指**媒体封装/Remux**——将录制生成的原生容器（典型 FLV）不重新编码地转为更适合播放/归档的容器（优先 MP4，必要时 MKV），或对损坏媒体生成新的修复输出。**不指安装包打包/Setup/EXE 封装**；安装与升级见 03/09/Phase 5，不进入 `RemuxJob`、不使用 FFmpeg、不走本状态机。

## 1. 设计要求（D5 逐条映射）

| D5 要求 | 本设计落点 |
| --- | --- |
| 自动 Remux，优先不重新编码 | 只允许 `-c copy` / stream copy；不运行任何编码器（除非负责人另行批准转码，V1 不提供）；容器选择见 4 |
| 持久化单任务队列 | `remux_jobs` 表 + Gateway 单 worker；所有状态先写库再行动；重启恢复 |
| 默认同时执行一个封装任务 | `remux.concurrency=1`；调度器同一时刻最多一条 `Running/Verifying`；其余排队 `Pending` |
| 始终保留原始录播文件 | 源只读；输出新文件；禁止覆盖；失败/取消/完成均不删除源；仅用户显式回收站可删除文件（且受活动任务保护） |
| 失败可恢复、可重试 | `Failed`（带 `error_code`/日志）+ `POST .../retry`；可重试错误自动进入 `RetryPending`，超限后 `Failed`；手动重试复用同任务、递增 attempt |
| 完整性验证 | 独立 `Verifying`：输出存在/非空/大小稳定、FFprobe 流/时长/编码检查、全流解码、源哈希前后未变、输出 SHA-256、最终发布后哈希复核；**退出码 0 不等于成功** |
| 防止重复任务 | `dedupe_key UNIQUE` + 入队前查询 + 单活动索引 + 幂等 `requestId`；自动任务对同一源只存在一个未取消作业 |
| 软件重启后恢复未完成任务 | 启动恢复：`Running/Verifying` 先记 `Interrupted`，检查已提交输出/临时文件后决定 `Completed`/`RetryPending`/`Failed`；`Pending` 继续排队；`RetryPending` 到期恢复 |
| 不得影响正在进行的录制 | 队列默认串行且低优先级；录制开始/进行中不做重操作；只在录制结束并确认文件关闭后自动入队；FFmpeg 进程 `windowsHide`、CPU/IO 低优先级（Phase 2 可配置 `nice`/Windows 优先级）；磁盘空间预检；与录制文件不同路径的修复/手动任务也串行让路；若可用空间低于安全阈值暂停自动队列并通知 |

## 2. 完整状态与含义

```text
                         ┌──────────────┐
           enqueue ───▶  │   Pending    │
                         └──────┬───────┘
                    worker claim │
                                 ▼
                         ┌──────────────┐   remux 进程退出/初步验证进入  ┌────────────┐
                         │   Running    │ ───────────────────────────▶ │ Verifying  │
                         └──────┬───────┘                              └─────┬──────┘
                    错误/超时/取消│                                        │校验+原子发布+复核通过
                                 │                                        ▼
               可重试且未超限 │ 不可重试/超限     ┌────────────┐     ┌──────────────┐
                              ▼                   │  Completed │ ◀── │  (最终发布)   │
                       ┌──────────────┐           └────────────┘     └──────────────┘
                       │ RetryPending │──到期────▶ Pending
                       └──────┬───────┘
                              │重试次数超限/不可恢复/源缺失
                              ▼
                         ┌──────────────┐   用户 retry    ┌──────────────┐
                         │    Failed    │ ──────────────▶ │ RetryPending/Pending
                         └──────────────┘                 └──────────────┘

     Running / Verifying / RetryPending（或 Pending 在少见迁移中） --进程重启/崩溃--> Interrupted
     Interrupted --恢复判定：已安全发布且复核通过--> Completed
                 --未发布且可重试--> RetryPending（默认自动一次恢复尝试）
                 --不可重试/超限/源缺失--> Failed
     Pending / RetryPending / Interrupted --用户取消--> Cancelled（Running/Verifying 的取消按第 6 节处理）
     Completed / Failed / Cancelled 为终态（Failed 可经 retry 重新进入活动态；Cancelled 可经 retry 创建新尝试）
```

| 状态 | 含义 | 是否占用执行槽 | 允许的下一状态 | 时间字段 |
| --- | --- | --- | --- | --- |
| `Pending` | 已持久入队，等待单 worker 领取 | 否（排队） | `Running`；用户取消 → `Cancelled`；服务关闭/异常迁移不直接改（保持 Pending 下次继续） | `created_at`；`started_at` 为空 |
| `Running` | 已启动 Media CLI（Remux/修复）子进程，正在写临时输出 | 是 | `Verifying`；失败 → `RetryPending` 或 `Failed`；取消成功 → `Cancelled`；进程中断 → 启动后 `Interrupted` | `started_at` 首次执行时间；`updated_at` |
| `Verifying` | 子进程返回后/独立校验阶段：检查输出、流/时长、解码、源未变、哈希；随后原子发布并复核 | 是（仍占用唯一槽） | `Completed`；失败 → `RetryPending`/`Failed`；中断 → `Interrupted`；极端取消（未发布前）→ `Cancelled` | `verified_at` 仅成功时写 |
| `Completed` | 输出已原子发布并复核通过，`output_artifact_id` 已写入；源未被修改 | 否 | 终态 | `finished_at` |
| `Failed` | 尝试失败且不自动重试/重试超限/不可重试错误；保留错误码、日志、可保留临时证据 | 否 | 用户 `retry` → `RetryPending`（或直接 `Pending`）；`cancel` 不允许（终态失败不可取消；用户可忽略） | `finished_at` |
| `RetryPending` | 等待重试时间或用户重试已批准，尚未占用执行槽 | 否 | 到期 → `Pending`；重试次数超限 → `Failed`；用户取消 → `Cancelled`；进程重启保持 RetryPending（若 `next_attempt_at` 已过则启动后可调度） | `next_attempt_at` |
| `Interrupted` | 上次进程生命周期中任务处于 Running/Verifying（或恢复流程发现），运行被进程退出/崩溃/强制关闭打断；**它本身不是失败终态**，用于保留现场并做恢复判定 | 否 | 恢复判定：`Completed`（核查已发布产物且复核通过）、`RetryPending`、`Failed`、或用户 `Cancelled` | 启动恢复时写 `updated_at`/`finished_at`（若终态） |
| `Cancelled` | 用户明确取消且未发生最终发布；已生成临时产物按策略保留/隔离，不作为输出 | 否 | 可通过手动 `retry` 重新开始（作为新尝试，`attempt_count` 递增；或 UI 创建新请求——Phase 2 冻结一个语义，本设计推荐 retry 复用同 row） | `finished_at` |

### 2.1 状态转换守卫表

| 从 → 到 | 触发 | 守卫条件 | 副作用/事件 |
| --- | --- | --- | --- |
| `— → Pending` | `enqueueAuto`/`enqueueManual` | 源 artifact 已登记且非活跃录制；去重键检查通过/无冲突；磁盘空间预检达到最低余量；自动封装开启（自动入队时） | 插入 `remux_jobs`，`state=Pending`；发 `remux.updated` |
| `Pending → Running` | worker 领取 | 单槽空闲；`next_attempt_at` 为空或已到期；源文件存在且不是活跃录制文件；关闭门禁仍通过（重检）；未取消 | `attempt_count += 1`、`started_at` 首次写、`version += 1`；创建临时路径与日志；启动 Media CLI（windowsHide） |
| `Running → Verifying` | 子进程退出（exit code 0 且 summary 表明 remux 完成） | 临时输出存在且非空；未收到取消（若已取消，按取消流程处理，不得进入完成路径） | 进入 `Verifying`，写 `version += 1`；开始独立验证 |
| `Running → RetryPending/Failed` | 子进程非零退出/超时/取消/输出缺失等 | 错误分类为可重试且 `attempt_count < max_attempts` → RetryPending；否则 Failed；用户取消 → Cancelled | 写 `error_code/error_message/last_exit_code`，保留日志/临时证据；`next_attempt_at` 按退避计算 |
| `Verifying → Completed` | 全部校验通过并原子发布成功、最终哈希复核通过 | 完整验证链通过（第 5 节）；源未变；最终文件存在且哈希与临时输出一致；输出 artifact 行已写入 | 写 `output_artifact_id`、`verified_at/finished_at`、`version += 1`；写输出 `MediaArtifact(role=remux_output, integrity_state=verified, sha256=..., verified_at=...)`；创建成功通知；发事件 |
| `Verifying → RetryPending/Failed` | 验证失败/原子发布冲突/临时文件异常/源变化 | 错误分类可重试且未达 `max_attempts` → RetryPending；否则 Failed；若“目标已存在”永不覆盖（见 5.5） | 保留失败临时文件/日志；如果是已发布但复核失败（极罕见），记录 `COMMIT_VERIFY_FAILED` 并保留最终路径现场，转 Failed 并通知高优先级，不自动删除已发布文件 |
| `RetryPending → Pending` | 定时触发或启动到期扫描 | `next_attempt_at <= now`；非取消；未超过 max_attempts | 清 `next_attempt_at`，发 `remux.updated` |
| `Pending/RetryPending → Cancelled` | 用户 cancel | 用户有权限（当前单用户桌面会话） | 写 `finished_at`、`error_code='USER_CANCELLED'`；清理/保留临时文件见 6；通知可选 |
| `Running/Verifying → Cancelled` | 用户 cancel 且尚未发布最终产物 | 子进程已确认退出/强杀完成；未发布到最终路径；若已发布则不得 Cancelled（转 Completed 或 Failed 按复核） | 记录用户取消；保留日志/临时文件（或隔离） |
| 启动恢复 `Running/Verifying → Interrupted` | Gateway 启动发现非终态任务 | 找不到对应存活 worker（同实例锁保证无其他 Gateway）；先写 Interrupted 保留现场 | 再执行恢复判定（第 7 节），不在未核查前直接 Completed/Failed |
| `Interrupted → Completed` | 恢复发现输出已发布且通过复核 | 最终路径文件存在、与 manifest/预期输出匹配、通过验证链（可复核哈希）、输出 artifact 已登记或可登记；源未变 | 补写 output_artifact/verified_at/finished_at；不重跑 Remux；发完成通知（避免重复通知按 dedupe） |
| `Interrupted → RetryPending` | 恢复发现未完成且可重试 | 重试次数/恢复次数未超限；源文件存在；临时文件可清理/隔离；无目标冲突 | 清临时路径、`next_attempt_at=now`（或短延迟），后续走 Pending→Running |
| `Interrupted → Failed` | 恢复判定不可重试/超限/源缺失/输出损坏 | 记录 `error_code`（`PROCESS_INTERRUPTED`/`OUTPUT_VERIFY_FAILED`/`SOURCE_MISSING` 等） | 保留证据与日志；通知失败 |
| `Interrupted → Cancelled` | 用户在恢复前/后取消 | 未发布 | 同取消 |
| `Failed/Cancelled → RetryPending` | 用户 retry | 用户显式触发；`attempt_count < max_attempts`（允许用户提高一次上限？V1 不允许超过 max_attempts=3 自动值；手动重试可重置 retry 预算但需记录 `manual_retry`，Phase 2 冻结；推荐：手动 retry 不限制自动 max_attempts，但每次仍受磁盘/源检查）；源存在且非活跃 | 递增 attempt 在下次 Running 时；清 error；`next_attempt_at=now`；保留原日志/历史尝试记录（追加） |

> 非法转换一律由服务层拒绝（`409 INVALID_STATE_TRANSITION`），不得通过 API 直接改状态；数据库 `CHECK` 保证枚举合法。

## 3. 入队条件与去重

### 3.1 自动入队条件（全部满足）

1. `remux.auto_enabled=true`（默认开启，Q5 待确认）。
2. 存在一条 `RecordingSession` 活动会话对应结束事件，且对应源录制文件已登记或可被确认登记为 `original_segment`（`source='core_event'`）。
3. **录制结束确认 + 文件关闭门禁通过**（第 4 节）：核心报告录制停止；没有同房间活动会话引用该文件；文件连续稳定采样通过；BackendHost 只读关闭探测通过（若探测实现不可用/超时，视为未确认，延迟重试而非放行）。
4. 源文件大小 > 0、为普通文件、位于录制根内、非符号链接/重解析点；源 `integrity_state != 'missing'`。
5. 源未处于任何 `Running/Verifying` 任务的源路径；不存在同一 `dedupe_key` 的任务（任何状态，除用户显式删除记录——本设计不提供删除记录）。
6. 磁盘余量预检：目标同卷剩余空间 ≥ 预估输出大小 + 安全余量（例如 max(源大小, 512 MiB) 可配置；若无法准确估算则至少不小于源文件大小）。不足时：通知 `disk_low`（去重），不创建任务或保持等待（推荐：不创建任务，待空间恢复后由调度扫描触发；或者创建 `Pending` 但因空间不足不领取——V1 推荐不创建，避免大量积压，但需记录待处理提示/通知；Phase 2 冻结）。
7. 输出容器可确定（根据源流探测：MP4 兼容→MP4；否则 MKV；不需要重新编码）。

### 3.2 去重键（dedupe_key）

- 自动任务：`auto:v1:{source_artifact_id}:{source_size}:{source_mtime_utc}:{container_policy_version}` 的 SHA-256 或直接可读字符串（长度可控用哈希）。`container_policy_version` 例如 `auto-v1`。
  - 同一源在未变化前提下多次事件/扫描重复触发 → 同一 `dedupe_key`，`UNIQUE` 约束 + 入队查询返回已有 job，不新建。
  - 源文件大小/mtime 变化（同一 artifact 重新写入？录制文件不应变；若变化可能为不同内容）→ 新键；但旧 artifact 校验/路径记录会先失配，需人工处理，避免误封装；自动路径只在原生录制结束文件不变时产生。
- 手动 Remux：请求幂等键 `requestId`；`dedupe_key = manual:{requestId}`；相同 `requestId` 重放返回同 job；新的用户点击（新 requestId）若同源已有非终态/已完成任务，接口返回 `409 JOB_EXISTS`（带已有 job）或需显式 `forceNew=true`（仅允许生成不同输出路径，不覆盖；V1 默认禁止 force，避免误操作；Phase 2 冻结）。
- 修复任务：`dedupe_key = repair:{requestId}`；同一 requestId 幂等；不同 requestId 每次创建新修复输出名（`.repaired-<timestamp>` 禁覆盖），不复用旧文件。
- 所有 `dedupe_key` 全表唯一（见 05）。不建议只对活动状态唯一，因为已完成/失败的同一源自动任务若已存在，再次自动触发不应重复封装（防止每次轮询重复）；用户要重试应操作已有任务。

## 4. 录制结束确认、文件锁与容器决策

### 4.1 录制结束确认（RemuxGate）

自动 Remux 绝不与录制写文件并发。`RemuxGate` 检查顺序：

1. **核心状态**：`RecorderBridge` 观察到该房间官方状态 `recording=false`，且对应 `RecordingSession` 已进入 `stopping/completed`；若房间仍在录制或会话活动 → 不入队。
2. **无活跃引用**：源路径没有被任何 `state IN ('starting','recording','stopping')` 的会话当前分段引用；活动会话的最新分段文件始终排除；官方 Core 若在 `recording=true` 期间轮转到新分段，旧分段可能已关闭但本设计 V1 仍等整体录制结束（或仅在明确 Core 事件表明旧段结束后允许——Phase 2 可优化为“分段结束事件 + 关闭探测”触发每段封装；默认先以录制会话结束为主，以降低风险）。
3. **文件稳定窗口**：对源文件至少 3 次采样（间隔约 1–2s，总窗口默认 ≥5s，`remux.stability_ms`），`size_bytes` 与 `mtime_utc` 完全不变，且 size > 0。
4. **拒绝其他写者（文件锁探测）**：调用 BackendHost `file-closed-check`（见 06 6.1）：用 `CreateFileW(GENERIC_READ, FILE_SHARE_READ)` 只读打开目标；若返回 sharing violation（其他进程仍以写方式持有）→ 未关闭，等待下一轮重试（不占队列）；若文件不存在/重解析点/拒绝访问 → 安全失败/等待人工，不自动入队。
5. **状态更新**：上述全部通过后，把对应分段 artifact 的 `integrity_state` 保持/设为 `unverified`（不是 verified；尚未哈希），并写入/确认 `history_id/session_id`，然后入队。
6. 如果等待超过阈值（例如 60s 仍未关闭）：不强行封装；记录诊断事件 `remux.gate_deferred` 与原因；可设置稍后重试（由 RecorderBridge 去抖队列），避免每轮都重复入队。

> 实现说明：如果 Phase 2 初始版本暂未实现 BackendHost 关闭探测，必须保留稳定性窗口并显式在实现记录中说明降级；**但按 D5 最终验收必须实现该探测或等价的写冲突检测**，不能只用 `recording=false` 或 mtime 稳定作为唯一安全证据。

### 4.2 容器与编码决策

| 源流情况 | 输出容器 | 条件 |
| --- | --- | --- |
| 视频 H.264/HEVC + 音频 AAC/MP3（常见 FLV） | MP4（可加 `-movflags +faststart`，与现有 media-cli `remux.mjs:250` 一致） | MP4 muxer 接受所有流；否则回退 MKV |
| 视频/音频为 MP4 不兼容编码组合（如 VP6、部分 PCM、未知流） | MKV | Matroska 通常可容纳；尝试 MP4 探测失败后改用 MKV，不转码 |
| 仅音频（无视频） | 按策略拒绝自动封装（`NO_VIDEO`）或 MKV/MP4 音频；V1 自动任务要求存在视频流（沿用 `remux.mjs` `requireVideo`），修复任务可 `--audio allow/reject` 单独配置 | 不转码 |
| 无音频 | 允许 `--audio allow`（沿用现有默认自动任务推荐 `allow`，不因无音频判定失败；`require` 仅用于明确要求场景） | 不转码 |

- 编码参数固定为 stream copy：`-map 0:v? -map 0:a? -map_metadata 0 -c copy`（现有 `remux.mjs:245-251`）；禁止添加编码器参数、滤镜或重采样。
- 输出命名：
  - 自动：`<源文件去扩展名>.remux.<ext>`；若已存在，依次 `<stem>.remux-1.<ext>`、`-2`… 绝不覆盖（`source = foo.flv` → `foo.remux.mp4`）。
  - 修复：沿用 `media-repair.js`：`<stem>.repaired-<timestamp>.mp4`（Phase 2 可统一命名策略但保持禁覆盖）。
  - 由 Gateway 在入队/运行前计算并写入 `final_path`（同目录），保证 UI 可见目标、防重复；Media CLI 以禁覆盖模式执行。

## 5. Running → Verifying → Completed 的完整校验链

**总原则：FFmpeg 退出码 0 绝不能直接判成功。**

### 5.1 Running 阶段

- Gateway 在 `BEGIN IMMEDIATE` 事务内领取任务并写 `Running`、`attempt_count += 1`、`started_at`、临时路径（同目录）：
  - 临时命名沿用 media-cli：`.<operationId>.tmp.<ext>`，`operationId` 为任务 ID（或 `jobId-attemptN`），位于最终输出同目录，保证与最终文件同卷以支持原子硬链接发布。
  - 启动 `media-cli.mjs remux <source> <finalPath> ...`（windowsHide、shell:false、stdin ignore、stdout/stderr 上限、超时默认 10 分钟可配置；实际 media-cli 内部生成临时文件并自行原子发布——Gateway 不能重复发布/重命名）。
- 关键：当前 `remux.mjs` 自身会在验证通过后做同目录硬链接原子发布（`atomicPublish`）并输出 manifest；Gateway 的 `Verifying` 阶段要**独立复核** manifest 与输出文件，而不是仅信 summary；Phase 2 需要确定“发布发生在 media-cli 内，Gateway 复核最终文件”还是“media-cli 只写临时文件，Gateway 校验后发布”。推荐**保留 media-cli 现成原子发布能力**（已有媒体保护测试），同时将其内部验证结果与 Gateway 的独立校验分为两个层次：
  1. Media CLI 内部校验（现有 `remux.mjs` 已实现：`requireVideo`、`applyAudioPolicy`、`assertTracksPreserved`、探针/解码检查、SOURCE_CHANGED、OUTPUT_SIZE_UNSTABLE、临时输出哈希、`fsync`、硬链接发布、最终哈希核对——见 `remux.mjs:22-70,230-357`）；
  2. Gateway `Verifying`：在子进程成功退出后，对 `finalPath`/manifest 做**独立复核**（FFprobe 流/时长/编码、全流解码、源文件 stat/hash 未变、输出 SHA-256 与 manifest 一致、文件大小稳定）。若复核失败但文件已发布：标记 `Failed`（`COMMIT_VERIFY_FAILED`），保留输出文件与 manifest 作为现场，不自动删除、不覆盖源，通知用户人工检查；不得伪报 Completed。
- 进程进度：Media CLI 若增加 `--progress-json` 输出阶段/进度行，Gateway 读取并更新 `RemuxJob.progress`（可选；不强制要求百分比，未知则 `percent:null` 显示不确定进度条）；不得把估算值当真实进度。

### 5.2 Verifying 阶段（独立验证清单）

全部条件为“与（AND）”，全部通过才可写 Completed：

| # | 检查 | 方法/阈值 | 失败错误码 |
| --- | --- | --- | --- |
| V1 | 子进程成功状态 | exit code = 0 且最终 JSON `status === 'succeeded'`；否则不进入 Verifying | `FFMPEG_FAILED` / `PROCESS_EXIT` |
| V2 | 最终输出存在且为普通文件、非重解析点、在录制根/目标目录内 | `lstat/realpath` 检查 | `OUTPUT_MISSING` / `OUTPUT_UNSAFE_PATH` |
| V3 | 大小 > 0 且与 manifest/临时记录一致；采样期间 size/mtime 不变 | stat + 稳定采样（≥2 次） | `OUTPUT_EMPTY` / `OUTPUT_SIZE_UNSTABLE` |
| V4 | 容器/流完整：FFprobe 能解析；至少 1 条视频流；视频/音频流数量与源一致（不丢流不添流） | FFprobe JSON；对照源 probe | `OUTPUT_PROBE_FAILED` / `TRACKS_MISMATCH` |
| V5 | 编码未变化：输出各流 codec 与源对应流一致（证明未重新编码） | FFprobe 或 manifest `transcode:'forbidden'` + 实际 codec 对照 | `TRANSCODE_DETECTED` |
| V6 | 时长一致：输出时长与源时长差值在容差内（建议 `abs(out-src) <= max(1000ms, 1% * src)`；短片段按 250ms 下限；Phase 2 用真实样本标定，不能因正常 FLV 尾部差异误报） | FFprobe format duration / stream duration | `DURATION_MISMATCH` |
| V7 | 全流完整性：`ffmpeg -v error -xerror -i <output> -map 0 -f null -` 退出码 0 且无 decode error（验证完整解码/解复用到所有流；不输出文件） | FFmpeg null demux/decode（与现有 `remux.mjs:277-308` 检查对齐并扩展全流） | `OUTPUT_VERIFY_FAILED` |
| V8 | 源文件保持不变：存在、大小/mtime 与开始前一致；如开始前已计算哈希则前后 SHA-256 一致（现有 media-cli 有来源前后哈希，`remux.mjs:326-332`） | stat + hash 对比 | `SOURCE_CHANGED` / `SOURCE_MISSING` |
| V9 | 输出 SHA-256 计算并持久化：Gateway 独立计算（或核对 manifest 并用独立实现复核），与 manifest 中 `output.hash` 一致 | 流式 SHA-256 | `OUTPUT_HASH_MISMATCH` |
| V10 | 最终路径核验：路径存在、未覆盖既有文件（发布前目标不存在，硬链接不覆盖）；发布后最终文件哈希 == 已验证输出哈希、大小一致 | 见 5.3 | `FINAL_HASH_MISMATCH` / `TARGET_EXISTS` |

> 说明：现有 `remux.mjs` 在 `Verifying` 内部已经完成若干检查（如完整解码、源前后 hash、最终 hash 核对、硬链接发布）。Phase 2 需逐项对照现有实现（`remux.mjs:230-357` 与 `media.test.mjs`），把缺失项补齐（如流数量/时长容差/全流覆盖），并让 Gateway 独立复核最终文件，而不是依赖 media-cli 单方自证。若某项现有已满足，写入实现对照表并复用测试，不重复造轮子。

### 5.3 最终原子提交（不覆盖、不半成品）

现有 `remux.mjs:57-70,336-357` 的原子发布机制：

1. 验证临时文件完成后，`fsyncFile(tempPath)`。
2. `fs.linkSync(tempPath, finalPath)`：同卷硬链接，Windows 上等价原子且**不覆盖**已存在目标（若目标已存在抛 `EEXIST`；绝不使用会覆盖目标的 rename）。若文件系统不支持硬链接 → 安全失败，保留临时文件并报错（不改成覆盖式 rename）。
3. 发布后重新计算 `finalPath` 的 SHA-256 与大小，必须与临时输出验证值一致；写入 manifest `validation.finalHash=true`。
4. 移除临时文件名（unlink temp），验证最终文件仍在；若临时名清理失败仅记录 warning，输出已发布不回滚。
5. Gateway 在复核 V1–V10 全部通过后，在**一个数据库事务**中：更新 `media_artifacts` 输出行（`canonical_path/final_path/.../sha256/verified_at/integrity_state='verified'`）→ 更新 `remux_jobs.state='Completed', output_artifact_id, verified_at, finished_at, version+1` → 写完成通知 → 提交事务 → 发 SSE/托盘通知。若事务失败：输出文件已存在但任务未标 Completed，重启恢复会通过文件/manifest 核对将其归为 `Completed` 或 `Failed`，不会重复覆盖。

### 5.4 目标已存在/同名冲突

- 运行前与发布前都检查目标不存在；若同名文件已存在（用户已手动生成/另一个任务/历史残留）：**绝不覆盖**；Gateway 在选目标名时递增安全后缀（`.remux-1.mp4` 等）或报错 `TARGET_EXISTS` 由用户处理。自动任务优先自动选取不冲突后缀，保持源不变；Media CLI 本身仍以 `EEXIST` 安全失败兜底。

## 6. 失败分类、重试策略与取消

### 6.1 错误分类

| 类别 | 示例错误码 | 是否自动重试 | 说明 |
| --- | --- | --- | --- |
| 可恢复瞬时/资源类 | `LOCK_BUSY`、`TARGET_EXISTS`（仅因同名冲突且可换名）、`ENOSPC`（磁盘已满，等待空间后）、`EBUSY`、`FFMPEG_TIMEOUT` 且 attempt 未超限 | 是（RetryPending），带退避；`ENOSPC` 延迟较长并通知 `disk_low` | 退避建议：第 1 次 5–10s，第 2 次 30s，第 3 次 2–5 分钟；具体常量 Phase 2 定并可配置；总尝试 ≤ `max_attempts`（默认 3） |
| 输入/内容类（不可自动修复） | `SOURCE_MISSING`、`SOURCE_CHANGED`、`NO_VIDEO`、`UNSUPPORTED_CODEC`、`TRACKS_MISMATCH`、`OUTPUT_VERIFY_FAILED`、`DURATION_MISMATCH`、`TRANSCODE_DETECTED`、`OUTPUT_EMPTY`、`OUTPUT_SIZE_UNSTABLE` | 否（直接 Failed） | 自动重试不会改变结果；需用户检查源/重新定位或手动修复；保留日志/manifest |
| 系统/配置类 | `FFMPEG_MISSING`、`MEDIA_CLI_NOT_FOUND`、`PERMISSION_DENIED`、`OUTPUT_UNSAFE_PATH` | 否（Failed，通知诊断） | 配置/安装问题；多次自动重试无意义 |
| 进程生命周期 | `PROCESS_INTERRUPTED` | 恢复时允许一次自动恢复尝试（作为 RetryPending），受 max_attempts 约束 | 用户关闭应用/崩溃；见第 7 节 |
| 用户操作 | `USER_CANCELLED` | 否 | 终态 Cancelled；手动 retry 可重新尝试 |

> 具体错误码映射表在 Phase 2 随 Media CLI 改动冻结并测试；不要求本阶段列出全部底层 errno；但状态机必须通过统一 `classifyError()` 决定 `RetryPending` vs `Failed`，不允许各处随意判断。

### 6.2 重试规则

- 自动重试次数上限 `max_attempts=3`（`attempt_count` 包含首次运行；即最多运行 3 次）。
- Retry 时保留原 job ID、源 artifact、日志；追加尝试记录（日志行/单独 `attempt` 字段可在 Phase 2 扩展，schema 可加 `job_attempts` 表但非必须；至少保留每次 `error_code/exit_code` 最近值 + 日志完整）。
- 手动重试：
  - 仅 `Failed` / `Cancelled` 可调用；若 `attempt_count >= max_attempts`，允许手动重试一次？为避免无限重试/用户困惑，推荐手动重试不自动受 `max_attempts` 限制，但每次仍需满足源存在、磁盘空间、关闭门禁，并在 UI 明确“手动重试”由用户触发；`attempt_count` 继续递增；最大手动重试次数可限制 10 次/小时以防循环，但非必须。Phase 2 冻结并在接口契约写明。
  - 重试前重新 preflight：源存在/未变/活跃检查/磁盘空间/同名冲突处理。
- 取消：
  - `Pending`/`RetryPending`/`Interrupted`：立即 `Cancelled`，无需子进程操作。
  - `Running`：设置取消标记，向子进程发终止（Windows 进程树 kill），等待退出（超时强制）；检查最终文件是否已发布：若未发布 → `Cancelled`；若已发布且复核通过 → 按实际结果 `Completed`（不谎报取消）；若已发布但复核失败 → `Failed`（`COMMIT_VERIFY_FAILED`）。
  - `Verifying`：同上，只有在最终原子发布前可取消；一旦发布发生，按 V10 结果决定 Completed/Failed。

## 7. 进程中断与重启恢复

### 7.1 启动恢复流程（Gateway 启动、schema 迁移后、Remux worker 启动前）

1. 事务扫描 `state IN ('Running','Verifying')` 的任务：
   - 写 `state='Interrupted'`、`error_code='PROCESS_INTERRUPTED'`、`error_message='上次运行被进程退出中断'`、`updated_at=now`、`version+1`；保留 `temp_path/final_path/manifest_path/log_path/started_at/attempt_count`。
   - 发恢复审计日志与（可选）通知。
2. 对每个 `Interrupted` 任务执行恢复判定（同一事务序列 + 必要文件 I/O 在事务外完成再更新）：
   - **A. 最终输出已发布且可信**：`final_path` 存在、对应的 manifest 存在且 `phase='completed'`（或等价）/ `output.hash` 存在，并且：独立 FFprobe/解码复核通过、哈希与 manifest 一致、大小稳定、源仍存在未变（stat 对比；若之前 start 前 hash 已知则比对哈希）。→ 登记/更新输出 `MediaArtifact(role=remux_output, integrity_state='verified', sha256=finalHash, verified_at=now)`（若已存在同 path 则核对/复用），更新 job `state='Completed', output_artifact_id, verified_at, finished_at, error_code=NULL, error_message=NULL`；通知需按 `dedupe_key='remux_completed:<jobId>'` 去重，防止重启前已通知过重复。
   - **B. 未发布但可恢复重试**：`final_path` 不存在或不是成功产物；`attempt_count < max_attempts`；源存在且未变（检查 stat/hash 与关闭门禁）。→ 处理遗留临时文件：若存在 `temp_path`，将其隔离/改名保留为证据（不当作输出、不删除源；清理失败记录日志仍可继续）或仅删除确认属于本任务的临时文件（推荐：`Interrupted` 时保留临时文件并记录；恢复重试前将其重命名到 `runtime/quarantine/remux/<jobId>/` 或同目录 `.interrupted-<timestamp>`，避免占用目标名；是否清理可配置，但**删除范围仅限确认可再生的临时文件且绝不触碰源/最终输出**）。清 `temp_path`，设 `state='RetryPending'`、`next_attempt_at=now`（或短延迟）、`error_code='PROCESS_INTERRUPTED_RETRY'`，由调度器继续。若 `attempt_count >= max_attempts`：转 `Failed`（`error_code='PROCESS_INTERRUPTED'`）。
   - **C. 目标冲突/源缺失/输出损坏**：`final_path` 存在但校验失败或源缺失/已变 → `Failed`，保留文件与 manifest 作为现场，不自动删除，通知 `remux_failed`。
3. `Pending` 保持 `Pending`；`RetryPending` 若 `next_attempt_at` 已过可立即调度，否则保留；`Interrupted` 若因某种异常未在启动流程处理（如恢复中再次崩溃），下次启动重新执行 1–2（幂等：状态已是 Interrupted，仍可继续判定；需要记录 `recovery_count` 防止无限循环，可在 Phase 2 在 job 上加 `recovery_count` 或复用 `attempt_count`）。
4. 重启后 worker 才启动；恢复期间 `/api/v1/status` 返回 `remux.workerState='recovering'`，UI 队列显示“正在恢复中断任务”，不显示为已完成。

### 7.2 优雅关闭（用户退出应用/升级）

- Gateway 收到关闭请求：停止领取新任务；若当前有 `Running/Verifying`，尝试在超时内完成；否则终止 Media CLI 子进程并将任务状态收敛为 `RetryPending`（若操作是正常关闭且可重试）或保持数据库状态与临时证据，重启按 7.1 恢复。**优雅关闭不应标 Completed，除非确实完成并通过验证**。
- 关闭前完成当前事务/WAL checkpoint（可选）；`gateway-session/control` 清理按现有逻辑。

## 8. 不影响正在录制（资源与并发隔离）

- 队列并发固定 1（D5）；单个 Remux 失败/重试不会并发多个 FFmpeg。
- 自动任务仅在录制会话结束后入队；分段录制期间默认不触发中间分段封装（Phase 2 优化只允许在确认该分段关闭后，且仍占用单槽；录制进行中的房间不抢占）。
- 启动前磁盘余量检查；空间不足不启动并通知；不写满磁盘拖垮录制。
- Media CLI 子进程 `windowsHide:true`、`shell:false`、stdin ignore、stdout/stderr 有界，超时默认 10 分钟（`--timeout-ms` 可配置但设上限），避免子系统卡死占用录制资源。
- CPU/IO 优先级：Phase 2 可设置子进程为低于正常优先级（Windows `BelowNormalPriority` 或启动器设置），并在验证/重试退避中让路；不是 V1 正确性前提，但作为可靠性与体验项纳入测试/调优。
- 所有路径操作限制在录制根内；读取源与写入目标同卷同目录；不扫描整盘、不触碰其他进程文件（除只读源与用户显式操作）。

## 9. UI 展示规范（状态、进度、失败原因）

| 状态 | 列表徽标 | 详情/进度 | 用户可操作 |
| --- | --- | --- | --- |
| `Pending` | 灰色“等待封装”+ 队列位置 | “等待队列空闲（当前排队 N 个）” | 取消（仅排队项） |
| `Running` | 蓝色“正在封装”+ spinner | 阶段“正在无损封装”；若 media-cli 提供进度则进度条/已处理时长，否则不确定进度条 + 已用时 | 取消（确认后） |
| `Verifying` | 蓝/青色“正在校验” | 阶段列表（输出检查/解码校验/完整性校验/原子发布）逐项或当前阶段；不伪造百分比 | 取消（仅未发布前） |
| `RetryPending` | 黄色“等待重试” | 下次重试时间、上次错误码/原因摘要、已尝试次数/上限 | 立即重试（可选）、取消 |
| `Interrupted` | 黄色“已中断，待恢复” | “上次运行被应用退出中断，正在/将在启动后恢复”；恢复后自动刷新 | 重试/取消（视恢复结果） |
| `Completed` | 绿色“封装完成” | 输出文件名、容器、大小、SHA-256 前 12 位、完成时间、“打开文件/所在目录”（经受控按钮） | 播放/打开目录/查看日志；不重复创建自动任务 |
| `Failed` | 红色“封装失败” | 受控错误码 + 中文原因（`ENOSPC`→“磁盘空间不足”；`TARGET_EXISTS`→“目标文件已存在，未覆盖”；`SOURCE_CHANGED`→“源文件发生变化”等）+ 尝试次数 + “查看日志/详情” | 重试（条件允许时）、查看日志、打开源所在目录；源缺失显示“重新定位源文件” |
| `Cancelled` | 灰色“已取消” | 取消时间、是否保留临时文件说明 | 重新尝试（可选） |

- 队列面板（对应 UI2 v2“自动封装”视图）展示：顶部指标（今日完成/失败/队列中）、当前执行任务（阶段/进度）、排队列表、最近历史、筛选状态；失败项在列表内可展开错误原因与日志 tail。
- 文件库/历史详情内同步展示文件对应的封装状态徽标；与 05/06 的 `job` 摘要一致；通知中心对最终失败/完成发持久通知，中间状态不逐条通知避免噪音。
- 不向 UI 展示完整 FFmpeg 命令行中的任何敏感路径参数（本地路径可按文件详情展示）；日志 tail 走脱敏接口。
- 安装包封装/Setup 进度不出现在此视图。

## 10. 与 DouyinLiveRecorder-Desktop 现有实现对照（只读参考，不复制业务代码）

[已验证事实] 抖音参考实现位于 `C:\Users\kglpl\Desktop\DouyinLiveRecorder\01-Project\DouyinLiveRecorder-Desktop\src\dlrecorder\application\postprocess_service.py`：

| 能力 | 抖音现状（源码证据） | D+ 设计对应/改进 |
| --- | --- | --- |
| 自动触发 | `app.py` 在 `_on_recording_finished`（约 L425-459）调用入队；`postprocess_service.py:4` 仅处理 `recordings.status=='completed'` 的记录 | 同样在录制结束触发，但增加 RemuxGate（Core 停止 + 无活动会话 + 稳定窗口 + 文件关闭探测），更严格避免写入中封装 |
| 队列 | `PostProcessService` 单后台线程 + `deque` + SQLite `postprocess_jobs`（L151-208）；单 worker 串行 | 相同单 worker/并发 1；增加 `Verifying` 独立状态与 `attempt_count/version/next_attempt_at`/去重键/多状态恢复，Phase 1/2 用 SQLite 事务领取；不直接复制其代码 |
| 状态 | 仅 `pending/processing/completed/failed`（L37-40） | 扩展为 8 个用户要求状态，显式 `Interrupted`/`RetryPending` 与崩溃恢复判定 |
| 去重 | `enqueue` 检查已有 active/completed 状态（L208-263 附近）；代码有 `latest_job` 等 | `dedupe_key UNIQUE` + 事务领取 + 幂等 requestId，更抗并发双击/重复轮询 |
| 源保护/重试 | 只处理已完成录制、不修改源；失败记录 exit_code/stderr/命令/log；`retry`、`recover_pending`（L263-283） | 保留源；错误分类+自动退避重试+手动重试；重试上限；恢复不只重置 processing→pending，还核查已发布产物/临时证据，避免重复输出 |
| 封装命令 | `build_remux_command`/`select_container`（L78-129）；`-c copy`、MP4 优先回退 MKV；临时 `.part-{job_id}`（L1023-1027）；`os.replace` 前验证（L717-749） | 复用设计思路但使用 BiliRecorder 现有 `remux.mjs` 的禁覆盖硬链接原子发布（`os.replace` 在 Windows 会覆盖目标，D+ 不采用）；`Verifying` 增加独立复核与源哈希前后 |
| 校验 | `_verify_output`/`_verify_integrity`（L930-1010）解码/流验证；仅凭内部检查返回 not exit code alone | D+ 保留现有 `remux.mjs` 验证并加 Gateway 独立复核（V1–V10）+ 输出 artifact 校验状态落库，确保 `checksumVerified` 真实来源 |
| UI | `PostProcessPage`（`v2_pages.py:303`）展示封装任务/重试/详情对话框 `PostProcessDetailDialog`（`widgets.py:1540`） | 借鉴信息层次与操作入口（队列/状态/重试/日志），在 Vue 中按 08 规范实现，不复制 PySide6 代码 |

**结论**：抖音实现证明了“单线程队列 + 持久表 + 临时文件 + 验证后发布 + 重启恢复”的可行性；BiliRecorder D+ 沿用 `remux.mjs` 既有媒体保护实现作为执行器，在其上由 Gateway 构建更严格的 8 状态、去重、独立复核与 UI 契约，不复制抖音业务代码。

## 11. 自动封装验收标准（Phase 2/5 执行）

- [ ] **入队门禁**：仅有 `recording=false` 但文件仍被写者占用/不稳定时，不创建可执行任务（测试用模拟写者和稳定窗口）；稳定且关闭探测通过后自动入队恰好一次。
- [ ] **单任务/多任务排队**：同时入队 3 个源，只有 1 个处于 `Running/Verifying`，其余 `Pending` 按序执行；任一时刻数据库无两条 `Running/Verifying`。
- [ ] **不重新编码**：所有自动任务只出现 `-c copy`；输出流 codec 与源一致；测试扫描日志/参数确认无编码器；MP4 不兼容源回退 MKV 且不转码。
- [ ] **成功判定**：仅退出码 0 但输出损坏/为空/缺流/哈希不符/最终发布校验失败时，绝不标 `Completed`（注入各失败点验证）。
- [ ] **失败恢复/重试**：可重试错误（如锁定/模拟空间不足）进入 `RetryPending` 并按退避重试；不可重试或超限进入 `Failed`，带错误码与日志；手动重试成功。
- [ ] **源保护**：全流程源文件 SHA-256/大小/mtime 不变；失败/取消/完成/重启均不删除源；目标同名不覆盖（硬链接 EEIST 安全失败/自动改名）。
- [ ] **去重**：同一源重复事件/双击/轮询重放不产生第二个自动 job；`dedupe_key` 冲突返回已有任务；手动 requestId 幂等。
- [ ] **进程中断恢复**：
  - 在 `Running` 中途杀 Gateway/Media CLI → 重启后任务先 `Interrupted`，未发布则 `RetryPending` 并最终成功一次，无重复输出/无覆盖；
  - 在“已原子发布但数据库未写 Completed”窗口杀进程 → 重启后核查最终产物与 manifest，状态 `Completed`，输出 artifact 正常登记，不重复封装；
  - 临时文件损坏/源被移动 → 重启进入 `Failed` 并保留证据，不误报。
- [ ] **取消**：Pending/RetryPending 取消立即生效；Running/Verifying 在未发布前取消后无最终输出/无残留目标；已发布后取消请求返回实际 Completed（不谎报取消）。
- [ ] **验证/哈希**：输出 artifact 的 `integrity_state='verified'` 且 `sha256` 与独立 SHA-256 计算结果一致；`checksumVerified=true`；源未计算哈希时源 artifact 保持 `unverified`（除非显式校验）。
- [ ] **不影响录制**：自动封装在录制结束门禁后才启动；录制/合成流并行压力测试中录制输出无丢帧/文件损坏（以合成流测试为限；真实 B 站仍 `WAITING_FOR_USER_AUTHORIZATION`）。
- [ ] **UI 状态**：队列/文件库/历史/通知中心展示上述状态、失败原因与可执行操作；无状态映射错误；不显示伪造百分比。
- [ ] **Windows 实机**：`windowsHide`、无前台弹窗、路径中文/空格/长路径、同卷硬链接失败场景、磁盘不足模拟（`--simulate-out-of-space` 或隔离卷）均通过；结果记录证据路径与哈希。