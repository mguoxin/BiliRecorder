# BiliRecorder 0.4.1 媒体安全与异常恢复报告

- 日期：2026-11-29
- 结论：离线媒体保护与异常恢复 PASS；真实磁盘耗尽 NOT TESTED

## 1. 验证结果

| 场景 | 结果 | 关键证据 |
| --- | --- | --- |
| 成功 Remux | PASS | 源只读、前后 SHA-256 一致、轨道保留、完整解码、hardlink 原子发布 |
| 损坏媒体 | PASS | `SOURCE_PROBE_FAILED`，源哈希不变，无目标文件 |
| 目标已存在 | PASS | `TARGET_EXISTS`，不调用 FFmpeg，目标逐字节保留 |
| 并发竞争 | PASS | 同目标仅一个成功，另一个 `LOCK_BUSY` |
| 强制终止 | PASS | 保留临时产物、运行清单和源；重启回收陈旧锁但不删除残留 |
| ENOSPC 模拟 | PASS | `SIMULATED_ENOSPC`，不启动 Remux、不生成目标 |
| 无音频策略 | PASS | allow 成功；require/reject 按策略拒绝 |
| 输出验证失败 | PASS | 截断临时产物不发布，保留源、临时文件和失败清单 |
| 提交前竞态 | PASS | 验证期间出现目标则拒绝覆盖，临时产物保留 |
| 同路径 | PASS | `SOURCE_IS_TARGET`，源哈希不变 |
| Core FLV 写盘满 | PASS | 注入 `0x80070070`，HResult 保留，关闭清理成功 |
| 录制目录 ACL 写拒绝 | PASS | 明确 I/O 错误，网关/壳存活；恢复权限后录制恢复 |

完整日志：`logs/media-tests-041.log`、`logs/core-flv-tests-041.log`、`logs/faults-2026-11-29T15-16-53-558Z-result.json`。

## 2. 原件保护原则

- 原始录制文件不被转换覆盖、截断或删除。
- 转换失败保留原件、临时产物和清单。
- 目标存在默认拒绝，提交前再次竞争检查。
- 文件移除只发送到 Windows 回收站，不提供永久删除 API。

## 3. 限制

- 未对真实卷执行填盘测试；ENOSPC 为明确标识的模拟。
- Windows symlink 权限不足，仅 junction 实测。
- 合成媒体不等同于真实 B 站流媒体兼容性。
