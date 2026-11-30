# BiliRecorder 媒体处理与原件保护管线

- 版本：v0.2（阶段 2 加固版）
- 日期：2026-11-28
- 状态：独立媒体处理原型通过 12 项自动化测试；未接入正式产品

## 1. 修订记录

| 版本 | 日期 | 变更 |
| --- | --- | --- |
| v0.1 | 2026-11-28 | 建立独立 Remux 原型，验证禁覆盖、容器/轨道、解码和源哈希 |
| v0.2 | 2026-11-28 | 增加目标锁、并发竞争、陈旧锁恢复、强杀残留、磁盘不足模拟、无音频策略和 hardlink 原子发布 |

## 2. 目标与原则

1. 原始录制文件永远不作为转换目标。
2. 转换输出写入独立临时文件。
3. 不允许无条件覆盖已有文件。
4. 检查转换程序退出码。
5. 检查输出文件大小、容器和音视频轨道。
6. 执行完整解码验证。
7. 验证通过后才提交最终输出。
8. 失败保留原始文件和失败产物。
9. 记录工具版本、参数、退出码和哈希。
10. 优先无损 Remux，不默认有损转码。

## 3. 官方流程的问题

**[已验证事实]** v2.20.0 WPF Remux：

- 使用内置 miniffmpeg；
- 参数包含 `-y`，可能覆盖目标；
- 使用 `CommandResultValidation.None`；
- 不检查退出码、输出存在性、容器、轨道或可解码性。

**[已验证事实]** miniffmpeg 生成的样本 MP4 可被完整 FFmpeg 识别并解码，但 miniffmpeg 无法自读 MP4。不能以 miniffmpeg 自读或退出码作为唯一有效性依据。

## 4. 阶段 2 实现

实现位置：`project/birecorder-media/`。

- CLI：`media-cli.mjs`
- 核心：`src/remux.mjs`
- 锁与审计：`src/lock.mjs`、`src/util.mjs`
- 测试：`test/media.test.mjs`

### 4.1 处理流程

```text
源文件
  │ 拒绝符号链接/同路径目标，计算 SHA-256
  ▼
获取目标锁并再次检查目标不存在
  ▼
FFmpeg -n 无损 Remux 到同目录临时文件
  ▼
退出码 + 文件大小
  ▼
容器与音视频轨道检查
  ▼
完整解码
  ▼
源文件 SHA-256 复核
  ▼
同卷 hardlink 原子发布到最终文件
  ▼
移除临时文件名并写审计清单
```

失败路径：

- 不删除源文件；
- 保留临时/失败产物；
- 写失败清单；
- 不提交最终文件；
- 不把失败产物登记为成功。

### 4.2 原子发布

**[已验证事实]** 使用同卷 `fs.linkSync(tempPath, finalPath)` 原子创建最终文件名，再删除临时文件名。

**[合理推测]** 相比 Windows Node `rename` 可能覆盖已有目标，hardlink 更适合严格禁覆盖。若文件系统不支持 hardlink，操作失败并保留临时文件，不会退化为覆盖。

### 4.3 并发与残留

- 目标锁防止同一输出并发处理；
- 陈旧锁在 PID 不存在时可恢复；
- 强杀后保留临时文件和运行清单；
- 重启不自动删除残留，等待审计或人工处理；
- 验证期间目标出现也会拒绝发布。

## 5. 工具与参数

使用现有完整 FFmpeg：

- 版本：`n9.0.2-61-gd59078794d-20261121`
- SHA-256：`13b9730a9a87ec17003dcaef572a42c753346f22ce6007300b5494c97769be93`

核心参数：

```sh
ffmpeg -n -hide_banner -nostdin -loglevel error \
  -i <source> -map 0:v? -map 0:a? -map_metadata 0 -c copy <temp-output>
ffmpeg -hide_banner -nostdin -i <temp-output> \
  -map 0:v:0 -c copy -frames:v 0 -f null -
ffmpeg -v error -xerror -i <temp-output> -map 0 -f null -
```

## 6. 测试结果

**[已验证事实]** 最终自动回归：**12/12 PASS，0 FAIL**。

| 场景 | 结果 |
| --- | --- |
| 成功 Remux、源哈希、轨道、解码、原子发布 | PASS |
| 非法输入 | 预期失败，源哈希不变，保留清单 |
| 禁覆盖 | 预期拒绝，已有目标逐字节不变 |
| 并发竞争 | 一个持锁，另一个 `LOCK_BUSY` |
| 真实强杀 | 保留临时产物、运行清单和源文件 |
| 陈旧锁恢复 | PASS，不删除残留 |
| 磁盘不足模拟 | `SIMULATED_ENOSPC`，不启动 Remux |
| 无音频 allow/require/reject | PASS |
| 截断产物完整解码 | 拒绝发布，保留失败产物 |
| 验证期间目标出现竞态 | 拒绝覆盖 |
| 源与目标同路径 | 拒绝 |

**[已验证事实]** 官方离线 FLV 样本输出：151,572 字节，完整解码退出码 0，SHA-256 `6f51c5a4ad0747eab22dfbabe463200140d094c0a1ba871dc4f139cdf1ad5e3a`。

## 7. 审计清单

每次操作生成独立 JSON 清单，记录：

- operationId、PID、Node 版本、平台、时间；
- 源路径、大小、mtime、处理前后 SHA-256；
- 输出路径、临时路径、锁路径和状态；
- FFmpeg 路径、版本、完整版本信息和 SHA-256；
- 完整命令参数、退出码、stdout/stderr；
- 容器、轨道、解码验证结果；
- 最终输出大小和 SHA-256；
- 失败原因、失败产物保留状态；
- 磁盘不足模拟和测试暂停参数。

## 8. 尚未验证

- 真实磁盘耗尽，而非参数模拟；
- 断电和系统关机；
- FAT32/exFAT/网络盘的 hardlink 与原子性；
- 真实 B 站来源、HLS/fMP4/TS 和目标播放器；
- Transcode 必要性与负责人审批流程；
- FFmpeg 分发许可和安装包体积；
- 与官方 ToolBox 的互操作和错误码映射。

## 9. 证据

- `research/stage-2/logs/media-tests-final.txt`
- `research/stage-2/logs/media-official-flv.txt`
- `research/stage-2/logs/media-tests-run1.txt` 至 `media-tests-run4.txt`
- `project/birecorder-media/runtime/`
- `project/birecorder-media/`
