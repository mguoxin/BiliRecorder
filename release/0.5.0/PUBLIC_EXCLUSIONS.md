# 公开仓库与 Release 排除清单

本清单用于干净导入，不授权删除本地证据。无法判断用途的文件先归档，不直接删除。

## 绝不公开

- 真实 Cookie、SESSDATA、bili_jct、Access Token、密码、私钥、PFX/P12。
- `gateway-control.json`、`gateway-session.json`、DPAPI 文件、WebView2 用户数据。
- 用户录制文件、原始媒体、衍生媒体、数据库和运行时配置。
- `.env`、`.env.*` 真实配置；只保留 `.env.example`。
- 本机绝对路径、用户名、机器名和调试转储。

## 不作为源码提交

- `project/BililiveRecorder*/` 工作树和 `.git` 元数据；通过官方 fork 或干净 subtree 导入精确提交。
- `experiments/`、`project/prototypes/`、`archives/`。
- `**/node_modules/`、`**/bin/`、`**/obj/`、`**/.nuget/`、`**/.nuget-packages/`、`**/.dotnet-home/`。
- `**/dist/`、`**/publish*/`、`**/.staging/`、`**/.runtime/`、`**/.artifacts/`。
- `tests/**/runs/`、`tests/**/results/`、`tests/integration-runs/`。
- `research/**/logs/` 和原始运行 JSON/JSONL；只发布脱敏摘要。
- `project/birecorder-shell/test-fixtures/`、MockGateway 测试二进制。

## 只通过 Release 资产发布

- 验收后的 ZIP/TAR 安装包。
- 精确 Corresponding Source ZIP。
- SHA-256 清单。
- 可选调试符号包；不得混入生产包。

## 内部材料

- `AGENTS.md`、授权书、独立审查包、竞赛准备、内部会议/会话记录。
- `research/github-release-prep/` 与 `docs/COMPETITION_PREPARATION_2026.md` 属于其他会话材料，公开前需单独确认归属和脱敏。
- `release/0.5.0/` 中的原始审计 JSON、安装日志和自测日志保存在 `research/stage-9/`，不进入公开源码包。

## 二进制包额外检查

- 无 PDB、MockGateway、测试媒体、运行时令牌和本机配置。
- 生产包包含 GPL、Node、WebView2、.NET、FFmpeg 许可证和依赖清单。
- 对应源码、构建脚本、锁文件和子模块提交可精确重建二进制。
