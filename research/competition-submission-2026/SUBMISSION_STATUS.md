# BiliRecorder 比赛提交状态（2026-11-30 16:22 北京时间）

## 1. 天池报名状态

**未核实。** 项目文件和公开网页不能证明报名、组队、实名认证或阿里云大学生认证状态。

发布前必须由本人登录天池确认：

- 已选择 LifeHack 赛道；
- 队伍信息正确；
- 所有成员已完成天池实名；
- 所有成员已完成阿里云大学生认证；
- Qoder 账号 ID 已按赛事要求准备。

## 2. 作品帖是否已经发布

**按未发布处理。**

- 本地没有发布回执或帖子链接；
- 公开搜索未找到 BiliRecorder 参赛帖；
- 当前只生成了本地发布稿：`research/competition-submission-2026/TIANCHI_POST.md`。

## 3. 作品帖链接

**暂无。** 发布后链接应由本人回填到本文件和最终交付记录。

## 4. Qoder Sites 公网验收

- 公开地址：https://birecorder-showcase-rav90ahqzhf.qoder.zone
- Sites 管理状态：`active`、`hasPublishedContent=true`、`access_mode=public`、`auth_integration_status=not_required`。
- 匿名 HTTP 验证：`200`，无需登录即可返回页面。
- 浏览器控制台：未发现 error/warn/issue。
- 交互演示：点击“模拟开播”后进入“模拟录制中”，自动录制策略和事件日志正常；数据仅存在页面内存。
- 桌面与网页边界：页面明确写有“这是桌面软件，不是 Web 录播服务”和“模拟数据 · 不连接 B 站 · 不执行本地录制核心”。
- 上游与 GPL：页面保留 BililiveRecorder v2.20.0、完整 commit、GPL-3.0 和非官方声明。

### 当前页面缺口

1. **版本过时**：页面仍显示 0.4.4，而最终本地交付已是 0.5.1。
2. **soak 状态过时**：页面仍写“24 小时循环流 soak RUNNING”；0.5.1 报告已改为安全停止、长期稳定性 NOT TESTED。
3. **移动端裁切**：390×844 无头 Edge 截图显示首屏右侧内容被裁切，第二个按钮不完整，存在明显横向溢出。
4. **截图证据不足**：页面只使用上游官方 WebUI 截图，且已诚实标注“非 BiliRecorder 自定义 UI 实拍”；0.5.1 品牌 UI 实渲图尚未加入。
5. **Qoder 过程说明不足**：页面有开发历程，但没有完整的“怎么用 Qoder 做出来的”证据段。
6. **下载关闭**：不提供 ZIP/EXE/源码下载；是否满足赛事“完整项目”要求仍需赛事方确认。

证据截图：

- `research/competition-submission-2026/site-desktop-1440.png`
- `research/competition-submission-2026/site-mobile-390.png`

已向现有“创建 BiliRecorder 展示网站”Qoder 会话发送更新任务：准备 0.5.1 草稿、修正移动端、补充 Qoder 过程和品牌 UI 截图；明确要求**暂不发布**，等待内容确认。

**草稿已完成并独立复核：**

- `npm test`：14/14 PASS；
- 桌面 1440×900：无横向溢出，锚点、图片、灯箱和下载禁用状态通过；
- 移动端 390×844：`scrollWidth === clientWidth`，标题和两个按钮完整显示；
- 0.5.1、0.4.4、0.4.2 测试数据保持独立归属；
- 长期 soak 改为 NOT TESTED，真实 B 站仍为 `WAITING_FOR_USER_AUTHORIZATION`；
- 未使用含本机路径的 `brand-library.png`；
- 公网复核仍为 0.4.4，未发布 0.5.1，public 策略未改变。

待发布草稿：`C:\Users\kglpl\Documents\Qoder\2026-11-30\63f44cc8\dist\`  
本地预览：`http://127.0.0.1:4173/`  
验证记录：`C:\Users\kglpl\Documents\Qoder\2026-11-30\63f44cc8\docs\superpowers\evidence\2026-11-30-051-draft-validation.md`

## 5. 0.5.1 软件事实

- 最终本地交付：`final-delivery/`
- ZIP：`BiliRecorder-0.5.1-win-x64.zip`
- ZIP 大小：223,555,926 字节
- ZIP SHA-256：`2122e8c94d68dda5703b733d5363362c955444419d71515c100a9dadb6aef87c`
- 当前安装形态：PowerShell 安装包；图形化 EXE 安装器已生成但仍在独立验收，本材料不把它写成已通过功能。
- 已验证：UI 13/13、UI 真实网关 6/6、网关 36/36、安装后桌面壳 37/37、安装生命周期 23/23、60 秒合成录制、媒体修复、短时故障 6/6、953 文件/951 内部 SHA-256 匹配。
- 未验证：真实 B 站、长期稳定性、多屏多 DPI、真实磁盘耗尽、断电、Authenticode 签名、自动更新。

## 6. 发布前必须完成

1. 本人确认天池报名、组队、实名和大学生认证状态。
2. 替换作品帖中的天池昵称、学校/专业/年级、队伍名称/人数、Qoder 账号。
3. 将展示站更新到 0.5.1 并修复 390px 移动端；若来不及更新，需负责人明确决定是否仍用当前 0.4.4 页面发布。
4. 向赛事运营确认：基于 GPL 上游的定制作品是否符合原创要求；桌面软件用“展示站 + Mock 演示”且不公开下载是否可参赛。
5. 本人复核帖子后，在 2026-11-30 18:00（北京时间）前发布到天池赛题页论坛。
6. 发布后回填帖子链接，并检查公开页面无需登录、内容与 0.5.1 一致。

## 7. 本轮没有做的操作

- 没有修改或中断 EXE 安装器研发；
- 没有发布或更新 Qoder Sites；
- 没有发布天池帖子；
- 没有上传 ZIP、EXE 或源码包；
- 没有读取、索取或公开真实 B 站 Cookie。
