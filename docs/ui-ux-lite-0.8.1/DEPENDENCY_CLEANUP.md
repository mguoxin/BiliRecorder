# BiliRecorder 0.8.1 依赖清理清单

- 日期：2026-12-29（UTC+8）
- 结论：**无需删除依赖；未执行删除，运行时/构建/安装功能不受影响**

## 1. 审查范围

- `project/birecorder-ui/package.json` 与 `package-lock.json`
- `project/birecorder-gateway/`（源码直接运行，无第三方运行时依赖）
- `project/birecorder-shell/`、`project/birecorder-setup/`（.NET 8 项目，构建使用本地 NuGet 缓存）
- `project/birecorder-installer/build-package.mjs` 打包容器的运行时与静态资源
- `project/birecorder-media/`（媒体 CLI 与运行时辅助）

## 2. UI 依赖审查

| 包 | 版本 | 类型 | 使用情况 | 结论 |
| --- | --- | --- | --- | --- |
| `vue` | 3.5.46 | production dependency | `src/main.ts`、`App.vue` 与全部页面/组件运行时 | 保留 |
| `@eslint/js` | 9.24.0 | dev | ESLint 9 配置 | 保留 |
| `@types/node` | 22.15.3 | dev | Vite/Node 配置类型检查 | 保留 |
| `@vitejs/plugin-vue` | 6.0.1 | dev | Vite Vue 插件 | 保留 |
| `eslint` | 9.39.5 | dev | `npm run lint` | 保留 |
| `eslint-plugin-vue` | 10.0.0 | dev | Vue lint 规则 | 保留 |
| `typescript` | 5.8.3 | dev | 类型检查/编译 | 保留 |
| `typescript-eslint` | 8.74.0 | dev | TS lint 解析 | 保留 |
| `vite` | 7.3.8 | dev | 构建与 preview | 保留 |
| `vue-eslint-parser` | 10.0.0 | dev | Vue eslint 解析器 | 保留 |
| `vue-tsc` | 2.2.0 | dev | `typecheck` | 保留 |

- 未发现未使用的运行时依赖；唯一 runtime dependency 为 `vue`。
- `devDependencies` 不进入安装包 staging，仅用于开发/测试/构建。
- 版本号变更：`package.json` 与 `package-lock.json` 根版本更新到 0.8.1（不涉及依赖增删）。

## 3. Gateway 依赖审查

- `project/birecorder-gateway/package.json` 无 `dependencies`/`devDependencies`；运行时使用 Node 内置模块，测试使用 `node --test` 与内置 `sqlite`/HTTP 支持（运行时 Node v24.22.3）。
- 7 个 Gateway 源文件（gateway/product-service/ui-adapter/static/room-images 等）与运行时无第三方 npm 包。
- 未发现重复依赖或动态加载的未使用依赖。

## 4. Shell / Setup / 安装容器依赖

- Shell 与 Setup：.NET 8 WinForms/WebView2 打包依赖（本地离线 NuGet 缓存 `project/birecorder-shell/.nuget-packages`），Release 构建 0 warning/0 error（0.8.0 基线构建，0.8.1 版本号改动通过 Setup 构建验证）。
- 安装容器运行时（`build-package.mjs`）：Node Gateway、`dotnet` 运行时、FFmpeg（`ffmpeg.exe` + 依赖 DLL）、官方 Core CLI 后端、BackendHost、媒体 CLI、Shell、UI 静态文件；均被实际启动/引用。
- FFmpeg 运行时**不包含 `ffprobe.exe`**（仅 `ffmpeg.exe` 与 6 个 DLL），0.8.1 合成 remux 验收改用内置 FFmpeg 解码探测（`-f null -`）完成校验；不存在可删除的 ffprobe 冗余。
- 未发现重复静态文件：UI 仅打包 `dist-gateway` 一份；哈希资源名唯一（`index-Cgg8l0ns.js`、`index-CvS9dgec.css`）。

## 5. 构建与打包体积

| 项目 | 0.8.0 | 0.8.1 | 变化 |
| --- | ---: | ---: | ---: |
| staging 文件数 | 1,510 | 1,510 | 0 |
| staging 解压字节 | 552,691,823 | 552,693,709 | +1,886 bytes |
| ZIP | 224,921,803 | 224,922,236 | +433 bytes |
| TAR | 553,945,088 | 553,946,624 | +1,536 bytes |
| Setup EXE | 387,085,977 | 387,086,410 | +433 bytes |

- 结论：本次没有删除依赖，包体未下降。轻量化主要通过运行时行为优化体现（CPU、静态内存分配、扫描节流、缓存），不以包体缩小作为唯一成功标准。
- 不得为了降低资源占用删除依赖：已确认保留全部运行时/构建依赖；未削弱录播可靠性。

## 6. 未执行的清理

- 未删除 `node_modules` 中任何 dev 包（ESLint/TypeScript/Vite 为回归与构建必需）。
- 未删除 FFmpeg/Node/.NET 运行时；未处理 Git 工作区中既有的 `design/brand-logo` 等删除状态（属于先前清理，不纳入本次范围）。