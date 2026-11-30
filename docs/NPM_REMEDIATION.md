# BiliRecorder 官方 WebUI npm 整改报告

- 版本：v0.1
- 日期：2026-11-28
- 阶段：2
- 范围：仅 `project/BililiveRecorder-npm-worktree`；正式 `project/BililiveRecorder` 未修改

## 1. 基线、提交与回滚

- 上游根 commit：`a27640a33bcc35e09c76111c14e1d3627805e483`（v2.20.0）
- WebUI 原 commit：`08fd0be31c7d4a496f9202199ff3b4a9e05e8d56`
- WebUI 整改提交：`4617d5b1a36467912ffda74a1522a60c0cead418`
- 隔离根工作树 gitlink 提交：`45a8819`
- 分支：根与 WebUI 子模块均为 `stage-2/npm-upgrade`
- 正式工作树仍为 `birecorder/stage-1`，HEAD 保持 `a27640a…`，工作树干净。

回滚必须在隔离工作树进行：先 `git revert 45a8819` 恢复根 gitlink，再在 WebUI 子模块 `git revert 4617d5b…`。 revert 会创建新提交并保留历史；不得直接改写已生成提交。

## 2. 依赖变化

- ESLint `10.9.1 → 10.16.0`
- typescript-eslint `8.68.0 → 8.74.0`
- Vite `8.2.2 → 8.4.0`
- Vue `3.5.41 → 3.5.46`
- 新增 lint/peer 必需直接依赖：`@vue/server-renderer`、`brace-expansion`、`minimatch`、`postcss-selector-parser`、`source-map-js`
- 新增 `lint` script；锁文件 SHA-256：`9f9a32e333a6026bd0c0f2db627c225ccd039238ad81b8a2c32cc87fae54798a`

主 JS 从约 735.44 kB 增至 908.22 kB，gzip 从约 201.40 kB 增至 258.43 kB。包体增长已记录，不属于漏洞修复但影响发布体积。

## 3. lint 整改

原始源码 lint 为 26 errors / 2 warnings。最终修复不关闭必要规则、不删除测试断言：

- 删除未使用导入、catch 绑定和事件参数；
- 将赋值表达式语句改为显式 `if`，保持 Basic Auth 和路由行为；
- 用 `defineOptions` 增加多词组件名；
- 为 switch case 声明增加块作用域；
- 移除已无必要的 `@ts-ignore`，收窄 `Function` 为 `() => void`；
- 清理失效环境声明与规则注释，使用 `DefineComponent` 默认泛型；
- 删除不可达代码和多余正则转义；
- 为有意忽略损坏排序配置的空 catch 增加说明。

## 4. 最终验证

| 检查 | 退出码 | 结果 |
| --- | ---: | --- |
| `npm run lint -- --no-color` | 0 | 0 problems |
| `vue-tsc --noEmit` | 0 | 通过 |
| 常规 Vite build（隔离 `dist-regular`） | 0 | 通过，5739 modules |
| `BASE_URL=./ VITE_EMBEDDED_BUILD=true` 嵌入 build（隔离 `dist-embedded`） | 0 | 通过 |
| `npm audit --json` | 0 | 0 个各级别漏洞 |
| lockfile 离线 dry-run | 0 | 锁文件一致，哈希不变 |
| `npm ls --depth=0 --json` | 0 | 直接依赖匹配 |
| Chrome CDP UI 回归 | 0 | 常规 8 个、嵌入 10 个页面状态 PASS |

浏览器回归使用本地合成 API，覆盖首页、添加并验证合成服务、面板、房间、文件管理器、设置、日志、工具箱、关于、主导航和 390px 视口；两套构建均无 console.error、未捕获异常、失败网络请求、HTTP 错误或横向溢出。保存 18 张截图及 SHA-256。

## 5. 证据与限制

原始命令、退出码、环境和失败记录见 `tests/stage-2/npm-ui/npm-final-command-results.json`；UI 结果见 `npm-final-ui-regression.json`；日志位于 `research/stage-2/logs/npm-final-*`。

- 未运行会删除/复制正式嵌入资源的 `webui/build.ps1`；嵌入产物仅写入隔离目录。
- 未执行下游 .NET Core/WPF 构建、真实录制、生产发布或分发。
- 嵌入浏览器测试从虚拟主机根提供；上游 `index.html` 仍含 `<base href="/">`，本次未证明 `file://` 或实际 WebView2 宿主加载。
- 保留两个非致命 Vite 警告：未来原生配置加载提示、超过 500 kB 的 chunk。
- `.npm-cache/` 为未跟踪本地缓存，不进入提交；`node_modules` 与构建产物也不进入提交。
