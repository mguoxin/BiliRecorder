# GIT_HANDOVER — 分支、提交、工作区状态、未提交修改、关键历史

交接日期：2026-12-27。以下均为本次交接 `git` 实测。

> 交接过程**未执行**任何 `reset`/`checkout`/`clean`/`commit`/`push`/`stash`。工作区原样保留。

## 1. 涉及两个 Git 仓库

1. **根仓库**（文档、证据、原型、发布材料）：`C:/Users/kglpl/Desktop/BiliRecorder`
2. **官方源码工作树**（Core 补丁）：`C:/Users/kglpl/Desktop/BiliRecorder/project/BililiveRecorder`（独立 `.git`，含 4 个 worktree）

## 2. 根仓库状态

| 项 | 值 |
| --- | --- |
| 当前分支 | `stage-2` |
| HEAD 提交 | `572072d0e47d5d710cbec6f543e650e80a1bb2eb`（"docs: record final source snapshot commit"） |
| 提交总数 | 57 |
| remote | **无**（根仓库未配置任何 remote；公开仓库 `mguoxin/BiliRecorder` 由外部干净导入创建，不在本地 remote） |
| 工作区是否干净 | **否** |

### 2.1 未提交修改（32 个已跟踪文件：31 改 + 1 删）

`git diff --stat` 约 `+3432 / -313`。主要为：

- `final-delivery/` 下 16 个交付文档（`FINAL_REPORT.md`、`FILE_MANIFEST.md`、`TEST_RESULTS.md`、`KNOWN_ISSUES.md`、`SHA256SUMS.txt` 等）在 HEAD 之后被继续修订，**未提交**。
- `release/0.5.1/` 的 `FILE_MANIFEST.md`、`README.md`、`RELEASE_NOTES.md`、`SHA256SUMS.txt`。
- `research/stage-2/logs/`、`research/stage-3/logs/` 网关日志（含 1 个删除 `gateway-backend-stdout.log.2`）。
- 完整清单见 [root_tracked_changes.txt](root_tracked_changes.txt)。

### 2.2 未跟踪文件（474 项）

主要类别：新增合规文档（`final-delivery/REPRODUCIBLE_BUILD.md`、`LICENSE_COMPLIANCE.md`、`THIRD_PARTY_*.md`、`FFMPEG_*.md`、`licenses/GPL-3.0.txt` 等）、发布材料（`release/0.5.1/GITHUB_RELEASE.md`、`UPLOAD_MANIFEST.md`）、`research/github-release-prep/`、`research/competition-submission-2026/`、`research/stage-10/ffmpeg/`、根目录 PPT `BiliRecorder-项目汇报-0.5.1.pptx`、`docs/COMPETITION_PREPARATION_2026.md`。全量见 [root_untracked_full.txt](root_untracked_full.txt)。

### 2.3 分支与合并状态

| 分支 | tip | 相对 stage-2 |
| --- | --- | --- |
| `stage-2` | `572072d` | 当前 |
| `stage-1` | `63f7caf` | **是 stage-2 祖先**（历史点，已含） |
| `feature/ui-brand-0.5.0` | `133f740` | **是 stage-2 祖先**（0.5.0 品牌工作，已含） |

- 无 stash。无 upstream tracking，故无「未推送提交」概念（本地仓库）。
- **风险**：`final-delivery/` 与 `release/0.5.1/` 的最终文档内容处于「已修改/未提交」状态；HEAD 提交 `572072d` 里的这些文档**不是最新磁盘版本**。若需可追溯交付基线，接手后应决定如何提交这些收尾（本次不代为提交）。

## 3. 源码工作树状态（`project/BililiveRecorder`）

| 项 | 值 |
| --- | --- |
| 当前分支 | `birecorder/stage-2-runtime-cookie` |
| HEAD 提交 | `7b9b359d8bf8f6bc277af1319dc5a92a9b07cfd8` |
| remote | `upstream` → `https://github.com/BililiveRecorder/BililiveRecorder.git`（只读研究基线，不应向其推送） |
| 上游基线 | 官方 `v2.20.0` = commit `a27640a…`；本地有 tag `baseline-v2.20.0` |
| 相对 v2.20.0 的本地补丁 | **2 个提交**（见 3.1） |
| 子模块 | `webui/source` = `08fd0be…`；`test/data` = `28aa6c6…`（与 AGENTS.md 基线一致） |
| 工作区是否干净 | **基本干净**，仅未跟踪 `.artifacts/`（构建缓存） |

### 3.1 Core 本地补丁（未推送到任何远端）

```
7b9b359 test(flv): cover disk-full write failure cleanup
3a81809 fix(core): keep runtime cookies out of config and logs
```

- 分支 `birecorder/stage-2-runtime-cookie` **无 upstream tracking，属本地专属分支，未推送**。这两个提交仅存在于本机。
- 内容（据 Explore 结构核验）：
  - `3a81809`：`Core/Config/ConfigParser.cs` 增加 `ApplyRuntimeCookie(...)`，从环境变量 `BREC_COOKIE` 注入 Cookie，序列化配置时剥离 Cookie，并停止记录原始配置 JSON；测试 `RuntimeCookieTests.cs`。
  - `7b9b359`：FLV 磁盘写失败清理测试。
- 另有历史分支 `birecorder/stage-1`（旧点，被当前分支包含）。
- `SEND_GIFT_V2`（commit `a27640a`）经核验属**上游 v2.20.0 自带**，非本地补丁。

### 3.2 关联 worktree（实验/测试，勿动）

| worktree | 分支 | HEAD | 未提交状态 |
| --- | --- | --- | --- |
| `BililiveRecorder` | `birecorder/stage-2-runtime-cookie` | `7b9b359` | 仅 `.artifacts/` 未跟踪 |
| `BililiveRecorder-lifecycle` | `experiment/synthetic-stream` | `a27640a` | **`M BililiveRecorder.Core/Api/Http/HttpApiClient.cs`（未提交实验改动）** |
| `BililiveRecorder-npm-worktree` | `stage-2/npm-upgrade` | `45a8819` | 子模块指针 `? webui/source` |
| `BililiveRecorder-reliability` | `test/synthetic-stream-loopback` | `0d40e35` | 仅 `.artifacts/` 未跟踪 |

- 这些为合成流/可靠性/npm 实验分支，**非交付基线**。`lifecycle` 有一处未提交的 `HttpApiClient.cs` 修改，属实验遗留，接手后请自行判断去留，本次不代为处理。

## 4. 关键历史提交速查（根仓库 `stage-2`，最近 20）

```
572072d docs: record final source snapshot commit
55da8ab fix: finalize source provenance and third-party notices
8bd308f docs: finalize 0.5.1 delivery report and checksums
91cadc9 docs: link release hashes without embedding build identifiers
678532d fix: replace the previous source bundle archive
510acf1 fix: scope and sanitize the corresponding source snapshot
12f45bb fix: use relative paths for source bundle extraction
8db8330 fix: handle Windows paths in source bundle tar extraction
e2e6d2a fix: close playback and compliance gaps for 0.5.1
c3009ec docs: finalize source-only snapshot checksum
6ce560a docs: record 0.5.1 compatibility and core acceptance
e8210ee test: close core acceptance gaps and audit setup payload
ec4b3ab docs: finalize EXE installer delivery and checksums
9e7ac57 feat: add Chinese graphical setup for 0.5.1
e7db616 docs: include 0.5.1 corresponding source snapshot
2197f84 docs: add final 0.5.1 delivery report
a39fc19 release: deliver BiliRecorder 0.5.1 final package
f29c6cc fix: harden release packaging and reconnect reliability
133f740 docs: deliver 0.5.0 brand UI and icon evidence
0ad2555 feat(ui): unify dark brand theme and Windows app icon
```

## 5. 接手 Git 待办建议

1. 决定如何收尾根仓库 32 改 + 474 未跟踪（提交/整理/丢弃各自判断，勿盲目 `git add -A` 或 `clean`）。
2. 备份源码分支 `birecorder/stage-2-runtime-cookie` 的两个本地提交（当前未推送，机器故障即丢失）。
3. 明确交付物二进制（`final-delivery/` 包、`project/BililiveRecorder` 工作树）不在版本控制内，需独立备份。
4. 公开仓库 `mguoxin/BiliRecorder` 与本地仓库无 remote 关系，任何后续发布动作前先在 GitHub 侧核对现状。
