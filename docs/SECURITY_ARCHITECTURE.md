# BiliRecorder API 与桌面安全架构

- 版本：v0.2
- 日期：2026-11-28
- 阶段：2
- 状态：安全网关与真实桌面壳集成已验证；不等于生产安全认证

## 1. 安全目标

1. 录制服务默认仅监听 `127.0.0.1`。
2. 使用随机可用端口，避免固定端口冲突和探测。
3. 本地 API 需要随机令牌认证。
4. 仅允许可信本地 Origin，拒绝任意外部网页。
5. 状态变更需要 CSRF 令牌。
6. 敏感配置字段不得明文返回。
7. 文件访问默认拒绝，未来开启时必须限制在工作目录。
8. WebView2 仅允许可信本地来源导航。
9. 不为了测试方便关闭安全检查。

## 2. 官方 API 已知问题

**[已验证事实]** v2.20.0 默认配置存在：

- 任意 Origin + `AllowCredentials`；
- 默认无 Basic Auth；
- 无 CSRF 令牌；
- 配置、日志和文件浏览器未认证可读；
- 配置 DTO 包含 `optionalCookie`、`optionalUserScript`、`optionalLiveApiHost`、Webhook 等敏感字段；
- 文件浏览器默认启用；
- 未指定 `--http-bind` 时不启动 Web，但启用后数字/localhost 参数才回环，其他主机名可 `ListenAnyIP`；
- 官方没有随机端口机制。

## 3. 推荐安全边界

```text
UI（WebView2 或 PySide6）
        │ 同源 HTTP + 随机令牌 + CSRF
        ▼
本地安全网关（127.0.0.1 随机端口）
        │ 校验 Origin / Token / CSRF / 脱敏
        ▼
官方 CLI/Core/Web（127.0.0.1 随机后端端口）
        │
        ▼
录制目录 / 配置 / 日志
```

**[合理推测]** 网关将不可信 UI 与官方 API 隔离，避免直接修改 GPL 核心。进程/API 分离不当然免除 GPL 组合风险，分发前仍需法律审查。

## 4. 网关职责

### 4.1 监听与端口

- 外层选择随机回环端口；
- 后端 CLI 使用另一个随机回环端口；
- 会话文件记录 origin、令牌、CSRF、PID，仅本机进程可读；
- 单实例锁和端口竞争处理列入后续产品实现。

### 4.2 认证

- 启动时生成 256 位随机令牌；
- API 请求必须携带 `X-BRec-Token`；
- 令牌不写入普通日志；
- 当前原型将会话令牌放入本机运行文件，生产方案需评估 DPAPI/ACL。

### 4.3 Origin 与 CSRF

- 非空 Origin 必须精确等于网关 origin；
- 外部 Origin 返回 403，不返回 CORS 允许头；
- GET/HEAD/OPTIONS 不要求 CSRF；
- POST/PUT/PATCH/DELETE 必须携带随机 CSRF 令牌；
- 官方 WebUI 通过注入 fetch wrapper 自动添加令牌和 CSRF。

### 4.4 敏感字段

- 对配置响应中的 Cookie、用户脚本、LiveApiHost、Webhook 字段递归脱敏；
- 生产方案应默认不返回敏感字段，而不是只依赖 UI 隐藏。

### 4.5 文件接口

- 原型默认关闭 `/file`，返回 404；
- 未来启用时必须：令牌认证、规范化路径、限制工作目录、拒绝符号链接/目录联接越界、禁用目录列表或显式授权、CSP 和 `X-Content-Type-Options`。

### 4.6 WebView2

- `NavigationStarting` 仅允许网关 origin；
- 外部顶层导航取消；
- 不向页面暴露任意本地文件或主机对象；
- 生产需禁用不必要的右键、下载、DevTools 和外部协议。

## 5. 原型验证结果

**[已验证事实]** `project/prototypes/security-gateway/secure-gateway.mjs`：

| 测试 | 结果 |
| --- | --- |
| `/health` | 200 |
| 无令牌 `/api/version` | 401 |
| 有令牌 `/api/version` | 200 |
| 配置敏感字段 | `[redacted]` |
| 外部 Origin 预检 | 403 |
| 缺 CSRF 的 POST | 403 |
| 有 CSRF 的 POST | 到达后端并返回参数错误 400 |
| `/file/` | 404，默认关闭 |
| 外部 Origin + 有效令牌 | 403 |

**[已验证事实]** WebView2 原型通过网关加载官方 WebUI、同源 API、静态资源、外部导航阻断、窗口关闭/重连和网关关闭。

## 6. 尚未验证

- 真实浏览器 Private Network Access、SameSite、Cookie 和预检缓存；
- GraphQL WebSocket 的认证和 Origin 校验；
- 本地恶意进程、令牌文件 ACL、DPAPI；
- 文件符号链接、目录联接、CSP 和存储型 XSS；
- 多用户、局域网、反向代理和公网暴露；
- 安全网关自身依赖和打包供应链；
- 长时间运行下的令牌轮换、日志脱敏和异常恢复。

## 7. 产品安全门槛

阶段 1 只证明原型机制可行。正式产品开发前必须：

1. 用真实浏览器完成 CORS/CSRF/PNA 测试；
2. 完成令牌存储和本机 ACL 设计；
3. 完成文件路径与符号链接越界测试；
4. 完成 GraphQL WebSocket 安全测试；
5. 完成威胁模型和依赖许可审查；
6. 未经批准不得暴露到局域网或公网。

## 8. 证据

- `research/stage-1/logs/18-security-gateway-selftest.json`
- `research/stage-1/logs/19-security-gateway-events.json`
- `research/stage-1/logs/21-security-gateway-selftest-full.txt`
- `research/stage-1/logs/23-webview2-stage1-results.json`
- `project/prototypes/security-gateway/secure-gateway.mjs`

## 9. 阶段 2 正式网关实现

正式实现位于 `project/birecorder-gateway`，桌面集成位于 `project/birecorder-shell`。

### 9.1 控制与契约

- 外层网关和 BackendHost/官方 CLI 均只监听 `127.0.0.1` 随机端口；绑定冲突有限重试。
- 每次启动生成 token、CSRF、bootstrap secret 和 shutdown secret。`gateway-session.json` 仍只含 origin、gatewayPid、backendPid、shutdownPipe；秘密写入单独 `gateway-control.json`，Windows DACL 回读验证仅当前用户 FullControl。
- API 接受精确 Origin；浏览器同源 GET 不带 Origin 时，必须同时具有 `Sec-Fetch-Site: same-origin` 和有效 token。外部 Origin、cross-site 或缺失元数据仍拒绝。
- 状态变更要求 token + CSRF；预检精确允许方法/头，不使用通配 CORS。
- WebView2 在文档脚本前安装 fetch 认证包装，并写入 HttpOnly、SameSite=Strict WS Cookie；崩溃重建后重新安装。
- 桌面壳通过 `shutdown <secret>` 命名管道请求 BackendHost 优雅停止；管道为 CurrentUserOnly，输入上限 512 字节，错误 secret 拒绝。
- BackendHost 监控网关 PID；网关崩溃时清理后端，Host 崩溃时 Job Object 清理后端。

### 9.2 静态、代理与 UI 适配

- 静态文件限制在 root 内，拒绝编码遍历、反斜杠、NUL、junction/symlink，打开前后复核 inode/dev 与大小；CSP nonce、nosniff、DENY、no-referrer、COOP/CORP 等响应头启用。
- `/file`、`/api/file` 在认证和代理前拒绝；官方 CLI 同时关闭 file browser。
- WebSocket 仅 `/graphql`，校验 Origin、Host、Cookie 和 GraphQL 子协议，限制帧/消息大小；只脱敏响应，不修改出站 mutation。
- UI 适配器仅映射阶段 2 需要的房间、日志、版本与命令；文件删除和任意外部目录打开拒绝，历史/文件无官方契约时返回空数组。
- 请求体、响应体、并发、WS 数量、连接数和速率均有限制；无效 JSON 返回 400。

### 9.3 最终验证

**[已验证事实]** 网关 32/32 PASS；真实桌面壳 17/17 PASS。覆盖 ACL、认证、Origin/Fetch Metadata、CSRF、CSP、遍历/junction、GraphQL HTTP/WS、出站 mutation 保留、限流、单实例、陈旧会话、真实官方 CLI 快照、崩溃清理、WebView2 认证恢复和 secret 管道退出。最终测试后无遗留网关/后端进程。

**[证据缺口]** Windows 符号链接测试因权限未创建，仅 junction 被实际验证；未测试真实浏览器 PNA 提示、长期令牌轮换、多用户/局域网/反向代理/公网、真实文件符号链接越界、存储型 XSS、生产依赖打包和长时间安全 soak。脱敏基于字段名和已知 secret，不是完整 DLP。

### 9.4 阶段 2 失败证据

- `gateway-selftest-integration-fail1.json`：测试客户端 DELETE 请求体缺少 Content-Length，HTTP 解析器产生额外 400；适配器实际已返回 403。修正客户端后通过。
- `shell-real-gateway-selftest-r2.json`：Origin 头尾部斜杠与 WebView2 诊断 JSON 双重编码。
- `shell-real-gateway-selftest-r3.json`：同源 GET 无 Origin 头，按真实浏览器行为修正 Fetch Metadata 策略。
- 首次管道校验失败与临时服务清理记录见 `shell-20261128-231635-22028.log`；失败未删除，后续使用完整命名管道和 ACL secret 正常停止。

## 10. 真实凭据保护（2026-11-29）

- 设置页通过认证 API 接收 Cookie，密码框内容保存后立即清空；API 只返回 configured/updatedAt/requiresRestart，不返回明文。
- 网关调用 BackendHost 的 Windows CurrentUser DPAPI 模式加密，密文写入 ACL 保护的 `credentials.dpapi`；清除需二次确认。
- BackendHost 启动官方 CLI 时通过 `BREC_COOKIE` 环境变量传入当前进程凭据。Core 最小补丁在加载时应用该值，在序列化配置时临时排除 Cookie，并停止记录原始配置 JSON。
- 官方 portable 模式本身禁用配置保存；真实配置模式保存时也会排除运行时 Cookie。旧有明文 Cookie 配置仍保留兼容读取，但运行时环境值优先。
- Core net8 单元测试 156 通过、1 manual skip；网关 36/36 PASS，包含重启加载 DPAPI 凭据、扫描运行目录无明文、清除凭据和日志秘密扫描。
- 真实 B 站账号与直播测试仍未授权，详见 `docs/REAL_ENVIRONMENT_TESTING.md`。
