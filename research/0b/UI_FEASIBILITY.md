# 阶段 0B：WPF、WebView2、PySide6 UI 技术可行性

- 版本：v0.1
- 日期：2026-11-28
- 范围：环境、源码、构建与隔离边界验证；不是正式 UI 开发
- 证据等级：已验证事实 / 合理推测 / 待验证事项

## 1. 环境事实

**[已验证事实]** 目标机为 Windows 11 10.0.26300 x64。

**[已验证事实]** WebView2 Runtime 已安装，注册表版本 `158.0.4370.45`，运行目录存在多个版本。

**[已验证事实]** 参考项目 `.venv` 静态包含 PySide6 `6.12.0`；本次未启动参考应用或修改其环境。

**[已验证事实]** 官方 WebUI 在 Node `v24.22.3`、npm `11.19.1` 下完成 `npm ci`、Vite 生产构建和 `vue-tsc --noEmit`。

**[已验证事实]** `npm audit` 报告 15 个漏洞：10 moderate、5 high、0 critical；未执行自动修复。

**[已验证事实]** 项目本地安装 .NET SDK `8.0.100`；C# 构建/测试结果见 [构建测试报告](BUILD_AND_TEST.md)。

## 2. WPF 路线

### 源码事实

**[已验证事实]** v2.20.0 WPF 项目目标 .NET Framework 4.7.2，直接引用 Core/Flv/ToolBox。

**[已验证事实]** `RootPage` 在 WPF 进程内创建 DI 并取得真实 `IRecorder`；`RootModel.Dispose()` 负责释放 Recorder。

**[已验证事实]** 官方已有 NavigationView、房间卡片、托盘、设置、日志和工具箱页面。

### 评估

**[合理推测]** WPF 的官方功能保留和原生集成成本最低，但重做参考 UI 需要大量 XAML/模板修改，与上游冲突面大。

**[合理推测]** GUI 与 Recorder 同进程，界面崩溃可能中断录制，不满足项目已确认的解耦目标。

**[待验证事项]** WPF 实际构建需要 MSBuild 与 .NET Framework 4.7.2 引用程序集；当前本地 SDK 不保证满足旧式 WPF 项目全部要求。

## 3. WebView2 + Vue 路线

### 源码事实

**[已验证事实]** CLI/Web 目标 `net8.0`；CLI 可在回环地址启动 Kestrel，并与 Recorder 同进程。

**[已验证事实]** Web 将物理 `wwwroot` 与嵌入资源组合，物理文件优先；SPA `/ui` 路径有回退处理。

**[已验证事实]** Vite 使用相对 base，官方构建产物复制到 `BililiveRecorder.Web/embeded/ui`。

**[已验证事实]** REST 覆盖房间增删、配置、开始/停止/分段、刷新、统计和 IO；GraphQL 提供查询、变更与订阅。

### 评估

**[合理推测]** 该路线可复用官方前端工具链和 API，UI 与 Core 分离，最符合参考风格定制和崩溃隔离目标。

**[合理推测]** 需要新增 WebView2 桌面壳、API 客户端、认证与静态资源加载边界，但不需要修改录制核心。

**[待验证事项]** 实际 WebView2 加载、托盘/通知/主题桥接、冷启动内存、DPI、单实例和残留进程恢复。

## 4. PySide6 路线

### 源码事实

**[已验证事实]** 参考项目使用 PySide6 Qt Widgets，主题由 Fusion、语义 token、QSS 和 DWM 深色标题栏组成。

**[已验证事实]** 参考 MainWindow 直接注入监控/录制服务，关闭窗口会停止业务；只能借鉴表现层，不能照搬生命周期。

**[已验证事实]** 当前没有 BiliRecorder 的 PySide6 API 客户端。

### 评估

**[合理推测]** PySide6 可高保真复用参考 UI 的交互经验，但需要自行维护 REST DTO、错误码、重连、托盘和打包。

**[合理推测]** 与官方 .NET CLI 组合会增加 Python/Qt/.NET 双运行时和包体，上游 API 漂移维护成本最高。

**[待验证事项]** 目标环境安装/打包、Qt 与 PyInstaller 许可、API 客户端契约和真实视觉验收。

## 5. 对比矩阵

| 维度 | WPF | WebView2 + Vue | PySide6 |
| --- | --- | --- | --- |
| 现有环境 | .NET Framework/MSBuild 待验证 | Runtime 已安装，WebUI 构建通过 | PySide6 6.12.0 已存在 |
| UI 自由度 | 中 | 高 | 高 |
| 官方功能保留 | 高 | 中高，需映射 WPF 专属功能 | 中高，需完整 API 客户端 |
| GUI/Core 隔离 | 同进程，风险高 | 独立进程，结构占优 | 独立进程，结构占优 |
| 上游同步 | XAML 冲突高 | API 契约 + 独立 UI | API 契约 + 独立 UI |
| 打包成本 | 原生增量较小 | 依赖 WebView2，静态资源约 1.5MB | Python/Qt 包体与运行时叠加 |
| 当前建议 | 不作为主路线 | **优先验证** | 备选 |

## 6. 隔离验证设计

**[待验证事项]** 运行时结果见 [CLI/Web API 与隔离验证](CLI_WEB_API_VALIDATION.md)。设计目标：

1. CLI 使用空房间集合和随机回环端口启动，不访问真实 B 站服务。
2. 独立客户端进程请求 API 后被终止，CLI PID 与 API 应继续存活。
3. 显式停止 CLI 时应退出并关闭日志，不把强杀当正常收尾。
4. 自定义 UI 只通过 API 发送命令，不直接读写 `config.json` 或持有 Recorder。
5. 静态资源验证 `/ui/`、SPA 深链、MIME、缓存和嵌入资源回退。

## 7. 推荐与限制

**[合理推测]** 在已授权实验范围内，WebView2 + Vue 最适合作为阶段 1 的 UI 技术候选：官方 WebUI 已构建通过，WebView2 Runtime 已存在，且进程边界满足录制隔离要求。

**[待决策事项]** 最终 UI 技术路线不能由 Qoder 自行决定，需提交 ChatGPT 独立审查后由负责人批准。

**[待验证事项]** npm 漏洞、WPF 构建、WebView2 实际窗口/托盘/主题、API 安全和高 DPI 视觉均未完成验证。
