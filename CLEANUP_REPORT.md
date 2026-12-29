# BiliRecorder 全面清理与空间优化报告

- 执行日期：2026-12-27
- 执行人：豆包工作（项目唯一开发/维护负责人）
- 项目根目录：`C:\Users\kglpl\Desktop\BiliRecorder`
- 备份目录：`C:\Users\kglpl\BiliRecorder-backups\2026-12-27`（约 1,577 MB）
- 结论：**完成**。项目占用由约 **79,597 MB（77.7 GB）** 降至 **5,803 MB（5.67 GB）**，本次清理实际释放约 **73,794 MB（72.1 GB）**。正式交付物、唯一测试证据、未推送 Core 提交与工作树未提交修改均已保护，源码可构建、核心单测可运行。

---

## 1. 清理前确认

| 检查项 | 结果 | 说明 |
| --- | --- | --- |
| Qoder/Trae 是否停止编辑 | 基本确认 | 桌面上仍可见 17 个 `Trae CN` 进程（最早 12-25，最新 12-27 21:00），但未发现任何针对本项目的构建、测试、录制、ffmpeg、Screenbox 写入进程；清理期间文件未被外部改动。建议用户方便时自行关闭 Trae。 |
| 是否有构建/测试/录制任务 | 无 | 清理前检查无相关后台进程；本项目无真实录制任务在运行。 |
| Git 状态与接管审计一致 | 一致（仅多审计文档） | 根仓库 `stage-2` HEAD `572072d`，`31 M + 1 D + 475 untracked`；多出的 1 个未跟踪项为 `docs/TAKEOVER_AUDIT_2026-12-27.md`。 |
| 未推送 Core 提交保护 | 已保护 | Core 分支 `birecorder/stage-2-runtime-cookie` HEAD `7b9b359`，前序 `3a81809`、上游 `a27640a` 均完好；已写入 `core-all.bundle`。 |
| 正式交付包保护 | 已保护 | `final-delivery` 7 个正式包先复制备份并逐项重算 SHA-256 一致后，才开始删除冗余内容。 |
| 唯一测试证据保护 | 已保护 | 删除目录中的文本/日志/JSON 证据（≤5 MB）抽检打包进 `inventory\cleanup-evidence-and-inventory.zip`（45.5 MB），同时保留 `research` 主要证据目录。 |
| 备份空间策略 | 已执行 | C 盘清理前仅剩约 15.25 GB，未整盘复制项目；采用 Git bundle + 补丁 + 未跟踪证据归档 + 正式交付包副本 + 诊断清单的方式，共约 1.58 GB。 |

### 1.1 备份清单（`C:\Users\kglpl\BiliRecorder-backups\2026-12-27`）

- `git\root-all.bundle`（22.9 MB，`git bundle verify` 通过）与 `git\core-all.bundle`（4.87 MB，含 worktree refs，verify 通过）
- `git\` 下分支、worktree、子模块与未跟踪文件清单（`root-untracked-nonignored.txt` 等）
- `patches\root-tracked-working-changes.patch`、`lifecycle-HttpApiClient-working-change.patch`、`lifecycle-HttpApiClient.cs`、`npm-worktree-submodule-working-change.patch`
- `evidence\evidence-and-docs-untracked.zip`（115.6 MB，33,230 条目，含 research/HANDOVER/docs/release 与根文档副本）
- `delivery\final-delivery\`（7 个正式主包 + `SHA256SUMS.txt`）与 `delivery\0.5.0-stable-candidate\BiliRecorder-0.5.0-win-x64.zip`
- `inventory\cleanup-evidence-and-inventory.zip`（45.5 MB）与 `inventory\deleted-large-files-sha256.txt`（86 条删除项的大小与 SHA-256 记录）

---

## 2. 空间统计

| 统计口径 | 清理前 | 清理后 | 变化 |
| --- | ---: | ---: | ---: |
| 项目总占用 | 79,597 MB（77.7 GB） | **5,802.8 MB（5.67 GB）** | **约 -73,794 MB（-72.1 GB）** |
| 项目文件总数 | 未精确记总数（`.runtime` 单项 73,832 文件） | 约 46,000 文件（估算） | — |
| C 盘可用空间 | 15.25 GB（清理开始） | 171.19 GB | +155.9 GB |

> 说明：清理过程中 C 盘可用空间曾因**外部因素**从约 15 GB 突然升至 90 GB 以上（不属于本次清理释放）。上表“实际释放”按项目自身占用差计算，仅约 72.1 GB 归因于本次清理；其余为系统外部变化。备份目录另外占用约 1.58 GB。

### 2.1 清理后顶层构成

| 路径 | 大小 |
| --- | ---: |
| `.git` | 27.7 MB |
| `artifacts` | 583.7 MB |
| `docs` / `HANDOVER` / `release` / `licenses` / `third-party` / `tests` | 约 31 MB |
| `experiments` | 747.4 MB |
| `final-delivery` | 1,451.3 MB（含 `history` 277.4 MB） |
| `project` | 2,785.1 MB |
| `research` | 176.5 MB |
| 根文档 / PPTX / 空占位目录 | < 1 MB |

`project` 明细：`BililiveRecorder` 141.2 MB、`BililiveRecorder-lifecycle` 29.2 MB、`BililiveRecorder-npm-worktree` 115.6 MB、`BililiveRecorder-reliability` 46.4 MB、`birecorder-installer` 731.5 MB（dist 213.4 + staging 518.1）、`birecorder-shell` 1,412.0 MB（`.nuget-packages` 1,340 + MockGateway 测试夹具等）、`birecorder-ui` 288.8 MB（`.npm-cache` 288.5）、`prototypes` 19.9 MB、其余 < 1 MB。

---

## 3. 删除清单与释放量

> 删除文件数量：按清理前 10 个根目录清单累计约 **13.87 万条目**（含 `.runtime` 73,832、`artifacts` 26,048、`tests` 15,176、`stage-10/reconstructed` 10,426、`.staging` 4,809、shell `.runtime` 4,543、shell `.artifacts` 2,853、stale extract 955、history 32、dist 26 等，含目录/文件混合计数）；另有未逐项列清单的缓存、临时目录与旧克隆未计入，实际删除文件数更多。

| 范围 | 清理内容 | 释放（约） |
| --- | --- | ---: |
| `project\birecorder-installer\.runtime` | 40 个顶层目录：旧安装/升级/自测/打包沙箱（`installer-*`、`manual*`、`package-0.4.x/0.5.0-installed*`、`publish-*` 等），共 73,832 文件 | 37,334 MB |
| `artifacts` | 21 个已过期验证/沙箱/副本目录：`compat`、`core-verify`、`final-0.5.1`、`final-delivery`、`final-delivery-verify`、`final-rebuild*`、`final-release*`、`final-verified*`、`packaging-fixed*`、`public-release*`、`selftests`、`setup-test*`、`setup-upgrade`、`setup\build`、`setup\publish` 等 | 14,711 MB |
| `final-delivery` | `BiliRecorder-0.5.1-win-x64\`（旧构建 `f29c6cc` 解包副本，953 文件，518 MB）；`history` 中被最终 0.5.1 取代的中间 zip/tar/exe 与 `0.5.1-pre-acceptance`、`0.5.1-pre-compliance` 子目录（仅留 6 个小体积历史证据文件） | 6,942 MB |
| `project\birecorder-installer\dist` | 0.3.0–0.5.0 旧版本包 28 个中的 27 个（保留 `BiliRecorder-0.5.0-win-x64.zip`） | 8,143 MB |
| `project\birecorder-installer\.staging` | 4 个旧 staging 目录（保留 `BiliRecorder-0.5.1-final-release` 518.1 MB 作为 `docs/BUILD.md` 输入） | 2,071 MB |
| `tests` | `stage-4/reliability/runs`、`stage-2/lifecycle/runs|bin|obj`、`integration-runs`、`stage-3/installer/.runtime` 等运行产物 | 2,202 MB |
| `project\birecorder-shell` | `.artifacts`（971 MB）、`.runtime`（393 MB）、`bin`、`obj` | 约 1,365 MB |
| `experiments` | `0b-v2.20.0`（上游 `a27640a` 的干净 clone，可从上游恢复，181 MB） | 181 MB |
| `project\prototypes` | `npm-upgrade\.npm-cache`（460 MB） | 460 MB |
| `project\birecorder-ui` | `.runtime` 内容（约 23 MB，保留 `.npm-cache`） | 约 23 MB |
| `research` | `stage-10\ffmpeg\reconstructed`（86 MB 重复提取物）、`stage-10\npm\work` 与 `runtime-gap-packs` 等可重生材料（保留原始 zod/审计文本与 ffmpeg 原始包） | 约 116 MB |
| 其他 | `project\birecorder-media\runtime\media-test-*` 临时测试目录、空目录 `.qoder-office-pptx-locks`、`archives`、清理过程中生成的 NuGet 验证缓存等 | 约 60 MB |

### 3.1 清理过程中的修正

- 清理初期 `final-delivery\history` 下的 0.5.0 稳定候选被一并移除；复核时确认其属于用户要求保留的“必要稳定版本”，已从备份恢复到 `final-delivery\history\0.5.0-stable-candidate\BiliRecorder-0.5.0-win-x64.zip`。恢复后与 `project\birecorder-installer\dist` 现存的 0.5.0 包及备份副本三方 SHA-256 完全一致（`ecacca1334e76d0fa7c96dee418e81e9de4f0d299e860c8f1450b0fb31537473`）。
- `artifacts\final-0.5.1`、`artifacts\selftests` 的残余空目录（仅剩空子目录）已删除；`installer/shell/ui` 的空 `.runtime` 目录已移除。

---

## 4. 保留内容与原因

| 保留项 | 大小 | 原因 |
| --- | ---: | --- |
| `final-delivery` 全部正式发布物与文档 | 1,451.3 MB | GitHub Release v0.5.1 对应资产；`SHA256SUMS.txt` 全量校验通过（95 行） |
| `final-delivery\history` | 277.4 MB | 0.5.0 稳定候选 zip（213.4 MB）+ 两个 pre-fix licenses zip + 四个 source-setup 历史小包（唯一历史证据） |
| `project\birecorder-installer\dist\BiliRecorder-0.5.0-win-x64.zip` | 213.4 MB | 0.5.0 稳定候选的另一完整副本（与 history/备份同哈希） |
| `project\birecorder-installer\.staging\BiliRecorder-0.5.1-final-release` | 518.1 MB | `docs\BUILD.md` 明确引用的打包输入（node/dotnet/ffmpeg 运行时） |
| `artifacts\shell-fix\publish` | 394.7 MB | `docs\BUILD.md` 引用的桌面壳发布输入 |
| `project\BililiveRecorder\.artifacts\backend-0.4.1` | 18 MB | `docs\BUILD.md` 引用的后端打包输入 |
| `project\birecorder-shell\.nuget-packages` | 1,340 MB | 离线/快速重建 .NET 壳与网关后端的 NuGet 包缓存 |
| `project\birecorder-ui\.npm-cache` | 288.5 MB | 前端依赖缓存（`npm ci` 主要包可离线复用；本次验证发现 `yocto-queue` 需网络补齐，见第 6 节） |
| `project\birecorder-ui\dist-gateway` | 小体积 | `docs\BUILD.md` 引用的已构建 UI 输入 |
| `artifacts\github-release`、`release-assets`、`source-bundle`、`tools`、`showcase-site`、`ppt-preview`、`setup` | 约 189 MB | 公开发布证据、发布说明、源码包/gh 工具等仍被文档或发布流程引用 |
| `experiments\tools\dotnet` | 705.5 MB | 项目内 .NET SDK 8.0.100（系统 PATH 无 dotnet SDK，验证构建依赖它） |
| `experiments\0b-media`、`0b2`、`0b-harness` | 约 40 MB | 小型实验资料，无独立替代且体积小 |
| 三个 Core worktree：`-lifecycle`、`-npm-worktree`、`-reliability` | 约 191 MB | 分别保留未提交实验修改 `HttpApiClient.cs`、`webui/source` 指针修改以及可靠性测试 worktree，按授权未做任何覆盖 |
| `artifacts\shell-fix` 以外的 `artifacts\github-release` 等 | 见上 | 发布审计证据 |
| `research`（stage-1..10 及根文档） | 176.5 MB | 长期参考价值的阶段证据、审计 JSON/日志文本与 FFmpeg 原始来源；仅清理可重新生成的展开副本与缓存 |
| `tests`（源码与配置） | 2.4 MB | 必要测试代码/配置；仅删除运行产物目录 |
| `project\birecorder-shell\test-fixtures\MockGateway` | 70.8 MB | 桌面壳构建与自测夹具（csproj ProjectReference） |
| `project\birecorder-media\runtime\official-flv` | < 1 MB | 历史官方式 remux 样本与清单证据 |
| `project\birecorder-gateway\.runtime` 旧 selftest 小目录 | < 1 MB | 体积极小、属历史自测运行痕迹，保留 |
| `.git` | 27.7 MB | 完整历史；本次未做任何重写/清理 |

---

## 5. 目录规范说明

用户建议的长期结构（`source/ tools/ tests/ test-data/ docs/ research/ artifacts/ final-delivery/ history/ HANDOVER/`）**未做大规模迁移**：现有构建脚本、`docs/BUILD.md`、安装器测试、`.gitignore`、worktree 与子模块路径均强依赖 `project/` 下的现有布局；强行改名会破坏路径依赖并引入大量风险。当前保留结构并明确对应关系：

- 正式源码与子模块：`project/BililiveRecorder`（官方核心 + Core 补丁）、`project/birecorder-*`
- 开发工具：`experiments/tools`、`artifacts/tools`
- 测试：`tests/`、各 `project/*/test`
- 文档：`docs/`、`HANDOVER/`、`release/`
- 研究证据：`research/`
- 构建产物/输入：`artifacts/`
- 正式交付：`final-delivery/`（其 `history/` 承担历史版本角色）
- 根目录未新增 `source/`、`test-data/` 空壳，避免制造新的混淆。

---

## 6. 验收结果（10 项）

| # | 验收项 | 结果 | 证据/说明 |
| --- | --- | --- | --- |
| 1 | 全项目重新统计空间 | 通过 | 最终 5,802.8 MB（5.67 GB），明细见第 2 节。 |
| 2 | 计算实际释放空间 | 通过 | 约 73,794 MB（72.1 GB）；与 C 盘外部增加区分说明。 |
| 3 | 核对重要文件 SHA-256 | 通过 | `final-delivery\SHA256SUMS.txt` 95 行全部重新计算 `OK`（7 个正式包 + 文档/许可/截图）；6 个主包哈希与接管审计记录一致：`Setup d62137cf…cea9c`、`zip 355c4ef4…4804`、`tar 38803129…5f06`、`source a5987464…69a3`、`source-setup 48351591…089d`、`licenses a12a38b0…0c7`；FFmpeg 源包 `0225d764…af68`；0.5.0 zip `ecacca13…7473`。备份 bundle verify 通过。 |
| 4 | Git 状态与历史 | 通过 | 根仓库当前 `3950f71`（在 `572072d` 之上新增 2 个提交：`0709d77` 清理后基线、`3950f71` 测试 ffmpeg 默认路径修复），`git status` 干净；Core HEAD `7b9b359`，`3a81809`/`7b9b359` 均为完整 commit，`git fsck` 无异常，4 个 worktree 保留，未做 reset/clean/强制切换。 |
| 5 | 源码仍能构建 | 通过（已完成验证） | 本地 SDK 8.0.100：Core CLI `dotnet build` 成功（0 警告 0 错误，83 文件输出）；BackendHost 构建成功；Shell 构建成功（生成 `BiliRecorder.Shell.exe` 150 KB，框架依赖编译验证）；UI `npm ci`（prefer-offline，补拉 1 个缺失缓存包）+ `npm run typecheck` 通过 + `vite build --mode gateway` 成功（7 文件）。验证产生的临时输出与 `bin/obj`、`node_modules`、NuGet 临时缓存已清理，不污染最终占用。 |
| 6 | 必要测试仍能执行 | 部分通过（如实记录） | 网关 `scripts/check.mjs` 语法检查 24 文件通过；网关单测 `file-index + security` **8/8 通过**；`media-repair` **2/2 通过**。`file-ops` **14/15**，1 项失败为 Windows 未启用开发者模式时创建文件符号链接报 `ENOENT`（环境限制，与清理无关）。媒体 CLI `media.test.mjs` 12 项：实际运行多次为 **10/12、9/12**（子项失败表现为测试轮询读取 manifest 时遇到 CLI 原子替换瞬间的 `ENOENT`，属 Windows 下既有测试读取竞态，与清理无关；首次运行也复现）。`docs/BUILD.md` 中的离线组合测试依赖已删沙箱未重跑。媒体测试默认 ffmpeg 路径已从已删除的 0.4.0 staging 修正为保留的 0.5.1-final-release，并单独提交。 |
| 7 | 正式交付包完整 | 通过 | `final-delivery` 正式包、许可、截图、说明文档均在，95 项 SHA-256 全通过；备份副本逐个哈希一致；0.5.0 候选存在三处一致副本。 |
| 8 | 依赖没有被误删 | 通过（有一项提示） | Core CLI / BackendHost / Shell / UI 均能基于保留的 SDK、NuGet 包与 npm 缓存完成构建；打包输入（staging runtime、shell publish、backend 输出、dist-gateway）均存在。提示：UI `.npm-cache` 非 100% 覆盖，`npm ci --offline` 会因缺 `yocto-queue` 失败，需要网络或后续补齐缓存；不影响现有构建输入和正式包。 |
| 9 | 程序路径与配置引用检查 | 基本通过 | `docs/BUILD.md` 列出的 8 个本地输入/工具路径全部 `OK`；已修复 4 处测试默认 ffmpeg 旧路径（`project/birecorder-media/test/media.test.mjs`、`project/birecorder-gateway/test/media-repair.test.mjs`、`tests/stage-4/reliability/harness.mjs`、`tests/stage-3/integration/run-offline-e2e.js`）。遗留：`docs/COMPETITION_PREPARATION_2026.md`、`research/github-release-prep/REPORT.md` 提到旧 0.4.2 dist 示例路径，`docs/BUILD.md` 示例命令引用了旧沙箱路径（`artifacts/packaging-fixed-thread/...`、`tests/stage-3/installer/...`），属历史示例/需在后续阶段更新文档，不影响运行。 |
| 10 | 未破坏其他软件 | 通过 | 未触碰 `DouyinLiveRecorder-Desktop`、其他项目、用户录播文件、直播哨兵配置、Cookie/凭据；仅修改本仓库内文档/.gitignore/4 个测试默认路径与删除本项目冗余文件；未做全局配置修改（git 身份仅写入本仓库 `.git/config`）。 |

### 6.1 额外检查

- `scripts/scan-secrets.mjs` 运行退出码 0，`credentialFindings: 0`；本次运行生成的临时 `release/0.5.1/security-scan.json`（106 KB）已删除，避免污染工作区。
- 最终 `git status`：根仓库干净；Core `?? .artifacts/`（既有打包缓存，保留）；`-lifecycle` `M HttpApiClient.cs`；`-npm-worktree` `M webui/source`；`-reliability` `?? .artifacts/`（均为接管前既有状态）。
- `.gitignore` 新增规则，将留在磁盘但不进 Git 的原始日志/提取物（`research/stage-2..6/logs/`、`research/stage-10/ffmpeg|npm|final-audit/source-extracted/`、`final-delivery/FFmpeg-*.tar.gz`）排除；证据仍在磁盘与备份 zip 中，不删除历史。
- 构建基线提交：`0709d77`（记录 HANDOVER、接管审计、release/final-delivery 文档、final-audit 脚本及原有跟踪证据更新），`3950f71`（测试 ffmpeg 默认路径修复）。

---

## 7. 未能清理的内容及原因

1. **正式交付包与其正式文档/许可/截图**：必须保留，且与 GitHub Release v0.5.1 哈希一致。
2. **`final-delivery\history`（277.4 MB）**：0.5.0 稳定候选与 pre-fix 历史小包被用户要求保留为“必要稳定版本/历史证据”。
3. **`project\birecorder-installer\dist\BiliRecorder-0.5.0-win-x64.zip`（213.4 MB）**：与 history 中 0.5.0 为同哈希副本，但属于稳定候选目录与历史路径引用，未删除。
4. **`.staging\BiliRecorder-0.5.1-final-release`（518.1 MB）、`artifacts\shell-fix`（394.7 MB）、`.artifacts\backend-0.4.1`、`ui\dist-gateway`**：`docs\BUILD.md` 明列打包输入，删除会导致当前文档的构建流程失效。
5. **`.nuget-packages`（1,340 MB）与 `.npm-cache`（288.5 MB）**：离线/提速重建所需；且 UI 缓存并不完整（缺 `yocto-queue`），删除后下次构建需联网重装，权衡后保留。
6. **`experiments\tools\dotnet`（705.5 MB）**：本机 PATH 无 .NET SDK，清理后仍需用其验证构建，保留。
7. **三个额外 Core worktree（约 191 MB）**：包含未提交实验修改/独立测试分支，按“保护 worktree/未提交修改”原则保留。
8. **`research` 176.5 MB**：阶段证据（尤其 stage-3/4 截图与日志、stage-10 审计 JSON 与 FFmpeg 原始包）具有长期参考或唯一性；仅删了可重生展开物。
9. **`artifacts` 其余 583.7 MB**：包括 `github-release`（75.2）、`source-bundle`（38.2）、`release-assets`（18.3）、`tools`（54.7）等发布/审计/工具资产，无法确认可替代，按“未知用途一律保留”处理。
10. **`experiments\0b-media`、`0b2`、`0b-harness` 与 `project\prototypes`（约 60 MB）**：体积小、可能含历史实验设计资料，保留。
11. **Node 运行时与旧版运行时**：`project\birecorder-installer\.staging\BiliRecorder-0.5.1-final-release\runtime` 中 node 为 v24.22.3（与 `docs/BUILD.md` 固定值一致），系统验证使用 node v22.23.2；旧的 `.runtime` 沙箱运行时已全部清除，未发现其他独立残留运行时。
12. **UI `.npm-cache` 不完整问题**：本次未额外联网补齐并验证完全离线 `npm ci`；后续阶段可补齐缓存后复验离线安装。

---

## 8. 后续建议（不属于本次清理）

1. 修复 `media.test.mjs` 在 Windows 下 `manifests()` 并发读取的偶发 `ENOENT`（读取清单时容忍原子替换窗口或重试），并在修复后重跑媒体测试至稳定通过。
2. 更新 `docs/BUILD.md` 与比赛/发布报告中指向已删除历史沙箱的示例路径，避免误导后续构建。
3. 补齐 UI `.npm-cache` 缺失包（`yocto-queue` 等），验证 `npm ci --offline` 完全离线可复现。
4. 在 CI/发布流程中增加“删除旧构建产物后从源码重建并校验”的检查，防止再次积累 70+ GB 的重复沙箱。
5. 真实 B 站录制验收仍为 `WAITING_FOR_USER_AUTHORIZATION`，本次清理未涉及。