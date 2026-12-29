# BiliRecorder 0.6.1 最终 SHA-256 校验清单

- 报告编号：07
- 生成日期：2026-12-28（UTC+8）
- 校验算法：SHA-256（PowerShell `Get-FileHash -Algorithm SHA256`，对最终交付物原始字节直接计算）
- 校验版本：0.6.1 最终候选（由最终源码提交 `30f5572f822c068d31c76463e86ef7f70d58a33a` 构建，manifest `sourceCommits.root=30f5572...`）
- 状态：**PASS**（3 个最终交付物均实际计算并与构建记录/安装器内嵌 ZIP 交叉核对）

## 1. 最终交付物 SHA-256

| 文件 | SHA-256 | 字节数 | 状态 |
| --- | --- | ---: | --- |
| `final-delivery-v0.6.1\BiliRecorder-Setup-0.6.1.exe` | `D13625EC925D775FE479B740A28096961919A27AF7CD785B902720186AED8197` | 387,327,044 | 最终有效 |
| `final-delivery-v0.6.1\BiliRecorder-0.6.1-win-x64.zip` | `A4831DD62FEF888488A46DBE484C8C63CFF14182A4CA76B64065D761DDFD5E2B` | 225,121,910 | 最终有效 |
| `final-delivery-v0.6.1\BiliRecorder-0.6.1-win-x64.tar` | `38143CF92D23CA80030C07321CDAA07212114E61789134F418CF4A39BDF43245` | 553,800,704 | 最终有效 |

## 2. 包内容与构建记录

| 项目 | 值 |
| --- | --- |
| 包 manifest | `project\birecorder-installer\.staging\BiliRecorder-0.6.1-final\manifest.json` |
| manifest 版本 / 构建时间 | `version=0.6.1`，`builtUtc=2026-12-28T12:12:28Z` |
| manifest sourceCommits | `root=30f5572f822c068d31c76463e86ef7f70d58a33a`；`core=null`（Core 产物沿用 0.4.1 BackendHost/Core 构建输入，详见报告 08） |
| manifest 包文件数 / 未压缩字节 | `packageFileCount=1490`，`uncompressedBytes=552,563,129` |
| 入口 | `app/birecorder-shell/birecorder-shell.exe` |
| 最终重建命令日志 | `artifacts\acceptance-060\package-final3-build.log`（exit 0）、`artifacts\acceptance-060\setup-final3-build.log`（exit 0） |
| 安装器版本/WebView2 | 安装后 `current.json`：`version=0.6.1`，`webView2.status=PRESENT`，`detectedBy=machine32:159.0.4402.78` |
| 安装版 gateway.js 与源码一致性 | 双方 SHA-256 `73F5CFA7859E9DEEDE92EB20F785EDA4B13859267F02F59A3FE6847F58ED4B2A`（长路径修复 + 关闭启动窗口修复已进入最终包） |
| 安装器内嵌 ZIP 哈希 | Setup 内嵌 ZIP 的 SHA-256 与独立 ZIP `A4831DD6...` 一致 |

## 3. 哈希使用说明

- 验证安装包：`Get-FileHash .\BiliRecorder-Setup-0.6.1.exe -Algorithm SHA256`，应与表中 `D13625EC...` 完全一致。
- 验证 ZIP：`Get-FileHash .\BiliRecorder-0.6.1-win-x64.zip -Algorithm SHA256`，应与表中 `A4831DD6...` 完全一致。
- 验证 TAR：`Get-FileHash .\BiliRecorder-0.6.1-win-x64.tar -Algorithm SHA256`，应与表中 `38143CF9...` 完全一致。
- 旧候选包哈希（`7A5344DA...`、`6051A488...`、`8AF36F3F...` 以及更早值）**全部作废**，不得作为交付物。

## 4. 尚存风险

- `artifacts\package-061-build.json`、`artifacts\setup-061-build.json` 为更早一轮构建记录（1478 文件/旧哈希），不再代表最终包；本报告以最终重建后重新计算的哈希为准，阅读旧记录时需注意。
- 最终包构建时工作区包含用户已有未提交 UI 品牌资源改动（`design/` 与 UI 品牌资源未提交文件），构建输入为当前工作区 UI 构建产物；未回退或提交用户设计文件。该事实不影响网关/核心修复与哈希真实性，但若需从干净仓库复现同一哈希，需要将对应 UI 品牌工作一并纳入源码管理或重新构建比对。