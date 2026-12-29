# 阶段 0B：媒体兼容性与文件保护验证

- 版本：v0.1
- 日期：2026-11-28
- 范围：官方离线样本、内置 miniffmpeg、源码能力与失败保护；不访问真实直播数据

## 1. 基线与工具

**[已验证事实]** v2.20.0 标准录制选路面向 `http_stream/flv`，标准模式按 FLV 处理并输出 `.flv`；原始模式复制字节，文件名仍为 `.flv`。

**[已验证事实]** 基线没有 HLS/fMP4/TS 录制回退；PR812 开放未合入，提出 HLS 回退、弹幕 TCP 释放和日志保留。

**[已验证事实]** PATH 中没有完整 FFmpeg/ffprobe。官方 WPF 内置 `lib/miniffmpeg` 为 32 位 Windows 程序，版本 `git-2025-06-28-cfd1f81`。

**[已验证事实]** miniffmpeg 仅启用 `mp4/flv/live_flv` 解复用、`flv/mp4` 复用、`file/pipe` 协议，禁用网络、ffprobe、滤镜和大多数编码能力。

miniffmpeg SHA-256：`67b887956be12af4a16180b741a709653b9836afc1ecb52ab5fc370da6742d3c`。

## 2. 离线样本

**[已验证事实]** `test/data` 子模块固定为 `28aa6c68ae6abf3242e42db703ef1676ecbb22fd`，共 52 个文件，包含 1 个 FLV 样本、17 个 XML 和 34 个其他/快照文件；没有 HLS/fMP4/TS 样本。

**[已验证事实]** 使用样本：`test/data/flv/TestData/Flv/sample.flv`，大小 152,006 字节，SHA-256 `d1283f4289a247c92707ce3736ab6a9b7cbc47cca3866e0bf246624df500f08d`。

**[已验证事实]** 全部测试数据哈希见 [test-data-sha256.txt](test-data-sha256.txt)。

## 3. Remux 实验

### 3.1 普通 MP4 输出

**[已验证事实]** 使用 `miniffmpeg -n -i sample.flv -c copy sample-remux-0b.mp4`，退出码 0，输出 154,361 字节；日志显示 H.264 426×240、30fps、AAC 44.1kHz stereo，时长约 10.47 秒。

**[已验证事实]** 随后使用同一 miniffmpeg 读取输出 MP4，退出码 183，报告 `Invalid data found when processing input`。

**[已验证事实]** 输出 MP4 顶层盒结构为 `ftyp/free/mdat/moov`，因此当前证据只能说明“miniffmpeg 自读失败”，不能直接断言所有播放器都不可播放，也不能断言媒体有效。

**[待验证事项]** 需要完整 FFmpeg/ffprobe 或独立播放器验证，区分工具 demux 限制与输出文件问题。

### 3.2 faststart 变体

**[已验证事实]** 使用 `-movflags +faststart` 重做，退出码 0，`moov` 移到文件前部；同一 miniffmpeg 仍以退出码 183 自读失败。

**[已验证事实]** 两次实验后源 FLV 哈希均保持不变，证明本次 Remux 没有修改原始样本。

失败产物均保留：

- `experiments/0b-media/sample-remux-0b.mp4`，SHA-256 `bc1ce0f6e168f955f6c0e76deec3866668f18946ef61b212b3a4583a9b7b04f8`
- `experiments/0b-media/sample-remux-faststart-0b.mp4`，SHA-256 `f366344f50d2a2480b39148dcc358e0867e71238108c3b58f1420209b8ab8db8`

### 3.3 独立播放验证尝试

**[已验证事实]** 尝试通过本机 Edge 无头模式加载离线 MP4，页面返回 `net::ERR_ABORTED`，未获得 `loadedmetadata` 或播放结论；进程已停止。日志见 `logs/14-media-browser-validation.txt`。

**[待验证事项]** 因此目前仍不能独立确认两份 MP4 的实际可播放性，需要完整 FFmpeg/ffprobe 或其他可靠播放器。

### 3.4 结论

**[合理推测]** 官方 miniffmpeg 足以演示 FLV→MP4 管道，但不能作为唯一的媒体有效性验收工具；必须增加独立探测/播放验证。

**[已验证事实]** 不能以 Remux 退出码 0 单独宣告转换成功。项目应继续坚持“新文件、校验后登记、失败保留原件”。

## 4. ToolBox 能力与限制

**[已验证事实]** v2.20.0 ToolBox 提供 Analyze、Fix、Export、DanmakuMerger；Remux 页面位于 WPF，调用内置 FFmpeg。

**[已验证事实]** Fix 面向原始未处理 FLV；经过 FFmpeg 等工具处理后的文件可能无法可靠修复。

**[已验证事实]** Export 输出 FLV/XML 或 ZIP；Analyze 为只读分析。

**[待验证事项]** 本次未运行完整 ToolBox 流程，因为 C# 构建结果见 [BUILD_AND_TEST.md](BUILD_AND_TEST.md)，且没有完整 FFmpeg/ffprobe。

## 5. PR812 风险

**[已验证事实]** PR812 开放未合入，head `32a4423`；新增 HLS fMP4/TS 回退、简版 m3u8 解析、init/分片拼接和 `.mp4/.ts` 输出，未包含自动化测试。

**[合理推测]** 直拼方案对 init、编码、时间轴和分片连续性敏感；DISCONTINUITY、加密、主列表、失败分片和 init 变更需要重点测试。

**[待验证事项]** 作者所称真实 HLS-only 房间验证未在本次复现；本阶段未获准访问真实直播数据。

## 6. 文件保护建议

1. 原始文件只读保护，处理前后计算 SHA-256。
2. 输出使用独立目录和唯一文件名，禁用覆盖。
3. 失败产物保留并标记，不自动删除。
4. 退出码、容器探测、轨道检查和实际播放/解码分别记录。
5. 不把 MP4 作为所有文件的默认目标。
6. HLS 支持作为独立补丁评估，不混入 UI 改造。

## 7. 待验证事项

- 完整 FFmpeg/ffprobe 的版本、许可和本地隔离安装；
- 失败 MP4 的独立播放/解码结果；
- HLS-TS/fMP4 合成样本和异常分片；
- ToolBox Fix/Export/Remux 的原件保护；
- 真实 B 站来源格式（本阶段未授权）；
- 长时间录制的磁盘、内存和时间戳表现。
