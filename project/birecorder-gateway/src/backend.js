import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { once } from 'node:events';

export async function reserveLoopbackPort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = server.address().port;
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}

async function waitForChildReady(child, timeoutMs) {
  let buffer = '';
  let backendPid = null;
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.stdout.off('data', onData);
      child.off('exit', onExit);
      child.off('error', onError);
      error ? reject(error) : resolve(value);
    };
    const onData = chunk => {
      buffer += chunk.toString('utf8');
      if (buffer.length > 32_768) { finish(new Error('BackendHost startup output limit exceeded')); return; }
      let newline;
      while ((newline = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (!line) continue;
        try {
          const event = JSON.parse(line);
          if (event.type === 'child-ready' && Number.isSafeInteger(event.pid)) backendPid = event.pid;
        } catch {
          // Never echo raw helper output: it is not part of the allow-listed log.
        }
      }
      if (backendPid) finish(null, backendPid);
    };
    const onExit = (code, signal) => finish(new Error(`BackendHost exited before child readiness (code ${code}, signal ${signal})`));
    const onError = error => finish(error);
    const timer = setTimeout(() => finish(new Error('BackendHost child readiness timeout')), timeoutMs);
    child.stdout.on('data', onData);
    child.once('exit', onExit);
    child.once('error', onError);
  });
}

async function waitForBackendHttp(port, child, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error(`BackendHost exited during HTTP readiness (code ${child.exitCode}, signal ${child.signalCode})`);
    }
    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/version`, {
        signal: AbortSignal.timeout(750), headers: { connection: 'close' },
      });
      await response.arrayBuffer();
      if (response.ok) return;
    } catch {
      // Readiness errors are intentionally not logged with response bodies.
    }
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  throw new Error('official backend HTTP readiness timeout');
}

async function terminateHost(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  child.kill();
  await Promise.race([once(child, 'exit'), new Promise(resolve => setTimeout(resolve, 5000))]);
  if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
}

export async function startBackend({
  root, runtimeDir, logDir, logger, gatewayPid, shutdownPipe, shutdownSecret, cookie = null,
  dotnetPath, hostDll, cliDll, cliArgs, cwd, startupTimeoutMs = 30_000,
}) {
  const workDir = path.join(runtimeDir, 'recordings');
  fs.mkdirSync(workDir, { recursive: true });
  const eventLog = path.join(logDir, 'gateway-backendhost-events.jsonl');
  const stdoutLog = path.join(logDir, 'gateway-backend-stdout.log');
  const stderrLog = path.join(logDir, 'gateway-backend-stderr.log');
  const hostStderrLog = path.join(logDir, 'gateway-backendhost-stderr.log');

  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const port = await reserveLoopbackPort();
    const args = [
      hostDll, 'host', String(gatewayPid), shutdownPipe, eventLog, stdoutLog, stderrLog,
      '--', dotnetPath, cliDll,
      'portable', '--http-bind', `http://127.0.0.1:${port}`,
      '--enable-file-browser', 'false', '--logfilelevel', 'Information',
      workDir, ...(cliArgs || []),
    ];
    const child = spawn(dotnetPath, args, {
      cwd: cwd || path.dirname(cliDll),
      env: {
        ...process.env,
        DOTNET_ROOT: path.dirname(dotnetPath),
        DOTNET_CLI_TELEMETRY_OPTOUT: '1',
        BILILIVERECORDER_LOG_FILE_PATH: path.join(logDir, 'gateway-backend.txt'),
        ...(cookie ? { BREC_COOKIE: cookie } : {}),
      },
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      // On Windows a non-detached child can be terminated with the gateway
      // before BackendHost can observe gateway PID loss. A separate process
      // group lets the host survive a gateway crash and perform monitored
      // backend cleanup; normal shutdown still uses the authenticated pipe.
      detached: process.platform === 'win32',
    });
    const hostStderr = fs.createWriteStream(hostStderrLog, { flags: 'a' });
    child.stderr.pipe(hostStderr);
    child.stdout.resume();
    child.on('error', () => {});
    child.stdin.on('error', () => {});
    try {
      child.stdin.write(JSON.stringify({ shutdownSecret }) + '\n');
      const backendPid = await waitForChildReady(child, Math.min(15_000, startupTimeoutMs));
      await waitForBackendHttp(port, child, startupTimeoutMs);
      logger.log('backend-ready', { backendPid, backendPort: port, hostPid: child.pid, attempt });
      let stopping = false;
      child.once('exit', (code, signal) => {
        hostStderr.end();
        if (!stopping) logger.log('backend-host-exit', { code, signal });
      });
      return {
        kind: 'hosted', host: child, port, backendPid,
        async stop() {
          stopping = true;
          await terminateHost(child);
          hostStderr.end();
        },
      };
    } catch (error) {
      logger.log('backend-start-retry', { attempt, code: error?.code || 'START_FAILED' });
      await terminateHost(child);
      hostStderr.end();
      if (attempt === 3) throw error;
      await new Promise(resolve => setTimeout(resolve, 150));
    }
  }
  throw new Error('backend startup retries exhausted');
}
