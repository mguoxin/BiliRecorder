# BUILD_AND_TEST — 环境、依赖、构建、测试及实际结果

交接日期：2026-12-27。测试结论主要来自 `final-delivery/TEST_RESULTS.md`、`final-delivery/FINAL_REPORT.md`、`docs/BUILD.md`、`docs/REQUIREMENTS.md` 等既有文档；**本次交接未重新执行构建或测试**（交接约束：不为交接而重建/重装）。逐项标注「报告声明」vs「本次核验」。

## 1. 环境要求（依据文档与本机观察）

| 组件 | 用途 | 说明 |
| --- | --- | --- |
| Windows 10/11 x64 | 目标平台 | 桌面壳为 WinForms + WebView2，强 Windows 依赖 |
| .NET SDK | 编译 Core / CLI / Web / Shell / Setup | Core 采用 self-contained 发布（设 RID 时默认）；版本以 `global.json`/csproj 为准，接手须核对 |
| Node.js | 网关 `birecorder-gateway`、媒体 `birecorder-media`、UI 构建 | 本机 v24；交付内置 `runtime/node.exe` |
| Vue 3 + Vite + TS + naive-ui | UI（官方 `webui/source` 与自研 `birecorder-ui`） | `vue-tsc`/`tsc`/ESLint 通过（报告声明） |
| WebView2 Runtime | 桌面壳渲染 | 安装器缺失时下载官方 bootstrapper 静默安装 |
| FFmpeg | 无损 Remux / 修复 | 实际 `ffmpeg.exe` SHA-256 `13b9730a9a87ec17003dcaef572a42c753346f22ce6007300b5494c97769be93`（报告声明） |
| Git Bash / MSBuild | 构建脚本、WinForms/WPF 编译 | Windows 侧工具链 |

依赖许可清单：见 `final-delivery/licenses/`、`final-delivery/THIRD_PARTY_DEPENDENCIES.md`、`THIRD_PARTY_NOTICES.md`（npm 555 条第三方记录、NuGet 包 MIT/许可文本归档，报告声明）。

## 2. 构建方式（依据文档，未在本次执行）

- Core/CLI：`project/BililiveRecorder`，`dotnet publish BililiveRecorder.Cli -r win-x64 --self-contained`（GitVersion 版本注入，`Directory.Build.props`）。
- Web：`dotnet publish BililiveRecorder.Web`（内嵌 `BililiveRecorder.Web/embeded/ui`）。
- 官方 WebUI：`webui/build.ps1`（Vite）。
- 自研 UI：`project/birecorder-ui`（`npm`/`vite`，产出 `dist-gateway/`）。
- 网关/媒体：Node 项目（`birecorder-gateway`、`birecorder-media`）。
- 桌面壳：`project/birecorder-shell/BiliRecorder.Shell.csproj`。
- 安装器：`project/birecorder-setup`（`build.mjs` → `BiliRecorder.Setup.exe`，内嵌交付 payload）。
- 打包：`project/birecorder-installer` 生成 win-x64 ZIP/TAR，EXE 内嵌与交付 ZIP 一致（报告声明）。

详细命令以 `docs/BUILD.md`、`docs/REPRODUCIBLE_BUILD.md` 为准。

## 3. 测试方式与已执行结果

### 3.1 自动化 / 组件测试（报告声明，0.5.1）

| 检查 | 结果 | 层级 |
| --- | --- | --- |
| UI 类型检查（`vue-tsc`/`tsc`） | PASS 0 错误 | 报告 |
| UI ESLint | PASS 0 错误 | 报告 |
| UI 构建 `dist-gateway` | PASS | 报告 |
| UI 浏览器回归 | PASS 13/13 | 报告 |
| UI 网关模式（合成官方 API 契约，不访问真实 B 站） | PASS 6/6 | 报告 |
| 网关单元测试（文件索引/凭据脱敏/WebSocket/实例锁） | PASS 8/8 | 报告 |
| 网关完整自测（回环安全/API/进程恢复/日志脱敏） | PASS 36/36 | 报告 |
| BackendHost 构建 | PASS 0 warn/err | 报告 |
| 媒体保护（Remux/损坏输入/禁覆盖/并发/磁盘不足/路径保护） | PASS 12/12 | 报告 |
| 媒体增长监控回归 | PASS 1/1 | 报告 |

### 3.2 最终安装包测试（报告声明，0.5.1）

| 检查 | 结果 |
| --- | --- |
| EXE 无参数启动（中文欢迎页） | PASS |
| EXE 完整 GUI 安装（隔离目录、自动解压内嵌包） | PASS |
| 快捷方式（桌面/开始菜单目标） | PASS |
| 安装后桌面壳自测（真实网关 + 官方 CLI，`realBilibiliVerified=false`） | PASS 37/37 |
| 默认播放器（实际新启动 Screenbox，测试后关闭） | PASS |
| 房间 CRUD | PASS 8/8 |
| 60 秒**合成**录制 + 停止后完整解码 | PASS |
| Remux（输出可解码，源文件前后 SHA-256 一致） | PASS |
| 卸载与数据保护（应用/快捷方式移除，数据 sentinel 保留） | PASS |
| ZIP 完整性（1474 文件）/ 内部 SHA-256（1472 项匹配） | PASS |
| EXE 内嵌包 payload 与交付 ZIP 完全一致 | PASS |
| 生产包禁用文件（无 PDB/MockGateway/运行时秘密/媒体） | PASS |

### 3.3 候选包补充回归（报告声明，逐字节确认最终包未变）

| 检查 | 结果 |
| --- | --- |
| 故障恢复（Core/网关/壳崩溃、房间恢复、中文长路径、写失败恢复） | PASS 6/6 |
| 0.5.0→0.5.1 安装生命周期（升级/回滚/卸载/备份恢复/数据保留） | PASS 23/23 |
| 升级失败回滚（ACL 拒绝写入，旧版与数据保留） | PASS |
| 中文/空格路径安装 | PASS |

### 3.4 源码 / 隐私 / 合规（报告声明）

| 检查 | 结果 |
| --- | --- |
| 源码包结构（1571 文件，根/Core/子模块提交精确） | PASS |
| 源码包凭据与本机路径 | PASS 0 / 0 |
| FFmpeg 精确源码（10,424/10,424 Git blobs 匹配） | PASS |
| npm 全量许可审计（555 记录，0 未知，40/40 运行时包有文本） | PASS |
| 根仓库历史凭据 | PASS_WITH_PRIVACY_FINDINGS（公开仓库用干净导入） |
| 两个原未知 NuGet 许可 | PASS（均确认 MIT） |
| 完整 npm 通知文本 | **PARTIAL**（清单已生成，公开发布审查未完成） |
| 法律审查 | **LEGAL REVIEW**（组合作品/LGPL/Installation Information 未确认） |

### 3.5 未执行 / 未验证（诚实边界）

- **真实 B 站账号/Cookie/直播间/真实录制**：`WAITING_FOR_USER_AUTHORIZATION`，**从未执行**。
- 长期稳定性 soak（24h+/数天）：`NOT TESTED`（已按负责人决定取消为交付前置）。
- 多屏 / 多 DPI、真实磁盘耗尽、断电：未做真实验证。
- Authenticode 签名：EXE 与主程序**均未签名**。
- 无 WebView2 的干净系统自动下载/安装：未实测（本机已装 WebView2）。
- 全新虚拟机/裸机双击安装：未实测（仅隔离目录验证）。
- 干净机器从源码包逐字节重建：未声明完成。

## 4. 本次交接已核验的部分

- ✅ 交付包 SHA-256 现场重算，与 `SHA256SUMS.txt` 一致（见 DELIVERY_INVENTORY.md）。
- ✅ Git 双仓库分支/提交/工作区状态实测（见 GIT_HANDOVER.md）。
- ✅ 源码结构与补丁定位（Explore 只读核验）。
- ❌ 未重跑任何构建/单元测试/安装（交接不做重建）。
- ❌ 未联网复验 GitHub Release digest（环境无 `gh`）。

## 5. 原始证据位置

- `research/stage-9/release-audit/`：`final-delivery-package-audit.json`、`core-051-recording-smoke.json`、`core-051-remux.json`、`core-051-room-crud.json`、`core-051-fault-smoke.json`、`compat-051-rollback-failure.json`（升级失败回滚证据）、`compat-051-uninstall-unicode.json`、`final-051-delivery-sha256-verify.log` 等。
- `research/stage-10/`：`final-audit/public-release-*.json`、`ffmpeg/source-tree-verification.json`、`npm/npm-license-audit.json` 等。
- 目录被 `.gitignore` 排除但存在于磁盘，**不得删除**。
