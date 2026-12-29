# BiliRecorder 阶段 2 Git 与回滚记录

- 日期：2026-11-28
- 根仓库分支：`stage-2`
- 正式源码分支：`birecorder/stage-1`（未修改）
- npm 隔离分支：`stage-2/npm-upgrade`

## 1. 根仓库提交

| 顺序 | 提交 | 主题 | 回滚范围 |
| --- | --- | --- | --- |
| 1 | `96c4466` | 自定义 Vue UI 原型与设计文档 | `project/birecorder-ui`、`docs/UI_DESIGN.md` |
| 2 | `a41e8d7` | 解耦 WebView2 桌面壳 | `project/birecorder-shell` |
| 3 | `96398b1` | 媒体保护管线 | `project/birecorder-media`、`docs/MEDIA_PIPELINE.md` |
| 4 | `dbcfcdf` | 合成流生命周期与阶段规范 | `tests/stage-2/lifecycle`、`docs/LIFECYCLE_RELIABILITY.md`、`AGENTS.md`、`.gitignore` |
| 5 | `eed8cd2` | 安全网关、控制文件、UI 适配器、BackendHost | `project/birecorder-gateway` |
| 6 | `87e4dbd` | 桌面壳真实网关认证/关闭/恢复 | `project/birecorder-shell` |
| 7 | `fd390fa` | 自定义 UI 非 mock 网关构建模式 | `project/birecorder-ui` |

文档与证据提交在最终提交清单中单独记录。

## 2. npm 隔离提交

- WebUI 子模块：`4617d5b1a36467912ffda74a1522a60c0cead418`
- 父提交：`08fd0be31c7d4a496f9202199ff3b4a9e05e8d56`
- 隔离根工作树 gitlink：`45a8819`
- 正式 `project/BililiveRecorder` 的 gitlink 未改。

## 3. 回滚原则

1. 使用 `git revert <sha>` 创建新提交，不改写历史。
2. npm 先回滚隔离根 gitlink `45a8819`，再在 WebUI 子模块回滚 `4617d5b…`。
3. 媒体、网关、桌面壳可按组件独立 revert；不建议整体 reset，以免丢失后续证据和修复。
4. 正式上游工作树未改；如需恢复，只需保持 `a27640a…`，不触碰实验 worktree。
5. 回滚代码不等于删除运行数据；`runtime/`、录制文件、控制文件和日志必须按单独保护策略处理。

示例：

```bash
# 根仓库：回滚桌面壳真实网关集成
git revert 87e4dbd

# npm 隔离根工作树
git -C project/BililiveRecorder-npm-worktree revert 45a8819

# WebUI 子模块
git -C project/BililiveRecorder-npm-worktree/webui/source revert 4617d5b1a36467912ffda74a1522a60c0cead418
```

## 4. 运行数据与缓存

- `node_modules/`、`dist/`、`dist-gateway/`、`.npm-cache/`、`.nuget-packages/`、`.dotnet-home/`、`.runtime/` 均未作为源码提交。
- npm 子模块中的 `.npm-cache/` 仍是未跟踪本地缓存，不影响 tracked diff。
- 所有失败日志、截图和结果 JSON 保留在 `research/stage-2/logs` 或 `tests/stage-2/npm-ui`。
