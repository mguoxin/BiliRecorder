# BiliRecorder 空间与构建产物生命周期管理

- 建立日期：2026-12-28
- 适用仓库：`C:\Users\kglpl\Desktop\BiliRecorder`
- 工具：`scripts/storage-lifecycle.mjs`
- 原则：永久交付物与唯一证据优先；可再生构建文件按保留期清理；删除前检查引用关系；默认只读。

## 1. 分类与保留策略

| 类别 | 典型路径 | 策略 |
| --- | --- | --- |
| 正式交付物 | `final-delivery/`（0.5.1 安装包、ZIP、TAR、源码包、许可证、`SHA256SUMS.txt`） | 永久保留，生命周期脚本绝不列为候选 |
| 历史版本与归档 | `final-delivery/history/`、`release/` | 永久/长期保留；稳定候选按版本归档，不自动删除 |
| 唯一测试证据 | `docs/regression/`、`research/`、`HANDOVER/`、`release/` | 永久保留；失败的 `media-test-*` 运行目录保留供诊断 |
| 离线缓存 | `project/birecorder-ui/.npm-cache/`、`project/birecorder-shell/.nuget-packages/` | 保留；删除前必须确认完整离线安装/构建仍可复现 |
| 固定构建输入 | `artifacts/shell-fix/publish/`、`project/BililiveRecorder/.artifacts/backend-0.4.1/`、`project/birecorder-installer/.staging/`、`project/birecorder-ui/dist-gateway/` | 保留并纳入保护前缀，允许重建验证输出到临时目录，不覆盖这些输入 |
| 可再生构建产物 | `project/**/bin/`、`project/**/obj/`、`project/birecorder-ui/node_modules/`、`project/birecorder-ui/dist/`、`.file-ops-test-*` | 超过保留期且未被引用时可由 `prune --apply` 清理 |
| 工具与源码 | `project/`、`scripts/`、`docs/`、`tests/`、`src/`、`upstream/` | 源码和文档保留；产物按上表处理 |
| 用户数据/其他项目 | 真实录播目录、Cookie/凭据、`DouyinLiveRecorder-Desktop` 等 | 生命周期脚本只扫描本仓库；绝不触碰仓库外路径 |

## 2. 引用检查

`scripts/storage-lifecycle.mjs` 清理前会扫描根目录 Markdown、`docs/`、`scripts/`、`HANDOVER/`、`tests/`、`release/`、项目 `package.json` 与项目 `scripts/`。若候选相对路径出现在这些文档或脚本中，标记 `referenced-by-docs-or-scripts` 并跳过。

例如 `docs/BUILD.md` 引用了 `project/birecorder-gateway/BackendHost/bin/Release/net8.0/`，因此 `BackendHost/bin` 会因被引用而不会被自动清理；`artifacts/` 整体受保护，构建中间目录不会误删固定输入。

## 3. 命令

```powershell
# 只读报告（控制台输出）
node scripts/storage-lifecycle.mjs report

# 只读报告并写入 docs/storage-reports/storage-report-YYYY-MM-DD.md
node scripts/storage-lifecycle.mjs report --write

# 清理预演（不删除）
node scripts/storage-lifecycle.mjs prune --min-age-days 7

# 执行清理（仅删除已满保留期、未被引用、非保护路径的真实目录）
node scripts/storage-lifecycle.mjs prune --apply --min-age-days 7 --write

# JSON 输出用于自动化或审计
node scripts/storage-lifecycle.mjs report --json
```

默认保留阈值为 7 天。脚本不跟随符号链接/junction；不清理 `runtime/`、`final-delivery/`、`docs/`、`HANDOVER/`、`research/`、`release/`、离线和固定构建输入。

## 4. 定期维护建议

1. 每周执行一次 `node scripts/storage-lifecycle.mjs report --write`，保存占用报告。
2. 每月复核 `prune --min-age-days 7 --write` 的 dry-run 列表；确认后加 `--apply`。
3. 每次正式发布前确认 `final-delivery/` 与 `final-delivery/history/` 存在，`final-delivery/SHA256SUMS.txt` 校验通过。
4. 清理后如删除了 `project/birecorder-ui/node_modules`，使用 `npm ci --offline --cache .npm-cache` 恢复，不联网、不升级版本。
5. 若删除了 `BackendHost/bin`（在被引用保护解除或手动重建时），执行 `node project/birecorder-gateway/scripts/build.mjs` 后重新运行 `file-ops` 测试。
6. 每次清理结果追加写入 `docs/storage-reports/lifecycle-actions.jsonl`，报告文件保留在 `docs/storage-reports/`，不纳入自动清理候选。