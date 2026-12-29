# BiliRecorder GitHub 仓库与发布准备专项报告

- 日期：2026-11-30
- 审计范围：Git 仓库、敏感信息、GPL/第三方许可证、0.4.2 候选包、GitHub Releases 与官网接入方案
- 工作方式：只读审计；仅在 `research/github-release-prep/` 创建独立发布准备材料
- 未执行：创建公开仓库、Push、发布 Release、修改生产代码、修改现有分支或提交历史
- 结论：**当前不适合直接公开上传整个本地目录；0.4.2 不适合作为公开正式版发布；发布材料和整改方案已准备。**

## 0. 状态定义与快照说明

- `PASS`：有直接证据证明该项通过。
- `FAIL`：发现明确阻断问题。
- `PARTIAL`：部分完成或存在限制。
- `NOT_CHECKED`：尚未检查或无法在本次范围内确认。

本报告是时点审计。另一研发会话在审计期间持续提交代码，根仓库 HEAD 从审计开始时的 `770fdf5` 推进到 `71e0d444ab6adb3cb903a8e3b9ab0490007711da`，提交数从 33 增至 34，并出现 0.4.3 候选包。本报告不锁定研发最终状态；正式发布前必须在冻结提交上重跑安全检查、构建和验收。

## 1. 当前 Git 仓库状态

| 检查项 | 状态 | 证据与结论 |
| --- | --- | --- |
| 根仓库存在 | PASS | `git status --short --branch` 显示分支 `stage-2` |
| 根仓库远程 | PASS | `git remote -v` 无输出，根仓库未配置远程 |
| 分支 | PASS | `stage-1`、`stage-2`；当前为 `stage-2` |
| 提交历史 | PASS | `git rev-list --count --all` = 34；HEAD = `71e0d444ab6adb3cb903a8e3b9ab0490007711da` |
| 工作树状态 | FAIL | 存在大量既有修改、删除和未跟踪文件；`git status` 共 353 行，包含日志、运行结果和构建产物 |
| 上游正式源码 | PASS | `project/BililiveRecorder` 是独立 Git 工作树，remote 指向官方仓库 |
| 上游基线 | PASS | `v2.20.0^{}` = `a27640a33bcc35e09c76111c14e1d3627805e483` |
| 上游本地修改 | PASS | 相对 `upstream/dev` 落后 7、领先 2；相对 v2.20.0 仅 3 个文件、132 增/14 删 |
| 子模块 | PASS | WebUI `08fd0be31c7d4a496f9202199ff3b4a9e05e8d56`；test-data `28aa6c68ae6abf3242e42db703ef1676ecbb22fd` |
| 根仓库收录上游源码 | FAIL | 根 `.gitignore` 忽略 `project/BililiveRecorder/`；`git ls-files project/BililiveRecorder` = 0，不是 gitlink/子模块 |
| 不可达对象 | PASS | `git fsck --full --unreachable --no-reflogs` 无输出 |

### 1.1 仓库关系

根仓库主要管理自研代码、文档、测试和研究证据；官方源码位于被忽略的嵌套工作树。根仓库历史不包含正式上游源码，因此不能把当前根仓库直接当作完整 Corresponding Source。

正式上游分支：

- 分支：`birecorder/stage-2-runtime-cookie`
- HEAD：`7b9b359d8bf8f6bc277af1319dc5a92a9b07cfd8`
- 上游基线：`a27640a33bcc35e09c76111c14e1d3627805e483`
- 两个本地提交：
  - `3a81809590251f338673602356f18548036b36ed`：运行时 Cookie 修复。
  - `7b9b359d8bf8f6bc277af1319dc5a92a9b07cfd8`：磁盘满写入失败清理测试。

### 1.2 体积与内容

- 根仓库 tracked 文件约 1,280 个、27.01 MiB，主要包括自研源码、文档、研究日志和测试证据。
- 未跟踪内容超过 1 GiB，主要是 `.artifacts/`、可靠性测试媒体和运行结果。
- ignored 内容超过 55 GiB，主要是 `.runtime/`、`dist/`、`.staging/`、依赖缓存和安装产物。
- `research/` 中有多份 2–3.5 MiB 的 JSON/JSONL/日志，包含本机路径和运行细节，不适合原样公开。

## 2. 是否适合公开上传

**结论：FAIL。当前本地工作目录不适合直接公开上传。**

原因：

1. 根仓库包含大量研发证据、日志、测试运行结果和本机绝对路径。
2. 官方源码被根仓库忽略，直接 Push 根仓库无法提供完整对应源代码。
3. 工作树有另一会话的并发修改和未跟踪产物，无法形成可复现的冻结发布快照。
4. 0.4.2 候选包的许可证、调试文件、路径残留和验收状态尚未收口。
5. 当前历史包含开发过程中的本机路径和运行时测试记录，不适合作为面向公众的首次提交历史。

建议新建干净公共仓库，只导入审计后的自研源码、精选文档、测试、许可证和 NOTICE；不要 Push 当前根仓库或关联工作树。

## 3. 需要排除的文件及原因

| 路径/类别 | 处理 | 原因 |
| --- | --- | --- |
| `project/BililiveRecorder/`、`BililiveRecorder-lifecycle/`、`BililiveRecorder-npm-worktree/`、`BililiveRecorder-reliability/` | 不直接推送工作树 | 嵌套 Git 仓库/关联工作树，含构建产物和实验状态；应通过上游 fork 或干净 subtree 导入 |
| `project/birecorder-shell/.artifacts/` | 排除 | 构建产物、PDB、测试文件 |
| `**/dist/`、`**/.staging/`、`**/.runtime/` | 排除 | 安装包、运行时令牌、用户数据、测试状态 |
| `**/node_modules/`、`**/bin/`、`**/obj/`、`**/.nuget-packages/`、`**/.dotnet-home/` | 排除 | 依赖和编译缓存，不应进入源码仓库 |
| `research/**/logs/`、`research/**/runtime/` | 排除原始文件 | 含本机路径、运行细节和可能的令牌；仅保留脱敏摘要 |
| `tests/**/runs/`、`tests/**/results/`、`tests/stage-3/installer/results/` | 排除 | 测试运行产物和临时安装数据 |
| `*.zip`、`*.tar`、`*.exe`、`*.dll`、`*.pdb`、`*.mp4`、`*.flv` | 默认排除 | 大体积二进制/媒体；仅通过 GitHub Releases 发布验收后的资产 |
| `.env`、`.env.*` | 排除真实配置 | 仅保留 `.env.example`；当前 `.env.gateway` 只有非敏感开关，也应改为示例配置 |
| `gateway-control.json`、`gateway-session.json` | 排除 | 本地回环控制令牌和会话状态 |
| `*.pem`、`*.key`、`*.pfx`、`*.p12`、`cookies*`、`credentials*`、`secrets*` | 排除 | 凭据和密钥高风险管理规则 |
| `experiments/`、`project/prototypes/` | 默认排除 | 工具缓存、废弃原型和实验代码，不属于发布源码 |
| `AGENTS.md`、内部授权、竞赛准备、独立评审材料 | 不公开或脱敏后公开 | 内部协作资料，可能包含流程、路径和评审细节 |

独立 `.gitignore` 模板已生成：`research/github-release-prep/.gitignore`。

## 4. 敏感信息检查结果

### 4.1 当前工作树

本次作用域扫描覆盖 2,587 个文本文件，跳过二进制、依赖缓存、构建产物和大型媒体。另执行了更广泛的只读扫描，覆盖 tracked、untracked 和部分 ignored 文本。

| 类型 | 状态 | 结果 |
| --- | --- | --- |
| 真实 Cookie / SESSDATA / bili_jct | PASS | 未发现可直接使用的真实值；命中为代码、测试和占位符 |
| Access Token / API Key / 密码 | PASS | 未发现真实凭据；命中为测试令牌、变量名和日志误报 |
| 私钥 | PASS | 未发现 PEM/OpenSSH/RSA/EC 私钥头 |
| 本地控制令牌 | PARTIAL | `.runtime/` 下存在多个 `gateway-control.json` / `gateway-session.json`，含随机回环令牌；未验证有效性，必须排除且不得提交 |
| 环境文件 | PASS | `.env.gateway` 仅 `VITE_USE_MOCK=false`；`.env.example` 为占位说明 |
| 本机绝对路径 | FAIL | 文档、源码、日志和测试中大量存在 `C:\Users\<用户名>\...`；公开前需脱敏 |
| 日志 | FAIL | 多份日志包含运行路径、命令和测试细节，不应原样公开 |
| 个人账号信息 | PARTIAL | 未发现真实 B 站账号数据；包内存在开发者用户名和路径残留 |

### 4.2 处理建议

1. 公共仓库使用干净导入，不沿用当前开发历史。
2. 所有文档和源码中的本机路径改为相对路径或环境变量。
3. 将真实环境变量统一改为 `.env.example`，并在 `.gitignore` 中忽略 `.env.*`。
4. 删除发布包中的 PDB、MockGateway 和调试符号，或改为可选调试包。
5. 在 CI 中加入 gitleaks/等价扫描和“本机路径”规则。
6. 对运行时控制令牌文件执行永久排除；如担心历史令牌有效，先使活跃实例失效。

## 5. Git 历史安全检查结果

对根仓库全部可达 Git 对象执行只读扫描：

- 唯一对象：1,458
- Blob：1,180
- 二进制跳过：30
- Cookie 关键字：241 处 / 18 个路径
- Token 关键字：11 处 / 4 个路径
- 私钥：0
- 本机用户路径：17,368 处 / 544 个路径

命中 Cookie/Token 的文件主要为：

- `project/birecorder-gateway/src/credentials.js`
- `project/birecorder-gateway/src/security.js`
- `project/birecorder-gateway/test/security.test.mjs`
- `project/birecorder-gateway/test/selftest.js`
- `project/birecorder-installer/diagnostics.ps1`
- `project/birecorder-ui/src/pages/SettingsPage.vue`
- `project/birecorder-ui/tests/gateway-ui-e2e.mjs`
- `research/stage-3/logs/security-unit-*.log`
- `tests/stage-3/installer/test-migration-diagnostics.ps1`

人工/规则复核未发现真实密钥或账号值；`CancellationToken`、压缩脚本表达式等为误报。历史中 `.env.gateway` 和 `.env.example` 曾提交，但内容为非敏感占位/开关。

**结论：PARTIAL。** 未发现已确认的真实凭据泄露，但历史包含大量本机路径和运行证据，且本次未使用在线密钥验证服务，不能保证零泄露。正式发布前必须对干净仓库的完整历史重跑专业 secret scanner。

## 6. GPL-3.0 合规检查结果

| 检查项 | 状态 | 证据与结论 |
| --- | --- | --- |
| 上游 GPL 文本完整 | PASS | `project/BililiveRecorder/LICENSE` 为完整 GPLv3；副本 SHA-256 = `0b383d5a63da644f628d99c33976ea6487ed89aaa59f0b3257992deac1171e6b` |
| 上游版权声明 | PASS | `Directory.Build.props` 保留 `Copyright © 2018-2026 Genteure` |
| 许可证/版权文件未被修改 | PASS | `git diff --exit-code v2.20.0..HEAD -- LICENSE Directory.Build.props` 返回 0 |
| 修改说明 | PARTIAL | 已有 `UPSTREAM_AND_MODIFICATIONS.md` 和提交记录；安装包内缺少显著修改日期/文件说明 |
| 自有代码许可声明 | PARTIAL | 自有代码未见统一 SPDX/版权头；建议公开前补充 |
| 交互界面法律通知 | NOT_CHECKED | 尚未确认 UI 是否按 GPLv3 第 5(d) 条显示适当法律通知 |
| 完整 Corresponding Source | FAIL | 0.4.2 包未包含完整上游源码、自研源码、子模块内容、锁文件和构建脚本 |
| 书面要约 | FAIL | 未发现符合 GPLv3 第 6(b) 条的书面要约 |
| 源代码网络获取方式 | PARTIAL | 本地有源码和构建文档，但根仓库无远程，公开获取渠道尚未建立 |
| 组合作品法律判断 | NOT_CHECKED | 独立 UI 与 GPL Core 的组合关系需法律确认 |
| LGPL 履行方式 | NOT_CHECKED | FFmpeg 的源码/重链接履行方式需法律确认 |
| User Product / Installation Information | NOT_CHECKED | 需结合分发方式确认是否适用 |

GPLv3 第 5 条要求修改版本显著标明修改及日期，并按 GPLv3 授权整个作品；第 6 条要求分发目标码时提供机器可读 Corresponding Source，或使用符合要求的书面要约/网络获取方式。仅放置 LICENSE 文件不足以满足二进制分发义务。

**结论：PARTIAL；对当前 0.4.2 二进制公开分发判定为 FAIL。** 本报告是工程合规审计，不构成法律意见。

## 7. 第三方依赖许可证检查结果

### 7.1 NuGet

对官方 CLI `net8.0` 目标进行分析：

- 外部包：125
- 有 license 元数据或 license URL：123
- 包目录含 license/notice/copying 文本：34
- 无本地许可元数据/文本：2
  - `HierarchicalPropertyDefault/0.1.4-beta-g75fdf624b1`
  - `StructLinq/0.28.1`

已识别许可标识主要包括 MIT、Apache-2.0、BSD-2-Clause、BSD-3-Clause，以及 Microsoft 许可链接。未发现明显 copyleft 冲突标识，但未完成逐包全文审查，不能据此宣布完全兼容。

### 7.2 npm

- `project/birecorder-ui/package-lock.json`：222 个包，license 字段缺失 0。
- 上游 WebUI `package-lock.json`：333 个包，license 字段缺失 0。

license 字段齐全不等于通知义务完成；候选包未附完整前端依赖许可清单。

### 7.3 运行时和媒体组件

| 组件 | 状态 | 结果 |
| --- | --- | --- |
| .NET Runtime | PASS | 包内含 .NET 许可证和第三方通知 |
| 上游 GPL | PASS | 包内含 GPL-3.0 文本 |
| Node.js | FAIL | 只有网址，无完整 LICENSE 文本 |
| FFmpeg | FAIL | 无构建对应许可证文本、源码或重链接说明 |
| WebView2 SDK | FAIL | 未包含 Microsoft BSD-3-Clause LICENSE/NOTICE 文本 |
| 安装器运行时 | PASS | 自定义 PowerShell 脚本，未发现额外安装器运行时 |

**结论：PARTIAL。** 依赖许可证据部分存在，但通知包和对应源代码尚未收口；两个 NuGet 包许可信息未知。

## 8. README 和其他发布材料准备情况

已在 `research/github-release-prep/` 生成：

| 文件 | 状态 | 用途 |
| --- | --- | --- |
| `README.md` | PASS | 面向用户和开发者的项目说明、安装、架构、限制和许可证 |
| `LICENSE` | PASS | 从上游完整复制的 GPL-3.0，哈希一致 |
| `NOTICE` | PARTIAL | 上游、修改和第三方声明草案；发布前必须补齐 |
| `.gitignore` | PASS | 覆盖依赖、产物、运行时、凭据、日志和二进制 |
| `UPSTREAM_AND_MODIFICATIONS.md` | PASS | 上游基线、子模块、补丁和自研组件清单 |
| `templates/RELEASE_NOTES.md` | PASS | GitHub Release 说明和验收证据模板 |
| `PUBLIC_RELEASE_CHECKLIST.md` | PASS | 公开发布前逐项检查清单 |

这些材料是独立草案，没有修改现有生产代码或根仓库历史。

## 9. 0.4.2 安装包发布适用性

### 9.1 产物与完整性

| 项目 | 结果 |
| --- | --- |
| ZIP | `project/birecorder-installer/dist/BiliRecorder-0.4.2-win-x64.zip` |
| ZIP 大小 | 223,641,943 字节 |
| ZIP SHA-256 | `2f43b9c7dab0d09ba551c93cc55205fad9b4dcccaec925bec9ccf085c0ac8385` |
| TAR | `project/birecorder-installer/dist/BiliRecorder-0.4.2-win-x64.tar` |
| TAR 大小 | 544,000,000 字节 |
| TAR SHA-256 | `f553cbb2b6f01d1f4d57ff86ab44ae468d93a50504990f03415627037beeedd4` |
| 文件数 | 940 |
| 解压大小 | 543,235,108 字节 |
| ZIP CRC | PASS，`unzip -t` 无错误 |
| 内部 SHA-256 | PASS，`sha256.json` 中 938 项全部匹配；清单不含自身和 `sha256.json` |
| 安装器形态 | PowerShell `install.ps1`，不是 EXE/MSI |

### 9.2 发布阻断项

1. **验收未完成**：0.4.2 报告为整体 `PARTIAL`；24 小时 soak 尚未最终收口；真实 B 站为 `WAITING_FOR_USER_AUTHORIZATION`。
2. **调试/测试文件误带**：包含 `MockGateway.dll/exe/deps/runtimeconfig` 和 5 个后端 PDB。
3. **本机信息残留**：`manifest.json`、多个 DLL/PDB 含开发者用户名和源码路径。
4. **许可材料不完整**：Node、FFmpeg、WebView2 和完整依赖通知缺失。
5. **对应源代码不完整**：包内只有部分源码片段，缺少完整 Core、桌面壳、UI、锁文件和构建材料。
6. **未签名**：主程序、BackendHost、FFmpeg 为 `NotSigned`；Node、.NET、WebView2 为 Microsoft/OpenJS 有效签名。
7. **版本已前进**：当前研发已产生 0.4.3；重建 0.4.2 必须锁定根提交 `b8ec8af93f022941a6830f61d8a15c58e40af470` 和 Core 提交 `7b9b359d8bf8f6bc277af1319dc5a92a9b07cfd8`，不能使用当前 HEAD。

**结论：PARTIAL（可作为本地候选测试包）；FAIL（不可作为公开正式版或未整改的公开候选版上传）。**

## 10. GitHub 仓库推荐结构

### 10.1 推荐方案：主仓库 + 上游 fork

1. `BililiveRecorder` fork：保留官方源码和两个最小补丁，公开发布对应源码。
2. `BiliRecorder` 主仓库：保存桌面壳、网关、UI、媒体工具、安装器、文档和测试。
3. 主仓库通过 `.gitmodules` 或构建脚本锁定 fork 的精确提交。
4. 每个二进制 Release 同时提供自定义 `source.zip`，包含主仓库、fork、子模块内容、锁文件和构建脚本。

优点：上游关系清晰、补丁小、易同步；缺点：需要维护两个仓库和自定义源码打包流程。

### 10.2 单仓库备选

如负责人希望只维护一个仓库，可使用 `upstream/` subtree 保存官方 v2.20.0 + 补丁，再放置自研代码。首次导入必须是干净提交，不把当前工作树或研究历史带入。

### 10.3 主仓库目录

```text
BiliRecorder/
├── README.md
├── LICENSE
├── NOTICE
├── UPSTREAM_AND_MODIFICATIONS.md
├── SECURITY.md
├── .gitignore
├── app/
│   ├── gateway/
│   ├── media/
│   ├── shell/
│   ├── ui/
│   └── installer/
├── docs/
│   ├── ARCHITECTURE.md
│   ├── INSTALLATION.md
│   ├── USER_GUIDE.md
│   ├── BUILDING.md
│   └── KNOWN_LIMITATIONS.md
├── tests/
├── scripts/
├── third-party/
│   └── licenses/
└── .github/
    ├── ISSUE_TEMPLATE/
    ├── PULL_REQUEST_TEMPLATE/
    └── workflows/
```

### 10.4 仓库名称与简介

- 名称：`BiliRecorder`
- 简介：`Windows B 站直播录播软件，基于 BililiveRecorder，提供独立桌面 UI、安全凭据、文件管理和安装回滚。`
- 语言：中文为主，英文摘要可选。
- 主题：`bilibili`、`live-recorder`、`windows`、`desktop`、`gpl-3.0`

## 11. GitHub Releases 发布方案

### 11.1 版本策略

- 未最终验收：只发布 `v0.4.2-rc.1` 之类的 Pre-release，并明确“候选版”。
- 最终验收完成且用户批准后：才可发布 `v0.4.2` 或后续稳定版本。
- 不在 README 或官网把 0.4.2 写成“稳定版”。

### 11.2 推荐 Release 资产

- `BiliRecorder-v0.4.2-rc.1-win-x64.zip`
- `SHA256SUMS.txt`
- `BiliRecorder-v0.4.2-rc.1-source.zip`
- `THIRD_PARTY_NOTICES.txt`

稳定版如需固定下载名，可额外上传 `BiliRecorder-win-x64.zip`，用于 `releases/latest/download/`。

### 11.3 发布流程

1. 研发会话冻结提交并完成最终验收。
2. 在干净环境从源码构建，核对版本和哈希。
3. 生成完整 Corresponding Source 和第三方通知包。
4. 重跑敏感信息、路径、许可证和安装生命周期检查。
5. 用户批准公开仓库和 Release 可见性。
6. 创建 tag 和 Release；候选版勾选 Pre-release。
7. 上传资产并核对 SHA-256。
8. 从未登录浏览器验证下载链接。
9. 用户批准后再更新 Qoder Sites 下载按钮。

### 11.4 下载链接格式

- 最新 Release 页面：`https://github.com/OWNER/REPO/releases/latest`
- 指定版本资产：`https://github.com/OWNER/REPO/releases/download/v0.4.2-rc.1/BiliRecorder-v0.4.2-rc.1-win-x64.zip`
- 最新稳定版固定资产：`https://github.com/OWNER/REPO/releases/latest/download/BiliRecorder-win-x64.zip`

`OWNER` 和 `REPO` 必须在仓库创建后替换。

### 11.5 Qoder Sites 接入

- 当前没有稳定版：不显示“稳定下载”，或显示“候选版”并指向明确批准的 Pre-release。
- 稳定版发布后：主按钮指向 `releases/latest` 页面；直接下载按钮指向固定资产名。
- 按钮旁显示版本号、文件大小、SHA-256 和系统要求。
- 不在 Qoder Sites 托管安装包副本，避免版本和哈希分叉。
- 发布后自动或手动核对官网链接与 GitHub Release 资产名。

## 12. 尚未解决的问题和风险

| 优先级 | 问题 | 影响 | 建议 |
| --- | --- | --- | --- |
| P0 | 0.4.2 未最终验收 | 不能宣称稳定 | 等待研发会话完成 soak 和用户授权的真实 B 站验收 |
| P0 | 对应源代码不完整 | GPL 二进制分发阻断 | 建立公开源码仓库和 source.zip 生成流程 |
| P0 | Node/FFmpeg/WebView2 许可文本缺失 | 第三方通知阻断 | 补齐完整文本和必要源码/重链接材料 |
| P0 | 包内含 PDB/MockGateway/路径残留 | 隐私和发布质量风险 | 清理生产包并重打包 |
| P1 | 主程序和 FFmpeg 未签名 | SmartScreen 和可信度问题 | 申请代码签名证书并签名 |
| P1 | 根仓库历史含本机路径和研发证据 | 不适合直接公开 | 使用干净仓库导入 |
| P1 | 两个 NuGet 包许可信息未知 | 合规不确定 | 上游核查或替换 |
| P1 | 当前工作树并发变化 | 审计快照可能过期 | 冻结提交后重跑全部检查 |
| P2 | 安装器为 PowerShell 脚本 | 普通用户体验和安全提示 | 后续提供签名 EXE/MSI |
| P2 | 自动更新未实现 | 维护成本 | 稳定版后规划 |

## 13. 公开发布前还需要用户批准的事项

1. 是否创建公开 GitHub 仓库，以及仓库 owner/名称/简介。
2. 是否采用“主仓库 + 上游 fork”还是单仓库 subtree。
3. 是否允许公开 GPL 源码、补丁和构建说明。
4. 是否购买或提供代码签名证书；本项目不产生未经批准的付费。
5. 是否发布 0.4.2 Pre-release，还是等待最终验收后直接发布稳定版。
6. 是否授权真实 B 站验收，以及使用何种账号/凭据方式。
7. 是否允许在 Qoder Sites 显示下载按钮和 Release 链接。
8. 是否委托法律专业人士复核组合作品、LGPL 和 Installation Information 问题。

在上述事项批准且 P0 问题关闭前，不应创建公开仓库、Push 或发布 Release。

## 14. 主要证据命令

```text
git status --short --branch
git remote -v
git branch -avv
git rev-list --count --all
git log --oneline --decorate --graph --all
git ls-files project/BililiveRecorder
git -C project/BililiveRecorder remote -v
git -C project/BililiveRecorder rev-parse HEAD
git -C project/BililiveRecorder rev-parse 'v2.20.0^{}'
git -C project/BililiveRecorder rev-list --left-right --count upstream/dev...HEAD
git -C project/BililiveRecorder diff --stat v2.20.0..HEAD
git -C project/BililiveRecorder diff --exit-code v2.20.0..HEAD -- LICENSE Directory.Build.props
git -C project/BililiveRecorder submodule status
sha256sum project/birecorder-installer/dist/BiliRecorder-0.4.2-win-x64.zip
sha256sum project/birecorder-installer/dist/BiliRecorder-0.4.2-win-x64.tar
unzip -t project/birecorder-installer/dist/BiliRecorder-0.4.2-win-x64.zip
git fsck --full --unreachable --no-reflogs
```

另使用 Node.js 只读脚本完成 Git Blob 模式扫描、NuGet/npm 许可元数据汇总、包内 SHA-256 清单校验和开发者路径残留检查；未输出任何敏感值。

## 15. 参考来源

- [GNU GPLv3 官方文本](https://www.gnu.org/licenses/gpl-3.0.en.html)
- [GitHub Docs：链接到发行版](https://docs.github.com/zh/repositories/releasing-projects-on-github/linking-to-releases)
- [GitHub Docs：Release Assets API](https://docs.github.com/en/rest/releases/assets)
- [BililiveRecorder 官方仓库](https://github.com/BililiveRecorder/BililiveRecorder)
