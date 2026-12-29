# BiliRecorder 0.8.1 完整测试报告

- 日期：2026-12-29（UTC+8）
- 版本：0.8.1 候选版
- 分支：`feat/ui-ux-lite-0.8.1`
- 源码/测试提交：`5adc5c1ee0ce1636431e10546c1984f080cc2089`；补充测试提交 `51469ebc6116511e7feba5aa5d01e87999dd2d28`
- 结论：**PASS（已执行的全部自动化/隔离/安装版验证通过）；真实 B 站录播与数小时/24h soak 未执行，不标记 PASS**

## 1. 测试环境

- Windows 本机，18 逻辑 CPU；安装版隔离目录 `artifacts/ui-ux-lite-0.8.1/install-081-release`。
- 运行时：安装包内置 Node v24.22.3、.NET/FFmpeg、官方 Core CLI；UI 测试使用本机 Chrome（headless CDP）交叉验证，安装版视觉验收使用真实安装版 WebView2 159.0.4402.78（另见 `INSTALLED_ACCEPTANCE_REPORT.md`）。
- 所有测试在隔离目录执行；未触碰用户真实录制文件，未使用真实 B 站账号/Cookie。

## 2. 测试结果矩阵

| 测试 | 范围/命令 | 结果 | 时间 | 证据 |
| --- | --- | --- | --- | --- |
| UI 类型检查 | `npm run typecheck`（vue-tsc + tsc） | PASS（exit 0） | 2026-12-29 10:22 左右 | `artifacts/ui-ux-lite-0.8.1/ui-typecheck-081.log` |
| UI lint | `npm run lint`（ESLint） | PASS（exit 0） | 2026-12-29 10:22 左右 | `artifacts/ui-ux-lite-0.8.1/ui-lint-081.log` |
| UI 构建 | `npm run build`（最终 `cache:'force-cache'`） | PASS | 2026-12-29 09:46:06 | `project/birecorder-ui/dist`（`index-BgW7gAdK.js` 243,614 bytes、`index-CvS9dgec.css` 105,723 bytes） |
| Gateway 构建 | `npm run build:gateway` | PASS | 2026-12-29 09:46:17 | `project/birecorder-ui/dist-gateway`（`index-Cgg8l0ns.js` 229,077 bytes、`index-CvS9dgec.css` 105,723 bytes） |
| Gateway 单元测试 | `node --test test/*.test.mjs` | **65/65 PASS，0 失败/0 跳过** | 2026-12-29 10:20 左右 | `artifacts/ui-ux-lite-0.8.1/gateway-unit-081.log` |
| Gateway selftest | `node test/selftest.js` | **37/37 PASS** | 2026-12-29 10:22 左右 | `artifacts/ui-ux-lite-0.8.1/gateway-selftest-081.log` |
| Shell selftest | `birecorder-shell.exe --selftest --selftest-results ...` | **36/36 PASS** | 2026-12-29 09:25:55 | `artifacts/ui-ux-lite-0.8.1/shell-selftest-081.json` |
| 侧边栏统一 E2E | `node tests/sidebar-unified-e2e.mjs`（最终构建复跑） | **10/10 PASS** | 2026-12-29 10:18:08 | `sidebar-unified-e2e/sidebar-unified-e2e.json`、`sidebar-unified-e2e.log` |
| 主播卡片 E2E | `node tests/rooms-card-e2e.mjs`（最终构建复跑） | **15/15 PASS** | 2026-12-29 10:18:25 | `rooms-card-e2e/rooms-card-e2e-result.json`、`rooms-card-e2e.log` |
| 主流程 mock E2E | `node tests/e2e.mjs`（最终构建复跑） | **26/26 PASS** | 2026-12-29 10:18:44 | `e2e-unified/result.json`、`e2e-unified.log` |
| Gateway-UI E2E | `node tests/gateway-ui-e2e.mjs`（最终构建复跑） | **7/7 PASS** | 2026-12-29 10:18:50 | `gateway-ui-e2e/result.json`、`gateway-ui-e2e.log` |
| 真实 Gateway-UI E2E | `node tests/real-gateway-ui-e2e.mjs`（真实 `gateway.js` + 最终 `dist-gateway` + Mock 后端） | **12/12 PASS** | 2026-12-29 10:19:23 | `real-gateway-ui/result.json`、`real-gateway-ui.log` |
| 安装版 WebView2 视觉验收 | `installed-visual-081-release.mjs`（真实安装版，CDP 9335） | **11/11 PASS，0 console error** | 2026-12-29 09:50:45 | `installed-visual-081-release-result.json`、`screenshots/01–13` |
| 静态缓存 HTTP 头 | `static-cache-081.mjs`（最终安装版 Gateway/Node） | **7/7 PASS** | 2026-12-29 09:53:10 | `static-cache-081-result.json`、`static-cache-081.log` |
| 合成 FLV 封装链路 | `synthetic-remux-081.mjs`（最终安装版 Gateway + 内置 FFmpeg） | **11/11 PASS** | 2026-12-29 10:00:34 | `synthetic-remux-081-result.json`、`synthetic-remux-081.log` |
| 安装版全栈 soak | `soak-installed-081.mjs`（无 CDP，983 秒，61 样本） | **PASS（短时）** | 2026-12-29 10:17:29 | `soak-installed-081-result.json`、`soak-installed-081-progress.log` |
| 最终打包 | `build-package.mjs` + `setup/build.mjs` | **PASS** | 2026-12-29 09:48:48 | `package-081-build.log`、`setup-081-build.log` |

## 3. 首次失败与修复记录（不隐藏）

1. **安装版版本显示缺陷（首轮安装）**：首轮 0.8.1 安装后侧栏显示 `v0.8.0`，定位为 `gateway/src/gateway.js` 默认 `appVersion` 硬编码。修复版本为 `0.8.1`，重建安装包并重新安装到 `install-081-release` 后，安装版视觉验收 11/11 PASS；旧现场 `install-081` 保留。
2. **Gateway selftest 版本断言过期**：最终复跑 `node test/selftest.js` 首次 **36/37 FAIL**，失败项为 `official CLI custom UI snapshot adapter returns real empty-room state: Expected values to be strictly equal: '0.8.1' !== '0.8.0'`——测试脚本第 770 行仍断言 `0.8.0`，不是运行时缺陷。已将该断言更新为 `0.8.1`（补充测试提交 `51469ebc6116511e7feba5aa5d01e87999dd2d28`），重跑 **37/37 PASS**。首次失败日志因脚本写同名文件被随后 PASS 覆盖，在此如实记录失败输出，不伪造成原始日志。
3. **合成 remux 脚本适配**：首次用 `libx264` 编码器不在内置 FFmpeg 中，改用内置 `libopenh264`；内置 FFmpeg 无 `ffprobe.exe`，改用内置 FFmpeg 解码到 null 完成容器/流/时长探测；Gateway API 字段按实际返回（`path`/`integrity.state/value`/`outputArtifactId`）修正，最终 11/11 PASS。以上为测试脚本/工具适配，不涉及产品缺陷。
4. **静态缓存测试脚本**：首版验证脚本臆测 ETag/Last-Modified 断言失败；静态资源不可变缓存不依赖该响应头，已移除非需求断言后 7/7 PASS；未修改产品以迎合测试。
5. **首轮性能测量作废**：安装版视觉验收进程（CDP/WebView2）仍在运行时测得 Gateway 指标受干扰（ready 16,785ms 等），停止视觉进程后同脚本重测得到最终 `perf-0.8.1.json`；作废样本不计入结果。
6. **早期 UI 测试产物覆盖**：旧版 `sidebar-unified-e2e.mjs` 曾误运行覆盖 `artifacts/ui-sidebar-lite-0.8.0` 部分截图；已加环境变量并将 0.8.1 全部输出到 `artifacts/ui-ux-lite-0.8.1/`，0.8.0 交付包/报告/哈希未受影响。

## 4. 未执行 / 不计为 PASS

| 项目 | 状态 | 原因 |
| --- | --- | --- |
| 真实 B 站直播间录制 | BLOCKED / WAITING_FOR_USER_AUTHORIZATION | 未授权使用账号/Cookie/真实录制 |
| 活跃录播 CPU/内存、真实断线恢复、真实录制完成自动封装入队 | NOT TESTED | 依赖真实录制 |
| 数小时 / 24 小时 soak | NOT TESTED | 仅完成 983 秒安装版全栈实测 |
| 真实用户人工逐页视觉走查 | NOT EXECUTED | 助手读取最终截图 + 自动化，非真人用户；见限制 |
| 原生 390px 宽窗口 / 真实系统 125% 缩放重登 | 视口仿真 | 原生 MinimumSize=860×560；DPI 为 WebView2 视口仿真 |

## 5. 结论

已执行测试全部通过且保留了关键日志/JSON/截图；未执行项未标记 PASS。完整验收总判定为 **CONDITIONAL_PASS**（见 `DELIVERY_REPORT.md`）。