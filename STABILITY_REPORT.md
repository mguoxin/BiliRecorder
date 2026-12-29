# BiliRecorder 清理后稳定性收尾与回归报告

- 执行日期：2026-12-28
- 执行人：豆包工作（项目唯一开发/维护负责人）
- 项目根目录：`C:\Users\kglpl\Desktop\BiliRecorder`
- 执行环境：Windows 11 家庭版 10.0.26300，Node.js v22.23.2，npm 10.9.8，本地 .NET SDK 8.0.100
- 结论：**完成**。媒体测试竞态已从根因修复并连续 10 轮全绿（130/130，0 跳过）；file-ops 恢复 15/15；UI 离线缓存补齐并通过完全离线安装、typecheck、Vite 网关构建；Core CLI / BackendHost / Shell / 网关 / 媒体全量回归通过；正式交付包 95/95 哈希一致；已建立构建产物生命周期脚本与空间管理规范。

---

## 1. 保护边界与基线

| 项目 | 结果 |
| --- | --- |
| 根仓库起始状态 | 分支 `stage-2`，起始 HEAD `ccdcb50`，工作区干净 |
| 本轮代码改动 | 4 个已跟踪文件修改 + 新增生命周期脚本/文档/回归证据/报告 |
| Core 仓库 | HEAD `7b9b359`，受保护提交 `3a81809`、`7b9b359` 未改写；4 个 worktree（lifecycle `a27640a`、npm-worktree `45a8819`、reliability `0d40e35` 等）未移动、未覆盖 |
| 禁止的 Git 操作 | 未执行 `git reset --hard`、`git clean -fd`、强制切换分支、删除未推送提交、向远端推送 |
| 正式交付物 | `final-delivery/`、`final-delivery/history/` 未删除、未改写；`SHA256SUMS.txt` 95 条全部复核一致 |
| 唯一测试证据 | `docs/regression/`、`research/` 历史证据未删除；本轮证据全部保存在 `docs/regression/2026-12-28/` |
| 用户数据 | 未触碰真实录播文件、直播哨兵配置、Cookie、个人凭据及其他项目；媒体测试夹具全部由 FFmpeg `lavfi` 合成 |
| 真实 B 站账号测试 | 按授权约束未执行 |
| 系统设置 | 未修改注册表、开发者模式、UAC、权限或系统安全设置 |

本轮修改/新增文件：

- 修改：`project/birecorder-media/src/util.mjs`
- 修改：`project/birecorder-media/test/media.test.mjs`
- 修改：`project/birecorder-gateway/test/file-ops.test.mjs`
- 修改：`project/birecorder-ui/package-lock.json`（仅补元数据，依赖版本 0 变化）
- 新增：`scripts/storage-lifecycle.mjs`
- 新增：`docs/SPACE_MANAGEMENT.md`
- 新增：`docs/regression/2026-12-28/*`（回归日志与证据）
- 新增：`docs/storage-reports/storage-report-2026-12-28.md`、`docs/storage-reports/lifecycle-actions.jsonl`（如存在）
- 新增：`STABILITY_REPORT.md`（本报告）

---

## 2. 媒体测试 manifest 竞态修复

### 2.1 根因调查

- `atomicWriteJson` 的写入流程为：同目录创建 `.writing-*` 临时文件 → 写入 JSON → `fsync` → `rename` 原子替换目标 `manifest.json`。
- 在 Windows 上，当外部读者恰好在 `rename` 替换目录项的瞬间按目标路径打开文件时，会短暂观察到 `ENOENT`；这是读取侧与原子替换之间的文件系统瞬时窗口，不是写入了半截 JSON 或数据损坏。
- 原测试的 `manifests()` 直接用 `readFileSync` 读取 manifest，没有重试；`waitForTestHold` 在轮询中撞上该窗口即偶发失败，导致媒体测试在 9–10/12 间波动。
- 原 `atomicWriteJson` 在写入或 `rename` 失败时没有清理 `.writing-*` 临时文件，异常场景会留下临时残留。

### 2.2 修复内容

**`project/birecorder-media/src/util.mjs`**

- 保持原有原子性语义不变：临时文件 `wx` 创建 + JSON 写入 + `fsync` + `rename` 替换目标。
- 增加 `try/finally`：仅当 `rename` 没有成功时才清理本次创建的 `${filePath}.writing-*` 临时文件；成功替换后不触碰目标。
- 新增导出 `readJsonWithRetry(filePath, { attempts = 12, delayMs = 10 })`：
  - 仅对读取窗口类瞬时错误 `ENOENT`、`EPERM`、`EACCES`、`EBUSY` 做有界重试；
  - `JSON.parse` 的 `SyntaxError` 及其他错误立即抛出，不吞掉损坏文件、不屏蔽真实失败；
  - 重试耗尽后仍抛出最后一次错误，不降低判定标准。

**`project/birecorder-media/test/media.test.mjs`**

- `manifests()` 改用 `readJsonWithRetry`，消除轮询读取与原子替换窗口的误报。
- 新增第 12 个测试：“清单原子性：并发替换下只观察到完整 JSON，失败时清理临时文件”：
  - 子进程连续执行 80 次 `atomicWriteJson`（写入 2048 字节填充与递增序号）；
  - 父进程并发 `readdir` 与读取 manifest，断言：读取次数 `reads > 0`、`parseErrors = 0`、`badShape = 0`、`regressions = 0`、最终 `seq = 80`、结束后目录无 `.writing-*` 残留；
  - 额外以“目标路径为目录”触发替换失败，确认失败后临时文件被清理；
  - 输出诊断：`atomic manifest reads=N, transient filesystem retries observed=M`。
- 未添加任何 `skip`/`todo`，未放宽断言。

### 2.3 连续 10 轮结果

命令（在 `project/birecorder-media` 下，指向保留的 FFmpeg）：

```powershell
$env:BIRECORDER_FFMPEG = "C:\Users\kglpl\Desktop\BiliRecorder\project\birecorder-installer\.staging\BiliRecorder-0.5.1-final-release\runtime\ffmpeg\ffmpeg.exe"
node --test test/media.test.mjs
```

每轮结果完整保存在 `docs/regression/2026-12-28/media-round-01.txt` … `media-round-10.txt`，汇总在 `media-10-rounds.csv`：

| 轮次 | tests | pass | fail | skipped | 并发读取 reads | 观测到的瞬时文件系统重试 | 耗时(ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 01 | 13 | 13 | 0 | 0 | 133 | 3 | 23,454 |
| 02 | 13 | 13 | 0 | 0 | 78 | 5 | 23,490 |
| 03 | 13 | 13 | 0 | 0 | 78 | 7 | 23,597 |
| 04 | 13 | 13 | 0 | 0 | 66 | 3 | 27,039 |
| 05 | 13 | 13 | 0 | 0 | 66 | 2 | 23,823 |
| 06 | 13 | 13 | 0 | 0 | 56 | 9 | 28,439 |
| 07 | 13 | 13 | 0 | 0 | 56 | 4 | 23,412 |
| 08 | 13 | 13 | 0 | 0 | 67 | 3 | 25,009 |
| 09 | 13 | 13 | 0 | 0 | 69 | 3 | 24,880 |
| 10 | 13 | 13 | 0 | 0 | 62 | 4 | 26,465 |
| **合计** | **130** | **130** | **0** | **0** | — | **43** | — |

结论：

- 10 轮全部通过，0 失败、0 跳过，未通过跳过失败用例获得通过。
- 每轮都实际观测到 2–9 次瞬时文件系统重试（10 轮共 43 次），证明修复路径在真实并发窗口中生效，而非竞态消失后碰巧通过。
- 新增原子性并发测试在所有轮次中通过：只观察到完整 JSON、无序号回退、无临时文件残留。
- 修复后 manifest 仍通过临时文件 + `rename` 原子替换，未破坏原子性。
- 测试夹具由 FFmpeg `lavfi` 合成 `testsrc2`/`sine`，不读写用户真实录播；10 轮运行目录均已清理，`project/birecorder-media/runtime` 仅保留既有 `official-flv`，无 `media-test-*` 残留。

---

## 3. file-ops Windows 符号链接兼容性修复

### 3.1 环境取证

证据文件：`docs/regression/2026-12-28/file-ops-environment.txt`

- 系统：Microsoft Windows 11 家庭版 中文版 10.0.26300
- 当前进程：非管理员（`isAdministrator = False`），凭据列表无 `SeCreateSymbolicLinkPrivilege`
- 注册表标记：`AllowDevelopmentWithoutDevLicense = 1`（开发者模式开启标记）
- 真实探测结果：
  - Node `v22.23.2` 调用 `fs.symlink(outsideFile, link, 'file')` 抛出 `ENOENT`；
  - 但 `lstat(link)` 显示符号链接**实际已经创建成功**，读取链接可得到外部文件内容 `outside`；
  - BackendHost 打开该符号链接返回退出码 2、stderr `file-operation-rejected`（拒绝路径正确）；
  - 目录 junction 创建成功，BackendHost 同样返回退出码 2、stderr `file-operation-rejected`。
- 结论：原测试 14/15 的直接原因不是 BackendHost 放行了链接，而是测试把 Node 在链接已成功创建后抛出的 `ENOENT` 当作“符号链接不可用”直接判失败。

### 3.2 修复内容

修改 `project/birecorder-gateway/test/file-ops.test.mjs`：

- 新增 `isSymlinkUnavailable(error, link, existingTargets)`：
  - `EPERM`、`EACCES`、`ENOSYS` 判定为系统不支持/无权限；
  - Windows 上 `ENOENT` 仅在“目标与父目录存在、但 `link` 不存在（经 `lstat` 确认）”时判定为权限受限，避免把“链接实际已创建但 API 报 ENOENT”误判为不可用。
- 文件符号链接用例：
  - `fs.symlink` 抛出异常后，先用 `lstat(link).isSymbolicLink()` 核实是否实际创建；
  - 若已创建，继续用该原生符号链接完成原有 BackendHost 拒绝外部解析测试（本机走此分支，诊断：`fs.symlink reported ENOENT after creating the file symlink; verified via lstat`）；
  - 若确认未创建，则安全降级为无特权目录 junction（同为 Windows reparse point，仍验证 BackendHost 拒绝外部解析），不再使用 `t.skip`；
  - junction 用例保留原有跳过保护，但本机实际执行并通过。
- 未修改 BackendHost 安全策略、未放宽拒绝链接的断言、未要求用户改动系统设置。

### 3.3 验证结果

- 先执行官方构建脚本 `node project/birecorder-gateway/scripts/build.mjs`：0 warnings / 0 errors，生成 `BackendHost.exe`。
- 执行 `node --test test/file-ops.test.mjs`：**15 tests / 15 pass / 0 fail / 0 skipped**（日志 `docs/regression/2026-12-28/file-ops-tests.txt`）。

### 3.4 开发者模式开/关的验证边界（如实说明）

- **开启情形**：本机注册表 `AllowDevelopmentWithoutDevLicense = 1`，已实测原生文件符号链接创建成功并被 BackendHost 拒绝，file-ops 15/15 通过。
- **关闭情形**：用户明确禁止“擅自要求/修改系统安全设置”，因此**没有实际切换注册表关闭开发者模式进行二次实测**；这一限制是真实验证边界，不声称已实测关闭场景。
- **无符号链接权限的兼容路径**：本机进程本身不具备 `SeCreateSymbolicLinkPrivilege`；当 `fs.symlink` 真正无法创建链接（返回 `EPERM`/`EACCES`/`ENOSYS` 或确认链接不存在的 `ENOENT`）时，测试自动走无特权目录 junction 安全降级路径。该 junction 能力与 BackendHost 对 junction 的拒绝路径已在本机实测通过，覆盖了“无符号链接权限环境”的核心功能等价验证。

---

## 4. UI 离线缓存补齐（yocto-queue）

### 4.1 根因与精确版本

- 缺失包：`yocto-queue`
- 精确版本：**0.1.0**；依赖来源：`p-limit@3.1.0` 的依赖声明 `yocto-queue: ^0.1.0`（`p-limit` 由 `p-locate@5.0.0` 等开发依赖链引入）。
- 完整性：`integrity = sha512-rVksvsnNCdJ/ohGc6xgPwyN8eheCxsiLM8mxuE/t/mOVqJewPuO1miLpTHQiRgTKCLexL4MeAFVagts7HmNZ2Q==`
- 锁文件条目：version `0.1.0`，dev 依赖，MIT，`resolved = https://cdn.npmmirror.com/packages/yocto-queue/0.1.0/yocto-queue-0.1.0.tgz`。
- 进一步发现：原 `package-lock.json` 中共有 **123 个** `node_modules/*` 包条目缺少 `resolved` 和/或 `integrity`（包含 `yocto-queue`），导致 `npm ci --offline --cache .npm-cache` 无法把锁文件条目映射到缓存 tarball，表现为缺少 `yocto-queue`。
- 处理方式：读取 `.npm-cache` 中已有 tarball，校验其内容 SHA-512 与缓存索引中的 integrity 一致后，为全部 123 个条目补齐精确 `resolved` 与 `integrity`（均使用缓存中已存在并可校验的包来源）；`yocto-queue` 对应缓存 tarball 为 2,765 字节，SHA-512 与上述 integrity 一致。

### 4.2 锁文件变化审计

证据文件：`docs/regression/2026-12-28/ui-offline-cache-evidence.txt`

| 项目 | 结果 |
| --- | --- |
| lockfileVersion | 3 |
| 包条目总数 | 222 |
| 相对 HEAD 的版本变化数 | **0**（未升级、未降级、未新增/删除依赖版本） |
| 原缺 `resolved`/`integrity` 的包条目 | 123 |
| 已补齐条目 | 123 |
| 当前仍缺元数据的包条目 | 0 |
| 逻辑差异 | 仅新增 246 行（123 条 × `resolved` + `integrity`），0 行删除；已恢复仓库原有 LF 换行，无整文件换行噪声 |
| 锁文件 SHA-256 | `36bf96274eb283fd954cf78b921aeb248296536ade6696daf23b1057ac1777b6` |
| 离线缓存 `.npm-cache` | 302,540,794 字节（288.5 MiB），1,407 个文件 |

### 4.3 完全离线验证

均在 `project/birecorder-ui` 下使用项目内 `.npm-cache` 执行，不访问网络：

| 验证项 | 命令 | 结果 | 证据 |
| --- | --- | --- | --- |
| 离线安装 | `npm ci --offline --cache .npm-cache` | 退出 0；added 172 packages，audited 173 packages，found 0 vulnerabilities；`yocto-queue` 安装版本 0.1.0 | `npm-ci-offline.txt` |
| 类型检查 | `npm run typecheck` | 退出 0（`vue-tsc --noEmit` + `tsc --noEmit`） | `ui-typecheck.txt` |
| Vite 网关构建 | `npx vite build --mode gateway --outDir <临时目录> --emptyOutDir` | 退出 0；47 modules transformed；生成 7 个文件（index.html、1 CSS、1 JS 等） | `ui-vite-gateway.txt` |
| 构建一致性 | 新构建 7 文件与保留的 `project/birecorder-ui/dist-gateway` 逐文件 SHA-256 比对 | 7/7 完全一致，`identical: true` | `ui-gateway-compare.txt` |
| 验证后清理 | 移除验证用 `project/birecorder-ui/node_modules` | 已删除，UI 目录恢复精简状态（约 288.8 MB，仅 `.npm-cache` 占主要空间） | 本报告 6.2 |

---

## 5. 全量回归结果

所有日志均在 `docs/regression/2026-12-28/`；构建输出均放在 `%TEMP%` 临时目录，避免污染项目固定构建输入。

| # | 验证项 | 结果 | 证据文件 |
| --- | --- | --- | --- |
| 1 | Core CLI 构建（`BililiveRecorder.Cli`，Release，本地 SDK 8.0.100） | 通过，0 warnings / 0 errors；生成 `BililiveRecorder.Cli.dll` 与 `.runtimeconfig.json`（framework-dependent）；构建在 Core 仓库产生的 5 个 `obj` 目录已清理，Core 仓库状态未破坏 | `core-cli-build.txt` |
| 2 | BackendHost 构建（`node project/birecorder-gateway/scripts/build.mjs`） | 通过，0 warnings / 0 errors；`BackendHost.exe` 存在 | `backendhost-build.txt` |
| 3 | 桌面壳构建（`dotnet publish BiliRecorder.Shell.csproj -c Release -r win-x64 --self-contained true` 到临时目录） | 通过，`BiliRecorder.Shell.exe` 存在，发布大小 161.9 MiB；临时输出已清理 | `shell-publish-build.txt` |
| 4 | 网关 JS 语法检查（`node scripts/check.mjs`） | 通过，24 个 JS 文件 | `gateway-check.txt` |
| 5 | 网关单元测试（`file-index.test.mjs`、`security.test.mjs`） | 通过，8/8 pass，0 fail，0 skipped | `gateway-unit-tests.txt` |
| 6 | `media-repair` 测试 | 通过，2/2 pass，0 fail，0 skipped | `media-repair-tests.txt` |
| 7 | `file-ops` 测试 | 通过，15/15 pass，0 fail，0 skipped | `file-ops-tests.txt` |
| 8 | UI 适配器附加测试（`ui-file-ops.test.mjs`、`ui-rooms.test.mjs`） | 通过，9/9 pass，0 fail，0 skipped | `ui-adapter-tests.txt` |
| 9 | 媒体测试连续 10 轮 | 通过，10 轮全部 13/13，合计 130/130，0 skipped | `media-round-01..10.txt`、`media-10-rounds.csv` |
| 10 | 正式交付包完整性 | 通过，`SHA256SUMS.txt` 95 条全部匹配，0 失败 | `final-delivery-sha256-verify.txt` |

### 5.1 正式交付与历史关键哈希（复核一致）

| 对象 | SHA-256（前 8 位…后 6 位） | 大小(字节) |
| --- | --- | ---: |
| `BiliRecorder-0.5.1-Setup.exe` | `d62137cf…9cea9c` | 386,959,257 |
| `BiliRecorder-0.5.1-win-x64.zip` | `355c4ef4…c004804` | 224,827,851 |
| `BiliRecorder-0.5.1-win-x64.tar.gz` | `38803129…9e5f06` | 553,328,640 |
| `BiliRecorder-0.5.1-source.zip` | `a5987464…d369a3` | 6,927,961 |
| `BiliRecorder-0.5.1-source-setup.zip` | `48351591…4089d` | 21,661,875 |
| `BiliRecorder-0.5.1-licenses.zip` | `a12a38b0…eea60c7` | 17,673,486 |
| `FFmpeg-d59078794d80f5256d5def27e10bb5400a13195c.tar.gz` | `0225d764…93baf68` | 17,357,668 |
| history `0.5.0-stable-candidate/BiliRecorder-0.5.0-win-x64.zip` | `ecacca13…537473` | 223,734,889 |

### 5.2 回归过程中的环境说明

- `security.test.mjs` 直接运行时曾因父进程污染的 `PSModulePath` 导致子 PowerShell 找不到 `Microsoft.PowerShell.Security/Get-Acl`（7/8）；通过进程级设置 `$env:PSModulePath = 'C:\Windows\System32\WindowsPowerShell\v1.0\Modules'` 重跑后 8/8，未修改系统环境变量。
- Core 构建与 Shell 发布均使用项目本地 NuGet 缓存与环境变量隔离（`NUGET_PACKAGES`、临时 `DOTNET_CLI_HOME`、`DOTNET_CLI_TELEMETRY_OPTOUT=1`）；验证输出位于 `%TEMP%`，未写入固定发布输入。

---

## 6. 长期空间管理与本轮空间结果

### 6.1 已建立机制

- 脚本：`scripts/storage-lifecycle.mjs`
- 规范文档：`docs/SPACE_MANAGEMENT.md`

能力与约束：

- `report`：只读统计全项目占用（顶层、`project` 子目录、永久保护内容、候选构建产物），可用 `--write` 写入 `docs/storage-reports/storage-report-YYYY-MM-DD.md`。
- `prune`：默认 **dry-run**；只有显式 `--apply` 才执行删除；执行前检查候选年龄（默认阈值 7 天）、真实目录且不跟随符号链接、并扫描文档/脚本引用关系；删除前把候选清单写入 `docs/storage-reports/lifecycle-actions.jsonl` 供追溯。
- 永久保护/不自动删除：`final-delivery/`（正式交付物与历史版本）、`docs/regression/`（唯一测试证据）、`HANDOVER/`、`research/`、`release/`、`licenses/`、`tests/`、`src/`、`upstream/`、`third-party/`、`assets/`，以及 `project/birecorder-ui/.npm-cache`、`project/birecorder-shell/.nuget-packages`、`dist-gateway`、`project/birecorder-media/runtime` 等必要构建输入/离线缓存。
- 引用扫描排除生成/历史报告目录（`docs/regression`、`docs/storage-reports`）及 `docs/SPACE_MANAGEMENT.md`、`*_REPORT.md`，避免报告自身描述候选路径造成“自引用”误判；同时对 `BackendHost/bin|obj`、`MockGateway/bin|obj`、Core 文档引用目录等仍按真实引用保留。
- 定期运行建议：每周执行 `node scripts/storage-lifecycle.mjs report --write`；仅在复核 dry-run 输出后用 `node scripts/storage-lifecycle.mjs prune --apply` 清理候选。

### 6.2 最终空间结果

最终报告：`docs/storage-reports/storage-report-2026-12-28.md`；最终 dry-run 输出：`docs/regression/2026-12-28/storage-lifecycle-dryrun.txt`。

| 指标 | 数值 |
| --- | ---: |
| 上一轮清理后基线（`CLEANUP_REPORT.md`） | 5,802.8 MiB（5.67 GiB） |
| 本轮收尾后总占用 | **6,084,269,632 字节 = 5,802.4 MiB = 5.67 GiB** |
| 文件数 | 38,967 |
| 与上一轮清理后基线差 | 约 -0.4 MiB（完全持平，无反弹增长） |
| 本轮验证产生的临时内容 | 已清除：UI 验证 `node_modules` 约 85.8 MiB；NuGet 中本轮还原新增的非 Windows 运行时提取文件 351.7 MiB（15 个新增目录 683.6 MiB + 5 个既有空目录内新增文件 351.7 MiB 中，最终 `.nuget-packages` 为 1,340.9 MiB，与清理基线 1,340 MiB 基本一致）；Core 构建 `obj` 与临时构建输出已清理 |
| 生命周期 dry-run 候选 | 26 个可再生产构建目录，预计可释放约 138.5 MB（脚本默认 dry-run，**本轮未实际删除**；均为旧 Core worktree 的 `bin`/`obj` 中未被文档引用的部分） |
| 引用保护跳过 | 6 个（Core lifecycle `Cli/bin`、`BackendHost/bin|obj`、`MockGateway/bin|obj`、`birecorder-ui/dist`） |

> 说明：dry-run 候选仅代表后续可安全清理的可再生产构建产物，不代表本轮空间反弹；脚本保留 7 天年龄阈值与引用检查，避免误删正在使用或文档依赖的构建目录。

---

## 7. Git 状态与可追溯基线

- 根仓库分支：`stage-2`
- 本轮起始 HEAD：`ccdcb50`（上一轮清理报告提交）
- 本轮提交：包含上述 4 个修改文件、`scripts/storage-lifecycle.mjs`、`docs/SPACE_MANAGEMENT.md`、`docs/regression/2026-12-28/*`、`docs/storage-reports/*` 与 `STABILITY_REPORT.md`（同一提交入库，可用 `git log -1 --stat` 核对清单）。
- 未推送：本提交保留在本地 `stage-2`，未执行远端推送。
- Core 仓库与 4 个 worktree：未提交、未重置、未清理；受保护提交 `3a81809`、`7b9b359` 完好。
- 未跟踪/忽略项：`docs/storage-reports/lifecycle-actions.jsonl` 等如未纳入提交则保留在工作区供后续 apply 审计；不执行 `git clean` 清除未知文件。

---

## 8. 保留项、未清理内容与原因

| 内容 | 状态 | 原因 |
| --- | --- | --- |
| `final-delivery/` 正式包、`SHA256SUMS.txt`、许可证、源码包、历史版本 | 保留 | 正式发布资产与不可替代交付物 |
| `docs/regression/2026-12-28/` 全部证据 | 保留 | 唯一测试与回归证据，禁止自动删除 |
| `research/`、`HANDOVER/`、`release/`、`licenses/`、`third-party/` | 保留 | 历史成果、交接记录、发布/许可材料 |
| `project/birecorder-shell/.nuget-packages`（1,340.9 MiB）、`project/birecorder-ui/.npm-cache`（288.5 MiB） | 保留 | 离线构建/安装必要缓存；本轮已清除验证新增的非 Windows 运行时提取内容与临时 `node_modules` |
| `project/birecorder-gateway/BackendHost/bin|obj`、`MockGateway/bin\|obj`、`project/birecorder-ui/dist`、Core lifecycle `Cli/bin` | 保留 | 生命周期脚本检测到文档/脚本引用；防止破坏固定构建输入 |
| 旧 Core worktree 中 26 个 `bin`/`obj` 目录（约 138.5 MB） | 未删除（仅 dry-run 列为候选） | 遵守默认保护与“删除前检查引用/年龄”策略；需后续显式 `prune --apply` 才清理 |
| 开发者模式关闭场景的真实系统切换测试 | 未执行 | 用户明确禁止擅自修改系统安全设置；已在 3.4 如实记录验证边界，无权限环境的 junction 降级路径与测试已覆盖 |
| 真实 B 站账号测试 | 未执行 | 用户明确暂不授权 |

---

## 9. 结论

1. 媒体测试 manifest 竞态已通过“读取侧有界重试 + 写入侧失败清理临时文件 + 并发原子性回归测试”从根因修复；10 轮 130/130 全绿且每轮实际触发并处理瞬时文件系统重试，0 跳过，原子性与真实媒体文件安全均确认。
2. file-ops 修复了把“链接已创建但 API 报 ENOENT”误判为不可用的问题，恢复 15/15；无权限时具备 junction 安全降级且不放宽 BackendHost 拒绝断言；未改系统设置，并如实披露关闭开发者模式未实测的边界。
3. UI 离线缓存补齐 123 条 `resolved`/`integrity`（含 `yocto-queue@0.1.0`），依赖版本 0 变化；完全离线 `npm ci`、typecheck、Vite 网关构建均通过，产物与保留 `dist-gateway` 逐文件一致。
4. Core CLI、BackendHost、Shell、网关语法/单测、media-repair、file-ops、UI 适配器、10 轮媒体测试与正式交付 95 条哈希全部通过。
5. 长期空间管理脚本与规范已落地；项目最终占用 5.67 GiB，与上一轮清理后基线持平，验证副作用全部清除，正式交付物、历史证据与 Git 保护边界完好。