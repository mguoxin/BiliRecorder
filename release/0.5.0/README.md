# BiliRecorder 0.5.0 发布准备包

状态：**本地候选，未公开分发**。真实 B 站验收为 `WAITING_FOR_USER_AUTHORIZATION`，24 小时合成流 soak 仍在运行。

## 候选产物

packaging-fixed-thread 是当前推荐候选：它重新打包 0.5.0 应用二进制，移除调试/测试文件、补齐许可证与依赖清单，并包含网关重启到 WebView2 的 UI 线程封送修复。它没有覆盖原始 0.5.0 包或早期 packaging-fixed 包。

| 文件 | 字节数 | SHA-256 |
| --- | ---: | --- |
| `artifacts/packaging-fixed-thread/BiliRecorder-0.5.0-win-x64.zip` | 223,555,960 | `cfe0db17e662334398f6dcc424fdcb0902d107c48cbd151c8e2c74df340b8379` |
| `artifacts/packaging-fixed-thread/BiliRecorder-0.5.0-win-x64.tar` | 543,938,560 | `eb4f6df790e0724af31ce9ac1c901a127fc9b5fb94216110646d61580a6471fe` |

原始 0.5.0 包保留在 `project/birecorder-installer/dist/`：

- ZIP SHA-256：`ecacca1334e76d0fa7c96dee418e81e9de4f0d299e860c8f1450b0fb31537473`
- TAR SHA-256：`3da8ae7ad6ab9184615fb581982f4dff051f1f304cfe765973ad097fe3f9aa2b`

## 审核结果

| 检查 | 原始 0.5.0 | packaging-fixed-thread |
| --- | --- | --- |
| ZIP 可读、路径安全 | PASS | PASS |
| 内部 SHA-256 | PASS，950 项 | PASS，951 项 |
| PDB / MockGateway | FAIL，9 个文件 | PASS，0 个 |
| Node / WebView2 / FFmpeg 许可证 | FAIL | PASS |
| 文本凭据模式 | PASS | PASS |
| 文本本机用户路径 | PASS | PASS |
| 0.4.4 → 0.5.0 安装生命周期 | PASS | PASS |
| 安装后真实网关壳自测 | PASS，37/37 | PASS，37/37 × 4；旧线程错误和一次设置失败记录保留 |

原始失败证据没有被删除或改写，位于 `research/stage-9/release-audit/`。

## 截图

- [房间](screenshots/brand-rooms.png)
- [历史](screenshots/brand-history.png)
- [录制库](screenshots/brand-library.png)
- [日志](screenshots/brand-logs.png)
- [设置](screenshots/brand-settings.png)
- [房间弹窗](screenshots/brand-room-dialog.png)
- [深色设置](screenshots/settings-dark.png)

## 发布阻断项

- 24 小时 soak 尚未完成。
- 真实 B 站录制尚未授权和验证。
- 多屏、多 DPI、真实磁盘耗尽和断电未完成。
- 主程序、BackendHost、FFmpeg 未签名。
- 完整 Corresponding Source 尚未打包。
- NuGet 外部依赖中 2 个包许可元数据未知，需人工审查。
- FFmpeg 对应源码或重链接材料尚未验证。
- 尚未创建公开仓库、Push 或发布 Release。

## 相关文件

- [Release 说明](RELEASE_NOTES.md)
- [上游与修改](UPSTREAM_AND_MODIFICATIONS.md)
- [公开排除清单](PUBLIC_EXCLUSIONS.md)
- [公开发布检查清单](PUBLIC_RELEASE_CHECKLIST.md)
- [网站文案](WEBSITE_COPY.md)
- [目录边界](DIRECTORY_MAP.md)
- [安全与隐私审查](SECURITY_PRIVACY_REPORT.md)
- [SHA-256](SHA256SUMS.txt)
