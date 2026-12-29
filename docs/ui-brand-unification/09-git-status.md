# 09 Git 分支、提交与工作区状态

- 仓库：`C:\Users\kglpl\Desktop\BiliRecorder`
- 本次开发分支：`feat/ui-brand-unification-0.7.0`
- 基线提交：`6e31dbda9ed4b785c18ffcfb26b2be49ec4702a0`（03-A 正式 Logo 最终提交）
- 当前源码提交：`01e1a6ab7be0481daa65cce72397d372bf937f49`（`feat(ui): unify BiliRecorder 0.7.0 brand interface and release metadata`）
- 本次文档提交：`f7528feff058da4f6445c55abdfe08c28e306303`
- 远端：未 push；未创建 GitHub Release；未修改任何远端状态。

## 1. 提交范围

`01e1a6a` 包含 31 个文件变更（1795 insertions / 225 deletions），仅涉及：
- `project/birecorder-ui/`（UI 源码、样式、测试、package.json 版本）
- `project/birecorder-gateway/`（Gateway CLI 外部后端参数修复、版本 0.7.0、selftest 版本断言）
- `project/birecorder-shell/BiliRecorder.Shell.csproj`（版本 0.7.0）
- `project/birecorder-setup/`（版本 0.7.0、打包输出路径 0.7.0）

## 2. 工作区说明

本次未使用 `git add -A`，以避免误提交既有无关改动。

当前工作区存在以下**与本次 UI 升级无关**的既有状态（未暂存、未提交、未恢复）：
- `design/brand-logo/` 下大量历史候选文件处于删除（`D`）状态（此前阶段清理的既有工作区状态）。
- 新增交付证据目录 `artifacts/ui-brand-unification/`、`docs/ui-brand-unification/`、`final-delivery-v0.7.0/` 按项目规则保留在磁盘；是否纳入版本库依 `.gitignore` 与发布流程决定。历史 `final-delivery-v0.6.0/`、`final-delivery-v0.6.1/` 未改动。

## 3. 构建清单记录的提交

`project/birecorder-installer/.staging/BiliRecorder-0.7.0-final/manifest.json` 已记录：
- `sourceCommits.root`: `01e1a6ab7be0481daa65cce72397d372bf937f49`
- `sourceCommits.core`: `7b9b359d8bf8f6bc277af1319dc5a92a9b07cfd8`
- `upstream.commit`: `a27640a33bcc35e09c76111c14e1d3627805e483`

## 4. 回滚

见 `10-rollback-plan.md`；源码可通过 `git revert 01e1a6a` 或切回基线 `6e31dbda9ed4b785c18ffcfb26b2be49ec4702a0`，交付物与旧目录均保留。

## 5. 提交记录

- `01e1a6a` — `feat(ui): unify BiliRecorder 0.7.0 brand interface and release metadata`
- 文档提交：`f7528feff058da4f6445c55abdfe08c28e306303` — `docs(ui): record 0.7.0 brand unification review, evidence and delivery`（随后提交仅同步本文件中的最终哈希引用）