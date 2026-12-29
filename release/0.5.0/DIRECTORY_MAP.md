# 项目目录边界与整理结果

盘点时间：2026-11-30
本地工作树总量：约 78 GiB，主要来自依赖缓存、构建产物、安装包、测试媒体和运行时数据。其中 `project/birecorder-installer` 约 62G、`tests/stage-4` 约 13G、`project/birecorder-shell` 约 3.0G。不得把整个目录直接公开上传。

## 当前开发快照

| 目录 | 角色 | 公开处理 |
| --- | --- | --- |
| `project/birecorder-*` | 自研源码 | 干净导入到 `src/` |
| `project/BililiveRecorder` | 官方源码主工作树 | fork/subtree 导入到 `upstream/` |
| `project/BililiveRecorder-lifecycle` | 官方关联工作树 | 不直接公开 |
| `project/BililiveRecorder-npm-worktree` | npm 实验工作树 | 不直接公开 |
| `project/BililiveRecorder-reliability` | 合成流可靠性工作树 | 不直接公开 |
| `project/prototypes/` | 废弃/实验原型 | 默认排除 |
| `assets/` | 品牌 SVG/ICO/PNG | 公开 |
| `tests/` | 测试源码 | 公开筛选后的源码 |
| `tests/**/runs/`、`tests/**/results/` | 测试运行产物 | 排除 |
| `docs/` | 需求、架构、决策、用户和构建文档 | 筛选后公开 |
| `scripts/` | 包审计、secret scan、依赖清单工具 | 公开 |
| `licenses/` | GPL、运行时和第三方许可证、依赖清单 | 公开 |
| `release/0.5.0/` | 发布说明、截图、网站文案、检查清单 | 公开 |
| `artifacts/` | packaging-fixed-thread 包和本地自测安装 | Release 资产或排除 |
| `research/` | 原始证据、日志、失败记录 | 默认排除，仅公开脱敏摘要 |
| `experiments/` | SDK、NuGet、工具缓存和实验 | 排除 |
| `archives/` | 归档 | 默认排除 |

## 新建立边界

- `src/`：公开自研源码目标边界。
- `upstream/`：公开官方对应源码目标边界。
- `assets/`：品牌资产生成副本。
- `scripts/`：可重复审计和清单工具。
- `licenses/`：许可证和依赖清单。
- `release/0.5.0/`：0.5.0 发布准备材料。
- `artifacts/`：不覆盖原包的 packaging-fixed 候选和自测产物。
- `research/stage-9/release-audit/`：原始包审计、安装日志、自测日志、secret scan 和目录盘点。

## Git 边界

- 根仓库：分支 `stage-2`，0.5.0 基线 `133f740a250d6ef85579b3b4b21d6b60521dafbb`，无远程。
- 官方仓库：独立 Git，分支 `birecorder/stage-2-runtime-cookie`，HEAD `7b9b359d8bf8f6bc277af1319dc5a92a9b07cfd8`。
- 三个 `BililiveRecorder-*` 目录是官方仓库的关联工作树，`.git` 文件包含绝对路径。
- WebUI 和 test-data 是指定 commit 的子模块。
- 根 `.gitignore` 忽略官方源码工作树；根仓库本身不包含完整 Corresponding Source。

## 迁移约束

`src/` 和 `upstream/` 当前只有边界说明，没有移动运行中的源码。24 小时 soak 会周期性重启桌面壳、网关和 Core；此时移动 `project/` 路径会破坏测试。soak 完成后必须：

1. 备份并标记冻结提交。
2. 使用 Git 感知方式移动自研源码和上游工作树。
3. 更新构建、安装、测试 harness 和文档中的路径。
4. 重跑全部构建、安装、包审计和可靠性回归。
5. 保留旧路径到新路径的映射和回滚记录。
