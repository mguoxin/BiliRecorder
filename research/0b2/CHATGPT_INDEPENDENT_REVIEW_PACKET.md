# BiliRecorder 阶段 0B-2 ChatGPT 独立审查材料

- 材料版本：v0.1
- 整理日期：2026-11-28
- 审查对象：阶段 0B-2 关键阻塞项补充验证
- 官方基线：BililiveRecorder v2.20.0，commit `a27640a33bcc35e09c76111c14e1d3627805e483`
- 材料性质：对现有报告、原始日志、测试辅助源码和哈希清单的复核整理；**不是重新执行全部实验，也不是产品安全或稳定性认证**

## 1. 给 ChatGPT 审查者的说明

本材料用于第三方技术审查，重点回答：

1. 阶段 0B-2 的结论是否被原始证据支持；
2. 哪些结论属于已验证事实，哪些只是合理推测；
3. 测试边界、证据缺口和报告表述矛盾在哪里；
4. 是否满足进入阶段 1 的条件，还需要补充哪些验证。

请特别注意：

- **[已验证事实]** 0B-2 的进程隔离测试使用**空房间集合**，没有真实直播录制。不能把它描述为“真实录制期间 GUI 崩溃不影响录制”的验证。
- **[已验证事实]** WebView2 原型退出使用 `Process.Kill()`，只证明服务进程和端口被关闭，不证明优雅 Ctrl+C、文件封口或日志 flush。
- **[已验证事实]** 媒体验证证明样本 MP4 可被完整 FFmpeg 识别并解码，但没有目标播放器人工播放验证。
- **[已验证事实]** API 测试使用 Node HTTP 客户端，不是真实浏览器；CORS 响应头证明服务器允许跨源，不代表已完成浏览器 Private Network Access、Cookie 或 CSRF 全链路验证。
- **[已验证事实]** 45 份 SHA-256 只覆盖 `research/0b2` 内的报告和日志，不覆盖 `experiments` 中的源码、媒体产物或原型二进制。

## 2. 原始材料与完整性

### 2.1 五份原始报告

| 文件 | SHA-256 |
| --- | --- |
| `STAGE_0B2_ACCEPTANCE_REPORT.md` | `ddf64d4d5c0671affe98e39b6a052474833d36fc39169c86c27d108665967815` |
| `STAGE_0B2_MEDIA_VALIDATION.md` | `311cd76de804afe30dae806b0fadd58b3359e9eb050e3fc6b7d44f20f3ed5540` |
| `STAGE_0B2_WEBVIEW2_PROTOTYPE.md` | `a3ea1b44e11ffc16abb3ee92b5abce01976cb57bb15baf971a9668e7149be302` |
| `STAGE_0B2_API_SECURITY.md` | `e9d916b06ff1e6b3a2c4f679e21a50d11991015ef7304a4a6b035a83ab3b868e` |
| `STAGE_0B2_NPM_AUDIT.md` | `0b83503e1ae0ec0c5b05a1bf1e504cb25a3646eb57e32d27a1c955fa2b044bd6` |

### 2.2 哈希复验

**[已验证事实]** 在 `research/0b2` 目录执行：

```sh
wc -l SHA256SUMS.txt
sha256sum -c SHA256SUMS.txt
sha256sum SHA256SUMS.txt
```

结果：

- `SHA256SUMS.txt` 共 45 行；
- 45 个文件全部输出 `OK`；
- 清单自身 SHA-256：`d3e9b84fabbd7e1ed7946c994c2a94faee64807a1dab3329bc185b3f7333ccd1`。

**[已验证事实]** 45 份文件包括 5 份报告和 40 份日志/JSON 证据。

**[待验证事项]** 该清单不覆盖以下内容：

- `SHA256SUMS.txt` 自身；
- 本审查材料；
- `experiments/0b2` 中的原型源码和二进制；
- `experiments/0b2/media` 中的 MP4；
- `experiments/0b-v2.20.0` 官方源码克隆；
- 系统或 DouyinLiveRecorder-Desktop 中的现有 FFmpeg。

因此哈希复验证明的是“这 45 份报告/日志未被改动”，不是“所有实验产物均被完整性覆盖”。

## 3. P0-01 媒体兼容性独立验证

### 3.1 样本与工具

**[已验证事实]** 源样本：

- 路径：`experiments/0b-v2.20.0/test/data/flv/TestData/Flv/sample.flv`
- 大小：152,006 字节
- 操作前 SHA-256：`d1283f4289a247c92707ce3736ab6a9b7cbc47cca3866e0bf246624df500f08d`
- 操作后 SHA-256：同上

**[已验证事实]** 官方 miniffmpeg：

- 版本：`git-2025-06-28-cfd1f81`
- 平台：32 位 Windows
- 禁用网络、ffprobe、滤镜和大多数编码能力

**[已验证事实]** 独立验证工具：

- 路径：`C:/Users/kglpl/Desktop/DouyinLiveRecorder-Desktop/tools/ffmpeg/bin/ffmpeg.exe`
- 版本：`n9.0.2-61-gd59078794d-20261121`
- SHA-256：`13b9730a9a87ec17003dcaef572a42c753346f22ce6007300b5494c97769be93`
- 本次未安装新 FFmpeg

### 3.2 实际执行命令

以下命令由原始日志分段标题和本次整理时的会话执行记录共同还原；**原始日志没有逐行回显完整 argv**。

识别：

```sh
ffmpeg -hide_banner -i <file>
```

完整解码：

```sh
ffmpeg -v error -xerror -i <file> -map 0 -f null -
```

帧数/进度：

```sh
ffmpeg -v error -xerror -i <file> -map 0 -f null - -progress pipe:1 -nostats
```

完整 FFmpeg 对照转封装：

```sh
ffmpeg -n -hide_banner -loglevel error -i <source.flv> -c copy <output.mp4>
```

miniffmpeg 自读：

```sh
miniffmpeg -hide_banner -i <output.mp4>
```

### 3.3 退出码与媒体信息

| 文件 | 识别结果 | 识别退出码 | 完整解码退出码 | 帧数 | miniffmpeg 自读 |
| --- | --- | --- | --- | --- | --- |
| 源 FLV | H.264 High、yuv420p、426×240、30fps；AAC LC、48kHz、stereo；10.47s | 1 | 0 | 311 | 不适用 |
| miniffmpeg 普通 MP4 | MP4；H.264 High、426×240、30fps；AAC LC、48kHz、stereo；10.37s | 1 | 0 | 311 | 183 |
| miniffmpeg faststart MP4 | 同上 | 1 | 0 | 311 | 183 |
| 完整 FFmpeg 新 MP4 | 同上 | 1 | 0 | 311 | 183 |

**[已验证事实]** `ffmpeg -i` 的退出码 1 是因为只要求识别、没有指定输出文件；日志已成功打印容器和轨道信息。真正用于有效性判断的完整解码退出码均为 0，stderr 均为空。

**[已验证事实]** 四份文件均解码 311 帧，输出时间均为 10,400,000 微秒。

**[已验证事实]** miniffmpeg 对普通 MP4、faststart MP4 和完整 FFmpeg 生成的 MP4 均返回 183；完整 FFmpeg 能读取全部三份 MP4。

**[合理推测]** 先前“miniffmpeg 自读失败”应归因于 miniffmpeg 的 MP4 demux/构建能力，而不是这些 MP4 全部损坏。确切内部根因未通过 miniffmpeg 源码或调试符号确认。

### 3.4 产物哈希

**[已验证事实]** 失败/异常产物均保留：

- `experiments/0b-media/sample-remux-0b.mp4`：`bc1ce0f6e168f955f6c0e76deec3866668f18946ef61b212b3a4583a9b7b04f8`
- `experiments/0b-media/sample-remux-faststart-0b.mp4`：`f366344f50d2a2480b39148dcc358e0867e71238108c3b58f1420209b8ab8db8`
- `experiments/0b2/media/sample-remux-fullffmpeg-0b2.mp4`：`f8d5eacfbb494136a8d0f4ce04bf4258a3225036cae021d463c1718753fad0ee`

### 3.5 官方 Remux 实现

**[已验证事实]** `BililiveRecorder.WPF/Pages/ToolboxRemuxPage.xaml.cs:97-105`：

```text
-hide_banner -loglevel error -y -i source -c copy target
CommandResultValidation.None
```

即：

- 使用 `-y`，可能覆盖目标文件；
- 不校验退出码；
- 不检查输出存在性；
- 不检查容器、轨道、帧数或可解码性；
- 不保留失败原因的结构化结果。

### 3.6 审查结论与边界

**[已验证事实]** 当前唯一官方 FLV 样本经官方 miniffmpeg 转封装后，可被完整 FFmpeg 识别并完整解码，音视频轨道和帧数保持。

**[待验证事项]** 没有目标播放器人工播放、HLS/fMP4/TS、无音频、异常轨道、损坏文件、长文件或真实 B 站来源验证。

**[合理推测]** 官方当前 Remux 流程整体上不满足本项目对文件安全和播放兼容性的要求，因为缺少禁覆盖、退出码检查、独立探测/解码和失败保留。样本输出有效不代表流程已满足项目要求。

**[证据缺口]** 媒体报告陈述了两份 MP4 的顶层盒结构 `ftyp/free/mdat/moov` 和 `ftyp/moov/free/mdat`，但 0B-2 原始日志中没有保存盒结构转储；该细节来自此前会话输出，当前证据包内只能通过完整 FFmpeg 的解析结果间证据实容器有效。

## 4. P0-02 WebView2 桌面原型

### 4.1 原型与依赖

**[已验证事实]** 原型位于 `experiments/0b2/webview2-prototype`，目标 `net8.0-windows`，使用 WinForms + WebView2。

**[已验证事实]** WebView2 Runtime `158.0.4370.45` 已安装；经负责人批准本地还原 `Microsoft.Web.WebView2 1.0.4370.26`。

**[已验证事实]** 原型启动官方 CLI 的空房间 `portable` 模式，不提供 room ID，因此没有真实房间监测或录制。

### 4.2 运行方式

**[已验证事实]** 外层运行：

```sh
dotnet <prototype.dll> <log-dir> <runtime-dir> <cli.dll> <dotnet.exe>
```

原型内部启动：

```sh
dotnet <cli.dll> portable --http-bind http://127.0.0.1:<random-port> <runtime-dir>
```

随机端口由原型外层选择，官方 CLI 本身没有随机端口机制。

### 4.3 最终运行时间线

**[已验证事实]** 最终运行：

- CLI PID：`42580`
- 地址：`http://127.0.0.1:8427`
- 开始时间：17:21:07
- 结束记录：17:21:15

| 时间 | 事件 | 结果 |
| --- | --- | --- |
| 17:21:08 | WebView2 初始化 | success=true |
| 17:21:08 | 导航 `/ui/` | HTTP 200 |
| 17:21:10 | SPA 位置 | `/ui/recorder/local` |
| 17:21:10 | 同源 `/api/version` | 返回 2.20.0 JSON 前缀 |
| 17:21:10 | `fetch('/ui/')` | `STATIC-200` |
| 17:21:10 | 导航 `https://example.com/` | allowed=false, cancelled=true |
| 17:21:11 | 窗口关闭 | 窗口隐藏，serviceAlive=true |
| 17:21:11 | 关闭后 API | HTTP 200 |
| 17:21:11 | 窗口重开 | WebView2 重新初始化，`/ui/` 200 |
| 17:21:12 | 重连 API | 再次返回 2.20.0 JSON 前缀 |
| 17:21:15 | 原型退出 | portClosed=true |

### 4.4 静态资源日志细节

**[已验证事实]** 最终运行日志显示：

- 初次请求 `/assets/Button-*.js`、`/assets/is-browser-*.js`、`/assets/get-slot-*.js` 返回 404；
- 随后请求 `/ui/assets/...` 返回 200；
- `/ui/assets/index-*.css`、主 JS、favicon 均 200；
- 页面最终进入 SPA 路由并成功调用 API。

**[待验证事项]** 这些初始 404 是否应视为官方 WebUI 的 base path 行为、潜在加载抖动或需要修复的问题，0B-2 未进一步定位。

### 4.5 进程退出方式

**[已验证事实]** 原型源码 `Program.cs:213` 使用：

```csharp
service.Kill();
```

**[已验证事实]** 最终 CLI 日志没有 `Ctrl+C pressed`、`Application is shutting down` 或正常 host 停止记录；最后一条是 17:21:12 的 API 200。

**[合理推测]** 原型证明“外层进程结束可以关闭服务端口”，但不证明优雅停止。真实录制中的文件封口、日志 flush 和异常恢复仍未验证。

### 4.6 审查边界

- **[待验证事项]** 未测试真实录制期间 GUI 关闭/崩溃、WebView2 子进程崩溃、托盘、通知、主题、高 DPI、单实例、端口竞争和正式打包。
- **[待验证事项]** API 返回的版本 JSON 在 WebView2 日志中被截断到 180 字符，只直接可见 major/minor/patch；完整 SHA 由阶段 0B 的 Node API 测试另行确认。
- **[已验证事实]** 窗口关闭是原型程序调用 `form.Close()` 后触发隐藏逻辑，不是真实用户鼠标操作或系统关机场景。

## 5. P0-03 API 安全审查

### 5.1 测试环境

**[已验证事实]** 安全测试服务：

- PID：`11684`
- 地址：`http://127.0.0.1:11169`
- 模式：官方 CLI `portable`，空房间
- 认证：未配置

### 5.2 请求与响应

| 请求 | 状态 | 关键响应 |
| --- | --- | --- |
| `GET /api/version` | 200 | 2.20.0 |
| `GET /api/config/global` | 200 | 返回 `optionalCookie`、`optionalUserScript`、`optionalLiveApiHost`、Webhook 等字段；本次为空值 |
| `GET /api/log/fetch` | 200 | 返回运行日志 |
| `GET /file/` | 200 | 文件浏览器 HTML |
| `OPTIONS /api/room`，Origin=`http://evil.invalid` | 204 | `Access-Control-Allow-Origin: http://evil.invalid`；`Access-Control-Allow-Credentials: true` |
| 跨域 JSON `POST /api/room`，roomId=0 | 400 | 到达控制器，返回参数错误 |
| 简单跨域 `POST /api/room/0/stop` | 404 | 到达控制器，返回 Room not found，而非 403 CSRF |
| 自定义 Host=`evil.invalid` | 412 | Access Denied |
| `X-Forwarded-For: 203.0.113.10` | 412 | Access Denied |
| `/file/%2e%2e/config.json` | 404 | 未读取配置 |
| `/file/..%2fconfig.json` | 404 | 未读取配置 |

### 5.3 监听地址与随机端口

**[已验证事实]** 官方 `Cli/Program.cs:257-323`：

- 未指定 `--http-bind` 时不启动 Web API；
- 纯数字参数绑定 `localhost`；
- URL 未指定端口时使用固定 2356；
- 解析失败回退 `http://localhost:2356`；
- 非 localhost 主机名走 `ListenAnyIP`；
- 未发现官方随机端口机制。

**[合理推测]** “默认回环监听”应理解为“显式启用 Web 且使用数字/localhost 参数时”；不能表述为“官方默认始终只监听回环”。

### 5.4 CORS、credentials 与 CSRF

**[已验证事实]** `Web/Startup.cs:65-75`：

```text
SetIsOriginAllowed(origin => true)
AllowAnyMethod()
AllowAnyHeader()
AllowCredentials()
```

**[已验证事实]** 运行时任意 Origin 被回显，credentials 为 true；跨域状态变更请求到达控制器。

**[合理推测]** 当前组合不适合暴露给不可信网页或网络。Basic Auth 不是 CSRF 防护；浏览器缓存认证后风险更高。

**[待验证事项]** Node 客户端没有执行真实浏览器的 CORS、Private Network Access、Cookie、SameSite 或预检缓存全链路测试。

### 5.5 认证与敏感信息

**[已验证事实]** 默认无 Basic Auth；用户名或密码任一非空即可启用，另一侧可为空；比较不是恒定时间，HTTP 下凭证不加密。

**[已验证事实]** 未认证配置、日志和文件浏览器均返回 200。配置 DTO 暴露敏感字段，但本次值为空，没有验证真实 Cookie 泄露。

### 5.6 文件边界

**[已验证事实]** 文件浏览器默认启用，支持静态文件、目录列表和未知 MIME；未发现文件删除、移动、重命名 API。

**[已验证事实]** 两种编码路径穿越返回 404。

**[待验证事项]** 符号链接、目录联接、工作目录内 HTML 的存储型 XSS、CSP、Range 和大文件行为未验证。

### 5.7 审查结论

**[合理推测]** 当前 API 安全风险等级为高。完成认证、精确 CORS、CSRF、敏感字段脱敏和 WebView2 导航限制前，只能严格限于本机回环，不得暴露给局域网或公网。

**[已验证事实]** 本阶段只审查和记录风险，没有修改官方核心代码，也没有为测试关闭安全检查。

## 6. P1-04 npm 漏洞分类

### 6.1 统计口径复核

**[已验证事实]** audit JSON：15 项，10 moderate、5 high、0 critical，13 条 Advisory。

**[已验证事实]** `package-lock.json` 排除根工作区条目后：

- 总包节点：333
- dev：333
- prod：0
- optional：41
- peer：2

**[已验证事实]** 若把 lock 根条目 `""` 计入，会得到 total=334、dev=333、prod=1。该 prod=1 是根工作区条目，不是漏洞生产依赖。

**[合理推测]** 这解释了 audit metadata 的 prod=1/dev=333 与报告“333 dev/0 prod”的差异；两者可按是否包含根条目统一口径。

### 6.2 15 项分类

“最低修复版”由 advisory 范围推导；“候选目标版”为查询时最新稳定版，未做兼容性验证。

| # | 包/锁定版 | Advisory | 直接/间接；dev/prod | 影响 | 最低修复版 / 候选目标 | 兼容性风险 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | @eslint/config-array 0.23.5 | GHSA-g3hv-75wg-m249 | 间接；dev | ESLint glob DoS | minimatch ≥11.0.1 / 11.0.9 | 配置加载 |
| 2 | @typescript-eslint/eslint-plugin 8.68.0 | GHSA-g3hv-75wg-m249 | 间接；dev | lint/type DoS | minimatch ≥11.0.1；typescript-eslint 8.74.0 | peer/规则 |
| 3 | @typescript-eslint/parser 8.68.0 | GHSA-g3hv-75wg-m249 | 间接；dev | TS 解析 DoS | minimatch ≥11.0.1；typescript-eslint 8.74.0 | 解析行为 |
| 4 | @typescript-eslint/type-utils 8.68.0 | GHSA-g3hv-75wg-m249 | 间接；dev | 类型规则 DoS | minimatch ≥11.0.1；typescript-eslint 8.74.0 | ESLint/TS peer |
| 5 | @typescript-eslint/typescript-estree 8.68.0 | GHSA-g3hv-75wg-m249 | 间接；dev | AST/glob DoS | minimatch ≥11.0.1；typescript-eslint 8.74.0 | lint 行为 |
| 6 | @typescript-eslint/utils 8.68.0 | GHSA-g3hv-75wg-m249 | 间接；dev | 工具链 glob DoS | minimatch ≥11.0.1；typescript-eslint 8.74.0 | 规则兼容 |
| 7 | @vue/server-renderer 3.5.41 | GHSA-g2v6-rqmx-r4w6 | 间接；dev | SSR XSS；当前无 SSR 证据 | ≥3.5.42 / 3.5.46 | Vue UI 回归 |
| 8 | brace-expansion 5.0.9 | GHSA-q2hr-2g5m-vwhr、GHSA-qhr7-859c-m2p7、GHSA-6j4f-fj2g-mc7p | 间接；dev | glob CPU/栈 DoS | ≥5.0.12 / 5.1.0 | glob/Node |
| 9 | eslint 10.9.1 | GHSA-g3hv-75wg-m249 | 直接；dev | 恶意配置 DoS | minimatch ≥11.0.1；eslint 10.16.0 | 主版本配置 |
| 10 | minimatch 10.2.6 | GHSA-g3hv-75wg-m249 | 间接；dev | glob amplification DoS | ≥11.0.1 / 11.0.9 | 主版本 API/Node |
| 11 | postcss-selector-parser 7.1.5 | GHSA-rj75-hqrm-r3gf | 间接；dev | Vue 选择器 CPU DoS | ≥7.1.6 / 7.2.1 | lint 规则 |
| 12 | source-map-js 1.2.1 | GHSA-68fv-2mgg-jv7q | 间接；dev | source map 事件循环 DoS | ≥1.2.2 / 1.2.4 | source map 输出 |
| 13 | typescript-eslint 8.68.0 | GHSA-g3hv-75wg-m249 | 直接；dev | lint 工具链聚合 DoS | 8.74.0 + minimatch ≥11.0.1 | 规则/peer |
| 14 | vite 8.2.2 | GHSA-698v-4r3x-3vcv、GHSA-r825-w8mm-5pxw、GHSA-587h-7wmj-h5pm、GHSA-9jrq-w75r-8gcw、GHSA-rq7h-c2jc-7f22、GHSA-vfpm-58rq-9qcg | 直接；dev/build/preview | Windows 编辑器命令执行；dev server 文件/脚本暴露 | >8.2.3 / 8.4.0 | 构建/代理/预览 |
| 15 | vue 3.5.41 | GHSA-g2v6-rqmx-r4w6 | 直接；dev（客户端 bundle） | SSR 风险经依赖传播；客户端运行时需复核 | server-renderer ≥3.5.42；vue 3.5.46 | 全量 UI |

### 6.3 暴露面与修复建议

**[已验证事实]** 现有 dist 有 8 个 JS，约 1.35MiB；未发现 `.map` 或 `sourceMappingURL`，静态搜索未发现 Vite、ESLint、minimatch、PostCSS、source-map-js 包标识，也未发现 `renderToString/compileSSR`。

**[合理推测]** 主要暴露面是开发服务器、CI、恶意配置/输入文件和构建工具链；Vue 浏览器运行时代码会交付，升级后必须做 UI 回归。

**[已验证事实]** 未运行 `npm audit fix`，未修改 package.json、lock 或 node_modules。

**[合理推测]** 应采用受控升级：先修 minimatch/brace-expansion/postcss-selector-parser/source-map-js/server-renderer，再评估 Vite、ESLint、typescript-eslint、Vue；每步重跑 `npm ci`、类型检查、构建、audit 和 UI 回归。

## 7. 报告矛盾、证据缺口与测试边界

### 7.1 需要修正或澄清的表述

1. **[已验证事实]** `STAGE_0B2_ACCEPTANCE_REPORT.md` 写“当前样本的 FLV→MP4 播放兼容性通过”，而媒体报告明确只验证了“可识别性和完整解码”，实际目标播放器未验证。建议统一为“样本可识别/完整解码通过，目标播放器待验证”。
2. **[已验证事实]** 验收报告和原型报告使用“正常退出/退出通过”，但源码使用 `Process.Kill()`，且没有优雅关闭日志。建议改为“原型退出强制结束 CLI 并关闭端口；优雅停止待验证”。
3. **[已验证事实]** API 报告的“默认回环监听”需要条件化：未启用 Web 时不监听；显式启用且数字/localhost 参数时才回环；其他主机名可 `ListenAnyIP`。
4. **[已验证事实]** npm 报告的“333 dev/0 prod”与 audit metadata 的 prod=1 差异可由 lock 根条目解释，不是新的漏洞生产依赖。

### 7.2 证据缺口

1. **[待验证事项]** 媒体盒结构转储未保存在 0B-2 原始日志中。
2. **[待验证事项]** FFmpeg 命令 argv 未完整写入日志，由分段标题和会话记录还原。
3. **[待验证事项]** WebView2 版本 JSON 被截断，完整 SHA 不在该 WebView2 日志中。
4. **[待验证事项]** `webview2-cli-service.log` 是多次运行的累积日志，最终运行需通过端口 8427 和结果 JSON 定位。
5. **[待验证事项]** 45 份哈希不覆盖 experiments 产物，媒体 MP4 和原型二进制没有被该清单覆盖。

### 7.3 不得扩大解释的测试边界

- 空房间进程隔离 ≠ 真实录制期间 GUI 崩溃隔离。
- 端口关闭 ≠ 优雅服务停止或录制文件安全封口。
- 完整解码 ≠ 所有目标播放器兼容。
- Node CORS 响应 ≠ 真实浏览器安全验证。
- 单 FLV 样本 ≠ HLS、异常轨道或真实 B 站来源兼容。
- npm 分类完成 ≠ 漏洞已修复。
- 哈希一致 ≠ 测试结论真实或完整。
- 0B-2 PASS ≠ 阶段 1 已获批准。

## 8. 建议 ChatGPT 重点审查的问题

1. 是否接受“样本 MP4 有效，但官方 Remux 流程需外层安全校验”的结论？
2. 是否接受 WebView2 原型作为“技术可行性证据”，但不作为真实录制隔离或优雅停止证据？
3. 是否要求阶段 1 前完成 API 认证、CORS、CSRF 和敏感字段 hardening？
4. 是否接受 npm 漏洞“开发链为主、Vue 客户端需回归”的分类？
5. 是否要求补充真实浏览器 CORS/CSRF、目标播放器、真实录制 GUI 退出和优雅服务停止测试？
6. 是否建议将 0B-2 结论限定为“补充验证完成”，而非“产品或安全通过”？

## 9. 审查材料结论

**[已验证事实]** 原始报告、日志和 45 份证据哈希可以对应，关键命令结果、PID、HTTP 状态和媒体帧数均有日志支持。

**[合理推测]** 0B-2 完成了阶段 0B 的关键补充验证，并支持继续评估 WebView2 + Vue 路线；但媒体流程、API 安全、npm 升级和真实录制稳定性仍有关键待办。

**[待验证事项]** 本材料整理没有重新执行媒体、WebView2、API 或 npm 实验，也没有进行 ChatGPT 独立审查。最终是否进入阶段 1，应由第三方审查结论和负责人批准决定。
