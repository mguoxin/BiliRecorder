# BiliRecorder 0.6.0 候选交付与验证报告

日期：2026-12-28；版本：0.6.0；不覆盖 0.5.1 历史交付物，未推送 GitHub、未使用真实 B 站账号或 Cookie。

## 交付物（final-delivery-v0.6.0）
- BiliRecorder-Setup-0.6.0.exe：内嵌 0.6.0 安装包的中文图形化 EXE 安装程序（约 387 MB）。
- BiliRecorder-0.6.0-win-x64.zip / .tar：隔离候选包（1478 文件，552,312,988 字节）。
- SHA-256 与构建明细见 artifacts/setup-060-build.json 及包内 manifest.json/sha256.json。

## 自动化验证事实
- Gateway 全量测试：Phase 2/3 时 50/50 通过；新增 Phase 4 relink/诊断导出测试 test/phase4-features.test.mjs 3/3 通过（relink SHA-256/路径冲突/越界拒绝、诊断导出脱敏）。
- UI 2.0：typecheck 通过；build 与 build:gateway 通过；Chrome mock e2e 16/16 通过（12 视图、主题三态与持久化、侧栏折叠、通知抽屉、数据管理、移动端无溢出、无控制台错误）。
- EXE 静默全新安装到隔离目录 artifacts/install-test-060b：退出码 0，current.json version=0.6.0，生成快捷方式。
- 升级：对既有安装再次执行 Setup，退出码 0，用户数据文件保留。
- 独立运行：使用安装目录内 node.exe、dotnet.exe、Core DLL、UI 静态目录启动网关；/health 返回 200 {"ok":true}，/ui/ 返回 200，未认证 /api/snapshot 返回 401；首次启动自动生成 SQLite birecorder.db 与 migration-v1-report.json（schema v1 已应用）。
- 数据备份脚本 backup-data.ps1：隔离测试成功生成 ZIP 并返回 SHA-256。
- 卸载脚本确认默认保留 DataDir，仅在 -RemoveData -ConfirmRemoveData 时先备份再删除（代码审计）。
- Gateway selftest 37/37 通过；未伪造或跳过失败测试。

## 已实现 Phase 4 能力
- 文件重新定位 v1 API 与录制库对话框（限制录制根目录内、SHA-256/大小匹配、任务/活跃房间保护、路径占用冲突拒绝、不修改新文件）。
- 脱敏诊断报告 v1 API 与设置页导出按钮（不含 Cookie/令牌/完整日志/录制内容）。
- 数据库备份按钮、通知抽屉（全部已读/清空/删除）、12 视图 UI2 迁移与自动封装/统计/自动化页面。

## 未完成/未验证项（诚实清单）
- 未验证真实 B 站账号/Cookie/真实直播录制（授权边界，WAITING_FOR_USER_AUTHORIZATION）。
- 未执行 Windows WebView2 桌面壳前台实机走查（仅独立网关+静态 UI 和 Chrome e2e 验证）。
- 未执行真实 Windows 回收站/默认播放器/目录打开/强制断网或磁盘耗尽测试；未做长时间 soak、多 DPI/多屏实测。
- 旧 /api/* 兼容层未按 Phase 4 计划移除；文件 orphan 手动关联、任务-文件详情联动、系统托盘通知仍不完整。
- 安装器未做 Authenticode 签名、未公开 GitHub 发布；0.6.0 为本地候选版本。
- 本轮新增代码已在工作树完成验证，若未看到后续提交说明需检查 git status；不宣称全部 Phase 4/5 验收完成。