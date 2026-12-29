# BiliRecorder 0.5.1 测试结果

日期：2026-11-30
公开发布：2026-12-01
对象：最终交付 EXE `d62137cf12fdb2a1477d6ee6c6e0f526323d0857d3708d84400f91fa8c9cea9c`
发布位置：https://github.com/mguoxin/BiliRecorder/releases/tag/v0.5.1

## 自动与组件测试

| 检查 | 结果 | 说明 |
| --- | --- | --- |
| UI 类型检查 | PASS | `vue-tsc` 与 `tsc` 0 错误 |
| UI lint | PASS | ESLint 0 错误 |
| UI 构建 | PASS | `dist-gateway` 生成成功 |
| UI 浏览器回归 | PASS，13/13 | 页面、主题、房间、移动端、可访问名称和 console |
| UI 网关模式 | PASS，6/6 | 合成官方 API 契约，不访问真实 B 站 |
| 网关单元测试 | PASS，8/8 | 文件索引、凭据脱敏、WebSocket、实例锁 |
| 网关完整自测 | PASS，36/36 | 回环安全、API、进程恢复、日志脱敏 |
| BackendHost 构建 | PASS | 0 警告 / 0 错误 |
| 媒体保护 | PASS，12/12 | Remux、损坏输入、禁覆盖、并发、磁盘不足、路径保护 |
| 媒体增长监控回归 | PASS，1/1 | 同文件增长、分段轮转和空闲检测 |

## 最终安装包测试

| 检查 | 结果 | 说明 |
| --- | --- | --- |
| EXE 无参数启动 | PASS | 中文欢迎页 |
| EXE 完整 GUI 安装 | PASS | 隔离目录，自动解压内嵌包 |
| 快捷方式 | PASS | 桌面和开始菜单目标正确 |
| 安装后壳自测 | PASS，37/37 | 真实网关 + 官方 CLI，`realBilibiliVerified=false` |
| 默认播放器 | PASS | 实际新启动 Screenbox PID 45984 |
| 房间 CRUD | PASS，8/8 | 创建、重复拒绝、编辑、状态、录制、库索引、删除 |
| 60 秒合成录制 | PASS | 文件持续增长，停止后完整解码 |
| Remux | PASS | 输出完整解码，源文件前后 SHA-256 一致 |
| 卸载与数据保护 | PASS | 应用与快捷方式移除，数据 sentinel 保留 |
| ZIP 完整性 | PASS | 1474 个文件，路径安全 |
| 内部 SHA-256 | PASS | 1472 项全部匹配 |
| EXE 内嵌包一致性 | PASS | payload SHA-256 与交付 ZIP 完全一致 |
| 生产包禁用文件 | PASS | 无 PDB、MockGateway、运行时秘密或媒体 |

## 候选包补充回归

以下测试在最终交付哈希之前执行；随后逐字节比较确认最终交付包的 Shell、网关、BackendHost、Core、UI、Node、.NET 和 FFmpeg 均未变化，仅构建清单中的根提交和构建时间不同。

| 检查 | 结果 | 说明 |
| --- | --- | --- |
| 故障恢复 | PASS，6/6 | Core/网关/壳崩溃、房间恢复、中文长路径、写失败恢复 |
| 0.5.0→0.5.1 安装生命周期 | PASS，23/23 | 升级、回滚、备份恢复、卸载和数据删除备份 |
| 升级失败回滚 | PASS | ACL 拒绝写入，旧版本和用户数据保留 |
| 中文/空格路径 | PASS | 安装、启动、快捷方式、卸载 |

## 源码、隐私与合规

| 检查 | 结果 | 说明 |
| --- | --- | --- |
| 源码包结构 | PASS | 1571 文件，根仓库/Core/子模块提交精确 |
| 源码包凭据与本机路径 | PASS | 0 / 0 |
| FFmpeg 精确源码 | PASS | 10,424/10,424 Git blobs 匹配；源码归档 SHA-256 `0225d764da866fa9bb8412eebb64a1123fc870e50f949dac5a99ca47093baf68` |
| FFmpeg 二进制来源 | PASS | `ffmpeg.exe` 从精确 BtbN 归档成员提取并匹配 SHA-256 |
| npm 全量许可审计 | PASS | 555 第三方记录；0 未知；0 冲突；40/40 运行时包有专门文本 |
| 根仓库历史凭据 | PASS_WITH_PRIVACY_FINDINGS | 凭据 0；历史本机路径需干净导入 |
| 上游历史凭据与本机路径 | PASS | 0 / 0 |
| 两个原未知 NuGet 许可 | PASS | 均确认 MIT，官方文本归档 |
| FFmpeg 重链接流程 | PASS | 备份、替换、Remux、解码 smoke |
| FFmpeg 精确对应源码 | PASS | `gd59078794d` 已解析为 `d59078794d80f5256d5def27e10bb5400a13195c`；源码归档、构建脚本和重链接材料已包含 |
| 完整 npm 通知文本 | PARTIAL | 清单已生成，公开发布审查未完成 |
| 法律审查 | LEGAL REVIEW | 组合作品、LGPL、Installation Information |

## 公开发布核验

| 检查 | 结果 | 说明 |
| --- | --- | --- |
| 公开仓库 | PASS | `https://github.com/mguoxin/BiliRecorder`；未登录访问返回 200，API `private=false`、`visibility=public` |
| 发布标签 | PASS | `v0.5.1`，解析提交 `9204cfb0d9af5f15eeef019f9dd646ee159cc360` |
| Release | PASS | `https://github.com/mguoxin/BiliRecorder/releases/tag/v0.5.1`；`draft=false`、`prerelease=false`，未登录访问返回 200 |
| 发布资产 | PASS | 7 个资产全部为 `uploaded`：EXE、ZIP、TAR、源码包、FFmpeg 精确源码、许可证材料包、SHA256SUMS |
| 资产哈希 | PASS | GitHub 资产 `digest` 与本地 SHA-256 全部一致；`SHA256SUMS.txt` 为 `41f60e718d761de962421131f257aad79c98268d94ec3dd4fd039a098a07d53b` |

## 未执行或未验证

- 真实 B 站账号、Cookie、直播间和真实录制：`WAITING_FOR_USER_AUTHORIZATION`。
- 长期稳定性 soak：`NOT TESTED`，已取消作为交付前置条件。
- 多屏、多 DPI、真实磁盘耗尽、断电。
- Authenticode 签名。
- 无 WebView2 干净系统的自动下载/安装。
- 干净机器从源码包重建。
- 公开仓库、Push 和 Release：已执行；发布后核验结果见最终报告。

## 主要证据

原始证据位于 `research/stage-9/release-audit/`：

- `final-delivery-package-audit.json`
- `final-delivery-setup-audit.json`
- `final-delivery-gui-install.log`
- `final-delivery-shell-selftest.json`
- `final-delivery-default-player.json`
- `final-delivery-room-crud.json`
- `final-delivery-soak.json`
- `final-delivery-remux.json`
- `final-delivery-uninstall-verification.json`
- `final-verified-faults.json`
- `final-verified-installer-lifecycle/installer-results.json`
- `final-source-setup-bundle.json`
- `final-verified-security-scan.json`
- `final-verified-upstream-security-scan.json`
- `ffmpeg-relink-test.json`
- `final-dependency-inventory.json`

发布准备补充证据位于 `research/stage-10/`：

- `final-audit/public-release-package-audit.json`
- `final-audit/public-release-setup-audit.json`
- `ffmpeg/source-tree-verification.json`
- `ffmpeg/range-member-verification.json`
- `npm/npm-license-audit.json`
- `npm/npm-license-inventory.md`
