# BiliRecorder 阶段 1 正式基线集成与技术架构冻结报告

- 版本：v0.1
- 日期：2026-11-28
- 阶段：1
- 总体结论：**PASS（含 PARTIAL/BLOCKED 项）**
- 停止点：等待 ChatGPT 独立审查和负责人批准；不进入阶段 2

## 1. 执行摘要

**[已验证事实]** 官方 v2.20.0 正式基线已固定，根仓库和源码仓库分支已建立，WebUI、CLI/Core/Web 可重复构建，Debug/Release 官方测试通过。

**[已验证事实]** B/C 两个最小原型已实际运行；合成流生命周期验证了真实文件写入期间 UI 退出、重连、优雅停止和强杀保留；安全网关和媒体管线原型通过既定测试。

**[合理推测]** 选定方案 B（Vue/Vite/TypeScript + WebView2 + 安全网关）为主方案，方案 C（PySide6）为备选。该选择需 ChatGPT 独立审查和负责人批准。

**[待验证事项]** 真实 B 站服务、长时 soak、磁盘不足、断电、真实浏览器安全、自定义 Vue 视觉和生产打包尚未验证。

## 2. 正式基线

- 上游：`BililiveRecorder/BililiveRecorder`
- 标签：`v2.20.0`
- Commit：`a27640a33bcc35e09c76111c14e1d3627805e483`
- 源码分支：`birecorder/stage-1`
- 源码工作树：`project/BililiveRecorder`
- 根仓库分支：`stage-1`
- 根仓库初始提交：`7d049039951ff2edcafc6f909fad73e0f9e5558e`
- 本地基线标签：`baseline-v2.20.0`
- WebUI 子模块：`08fd0be31c7d4a496f9202199ff3b4a9e05e8d56`
- test-data 子模块：`28aa6c68ae6abf3242e42db703ef1676ecbb22fd`

## 3. 构建与测试

**[已验证事实]** WebUI：

- `npm ci` 通过；
- Vite 生产构建通过；
- `vue-tsc --noEmit` 通过；
- 产物约 1.5MB；
- npm audit 基线 15 项。

**[已验证事实]** CLI/Core/Web：

- Debug/Release 构建 0 errors；
- Flv.Tests 51 通过；
- Core.UnitTests net48 154 通过、1 manual skip；
- Core.UnitTests net8.0 154 通过、1 manual skip；
- Web.Tests 7 通过。

**[待验证事项]** WPF 构建缺 .NET Framework 4.7.2 开发包，BLOCKED；不影响主方案 B。

## 4. B/C UI 路线实证

### 4.1 方案 B

**[已验证事实]** WebView2 + 官方 WebUI + 安全网关：

- WebView2 初始化成功；
- 官方 WebUI、静态资源、同源 API 通过；
- 外部导航被阻断；
- 窗口关闭后网关存活；
- 重开后 API 恢复；
- 网关可关闭；
- GUI 约 84MiB、网关约 68MiB、后端约 81MiB；
- 原型输出约 2.3MB，WebUI 约 1.5MB；
- WebView2 系统进程总量约 1135MiB，但包含其他应用，不能准确归属。

### 4.2 方案 C

**[已验证事实]** PySide6 Qt Widgets：

- 12/12 自测通过；
- CLI 启动、API、空房间、按钮状态、关闭/重连、退出通过；
- CTRL_BREAK 优雅停止，退出码 0；
- GUI 约 63–66MiB，CLI 约 75–80MiB；
- PySide6 安装目录约 208.86MiB；
- offscreen 自动测试，未做人工视觉验收。

### 4.3 结论

**[合理推测]** B 的优势是官方 Vue/WebUI 技术栈、端到端安全网关和官方 UI 回退；C 的优势是 UI 一致性、内存和优雅停止。当前选 B 为主方案，C 为备选。若阶段 2 WebView2 资源、打包或 Vue 视觉原型失败，复审 ADR D-030。

## 5. 服务生命周期

**[已验证事实]** 合成流实验 18 PASS / 0 FAIL / 0 BLOCKED：

- 30 秒 H264/AAC 合成 FLV；
- 文件从 234744 增长到 350248 字节；
- UI 客户端退出后继续增长到 469723 字节；
- UI 重启后 API 重连；
- CTRL_BREAK 后 CLI 退出码 0；
- 优雅停止文件 584374 字节，完整解码无警告；
- 日志 22/22 有效 JSON，包含关闭标记；
- 强杀文件 350248 字节，保留且可解码；
- 无孤儿进程。

**[已验证事实]** 实验补丁仅修改测试 worktree 的 WBI nav 地址，未合并正式分支。

**[待验证事项]** 一次早期失败尝试因空弹幕 host 列表触发上游默认弹幕主机连接尝试；最终 mock 已改为 `127.0.0.1:9`，最终运行仅回环。该边界异常已保留。

## 6. API 安全

**[已验证事实]** 安全网关原型：

- 无令牌 401；
- 外部 Origin 403；
- 缺 CSRF 403；
- 有令牌/CSRF 到达后端；
- Cookie、UserScript、LiveApiHost、Webhook 字段脱敏；
- `/file` 默认 404；
- WebView2 仅允许网关 origin。

**[待验证事项]** 真实浏览器 PNA/Cookie、GraphQL WebSocket、令牌 ACL、符号链接、CSP 和局域网/公网暴露。

## 7. 媒体处理

**[已验证事实]** 独立媒体管线：

- 成功 Remux、容器/轨道检查、完整解码通过；
- 源文件前后哈希一致；
- 非法输入失败保留；
- 禁覆盖拒绝；
- 验证后原子提交；
- manifest 记录工具、参数、退出码和哈希。

**[待验证事项]** HLS、无音频、异常轨道、真实播放器、大文件、磁盘不足和并发。

## 8. npm 整改

**[已验证事实]** 隔离副本受控升级：

- audit 从 15 项降为 0；
- `npm run build` 通过；
- 主 JS 从 735.44KB 增至 908.17KB（约 +23.5%），gzip 从 201.40KB 增至 258.41KB（约 +28.3%）；
- 部分目标版本提高 Node 门槛，当前 Node 24.22.3 满足；
- ESLint 10.16.0 产生 26 errors、2 warnings；
- 未运行 `npm audit fix`；
- 未修改正式 WebUI source。

**[合理推测]** 升级方向可行，但 lint 规则/源码整改和 UI 回归必须作为独立补丁完成后再合并。

## 9. 交付物

### 9.1 文档

- `docs/BASELINE_INTEGRATION.md`
- `docs/ARCHITECTURE.md`
- `docs/SECURITY_ARCHITECTURE.md`
- `docs/MEDIA_PIPELINE.md`
- `docs/DEVELOPMENT_PLAN.md`
- `docs/ACCEPTANCE_MATRIX.md`
- `docs/DECISIONS.md`
- `docs/PROJECT_OVERVIEW.md`
- `docs/REQUIREMENTS.md`
- `docs/ROADMAP.md`

### 9.2 原型

- `project/prototypes/webview2`
- `project/prototypes/pyside`
- `project/prototypes/security-gateway`
- `project/prototypes/media-pipeline`
- `project/prototypes/lifecycle`
- `project/prototypes/npm-upgrade`

### 9.3 证据

- `research/stage-1/logs/`
- `research/stage-1/ui-comparison-metrics.json`
- `research/stage-1/SHA256SUMS.txt`（最终生成）

## 10. 失败与限制

- WPF 构建 BLOCKED；
- WebView2 原型经历异步 Main、STA、会话目录、日志锁等失败，均已修正并保留；
- 媒体管线首次成功清单被同名覆盖，已改为独立清单；
- npm lint 升级后失败，尚未整改；
- 合成流早期出现默认弹幕外部连接尝试，已修正 mock；
- 未做真实 B 站、长时 soak、断电、磁盘不足和生产打包。

## 11. 未解决风险

1. 真实 B 站接口/媒体稳定性；
2. 长时资源与恢复；
3. WebView2 内存归属、多 DPI 和打包；
4. 自定义 Vue 视觉原型；
5. 安全网关真实浏览器/WebSocket/令牌存储；
6. 文件符号链接和 CSP；
7. npm lint 整改；
8. WPF 开发包；
9. GPL 组合与分发合规；
10. 上游 API 变化。

## 12. 建议与停止点

**[合理推测]** 阶段 1 的基线、架构和原型目标已达成，建议提交 ChatGPT 独立审查。审查通过且负责人批准后，方可进入阶段 2 并授予正式开发权限。

本阶段到此停止。不开始全面 UI、正式功能开发或对外发布。
