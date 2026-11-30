# BiliRecorder 正式基线集成

- 版本：v0.1
- 日期：2026-11-28
- 阶段：1
- 状态：正式基线已建立并完成可重复构建；WPF 完整构建仍受开发包限制

## 1. 基线标识

| 项目 | 值 |
| --- | --- |
| 上游仓库 | `https://github.com/BililiveRecorder/BililiveRecorder.git` |
| 官方标签 | `v2.20.0` |
| 官方 commit | `a27640a33bcc35e09c76111c14e1d3627805e483` |
| 正式源码分支 | `birecorder/stage-1` |
| 正式源码工作树 | `project/BililiveRecorder` |
| 根仓库分支 | `stage-1` |
| 根仓库初始提交 | `7d049039951ff2edcafc6f909fad73e0f9e5558e` |
| WebUI 子模块 | `08fd0be31c7d4a496f9202199ff3b4a9e05e8d56` |
| test-data 子模块 | `28aa6c68ae6abf3242e42db703ef1676ecbb22fd` |

**[已验证事实]** 正式源码工作树 HEAD 与 v2.20.0 一致，工作树干净；根仓库管理文档、证据和原型，不把官方源码、node_modules、SDK 或运行产物纳入根仓库。

## 2. 工作区布局

```text
BiliRecorder/
├── project/
│   ├── BililiveRecorder/              # 官方源码正式工作树
│   ├── BililiveRecorder-lifecycle/    # 合成流实验 worktree，不合并
│   └── prototypes/                    # 阶段 1 最小原型
├── research/stage-1/                  # 阶段 1 报告、日志、指标
├── docs/                              # 正式架构与计划
├── tests/                             # 后续正式测试
└── experiments/                       # 阶段 0 工具与缓存，不进入发布
```

## 3. 工具链

**[已验证事实]** 本次可重复构建使用：

- Windows 11 10.0.26300 x64
- Git 2.56.1
- .NET SDK 8.0.100，项目本地路径 `experiments/tools/dotnet`
- Node.js v24.22.3
- npm 11.19.1
- 现有完整 FFmpeg `n9.0.2-61-gd59078794d-20261121`

未修改系统 PATH、全局 NuGet/NPM 配置或其他项目依赖。

## 4. 可重复构建

### 4.1 WebUI

```sh
cd project/BililiveRecorder/webui/source
BASE_URL=./ VITE_EMBEDDED_BUILD=true npm ci
BASE_URL=./ VITE_EMBEDDED_BUILD=true npx vite build
npx vue-tsc --noEmit
```

**[已验证事实]** 三项均通过；Vite 构建 5738 个模块，产物约 1.5MB。存在 Vite native loader 和 >500KB chunk 警告。

### 4.2 CLI/Core/Web

```sh
dotnet build BililiveRecorder.Cli/BililiveRecorder.Cli.csproj -c Debug \
  -p:RuntimeIdentifiers= -p:SelfContained=false -p:UseAppHost=false \
  -p:RestoreIgnoreFailedSources=true

dotnet restore BililiveRecorder.sln \
  -p:RuntimeIdentifiers= -p:SelfContained=false -p:UseAppHost=false \
  -p:RestoreIgnoreFailedSources=true

dotnet test BililiveRecorder.sln -c Debug --no-restore \
  -p:RuntimeIdentifiers= -p:SelfContained=false -p:UseAppHost=false

dotnet test BililiveRecorder.sln -c Release --no-restore \
  -p:RuntimeIdentifiers= -p:SelfContained=false -p:UseAppHost=false
```

**[已验证事实]** Debug/Release CLI 均构建成功；测试结果：

- Flv.Tests：51 通过；
- Core.UnitTests net48：154 通过、1 manual skip；
- Core.UnitTests net8.0：154 通过、1 manual skip；
- Web.Tests：7 通过。

### 4.3 WPF

**[待验证事项]** WPF 构建需要 .NET Framework 4.7.2 引用程序集/开发包。当前环境未授权安装，阶段 1 标记 `BLOCKED`，不影响 CLI/Core/Web 基线验证。

## 5. 上游同步机制

### 5.1 分支模型

- `upstream/dev`：只读跟随官方默认分支；
- `birecorder/stage-1`：正式基线分支；
- `integration/upstream-<sha>`：新上游基线集成分支；
- `local/<topic>`：单个补丁分支；
- `experiment/*`：实验 worktree，不自动合并。

### 5.2 同步流程

1. 记录当前上游 SHA、标签、子模块和补丁序列；
2. `git fetch upstream --tags`；
3. 从新上游基线创建 integration 分支；
4. 按依赖顺序重放本地补丁；
5. 冲突逐项审查，禁止全局 `ours`/`theirs`；
6. 重跑官方构建、测试和项目回归；
7. 更新基线、子模块、补丁清单和 ADR；
8. 负责人批准后合入正式分支并打本地标签；
9. 失败保留 integration 和原始日志，回退到上个已验证标签。

### 5.3 补丁格式

- Core/Flv/ToolBox 补丁使用 `git format-patch --full-index --binary`；
- 维护有序 `series` 清单；
- 每个补丁包含问题、证据、范围、风险、测试和回退；
- UI 资源、桌面壳、安全网关与 Core 补丁分离；
- 未合入 PR 不冒充官方能力。

## 6. 构建产物

**[已验证事实]** 关键产物 SHA-256：

- Debug CLI：`524f3c0fcdf66311a2dfbbdf44c2cc1f0b3f215e1b1afebcbb5e374043700e50`
- Release CLI：`b4b658cf54d4f7bbfd38cd6b1c3175e6e0255799da4fd79ce21fcbf4402e1b20`
- Debug Web：`b144b6f8b2f4d9daed7718f2870b689e7942b1d239aecdf2812961eb483a89`
- WebUI index：`20a60f4769bf50847e70020f11449188d9abc972fc44afc60ae94d941cda340d`

## 7. 已知限制

- WPF 完整构建 BLOCKED；
- 官方默认多 RID 还原在当前网络不稳定，构建使用收窄 RID；
- WebView2 原型存在 WindowsBase 版本冲突警告；
- npm audit 仍有 15 项漏洞，整改实验见阶段 1 报告；
- 合成流生命周期实验使用测试补丁，不合并正式分支；
- 真实 B 站服务、账号和长时间 soak 未授权、未执行。

## 8. 证据

- `research/stage-1/logs/01-bootstrap-git.txt`
- `research/stage-1/logs/02-formal-baseline.txt`
- `research/stage-1/logs/03-webui-npm-ci.txt` 至 `13-cli-build-release.txt`
- `research/stage-1/logs/12-build-artifacts.txt`
