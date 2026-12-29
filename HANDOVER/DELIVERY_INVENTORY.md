# DELIVERY_INVENTORY — 交付文件清单、SHA-256、用途、验证状态

交接日期：2026-12-27。哈希由本次交接 `sha256sum` 实测（见「验证状态」）。

## 1. 0.5.1 正式交付包（`final-delivery/`）— 本次交接已实测核验

| 文件 | 大小（字节） | 实测 SHA-256 | 用途 | 验证状态 |
| --- | ---: | --- | --- | --- |
| `BiliRecorder-Setup-0.5.1.exe` | 386,959,257 | `d62137cf12fdb2a1477d6ee6c6e0f526323d0857d3708d84400f91fa8c9cea9c` | 中文图形化安装器（推荐） | 哈希与 `SHA256SUMS.txt` 一致；**未签名** |
| `BiliRecorder-0.5.1-win-x64.zip` | 224,827,851 | `355c4ef4a8fc07f4fa13579cffc5e24b988cb137d2093f4c4ffcceed4c004804` | 便携 ZIP（高级/备用） | 哈希一致 |
| `BiliRecorder-0.5.1-win-x64.tar` | 报告 553,328,640 | `3880312963cf0ab72fe8d5ea7429108a61a68809c84357187796bb49b69e5f06` | 便携 TAR 补充 | 哈希一致 |
| `BiliRecorder-0.5.1-source-setup.zip` | 报告 21,661,875 | `48351591469414c5f5aa10e51545fda0a819e783b9898c23e8a84a9ac104089d` | 对应源码 + 构建脚本 + 测试 + 许可证 | 哈希一致 |
| `BiliRecorder-0.5.1-source.zip` | — | `a59874645c8e97b85268fb2a1fdbb80f611b73067bca8d46c7a87d15bcd369a3` | 源码快照（source-setup 之外变体） | 哈希一致（本地实测） |
| `BiliRecorder-0.5.1-licenses.zip` | 报告 17,673,486 | `a12a38b0e5974e09da6e5959ef8a4447c5a8872679e9df556e2d9e200eea60c7` | 许可证/第三方声明/依赖清单/FFmpeg 材料/relink 脚本 | 哈希一致 |
| `FFmpeg-d59078794d80f5256d5def27e10bb5400a13195c.tar.gz` | 报告 17,357,668 | `0225d764da866fa9bb8412eebb64a1123fc870e50f949dac5a99ca47093baf68` | FFmpeg 精确对应源码归档 | 哈希一致 |

> 注：`final-delivery/BiliRecorder-0.5.1-win-x64/`（1,474 个文件的解包内容）、`final-delivery/history/`、`final-delivery/assets/`、`final-delivery/licenses/`、`final-delivery/screenshots/` 亦在磁盘。二进制包与解包目录**被 `.gitignore` 排除**，不在 Git 版本控制内，仅存在于磁盘（迁移/删除即丢失，务必单独备份）。

**本次交接独立核验结论**：上表 6 个主包 + FFmpeg 归档的实测 SHA-256 与 `final-delivery/SHA256SUMS.txt` 记录的对应值**逐项一致**（交接环境用 `sha256sum` 现场计算）。这属于「已验证产物」层级。

## 2. GitHub 发布资产（外部）— 报告声明，本次未联网复验

`final-delivery/FINAL_REPORT.md`（2026-12-01）声明：Release `v0.5.1` 共 **7 个资产**全部 `uploaded`，GitHub 资产 `digest` 与本地 SHA-256 逐项一致，`SHA256SUMS.txt` 资产哈希 `41f60e718d761de962421131f257aad79c98268d94ec3dd4fd039a098a07d53b`。资产对应上表 EXE/ZIP/TAR/source-setup/FFmpeg 源码/licenses + `SHA256SUMS.txt`。

**验证状态：报告声明**。本交接环境无 `gh` CLI、根仓库无 remote，**未联网复验**。接手后应执行 `gh api repos/mguoxin/BiliRecorder/releases/tags/v0.5.1` 比对 `digest`。

支持证据（磁盘）：`artifacts/github-release/release-api.json`、`repo-api.json`、`public-release-verification.json`、`upload-20261201.log`、`assets/SHA256SUMS.txt`。

## 3. 0.5.0 稳定候选（`release/0.5.0/`、`project/birecorder-installer/dist/`）

- `release/0.5.0/`：发布准备文档（`FILE_MANIFEST.md`、`RELEASE_NOTES.md`、`SHA256SUMS.txt`、`UPSTREAM_AND_MODIFICATIONS.md`、品牌素材/截图）。
- `project/birecorder-installer/dist/BiliRecorder-0.5.0-win-x64.zip`（223,734,889 字节）：0.5.0 原始包，磁盘上（`dist/` 被 gitignore）。
- **验证状态**：磁盘存在；作为历史稳定候选保留，未在本次交接重算哈希。AGENTS.md 明确「不覆盖原始 0.5.0 稳定候选包」。

## 4. `final-delivery/history/` 与 `artifacts/` 历史候选（仅磁盘、非版本控制）

磁盘存在多个历史构建包，哈希与最终交付**不同**（属被取代的中间产物），举例：

- `final-delivery/history/BiliRecorder-0.5.1-win-x64-e6338003.zip`（`e6338003...`）
- `final-delivery/history/BiliRecorder-Setup-0.5.1-{667e607e,b6b577bc,673264f4,6b9f4bd1}.exe`
- `artifacts/public-release/BiliRecorder-0.5.1-win-x64.zip`（`e6338003...`，与最终 `355c4ef4...` **不同**）
- `artifacts/public-release-final/…zip`/`…tar`：实测哈希与最终交付包**一致**（`355c4ef4...`/`38803129...`），可视为最终交付副本。

**验证状态**：磁盘文件，非交付权威。请勿据此混淆「哪个是正式发布版本」——正式权威为第 1 节 `final-delivery/` 主包与第 2 节 GitHub 资产。不得因重复而擅自删除。

## 5. 文档与证据（根仓库，部分已跟踪/部分未提交）

| 路径 | 内容 | 状态 |
| --- | --- | --- |
| `final-delivery/FINAL_REPORT.md`/`TEST_RESULTS.md`/`KNOWN_ISSUES.md`/`INSTALL.md`/`USER_GUIDE.md`/`VERSION.md`/`README.md` | 0.5.1 交付说明 | 已跟踪但**有未提交修改**（见 GIT_HANDOVER） |
| `final-delivery/REPRODUCIBLE_BUILD.md`、`LICENSE_COMPLIANCE.md`、`THIRD_PARTY_DEPENDENCIES.md`、`THIRD_PARTY_NOTICES.md`、`FFMPEG_BUILD_INFO.md`、`FFMPEG_SOURCE_AND_RELINK.md` | 合规/可复现构建补充 | **未跟踪（新增未提交）** |
| `release/0.5.1/GITHUB_RELEASE.md`、`UPLOAD_MANIFEST.md` | 发布正文/上传清单 | **未跟踪** |
| `research/stage-9/release-audit/`（大量 `*.json`/`*.log`） | 0.5.1 包/安装/自测/安全/故障/Remux/录制 smoke 原始证据 | 磁盘存在，目录被 gitignore |
| `research/stage-10/` | 发布准备补充证据（npm 许可审计、FFmpeg 源码树核验等） | 磁盘存在 |
| `docs/`（`ARCHITECTURE.md`、`DECISIONS.md`、`REQUIREMENTS.md`、`ACCEPTANCE_MATRIX.md`、`SECURITY_ARCHITECTURE.md`、`MEDIA_PIPELINE.md`、`LIFECYCLE_RELIABILITY.md` 等 22 篇） | 需求/架构/决策/验收矩阵 | 项目权威文档，只读引用 |

## 6. 真实录制证据

- 已确认磁盘上**无已提交的真实 B 站录播媒体**（`.flv`/`.mp4`/`.mkv`）；测试用合成 60 秒录制为隔离运行产物，未纳入交付。
- 真实录制验收状态：`WAITING_FOR_USER_AUTHORIZATION`，从未执行。**不得**将合成流/源码分析当作真实服务验证。

## 7. 验证状态图例

- **已验证**：本次交接用命令（`sha256sum`/`git`/目录列举）现场核对。
- **报告声明**：仅见于 `final-delivery/FINAL_REPORT.md` 等文档，本次未独立复验（如 GitHub 资产 digest）。
- **磁盘存在但未重算**：文件在磁盘，本次未逐项计算哈希（如 0.5.0 原始包、历史候选）。
- **未执行**：真实录制、长期稳定性、干净机器逐字节重建等。
