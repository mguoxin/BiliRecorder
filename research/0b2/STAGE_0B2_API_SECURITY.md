# STAGE_0B2_API_SECURITY.md

- 版本：v0.1
- 日期：2026-11-28
- 任务：P0-03 API 安全审查
- 范围：只读源码 + 回环空房间运行测试；不修改官方核心

## 1. 总体结论

**[已验证事实]** 默认回环监听、自定义 Host/代理头 412 和基础路径穿越 404 提供了部分边界。

**[已验证事实]** 默认无认证、任意 Origin + credentials、无 CSRF 令牌、配置/日志/文件无权限分级，使服务不适合直接暴露给不可信网页或网络。

**[合理推测]** 当前 API 安全风险等级为高；阶段 1 前必须完成认证、CORS、CSRF、敏感字段和 WebView2 导航 hardening。本阶段未修改任何官方代码。

## 2. 监听与端口

**[已验证事实]** 未指定 `--http-bind` 时 CLI 不启动 Web API。

**[已验证事实]** 纯数字参数绑定 localhost；URL 未指定端口时使用固定 2356；解析失败也回退 2356。

**[已验证事实]** 未发现官方随机端口机制；0B-2 原型的随机端口由外层自行选择。

**[待验证事项]** 生产桌面壳需处理随机端口竞争、单实例、端口被占用和服务残留恢复。

## 3. CORS、credentials 与 CSRF

**[已验证事实]** `Startup.cs:65-75` 使用 `SetIsOriginAllowed(origin => true)`、`AllowAnyMethod`、`AllowAnyHeader`、`AllowCredentials`。

**[已验证事实]** 运行时从 `http://evil.invalid` 发预检，返回 204、`Access-Control-Allow-Origin: http://evil.invalid`、`Access-Control-Allow-Credentials: true`。

**[已验证事实]** 跨域 JSON POST 到达控制器并返回参数错误 400；简单跨域 POST 到达控制器并返回 404，而不是 403 CSRF 拒绝。

**[合理推测]** 不可信网页可尝试跨域读取配置/日志/文件并调用状态变更；Basic Auth 不是 CSRF 防护，浏览器缓存凭证后风险更高。

## 4. 身份验证与敏感信息

**[已验证事实]** 默认无 Basic Auth；用户名或密码任一非空即可启用，另一侧可为空；比较不是恒定时间，HTTP 下凭证不加密。

**[已验证事实]** 未认证请求 `/api/config/global`、`/api/log/fetch`、`/file/` 均返回 200。

**[已验证事实]** 全局配置 DTO 暴露 `optionalCookie`、`optionalUserScript`、`optionalLiveApiHost`、Webhook 等字段；本次为空值，但真实配置下可能泄露敏感数据。

**[已验证事实]** 修改全局配置、房间配置和 GraphQL mutation 没有权限分级或二次认证。

## 5. 外部网页与 WebView2

**[已验证事实]** 0B-2 原型仅允许同源顶层导航，`https://example.com/` 被取消。

**[待验证事项]** 该限制只保护原型 WebView2，不保护用户从其他浏览器访问本地 API；CORS 实测表明外部 Origin 会被服务器接受。

**[合理推测]** 必须同时限制 API 来源、认证和 CORS，不能只依赖 WebView2 导航拦截。

## 6. 文件接口

**[已验证事实]** 文件浏览器默认启用，工作目录挂载到 `/file`，支持静态文件、目录列表和未知 MIME。

**[已验证事实]** 未发现文件删除、移动、重命名 API；删除房间会停止/销毁房间，但未发现删除录制文件。

**[已验证事实]** 两种编码路径穿越请求返回 404。

**[待验证事项]** 符号链接、目录联接、工作目录内 HTML 的存储型 XSS、CSP 和大文件 Range 行为未验证。

## 7. OpenAccessWarning 的实际边界

**[已验证事实]** 自定义 Host 与 `X-Forwarded-For` 请求均返回 412。

**[已验证事实]** 无认证时局域网来源被允许；该中间件是告警式访问拦截，不是身份认证。

**[合理推测]** 局域网恶意主机仍可能获得完整 API 权限；标准反代可能因代理头被拒绝，需要明确部署模型。

## 8. 风险与缓解建议

| 风险 | 等级 | 建议 |
| --- | --- | --- |
| 任意 Origin + credentials | 高 | 精确 Origin 白名单；远程模式移除宽松凭证策略 |
| 无 CSRF 防护 | 高 | 状态变更增加 Token、Origin/Referer 校验 |
| 默认无认证 | 高 | 默认仅回环；远程强认证、禁空凭证、限速、HTTPS |
| 配置/日志/文件无权限分级 | 高 | 敏感字段脱敏、最小权限、审计日志 |
| 文件同源 HTML/XSS | 待验证 | CSP、`X-Content-Type-Options`、隔离下载 |
| WebView2 外部导航 | 中 | 固定本地来源、拒绝外部顶层跳转、无主机对象暴露 |
| 固定 2356/无随机端口 | 中 | 外层随机端口 + 单实例 + 冲突处理 |

## 9. 证据

- `logs/17-security-runtime.json`
- `logs/19-security-runtime-final.txt`
- `logs/security-cli-service.log`
- 官方源码：`Web/Startup.cs`、`BasicAuthMiddleware.cs`、`OpenAccessWarningMiddleware.cs`、`Api/*Controller.cs`、`Cli/Program.cs`
