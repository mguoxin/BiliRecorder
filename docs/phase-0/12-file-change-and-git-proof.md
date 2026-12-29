# 12 文件变更清单与 Git 状态证明

- 日期：2026-12-28（Asia/Shanghai）
- 目的：证明 D+ 路线 Phase 0 只产生允许的文档类变更，未修改产品源码、Core、安装包、依赖或用户数据。
- 分支：`docs/dplus-phase-0`
- 创建分支的基线：根仓库 `stage-2` @ `319d3f5128d867d2a1beb01591e087522206d6e7`
- 基线与冻结数据见 [01-baseline-freeze.md](01-baseline-freeze.md)、官方上游差异见 [02-upstream-diff.md](02-upstream-diff.md)。

## 1. 变更前状态（只读核对）

```text
branch=stage-2
head=319d3f5128d867d2a1beb01591e087522206d6e7
commits=61
status_count=0
phase0_exists=False
tag/remote: 无
```

据此从 `stage-2` 创建并切换到 `docs/dplus-phase-0` 分支；创建前工作树干净，无未提交/未跟踪文件被覆盖。

## 2. 第一个提交（Phase 0 设计文档 00–11）

```text
commit 38068e8ecc3da091d13789c0f2c2c45ee1bb0bab
short  38068e8
subject docs(phase-0): freeze D+ target architecture and migration plan
changes 12 files changed, 2829 insertions(+)
```

`git diff --name-status stage-2..38068e8` 输出（全部为新增 A，路径全部位于 `docs/phase-0/`）：

```text
A	docs/phase-0/00-README.md
A	docs/phase-0/01-baseline-freeze.md
A	docs/phase-0/02-upstream-diff.md
A	docs/phase-0/03-module-retention-matrix.md
A	docs/phase-0/04-target-architecture.md
A	docs/phase-0/05-persistent-data-model.md
A	docs/phase-0/06-interface-contracts.md
A	docs/phase-0/07-remux-state-machine.md
A	docs/phase-0/08-ui2-v2-migration-spec.md
A	docs/phase-0/09-phase-1-5-plan.md
A	docs/phase-0/10-test-acceptance-criteria.md
A	docs/phase-0/11-risks-and-rollback.md
```

提交后、写入本文件前检查：`git status --porcelain` 输出为空（`status_before_12=0`）。

### 2.1 文档文件哈希（SHA-256，文件范围：各完整文件的工作树字节；计算时间：2026-12-28）

| 文件 | 字节数 | SHA-256 |
| --- | ---: | --- |
| `docs/phase-0/00-README.md` | 11,233 | `502d8d21e83588755f75c4d25937d5d719e1ffe02bb23103f7eb352b2c50a25f` |
| `docs/phase-0/01-baseline-freeze.md` | 19,685 | `25bbfaa90471b5c1a506dc95c25a95879f70b307ac1aa9ef34f240c7f703e2ee` |
| `docs/phase-0/02-upstream-diff.md` | 14,770 | `722c760c311a1f5df330f18aa747eeacc44b62c19c31165794495988e7f4ff4e` |
| `docs/phase-0/03-module-retention-matrix.md` | 24,733 | `052d69bd64fb1e4679ccfa8a0464ae065d52ee53cd2054f53bed1cbd4ffdf4c8` |
| `docs/phase-0/04-target-architecture.md` | 22,473 | `fc018b68a289a3795abf19b1079784354b23c4f7836320858008190ff3284ea4` |
| `docs/phase-0/05-persistent-data-model.md` | 38,041 | `4876855fd8d68ef71788ce715cef5d5193f2912defa681de78a929ff4d97a8c4` |
| `docs/phase-0/06-interface-contracts.md` | 37,627 | `8e2f0c6b62012396f03bec64ab9c5f70daa7fa89ca765607a098c5ad91bb76e1` |
| `docs/phase-0/07-remux-state-machine.md` | 42,237 | `b3e63df1e87e3bea2312b5531cdef76250f7c20e4d16e89294915b1b9e1b00cd` |
| `docs/phase-0/08-ui2-v2-migration-spec.md` | 31,953 | `004973e0da0c77730ba8b083fbd84b30a7ce19bc7e4a310200695fdb4959d564` |
| `docs/phase-0/09-phase-1-5-plan.md` | 35,894 | `a851615a6c340384eefe3656f7c059faeabdf70786a5debca573dffb90059f1f` |
| `docs/phase-0/10-test-acceptance-criteria.md` | 19,622 | `540e9ee1a2d113c8107311ca51a96e78b18ef6c27f86b4d122dff355703ef297` |
| `docs/phase-0/11-risks-and-rollback.md` | 15,098 | `7bb7f5e8c27e6d0ffc07cb67e814dfb7d4358054490bbbf25a8f1aaa019e8789` |

说明：本文件（`12-file-change-and-git-proof.md`）为第二个提交新增；自指文件不把自身哈希列入表内。其提交由 `git log -1 --stat` 与最终交付消息中的 `git status`/提交号证明。

## 3. 第二个提交（本证明文件）

```text
subject docs(phase-0): add file change and git status proof
added   docs/phase-0/12-file-change-and-git-proof.md
```

可在仓库中只读复核：

```powershell
git -C C:\Users\kglpl\Desktop\BiliRecorder log -2 --oneline
git -C C:\Users\kglpl\Desktop\BiliRecorder show --stat --oneline HEAD
git -C C:\Users\kglpl\Desktop\BiliRecorder diff --name-status 319d3f5..HEAD
git -C C:\Users\kglpl\Desktop\BiliRecorder status --porcelain
```

预期结果（完成交付时已实际验证）：

- `diff --name-status 319d3f5..HEAD` 只有 `docs/phase-0/` 下的新增文件（00–12，共 13 个 `.md`；00 索引 + 12 项交付，其中交付物 3–12 与 00–11 的对应关系见 00-README 第 3 节）。
- `git status --porcelain` 输出为空（工作树干净）。
- 当前分支为 `docs/dplus-phase-0`，未切换回 `stage-2`、未合并、未推送、未创建 tag/Release。

## 4. 未变更边界证明

### 4.1 Core 与实验 worktree（本次仅文档提交后复核）

```text
Core 主工作树: project/BililiveRecorder
  branch=birecorder/stage-2-runtime-cookie
  HEAD=7b9b359d8bf8f6bc277af1319dc5a92a9b07cfd8
  status=?? .artifacts/   （与冻结前一致，未新增已跟踪文件改动）
BililiveRecorder-lifecycle:
  branch=experiment/synthetic-stream, HEAD=a27640a
  status: M BililiveRecorder.Core/Api/Http/HttpApiClient.cs （冻结前已有未提交实验改动，未触碰）
BililiveRecorder-npm-worktree:
  branch=stage-2/npm-upgrade, HEAD=45a8819
  status: ? webui/source （冻结前已有子模块实验指针，未触碰）
BililiveRecorder-reliability:
  branch=test/synthetic-stream-loopback, HEAD=0d40e35
  status: ?? .artifacts/ （冻结前已有未跟踪构建产物，未触碰）
```

- 没有对 `project/` 下任何源码、测试、安装器、Media CLI、UI 文件执行写操作；没有运行 `git add`/`commit` 于 Core 或实验 worktree。
- 没有修改 Core 的 `v2.20.0` 标签、`upstream/dev` 引用或官方远程。

### 4.2 公开镜像与 0.5.1 交付

```text
artifacts/github-release/BiliRecorder:
  status: ## main...origin/main
  HEAD: 9204cfb
  tag at HEAD: v0.5.1
```

- `final-delivery/` 目录未写入、未覆盖、未删除；0.5.1 资产哈希与 01 冻结表一致（本阶段未重算后改动任何文件）。
- 未向 GitHub 推送、未创建/修改 Release、未上传/替换任何资产。
- 未安装/升级/删除依赖，未运行安装器/Setup，未启动产品构建/测试，未读写真实用户数据目录或真实 B 站凭据。

### 4.3 Phase 0 允许 vs 实际执行对照

| 允许项 | 实际执行 | 证据 |
| --- | --- | --- |
| 读取项目源码/文档 | 是（只读） | 工具调用记录与本文引用路径 |
| 读取官方上游公开仓库 | 是（GitHub API/`git ls-remote`/本地 upstream 引用） | 02 号文档 |
| 只读静态分析与离线验证 | 是 | 01/02/03/05–08 |
| 创建 Phase 0 专用设计文档 | 是，`docs/phase-0/*.md` 13 个文件 | 本文 |
| 在隔离文档分支整理并提交 | 是，`docs/dplus-phase-0` 两个提交 | 本文 |
| 修改产品源码/Core/正式安装包/依赖/生产配置/用户数据 | **否** | 4.1/4.2 与实际 `git diff` |
| 开始 Phase 1 代码开发/真实 B 站登录/真实录制 | **否** | 未创建代码分支、未运行录制/登录流程 |
| 修改 DouyinLiveRecorder-Desktop | **否** | 只读访问其 `src/dlrecorder` 文件 |

## 5. 文档内容与实际依据对应（抽查索引）

| 文档结论 | 依据文件/命令 |
| --- | --- |
| 根/Core/实验 worktree/公开镜像基线 | 01 号文档第 1–3 节；`git rev-parse`、`git worktree list`、`git status --short` |
| 0.5.1 七个资产与哈希 | `final-delivery/SHA256SUMS.txt`、`final-delivery/FILE_MANIFEST.md`、`artifacts/github-release/release-api.json`、`public-release-verification.json`；本机 `Get-FileHash` 复算一致 |
| 官方稳定版 `v2.20.0` vs `dev` 7 提交 | 02 号文档；GitHub API 读取 + `git -C project/BililiveRecorder log v2.20.0..upstream/dev` |
| 本地 Core 两补丁 + 三个 diff 文件 | `git -C project/BililiveRecorder diff --stat v2.20.0..HEAD`；`show` 两提交 |
| P0 三处缺陷 | 06 号文档：`types.ts:134`、`RoomsPage.vue:173,236`、`client.ts:110-115`、`ui-adapter.js:509-512`、`file-index.js:68-105,82`、`HistoryPage.vue:31-41,73`、`gateway-ui-e2e.mjs:26-30`、`LibraryPage.vue:30,74,106` |
| UI2 v2 令牌/组件/导航 | 08 号文档：Douyin `theme.py:39-50,57-145,188-259`、`components.py`、`widgets.py`、`pages.py:97-127`、`v2_pages.py` |
| 抖音自动封装对照 | 07 号文档第 10 节：`postprocess_service.py:4,37-40,78-129,151-208,263-283,717-749,930-1010,1023-1027`；`app.py` `_on_recording_finished` |
| 正式交付已有验证/未验证边界 | `final-delivery/TEST_RESULTS.md`、`final-delivery/KNOWN_ISSUES.md`（经 01/10 引用；本阶段未重跑） |

## 6. 结论

Phase 0 已完成文档类交付并通过 Git 证明：**唯一变更为 `docs/phase-0/` 下的 13 个 Markdown 文档（00 索引 + 12 项交付），分为两个文档提交，位于隔离分支 `docs/dplus-phase-0`；没有源码、Core、安装包、依赖、配置、数据或 Douyin 项目的改动。** 按任务要求，本阶段到此停止，不启动 Phase 1，等待项目负责人审阅 00-README 第 5 节的关键决策并明确批准。