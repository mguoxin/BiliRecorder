# STAGE_0B2_NPM_AUDIT.md

- 版本：v0.1
- 日期：2026-11-28
- 任务：P1-04 npm 依赖漏洞分类
- 数据源：阶段 0B `logs/06-npm-audit.json`、官方 `package-lock.json`

## 1. 概况

**[已验证事实]** 共 15 个漏洞条目：10 moderate、5 high、0 critical，对应 13 条 GitHub Advisory。

**[已验证事实]** lock 中 333 个包节点均标记为 dev；`package.json` 没有 `dependencies`。但 Vue/Vite 等会进入客户端 bundle，因此 dev 标记不等于不会交付给浏览器。

**[已验证事实]** 未运行 `npm audit fix`，未修改 lock、package.json 或 node_modules。

## 2. 漏洞逐项分类

“最低修复版”由 advisory 漏洞范围上界推导；“候选目标版”为查询时的最新稳定版，不代表已验证兼容。

| # | 包/锁定版 | Advisory | 直接/间接；dev/prod | 实际影响 | 最低修复版 / 候选目标 | 兼容性风险 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | @eslint/config-array 0.23.5 | GHSA-g3hv-75wg-m249（经 minimatch） | 间接；dev | ESLint 配置/glob DoS | minimatch ≥11.0.1 / 11.0.9 | 配置加载回归 |
| 2 | @typescript-eslint/eslint-plugin 8.68.0 | GHSA-g3hv-75wg-m249 | 间接；dev | lint/type 规则 DoS | minimatch ≥11.0.1；typescript-eslint 8.74.0 | peer/规则兼容 |
| 3 | @typescript-eslint/parser 8.68.0 | GHSA-g3hv-75wg-m249 | 间接；dev | TS 解析 glob DoS | minimatch ≥11.0.1；typescript-eslint 8.74.0 | 解析行为回归 |
| 4 | @typescript-eslint/type-utils 8.68.0 | GHSA-g3hv-75wg-m249 | 间接；dev | 类型规则 DoS | minimatch ≥11.0.1；typescript-eslint 8.74.0 | ESLint/TS peer |
| 5 | @typescript-eslint/typescript-estree 8.68.0 | GHSA-g3hv-75wg-m249 | 间接；dev | AST/文件匹配 DoS | minimatch ≥11.0.1；typescript-eslint 8.74.0 | lint 行为变化 |
| 6 | @typescript-eslint/utils 8.68.0 | GHSA-g3hv-75wg-m249 | 间接；dev | 工具链 glob DoS | minimatch ≥11.0.1；typescript-eslint 8.74.0 | 规则兼容 |
| 7 | @vue/server-renderer 3.5.41 | GHSA-g2v6-rqmx-r4w6 | 间接；dev（Vue 子依赖） | SSR 属性黑名单 XSS；当前无 SSR 证据 | ≥3.5.42 / 3.5.46 | Vue UI 回归 |
| 8 | brace-expansion 5.0.9 | GHSA-q2hr-2g5m-vwhr、GHSA-qhr7-859c-m2p7、GHSA-6j4f-fj2g-mc7p | 间接；dev | glob CPU/栈 DoS | ≥5.0.12 / 5.1.0 | glob 行为、Node 要求 |
| 9 | eslint 10.9.1 | GHSA-g3hv-75wg-m249 | 直接；dev | 恶意配置/文件匹配 DoS | minimatch ≥11.0.1；eslint 10.16.0 | 主版本配置/插件 |
| 10 | minimatch 10.2.6 | GHSA-g3hv-75wg-m249 | 间接；dev | globparts amplification DoS | ≥11.0.1 / 11.0.9 | 主版本 API/Node |
| 11 | postcss-selector-parser 7.1.5 | GHSA-rj75-hqrm-r3gf | 间接；dev | Vue 选择器解析 CPU DoS | ≥7.1.6 / 7.2.1 | lint 规则回归 |
| 12 | source-map-js 1.2.1 | GHSA-68fv-2mgg-jv7q | 间接；dev | 恶意 source map 阻塞事件循环 | ≥1.2.2 / 1.2.4 | source map 输出回归 |
| 13 | typescript-eslint 8.68.0 | GHSA-g3hv-75wg-m249（聚合） | 直接；dev | lint 工具链聚合 DoS | 8.74.0 + minimatch ≥11.0.1 | 规则重命名/peer |
| 14 | vite 8.2.2 | GHSA-698v-4r3x-3vcv、GHSA-r825-w8mm-5pxw、GHSA-587h-7wmj-h5pm、GHSA-9jrq-w75r-8gcw、GHSA-rq7h-c2jc-7f22、GHSA-vfpm-58rq-9qcg | 直接；dev/build/preview | Windows 编辑器命令执行；dev server 文件/脚本暴露 | >8.2.3 / 8.4.0 | 构建、代理、预览回归 |
| 15 | vue 3.5.41 | GHSA-g2v6-rqmx-r4w6（经 server-renderer） | 直接；dev（客户端 bundle） | SSR XSS 风险经依赖传播；客户端运行时需复核 | server-renderer ≥3.5.42；vue 3.5.46 | 全量 UI 回归 |

## 3. 实际暴露面

**[已验证事实]** 现有 `dist` 有 8 个 JS，约 1.35MiB；未发现 `.map` 或 `sourceMappingURL`，静态搜索未发现 Vite、ESLint、minimatch、PostCSS、source-map-js 包标识，也未发现 `renderToString/compileSSR`。

**[合理推测]** 主要暴露面是开发服务器、CI、恶意配置/输入文件和构建工具链；Vite/ESLint 工具本身不直接进入静态产物。Vue 浏览器运行时代码会交付，升级后必须继续做 UI 回归。

**[待验证事项]** npm audit metadata 显示 prod=1/dev=333，与 lock 逐包 333 dev/0 prod 不一致；该统计口径需复核，不能据此认定一个生产漏洞包。

## 4. 修复建议

**[合理推测]** 不直接运行 `npm audit fix`，采用受控升级：

1. 在独立分支固定当前 lock 和构建产物哈希；
2. 先升级 minimatch、brace-expansion、postcss-selector-parser、source-map-js、server-renderer；
3. 再评估 Vite 8.4.0、ESLint 10.16.0、typescript-eslint 8.74.0、Vue 3.5.46；
4. 重跑 `npm ci`、`vue-tsc`、Vite build、`npm audit --json`；
5. 对 UI、构建、预览、代理和包体做回归；
6. 记录无法升级项和残余风险，交负责人审批。

## 5. 证据

- 阶段 0B：`../0b/logs/06-npm-audit.json`
- 阶段 0B：`../0b/logs/06-npm-audit-summary.txt`
- 本阶段：`logs/20-npm-latest-versions.json`
- 官方：`webui/source/package-lock.json`、`package.json`
