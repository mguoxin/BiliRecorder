# 阶段 0B：CLI、Core、Web API 与进程隔离验证

- 版本：v0.1
- 日期：2026-11-28
- 方法：官方 `portable` 模式 + 空房间集合 + 回环地址 + Node 测试客户端
- 边界：不添加真实房间、不访问 B 站、不使用凭证、不启动真实录制

## 1. 服务启动

**[已验证事实]** 使用 Debug 构建的 `BililiveRecorder.Cli.dll` 启动：

```text
dotnet BililiveRecorder.Cli.dll portable
  --http-bind http://127.0.0.1:17654
  <isolated-output-directory>
```

未提供 room ID，因此没有房间监测或外部 API 请求。

**[已验证事实]** 服务监听 `http://127.0.0.1:17654`，版本 API 返回 2.20.0，SHA 与 v2.20.0 基线一致。

**[已验证事实]** 第一次绑定参数使用 `127.0.0.1:17654` 而非完整 URL，CLI 解析失败并回退到 `localhost:2356`；改为完整 URL 后成功。该行为已记录。

## 2. REST/GraphQL/静态资源结果

| 测试 | 结果 | 说明 |
| --- | --- | --- |
| `GET /api/version` | 200 | 版本、分支、SHA 正确 |
| `GET /api/room` | 200 | 空数组 `[]` |
| `GET /ui/` | 200 | 返回 WebUI HTML |
| `GET /ui/rooms` | 200 | SPA 深链回退到 HTML |
| `GET /ui/0b-marker.txt` | 200 | 物理 `wwwroot` 文件优先于嵌入资源 |
| `GET /ui/assets/*.js` | 200 | JS MIME 正确 |
| `GET /file/` | 200 | 文件浏览器可访问 |
| `POST /api/room` roomId=0 | 400 | 参数校验生效 |
| `OPTIONS /api/room` | 204 | CORS 预检通过 |
| `POST /graphql` introspection | 200 | Query/Mutation 存在，subscriptionType 为 null |
| WebSocket `/graphql` | ack | 使用 `graphql-ws` 子协议成功 |

**[已验证事实]** GraphQL WebSocket 首次使用 `graphql-transport-ws` 失败；服务日志明确要求 `graphql-ws`。修正后收到 `connection_ack`。

## 3. 进程隔离

**[已验证事实]** 启动两个独立 Node 客户端进程并分别终止；每次终止后 CLI PID 不变、`/api/version` 或 `/api/room` 仍返回 200。

**[合理推测]** 这证明服务生命周期不依赖测试客户端进程，支持“独立 UI 崩溃不直接影响录制服务”的结构方向。

**[待验证事项]** 未测试真实 WebView2/PySide6 窗口崩溃、真实录制文件持续增长、GUI 正常退出策略或显式服务停止；不能把客户端进程测试等同完整 GUI 验收。

## 4. 发现的问题与风险

### 4.1 Swagger 500

**[已验证事实]** `GET /swagger/v1/swagger.json` 返回 500，服务日志为 endpoint middleware 未执行。

**[待验证事项]** 这是 v2.20.0 的运行时问题，可能影响 API 文档/调试；是否修复应作为独立 Web 补丁评估，不影响本次核心构建测试。

### 4.2 CORS 与认证边界

**[已验证事实]** 默认 CORS 允许任意 Origin 并返回请求 Origin，同时启用 credentials；portable 模式未配置 Basic Auth。

**[已验证事实]** 本次仅绑定回环地址，未暴露到局域网或公网。

**[合理推测]** 自定义桌面 UI 应继续使用回环绑定、随机端口和严格导航/认证边界；非本机访问前必须完成安全审查。

### 4.3 GraphQL 订阅

**[已验证事实]** introspection 返回 `subscriptionType: null`，但 WebSocket 端点可握手；实际订阅能力需进一步验证。

## 5. 对推荐路线的影响

**[合理推测]** CLI/Core/Web 的空房间运行、REST、GraphQL、WebSocket、静态 UI 和物理资源覆盖均可用，继续支持 WebView2 + Vue 方案。

**[待决策事项]** Swagger、CORS、认证和订阅是否需要在阶段 1 打最小补丁，应由负责人审查后决定。

## 6. 证据文件

- `logs/16-cli-service.txt`
- `logs/17-api-smoke.json`
- `logs/18-service-isolation-summary.json`
- `logs/28-service-isolation-run.txt`（绑定参数失败）
- `logs/29-service-isolation-retry.txt`（WebSocket 协议失败）
- `logs/30-service-isolation-final.txt`
- `logs/31-service-isolation-static.txt`
- `logs/16-cli-service-ws-failure.txt`
- `logs/17-api-smoke-stderr-ws-failure.txt`
- `logs/18-service-isolation-ws-failure.json`
