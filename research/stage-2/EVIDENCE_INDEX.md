# BiliRecorder 阶段 2 证据索引

- 日期：2026-11-28
- 原则：源码/静态分析、构建、组件运行、真实集成、真实服务和推测分开标注

## 1. 最终通过证据

| 证据 | 实际证明 |
| --- | --- |
| `logs/ui-e2e-result-final.json` | 自定义 UI 生产构建在 Chrome 中 13/13；仅 mock API |
| `logs/ui-build-final.log` | 自定义 UI 类型检查与生产构建通过 |
| `logs/ui-build-gateway-final.log` | 非 mock `dist-gateway` 构建通过 |
| `logs/shell-real-gateway-selftest-final.json` | WebView2 + 自定义 UI + 真实网关 + 官方 CLI 17/17；无真实 B 站 |
| `logs/gateway-selftest.json` | 安全网关 32/32，含真实官方 CLI、GraphQL WS、ACL、崩溃清理 |
| `logs/gateway-build-final.log` | BackendHost Release 0 warning/0 error |
| `logs/gateway-check-final.log` | 14 个 JavaScript 文件语法检查通过 |
| `logs/media-tests-final.txt` | 媒体保护 12/12，含 ENOSPC 模拟、禁覆盖、完整解码、原子发布 |
| `logs/lifecycle-5min-soak.txt` | 合成流 20/20，300 秒 soak、网络恢复、优雅/强杀、无孤儿 |
| `logs/lifecycle-2026-11-28T13-51-19-296Z-result.json` | soak 原始结构化结果与文件/日志细节 |
| `logs/npm-final-lint-after.log` | 官方 WebUI lint 退出码 0 |
| `logs/npm-final-vue-tsc.log` | 官方 WebUI 独立类型检查退出码 0 |
| `logs/npm-final-build.log` | 官方 WebUI 常规构建退出码 0 |
| `logs/npm-final-build-embedded.log` | 官方 WebUI 嵌入构建退出码 0 |
| `logs/npm-final-audit.json` | 官方 WebUI audit 0 漏洞 |
| `tests/stage-2/npm-ui/npm-final-ui-regression.json` | 官方 WebUI 常规/嵌入 Chrome 页面状态与截图哈希 |
| `tests/stage-2/npm-ui/npm-final-command-results.json` | npm 命令、退出码、提交、失败与限制汇总 |

## 2. 保留的失败证据

| 证据 | 失败与修复 |
| --- | --- |
| `logs/ui-e2e-result.json`、`logs/ui-e2e/ui-e2e-failure.png` | 原生表单校验抢先拦截；改为应用层校验 |
| `logs/gateway-selftest-pre-integration.json` | 独立审查前的 25/25 组件结果，尚未发现桌面契约问题 |
| `logs/gateway-selftest-integration-fail1.json` | DELETE 测试客户端缺 Content-Length；30/31 |
| `logs/shell-20261128-231635-22028.log` | Windows 管道前缀误判；临时服务经 ACL secret 清理 |
| `logs/shell-real-gateway-selftest-r2.json` | Origin 尾部斜杠、诊断 JSON 双重编码 |
| `logs/shell-real-gateway-selftest-r3.json` | 同源 GET 无 Origin；改为 Fetch Metadata 校验 |
| `logs/npm-final-lint-original.log` | 升级后 lint 26 errors/2 warnings |
| `logs/npm-final-vue-tsc-initial.log` | defineOptions 导入冲突 |
| `logs/npm-final-ui-regression-attempt-*.log/json` | 浏览器 harness 就绪、静态服务器和路由断言失败 |

## 3. 基线证据

- 正式源码 HEAD：`a27640a33bcc35e09c76111c14e1d3627805e483`
- 正式分支：`birecorder/stage-1`
- WebUI 基线：`08fd0be31c7d4a496f9202199ff3b4a9e05e8d56`
- test-data：`28aa6c68ae6abf3242e42db703ef1676ecbb22fd`
- 根提交与 npm 提交详见 `GIT_ROLLBACK.md`。

## 4. 不能由这些证据证明的事项

- 真实 B 站接口、账号、Cookie、直播流和真实录制；
- 生产安装/升级/卸载、发布和 GPL 分发合规；
- 真实磁盘耗尽、断电、数小时至数天生产 soak；
- 多显示器/多 DPI 视觉和 WebView2 资源长期归属；
- Windows symlink（测试权限不足，仅 junction 实际验证）；
- UI 历史/文件索引与完整官方功能对等。
