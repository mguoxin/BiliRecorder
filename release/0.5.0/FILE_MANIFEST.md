# 0.5.0 发布准备文件清单

## 公开说明

- `README.md`：项目说明、安装、架构、构建、状态和许可证。
- `RELEASE_NOTES.md`：0.5.0 品牌版和 packaging-fixed 变更。
- `UPSTREAM_AND_MODIFICATIONS.md`：上游基线、Core 补丁和自研组件。
- `PUBLIC_EXCLUSIONS.md`：公开排除规则。
- `PUBLIC_RELEASE_CHECKLIST.md`：公开发布前逐项检查。
- `SECURITY_PRIVACY_REPORT.md`：安全、隐私和许可证审查摘要。
- `DIRECTORY_MAP.md`：目录和 Git 边界。
- `WEBSITE_COPY.md`：展示网站文案。
- `SHA256SUMS.txt`：公开材料和候选包的 SHA-256。

## 品牌素材

- `app.svg`：矢量图标。
- `app.ico`：16/32/48/256 多尺寸 ICO。
- `app-256.png`：展示用 PNG。
- `screenshots/brand-rooms.png`
- `screenshots/brand-history.png`
- `screenshots/brand-library.png`
- `screenshots/brand-logs.png`
- `screenshots/brand-settings.png`
- `screenshots/brand-room-dialog.png`
- `screenshots/settings-dark.png`

## 候选资产

- `artifacts/packaging-fixed-thread/BiliRecorder-0.5.0-win-x64.zip`
- `artifacts/packaging-fixed-thread/BiliRecorder-0.5.0-win-x64.tar`

## 许可证与依赖清单

- `licenses/NOTICE.md`
- `licenses/upstream/LICENSE`
- `licenses/node/LICENSE.txt`
- `licenses/webview2/LICENSE.txt`
- `licenses/webview2/NOTICE.txt`
- `licenses/dotnet/LICENSE.txt`
- `licenses/dotnet/ThirdPartyNotices.txt`
- `licenses/ffmpeg/LICENSE.md`
- `licenses/ffmpeg/COPYING.LGPLv2.1`
- `licenses/ffmpeg/COPYING.LGPLv3`
- `licenses/ffmpeg/COPYING.GPLv3`
- `licenses/inventories/bilirecorder-ui-npm.md`
- `licenses/inventories/official-webui-npm.md`
- `licenses/inventories/official-cli-nuget.md`

## 仅内部保留

- `research/stage-9/release-audit/`：原始审计 JSON、安装日志、自测日志、secret scan、目录大小。
- `project/birecorder-installer/dist/`：历史版本和原始 0.5.0 包。
- `tests/**/runs/`、`tests/**/results/`：测试运行产物。
- `experiments/`：SDK、NuGet 和工具缓存。
