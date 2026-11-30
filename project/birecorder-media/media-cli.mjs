#!/usr/bin/env node
import { runRemux } from './src/remux.mjs';

const USAGE = `BiliRecorder 媒体保护原型（仅无损 Remux）

用法:
  node media-cli.mjs remux <源文件> <目标文件> [选项]

选项:
  --audio require|allow|reject  无音频策略；require 必须有音频（默认），allow 允许无音频，reject 要求无音频
  --ffmpeg <路径>              完整 FFmpeg 可执行文件；默认使用项目已确认的现有完整 FFmpeg
  --timeout-ms <毫秒>          单条 FFmpeg 命令超时；默认 600000
  --simulate-out-of-space      测试参数：模拟 ENOSPC，不启动 Remux，不填满真实磁盘
  --test-hold-after-remux-ms N  测试参数：Remux 后暂停 0..120000 毫秒，用于终止/竞态测试
  -h, --help                    显示帮助

保护:
  源文件只读；前后 SHA-256；同卷临时文件和目标锁；FFmpeg -n；退出码、大小、容器、
  音视频轨道与完整解码全部通过后才发布。目标存在默认拒绝，失败保留原件、临时产物和清单。
  原子发布使用同卷 hardlink（避免 Windows rename 覆盖目标），成功后移除临时文件名。

退出码: 0 成功；1 处理/模拟失败；2 参数或输入非法；3 目标存在；4 目标锁被占用。
`;

function parseArgs(argv) {
  if (!argv.length || argv.includes('--help') || argv.includes('-h')) return { help: true };
  const [command, sourcePath, outputPath, ...rest] = argv;
  if (command !== 'remux' || !sourcePath || !outputPath) throw new Error('参数不足或命令无效');
  const options = { sourcePath, outputPath };
  for (let i = 0; i < rest.length; i += 1) {
    const argument = rest[i];
    const [flag, inlineValue] = argument.includes('=') ? argument.split(/=(.*)/s, 2) : [argument, undefined];
    const value = () => {
      if (inlineValue !== undefined) return inlineValue;
      i += 1;
      if (i >= rest.length || rest[i].startsWith('--')) throw new Error(`${flag} 缺少值`);
      return rest[i];
    };
    switch (flag) {
      case '--audio': options.audioPolicy = value(); break;
      case '--ffmpeg': options.ffmpegPath = value(); break;
      case '--timeout-ms': options.timeoutMs = Number(value()); break;
      case '--test-hold-after-remux-ms': options.testHoldAfterRemuxMs = Number(value()); break;
      case '--simulate-out-of-space':
        if (inlineValue !== undefined) throw new Error('--simulate-out-of-space 不接受值');
        options.simulateOutOfSpace = true;
        break;
      default: throw new Error(`未知选项: ${flag}`);
    }
  }
  return options;
}

async function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`参数错误: ${error.message}\n${USAGE}`);
    return 2;
  }
  if (options.help) {
    console.log(USAGE);
    return 0;
  }

  const controller = new AbortController();
  const stop = (signal) => controller.abort(signal);
  process.once('SIGINT', () => stop('SIGINT'));
  process.once('SIGTERM', () => stop('SIGTERM'));
  try {
    const result = await runRemux(options, controller.signal);
    console.log(JSON.stringify({
      status: result.status,
      exitCode: result.exitCode,
      manifestPath: result.manifestPath,
      operationId: result.manifest.operationId,
      outputPath: result.manifest.output.path,
      outputHash: result.manifest.output.hash,
      error: result.manifest.error,
    }, null, 2));
    return result.exitCode;
  } catch (error) {
    console.error(JSON.stringify({
      status: 'failed',
      exitCode: 1,
      error: { code: error.code || 'AUDIT_WRITE_FAILED', message: error.message },
    }, null, 2));
    return 1;
  }
}

process.exitCode = await main();
