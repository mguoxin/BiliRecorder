# 10 回滚方案

- 版本：0.7.0
- 结论：**PASS（具备源码、品牌资源、数据与交付物四层回滚路径）**

## 1. 源码回滚

分支：`feat/ui-brand-unification-0.7.0`

方案 A（保留历史，生成反向提交）：

```powershell
cd C:\Users\kglpl\Desktop\BiliRecorder
git revert 01e1a6ab7be0481daa65cce72397d372bf937f49
```

方案 B（回到 03-A 正式品牌基线，保留工作区已备份证据）：

```powershell
git switch 6e31dbda9ed4b785c18ffcfb26b2be49ec4702a0
```

基线 `6e31dbd` 为 03-A 正式 Logo 最终提交；`design/brand-logo/final-03a`、`backup-pre-03a` 未被本次修改。

## 2. UI 源码备份回滚

修改前源码备份位于：`artifacts/ui-brand-unification/backup-src-pre/`（包含 44 个源码文件 + `index.html` + `package.json`）。

如需将 UI 源码回退到改版前：

```powershell
# 先备份当前源码，避免覆盖未提交工作
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
Copy-Item project\birecorder-ui\src "artifacts\ui-brand-unification\backup-src-0.7.0-$stamp" -Recurse
# 按 backup-src-pre 中的路径逐文件恢复（先核对再覆盖）
```

## 3. 构建与交付物回滚

- 0.7.0 产物全部位于独立目录 `final-delivery-v0.7.0/`，未覆盖 `final-delivery/`（0.5.1）、`final-delivery-v0.6.0/`、`final-delivery-v0.6.1/`。
- 回滚到上一正式版本：继续使用原有 0.5.1/0.6.1 目录与安装器；如已安装 0.7.0，可用安装器/卸载脚本回退，或将 `install-070` 隔离安装目录删除即可（仅测试安装）。
- 0.7.0 内部 staging 位于 `project/birecorder-installer/.staging/BiliRecorder-0.7.0-final/`，原始 0.6.1 staging 保留未覆盖。

## 4. 数据回滚与保护

- 本次未修改用户正式数据目录；UI 验收使用隔离安装目录 `artifacts/ui-brand-unification/install-070/` 与隔离 runtime 目录。
- 数据保留机制未改动：SQLite 迁移前备份、`VACUUM INTO` 备份、原始录制文件保留、自动封装生成新文件不覆盖原件。
- 如需回退产品数据库，使用项目既有 `backup-data.ps1` / `restore-data.ps1` / `rollback.ps1`（安装目录 `installer/` 下）并核对备份完整性；禁止直接删除或覆盖原始录制文件。
- 回滚后旧版 UI 兼容原产品数据库结构（本次未新增数据库字段/迁移）。

## 5. 回滚验证建议

1. 切回基线后运行 `cd project/birecorder-ui; npm run typecheck; npm run build; npm run build:gateway`。
2. Gateway 版本断言随源码回退到 0.6.1 后运行 `npm test`。
3. 若仅回滚 UI，保持 Gateway 0.7.0 兼容（API 契约未破坏），但版本显示会回退为 0.6.1。
4. 旧安装包继续使用各自目录中的 SHA-256 记录，不重新生成覆盖。

## 6. 尚存风险

- 源码回滚不自动回滚已安装的 0.7.0 测试副本；需人工卸载或删除隔离安装目录。
- 若用户环境中存在旧版桌面快捷方式，本次未修改真实快捷方式，回滚不影响现有快捷方式。