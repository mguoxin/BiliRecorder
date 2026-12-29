# 阶段 0B：官方构建与测试报告

- 版本：v0.1
- 日期：2026-11-28
- 基线：v2.20.0，commit `a27640a33bcc35e09c76111c14e1d3627805e483`
- 范围：隔离实验目录；未修改官方跟踪文件、未访问真实直播服务

## 1. 环境与授权

**[已验证事实]** Windows 11 10.0.26300 x64，Git 2.56.1，Node v24.22.3，npm 11.19.1。

**[已验证事实]** 系统有 .NET 10 运行时但无 SDK；经负责人批准，在 `experiments/tools/dotnet` 本地安装官方 .NET SDK 8.0.100，未修改系统 PATH 或全局配置。

**[已验证事实]** SDK 安装日志记录下载 282,629,917 字节并完成解压；本地 `dotnet --info` 显示 SDK 8.0.100。

## 2. WebUI 构建

**[已验证事实]** 在 `webui/source` 执行 `npm ci`，恢复 297 个包，耗时约 8 分钟。

**[已验证事实]** 执行 Vite 生产构建，5738 个模块转换，产物约 1.5MB，构建成功；有 Vite 配置 native loader 警告和 >500KB chunk 警告。

**[已验证事实]** 执行 `vue-tsc --noEmit`，退出码 0，无错误输出。

**[已验证事实]** 按官方脚本将 `dist` 复制到 `BililiveRecorder.Web/embeded/ui`。

**[已验证事实]** `npm audit` 报告 15 个漏洞：10 moderate、5 high、0 critical；未自动修复。涉及 Vite、Vue、@vue/server-renderer、eslint 等，详见 `logs/06-npm-audit.json`。

## 3. C# 构建

### 3.1 首次失败

**[已验证事实]** 直接执行 `dotnet build BililiveRecorder.Cli` 时，NuGet 多次超时/连接重置，并尝试下载所有跨平台 runtime pack；运行被停止，日志见 `logs/11-dotnet-build-debug.txt`。

### 3.2 收窄目标后成功

**[已验证事实]** 使用当前 Windows 目标参数重试：

```text
dotnet build BililiveRecorder.Cli/BililiveRecorder.Cli.csproj -c Debug
  -p:RuntimeIdentifiers= -p:SelfContained=false -p:UseAppHost=false
  --ignore-failed-sources
```

结果：Flv、Core、ToolBox、Web、Cli 全部生成，0 警告、0 错误，耗时 16.63 秒。

**[已验证事实]** 版本 API 随后返回 `2.20.0`，SHA `a27640a33bcc35e09c76111c14e1d3627805e483`，与基线一致。

## 4. 官方测试

### 4.1 首次命令失败

**[已验证事实]** `dotnet test` 不接受 `--ignore-failed-sources`，未执行测试；日志见 `logs/21-dotnet-test-debug.txt`、`22-dotnet-test-release.txt`。

### 4.2 Debug

**[已验证事实]** 首次 Debug 与 Release 并行时发生 `obj` 文件争用，Core net472 编译失败；不是测试断言失败。

**[已验证事实]** 串行重跑 Debug 后：

- Flv.Tests：51 通过，0 失败，0 跳过；
- Core.UnitTests net48：154 通过，0 失败，1 跳过；
- Core.UnitTests net8.0：154 通过，0 失败，1 跳过；
- Web.Tests：7 通过，0 失败，0 跳过。

跳过项为官方 `Danmaku.ManualTests.TestAsync`，未删除或修改。

### 4.3 Release

**[已验证事实]** Release 测试结果与 Debug 一致：Flv 51、Core net48 154、Core net8 154、Web 7 全部通过；Core 各目标 1 个 manual skip。

**[已验证事实]** Release 运行出现 AssemblyReference.cache 文件争用警告，但测试最终全部通过；日志保留。

## 5. WPF 构建阻塞

**[已验证事实]** 本地 SDK MSBuild 尝试构建 WPF，首次因 Git Bash 将 `/t` 误解析为路径失败；修正参数后返回 `MSB3644`：缺少 .NET Framework 4.7.2 引用程序集。

**[待验证事项]** WPF 完整构建需要额外开发包/目标包；未获授权安装，阶段 0B 标记 BLOCKED。日志见 `logs/26-wpf-build.txt`、`27-wpf-build-retry.txt`。

## 6. 工作树完整性

**[已验证事实]** 主仓库与 WebUI 子模块 `git status --short` 均为空；子模块 SHA 保持 `28aa6c68…` 和 `08fd0be…`。

**[已验证事实]** 构建产物、node_modules、bin、obj 和本地 SDK 均位于隔离实验目录，没有修改正式项目文档或其他项目。

## 7. 结论

**[已验证事实]** 官方 v2.20.0 的 WebUI、CLI/Core/Web 构建与现有单元测试可在本机隔离环境完成。

**[合理推测]** 后续可复现构建应固定使用收窄 RID 的本地构建参数，并保留官方多 RID 发布作为单独验证目标。

**[待验证事项]** WPF 构建、真实录制、HLS、GUI 运行时和发布打包仍未验证；构建/测试通过不等于录制稳定性验收通过。
