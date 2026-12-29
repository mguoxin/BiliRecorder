# 安全、隐私与许可证审查摘要

日期：2026-11-30
范围：根仓库工作树与全部可达历史、上游仓库工作树与全部可达历史、0.5.0 原始包、packaging-fixed 候选包、npm/NuGet 依赖清单。

## 结论

- 未发现可直接使用的真实 Cookie、密码、私钥、GitHub Token 或 AWS Access Key。
- 根仓库历史包含大量本机绝对路径和研发日志，**不能直接把当前历史作为公开仓库首次历史**。
- 原始 0.5.0 包有 9 个调试/测试文件和 3 类许可证缺失；packaging-fixed-thread 已修复并增加 UI 线程封送修复。
- 当前候选仍不是可公开分发的最终包：soak、真实 B 站、签名、Corresponding Source 和部分第三方合规项未完成。

## Secret 与隐私扫描

| 范围 | 结果 |
| --- | --- |
| 根仓库工作树 | 890 个文本文件；凭据规则命中 0 |
| 根仓库 39 个可达提交 | 凭据规则命中 0；合成测试值已分类 |
| 本机用户路径 | 9,857 处工作树/历史候选，公开前必须干净导入和脱敏 |
| 上游仓库 1,010 个可达提交 | 凭据规则命中 0；本机用户路径 0 |
| packaging-fixed 包文本 | 凭据规则命中 0；本机用户路径 0 |

自定义正则扫描不能证明零泄露，也未使用在线密钥验证服务。公开前必须对干净仓库运行专业 secret scanner。原始报告位于 `research/stage-9/release-audit/`，不公开。

## 包审计

原始 0.5.0：

- ZIP 952 项，内部 950 项 SHA-256 全部匹配。
- 5 个 Core PDB、4 个 MockGateway 文件：FAIL。
- Node、WebView2、FFmpeg 许可证缺失：FAIL。
- 文本凭据和本机路径：PASS。

packaging-fixed-thread：

- ZIP 953 项，内部 951 项 SHA-256 全部匹配。
- PDB/MockGateway/运行时秘密/媒体：0。
- Node/WebView2/FFmpeg/.NET/上游许可证：齐全。
- 文本凭据和本机路径：0。
- 0.4.4 → 0.5.0 安装生命周期：PASS。
- 安装后真实网关壳自测：37/37 PASS，连续 4 次通过；旧线程错误和一次设置失败记录保留。

## 许可证

- 上游 GPL-3.0 文本完整，版权和修改声明保留。
- Node.js v24.22.3、WebView2 SDK 1.0.4370.26、.NET 8.0.0、FFmpeg n9.0.2 许可证已收入 `licenses/`。
- npm 清单：自研 UI 222 项、官方 WebUI 333 项。
- NuGet 清单：163 项，其中 4 项为项目自身程序集；外部未知许可 2 项：
  - `HierarchicalPropertyDefault/0.1.4-beta-g75fdf624b1`
  - `StructLinq/0.28.1`
- 依赖清单不等于通知义务完成；未知包和所需全文仍需人工审查。

## 公开前剩余项

- 干净仓库导入，重跑完整历史扫描。
- 精确 Corresponding Source ZIP 和干净机器重建。
- FFmpeg 对应源码或重链接材料。
- Authenticode 签名。
- 真实 B 站授权验收。
- 24 小时 soak 收口。
- 多屏、多 DPI、真实磁盘耗尽和断电测试。
- GPL 组合作品、LGPL 和 Installation Information 法律审查。

本报告是工程审查，不构成法律意见。
