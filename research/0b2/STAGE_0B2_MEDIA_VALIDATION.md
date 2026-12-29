# STAGE_0B2_MEDIA_VALIDATION.md

- 版本：v0.1
- 日期：2026-11-28
- 任务：P0-01 媒体兼容性独立验证
- 基线：BililiveRecorder v2.20.0，commit `a27640a33bcc35e09c76111c14e1d3627805e483`

## 1. 结论

**[已验证事实]** 此前 miniffmpeg 生成的两份 MP4 均能被现有完整 FFmpeg 识别并完整解码，容器、H.264 视频轨、AAC 音频轨和 311 帧均有效；原始 FLV 哈希未变。

**[已验证事实]** miniffmpeg 无法重新读取任何 MP4，包括完整 FFmpeg 生成的 MP4。因此此前“自读失败”是 miniffmpeg 工具能力/构建问题，不能据此认定 MP4 无效。

**[合理推测]** 官方当前 Remux 流程不满足本项目的播放兼容性与文件安全要求：虽然该样本输出可播放，但实现使用 `-y` 无条件覆盖、关闭退出码校验，且没有独立媒体探测/解码验证。项目应保留官方功能，但在外层增加禁覆盖、退出码检查、完整 FFmpeg/ffprobe 或等效验证和失败保留。

## 2. 样本与工具

**[已验证事实]** 源样本：`test/data/flv/TestData/Flv/sample.flv`。

- 大小：152,006 字节
- 操作前 SHA-256：`d1283f4289a247c92707ce3736ab6a9b7cbc47cca3866e0bf246624df500f08d`
- 操作后 SHA-256：同上，未修改

**[已验证事实]** 官方 miniffmpeg：`git-2025-06-28-cfd1f81`，32 位 Windows，禁用网络、ffprobe、滤镜和大多数编码器。

**[已验证事实]** 独立工具使用现有完整 FFmpeg：`n9.0.2-61-gd59078794d-20261121`，位于 DouyinLiveRecorder-Desktop 本地工具目录；未安装新工具。

完整 FFmpeg SHA-256：`13b9730a9a87ec17003dcaef572a42c753346f22ce6007300b5494c97769be93`。

## 3. 官方 Remux 实现

**[已验证事实]** `ToolboxRemuxPage.xaml.cs:97-105`：

- 调用 `lib/miniffmpeg`；
- 参数包含 `-hide_banner -loglevel error -y -i source -c copy target`；
- 使用 `CommandResultValidation.None`；
- 只记录结果，没有检查退出码、输出存在性、容器、轨道或播放有效性；
- `-y` 会覆盖既有目标文件。

**[合理推测]** 这与本项目“禁止无条件覆盖、必须独立校验、失败保留原件”的要求冲突。

## 4. 独立验证结果

| 文件 | 完整 FFmpeg 识别 | 完整解码 | 帧数 | miniffmpeg 自读 |
| --- | --- | --- | --- | --- |
| 源 FLV | H.264 + AAC，10.47s | exit 0 | 311 | 不适用 |
| miniffmpeg 普通 MP4 | MP4，H.264 + AAC，10.37s | exit 0 | 311 | exit 183 |
| miniffmpeg faststart MP4 | MP4，H.264 + AAC，10.37s | exit 0 | 311 | exit 183 |
| 完整 FFmpeg 新 MP4 | MP4，H.264 + AAC，10.37s | exit 0 | 311 | exit 183 |

**[已验证事实]** 两份 miniffmpeg MP4 的顶层盒结构分别为 `ftyp/free/mdat/moov` 和 `ftyp/moov/free/mdat`，均可被完整 FFmpeg 解析。

**[已验证事实]** 源 FLV 和 MP4 的实际音频均为 AAC 48kHz stereo；miniffmpeg 先前日志显示 44.1kHz，属于其探测/日志差异，实际以完整 FFmpeg 为准。

**[已验证事实]** 所有完整解码均无 stderr，帧数和 10.4 秒输出时间一致。

## 5. 失败产物与哈希

**[已验证事实]** 失败/异常产物均保留，未删除：

- `experiments/0b-media/sample-remux-0b.mp4`：`bc1ce0f6e168f955f6c0e76deec3866668f18946ef61b212b3a4583a9b7b04f8`
- `experiments/0b-media/sample-remux-faststart-0b.mp4`：`f366344f50d2a2480b39148dcc358e0867e71238108c3b58f1420209b8ab8db8`
- `experiments/0b2/media/sample-remux-fullffmpeg-0b2.mp4`：`f8d5eacfbb494136a8d0f4ce04bf4258a3225036cae021d463c1718753fad0ee`

## 6. 对项目兼容性的明确判断

**[已验证事实]** 对当前唯一官方 FLV 样本，官方 miniffmpeg 输出的可识别性和完整解码兼容性通过；实际目标播放器的人工播放尚未验证。

**[合理推测]** 官方当前媒体处理流程整体上**不满足**本项目要求，因为：

1. 不能依赖 miniffmpeg 自读作为验证；
2. `-y` 可能覆盖目标文件；
3. 不检查退出码和输出有效性；
4. 只覆盖一个 FLV 样本，不能代表 HLS、无音频、异常轨道和损坏文件；
5. 没有独立播放器/解码器验收。

**[待验证事项]** HLS/fMP4/TS、真实 B 站来源、无音频、轨道异常、长文件和目标播放器仍需后续授权验证。

## 7. 证据

- `logs/00-ffmpeg-environment.txt`
- `logs/01-media-validation.txt`
- `logs/02-source-identify.txt`
- `logs/03-media-frame-counts.json`
- 官方源码：`BililiveRecorder.WPF/Pages/ToolboxRemuxPage.xaml.cs:97-105`
