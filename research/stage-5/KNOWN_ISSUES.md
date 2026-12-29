# BiliRecorder 0.4.2 已知问题与未验证项

- 日期：2026-11-30

## 运行中

1. 24 小时合成流 soak 正在运行，不是 PASS。
2. 多屏、多 DPI 真实显示验收未执行。

## 未验证

1. 真实 B 站账号、Cookie、直播间和真实录制：`WAITING_FOR_USER_AUTHORIZATION`。
2. 真实磁盘耗尽、断电、数天生产 soak。
3. Windows symlink（权限不足，仅 junction）。
4. 代码签名、自动更新、商店发布。
5. WPF .NET Framework 4.7.2 构建（缺引用程序集）。

## 残余风险

1. 默认播放器兼容性取决于本机关联程序。
2. 文件状态来自扫描推断，不等于逐文件完整解码。
3. 开发链 vue-tsc/minimatch 仍有 3 moderate；生产依赖 audit 0。
4. GPL 分发合规仍需发布前审查。

## 本轮已修复

1. UI 房间在 Core 重启后丢失。
2. 录制库缺少默认播放器入口。
3. 0.4.1 已修复的网关/桌面壳崩溃监督与正常关闭保持有效。
