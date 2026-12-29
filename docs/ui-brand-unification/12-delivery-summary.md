# 12 UI 候选版交付与功能清单

- 版本：0.7.0（UI 品牌统一升级候选版）
- 交付时间：2026-12-28（UTC+8）
- 结论：**UI 品牌统一升级：PASS / 可试运行候选版交付**
- 整体日常使用验收：**CONDITIONAL / 未完成**（保留 0.6.1 遗留的真实 B 站授权、24h soak、生命周期全量回归与合规项，详见 `11-known-issues.md`）

## 1. 交付物

| 交付类别 | 位置 |
| --- | --- |
| 最终 Windows 安装程序 | `final-delivery-v0.7.0/BiliRecorder-Setup-0.7.0.exe` |
| Windows x64 ZIP | `final-delivery-v0.7.0/BiliRecorder-0.7.0-win-x64.zip` |
| Windows x64 TAR | `final-delivery-v0.7.0/BiliRecorder-0.7.0-win-x64.tar` |
| 最终 SHA-256 | 本文件第 3 节；`artifacts/ui-brand-unification/final-sha256-table.md` |
| 12 类文档 | `docs/ui-brand-unification/01..12-*.md` |
| 截图与 E2E 证据 | `artifacts/ui-brand-unification/` |
| 安装版实机证据 | `artifacts/ui-brand-unification/install-070/`、`webview2-walkthrough.json` |
| 构建报告 | `artifacts/package-070-build.json`、`artifacts/setup-070-build.json` |

## 2. 功能清单

### UI 与品牌
- [x] 正式 03-A Logo（app/about-mark/favicon/深浅 lockup）
- [x] 品牌粉 `#FB7299` / 玫红 `#E84A74` / 主色 `#D23A66` 统一令牌
- [x] 深色 / 浅色 / 跟随系统三态主题
- [x] 8 页面 3 组导航、默认主播管理、旧路由别名兼容
- [x] 统一 KPI 条、筛选 chips、卡片/表格、按钮/输入/语义状态样式
- [x] 通知中心严重度统计、筛选、未读优先/严重度排序
- [x] 关于页正式 Logo、版本、品牌色板、许可说明

### 业务页面（UI 与后端契约保持）
- [x] 主播管理：添加/编辑/删除、搜索/筛选、卡片/表格、监控、录制、分段、KPI 整合总览
- [x] 录制管理：活动录制、等待开播、录制历史、状态/异常筛选、排序、详情、路径复制/打开目录
- [x] 自动封装：状态筛选、四阶段真实步骤、重试/取消、日志
- [x] 媒体管理：搜索/筛选/排序、原件保护、孤儿关联、重新定位、校验、播放、修复、回收站
- [x] 数据统计：KPI、状态标签、chart token、数值列布局
- [x] 运行日志：筛选/刷新/脱敏导出
- [x] 设置：外观、录制默认值、自动封装与通知、连接恢复、B 站凭据（DPAPI）、存储文件保护、托盘窗口、许可
- [x] 托盘与窗口：关闭驻留托盘、最小化驻留托盘、重复启动恢复、正常退出并停止服务

### 工程与安全
- [x] UI typecheck / mock build / gateway build
- [x] 26 项 mock E2E + 7 项合成网关契约 E2E + 10 项真实 gateway/SQLite UI 数据流 E2E
- [x] Gateway selftest 37/37 + 全部单测 58/58
- [x] 长路径 SQLite 修复进入最终安装包
- [x] 0.6.1/0.5.1 历史目录未覆盖；其他项目未修改
- [x] 未 push / 未发 Release / 未真实 B 站操作

## 3. 最终 SHA-256

| 产物 | 字节数 | SHA-256 |
| --- | ---: | --- |
| `BiliRecorder-Setup-0.7.0.exe` | 387058759 | `86a2ca0a20d1357fddb88412fe297c452039e53a6da56d3152771603b3308dba` |
| `BiliRecorder-0.7.0-win-x64.zip` | 224894585 | `b2023e7d883cbd893f3c302c7d78d6977985d8f29957f367ab6817420b0b2141` |
| `BiliRecorder-0.7.0-win-x64.tar` | 553841664 | `f2d286b22efd8a4d17473a57e5dea4ae5b9296ef7788dd97abc95d3ad6ee7831` |

## 4. Git

- 分支：`feat/ui-brand-unification-0.7.0`
- 源码提交：`01e1a6ab7be0481daa65cce72397d372bf937f49`
- 文档提交：见最终交付回复或 `09-git-status.md`
- 未 push、未发 Release。

## 5. 12 类交付对照

| 要求 | 文档/证据 |
| --- | --- |
| 1. UI 改版前后对比 | `01-before-after.md` |
| 2. 全部页面截图 | `02-screenshots.md` + `e2e-mock-final/*.png` |
| 3. 深浅主题截图 | `02-screenshots.md` + 8 页 × 2 主题 PNG |
| 4. 页面与导航结构说明 | `03-navigation-and-pages.md` |
| 5. 设计令牌与组件规范 | `04-design-tokens-components.md` |
| 6. 修改文件清单 | `05-modified-files.md` |
| 7. 测试结果与证据 | `06-test-results-evidence.md` |
| 8. WebView2 实际运行验收 | `07-webview2-acceptance-report.md` + `webview2-walkthrough.json` |
| 9. 构建产物与 SHA-256 | `08-build-artifacts-sha256.md` |
| 10. Git 分支/提交/工作区 | `09-git-status.md` |
| 11. 回滚方案 | `10-rollback-plan.md` |
| 12. 未解决问题清单 | `11-known-issues.md` |
| 功能清单与交付结论 | 本文件 |

## 6. 尚存风险

- 候选包未签名；未做公开分发合规重建。
- 整体 0.6.1 长时稳定性、真实 B 站授权录制、升级回滚备份恢复全量回归、干净机器重建仍未完成；候选版应在完成对应验收前用于受控试运行。
- 真实网关 UI 测试使用合成外部后端，不代表真实 B 站网络与录制链路。