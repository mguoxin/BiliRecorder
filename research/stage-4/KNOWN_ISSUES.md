# BiliRecorder 0.4.1 已知问题与未验证项

- 日期：2026-11-29

## 1. 正在执行

1. 24 小时合成流 soak 正在运行，状态 `RUNNING`，不是 PASS。
2. 多屏、多 DPI 真实显示验收未执行；当前仅单屏 1920×1080、96 DPI。

## 2. 未验证

1. 真实 B 站账号、Cookie、直播间和真实录制：`WAITING_FOR_USER_AUTHORIZATION`。
2. 真实磁盘耗尽：仅 Core/媒体模拟与 ACL 写拒绝，未填满真实卷。
3. 断电、系统关机、数天生产 soak。
4. Windows symlink：权限不足，仅 junction 实测。
5. 代码签名、自动更新、商店发布。
6. WPF .NET Framework 4.7.2：缺引用程序集，构建 BLOCKED。

## 3. 残余风险

1. `vue-tsc`/`minimatch` 开发链仍有 3 个 moderate 公告；生产依赖审计为 0。
2. 文件历史状态来自目录扫描推断，不等于逐文件完整解码。
3. 回收站行为依赖 Windows 用户配置。
4. GPL Corresponding Source、组合作品与分发方式仍需发布前合规审查。

## 4. 已修复且不应重复出现

1. BackendHost/Core 退出导致网关整体关闭。
2. 桌面壳未监督网关退出。
3. 正常关闭被误判为 BackendHost 崩溃并重启。
4. 0.4.0 包使用实验 Core 工作树；0.4.1 正式包改用正式 Core 分支。
5. Vue 3.5.13 与 Vite 7.1.5 高危公告。
6. 媒体测试硬编码外部项目 FFmpeg 路径。
7. 窗口恢复测试使用了不合法的小尺寸输入。
