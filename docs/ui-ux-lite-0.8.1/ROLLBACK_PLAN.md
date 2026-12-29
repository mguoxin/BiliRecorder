# BiliRecorder 0.8.1 回滚方案

- 日期：2026-12-29（UTC+8）
- 原则：保留 0.8.0 受保护基线与候选包；回滚不覆盖/删除用户录制文件、SQLite 产品数据库或原始证据；不执行 Push/Release/公开分发/生产版本替换。

## 1. 受保护基线（0.8.0）

| 项目 | 值 |
| --- | --- |
| 分支 | `feat/ui-sidebar-lite-0.8.0` |
| 源码提交 | `375010cd73fce2ff8fd11727f477c18bd18017c5` |
| 文档提交 | `f4c2e808314ae8e5a98a081b4c4f0a8a43b39d8c` |
| 交付目录 | `final-delivery-v0.8.0/`（未修改） |
| Setup | `BiliRecorder-Setup-0.8.0.exe`，387,085,977 bytes，SHA-256 `8031c5da1b0de64480c41e84848dff4abb91c28b53ef1e36926e8c613ea030c2` |
| ZIP | 224,921,803 bytes，SHA-256 `fe04326c9083e3eeb183212a9c7083d599a3039e6d7970a6a2d955b9c1c2e35d` |
| TAR | 553,945,088 bytes，SHA-256 `734b2ce941c224f20e82ce111dfcfb1a0bd44f33c2e0a21c084455c86b9b5031` |
| 报告 | `docs/ui-sidebar-lite-0.8.0/DELIVERY_REPORT.md`、`SHA256SUMS.txt`（未修改） |

0.8.0 的其它保护证据：`artifacts/ui-sidebar-lite-0.8.0/` 中部分 UI 截图/结果曾被一次旧版侧栏测试脚本误运行覆盖（已在 0.8.1 为测试脚本增加独立 `UI_SIDEBAR_TEST_ARTIFACT_DIR` 环境变量，0.8.1 输出全部到 `artifacts/ui-ux-lite-0.8.1/`）；0.8.0 交付包、报告与哈希未受影响。

## 2. 0.8.1 基线

| 项目 | 值 |
| --- | --- |
| 工作分支 | `feat/ui-ux-lite-0.8.1` |
| 基线 HEAD（开工） | `f4c2e808314ae8e5a98a081b4c4f0a8a43b39d8c` |
| 0.8.1 源码/测试提交 | `5adc5c1ee0ce1636431e10546c1984f080cc2089` |
| 0.8.1 文档提交 | 见最终交付回复/`git log -1 -- docs/ui-ux-lite-0.8.1` |
| 交付目录 | `final-delivery-v0.8.1/`（未提交 Git，保留本地） |
| 当前未提交工作区 | 既有 `design/brand-logo` 等历史变更及 `final-delivery-v0.8.1/` 未跟踪目录；不得 `git add -A` |

## 3. 代码回滚

### 3.1 保留历史、不重写历史

```powershell
cd C:\Users\kglpl\Desktop\BiliRecorder
git switch feat/ui-ux-lite-0.8.1
git status --short   # 确认没有需要保留的未提交源码；不要误删 untracked 交付物
git revert --no-commit 5adc5c1ee0ce1636431e10546c1984f080cc2089
# 若文档也已提交且需一起回滚：
# git log --oneline -- docs/ui-ux-lite-0.8.1
# git revert --no-commit <docs-commit>
git commit -m "revert: 0.8.1 UI/UX and gateway runtime changes"
```

- 仅当需要回到 0.8.0 源码基线时，可新建分支指向 `375010cd73fce2ff8fd11727f477c18bd18017c5`（不删除 0.8.1 分支）。
- 禁止 `git reset --hard` 覆盖工作区既有未提交历史；禁止擅自 push。

### 3.2 源码级最小回退点

| 文件 | 回退影响 |
| --- | --- |
| `project/birecorder-ui/src/App.vue`、`styles/sidebar-unified.css`、`styles/ui-unified.css` | 恢复 0.8.0 侧栏无底部分隔线/收起无状态圆点；业务功能不受影响 |
| `project/birecorder-ui/src/components/RoomImage.vue` | 恢复 `cache:'no-store'`（不推荐，增加重复请求）或 `default` |
| `project/birecorder-gateway/src/static.js` | 恢复固定 5MiB 缓冲与无 cache-control；安全校验仍保留原逻辑 |
| `project/birecorder-gateway/src/room-images.js` | 恢复每次刷新 prune；功能正确但增加目录扫描 |
| 版本号相关文件（UI/Shell/Setup/Gateway） | 回到 0.8.0 需整体回退并重新构建，不可只改显示文案造成版本不一致 |

## 4. 安装版回滚

- 隔离测试安装：直接删除 `artifacts/ui-ux-lite-0.8.1/install-081-release` 与其 runtime，不影响本机其它项目或正式用户数据。
- 若已向用户机器安装 0.8.1（本次未执行生产替换）：使用安装目录自带卸载入口/Setup 卸载，保留 `/data` 目录中的用户数据（安装器支持数据保留策略）；重新安装受保护的 0.8.0 Setup 即可回到 0.8.0。
- **不得删除** `final-delivery-v0.8.0/`、`final-delivery-v0.8.1/`、用户录制目录、`docs/ui-sidebar-lite-0.8.0/`、0.8.1 证据目录 `artifacts/ui-ux-lite-0.8.1/`。

## 5. 数据回滚边界

- 0.8.1 未执行破坏性数据库迁移；0.8.0 已有 SQLite schema 与迁移机制保持不变。回退到 0.8.0 时使用 0.8.0 原程序打开已有数据库，如数据库已由 0.8.1 写入新字段，先备份 `birecorder.db` 与 `-wal/-shm` 再操作，禁止直接删除数据库。
- 录制文件/合成测试文件：合成文件仅在 `artifacts/ui-ux-lite-0.8.1/synthetic-remux-081-runtime/` 隔离目录，可整体保留作为证据；用户原始录制文件本次未触碰。
- 回滚验证：回退后运行 `npm run typecheck`、`npm run build:gateway`、Gateway `node --test test/*.test.mjs`、Shell `--selftest`，并确认版本号与安装包一致；未验证前不得宣称回滚成功。