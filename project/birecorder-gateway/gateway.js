import path from 'node:path';
import { createGateway, gatewayPaths } from './src/gateway.js';

// A broken stdout/stderr pipe (for example, the Shell parent exiting abruptly)
// must never surface as an uncaught error that stops the gateway or recording host.
for (const stream of [process.stdout, process.stderr]) {
  if (stream && typeof stream.on === 'function') stream.on('error', () => {});
}

const args = process.argv.slice(2);
if (args.includes('--help') || args.includes('-h')) {
  process.stdout.write(`BiliRecorder secure gateway\n\n` +
    `Usage: node gateway.js [--runtime-dir <dir>] [--log-dir <dir>] [--static-root <dir>]\n` +
    `                         [--cli <dll>] [--dotnet <exe>] [--external-backend <loopback-port>]\n\n` +
    `                         [--cli-arg <arg>]...\n\n` +
    `Defaults bind only to 127.0.0.1 on an OS-selected random port.\n` +
    `Credentials are returned only over the child-process IPC channel as a\n` +
    `'ready' message; they are never printed or stored in the session file.\n` +
    `A desktop parent can navigate to origin + '/ui/#bootstrap=<bootstrapSecret>'.\n` +
    `Closing the IPC channel (GUI crash) does not stop recording.\n`);
  process.exit(0);
}

function option(name, fallback) {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  if (!args[index + 1] || args[index + 1].startsWith('--')) throw new Error(`missing value for ${name}`);
  return path.resolve(args[index + 1]);
}

function optionValues(name) {
  const values = [];
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] !== name) continue;
    if (++index >= args.length) throw new Error(`missing value for ${name}`);
    values.push(args[index]);
  }
  return values;
}

function externalBackendPort() {
  const index = args.indexOf('--external-backend');
  if (index < 0) return undefined;
  const raw = args[index + 1];
  const port = Number(raw);
  if (!raw || raw.startsWith('--') || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('invalid value for --external-backend (expected loopback port 1-65535)');
  }
  return port;
}

const paths = gatewayPaths();
let gateway;
let stop;
let shutdownRequestedDuringStartup = false;
try {
  gateway = await createGateway({
    runtimeDir: option('--runtime-dir', paths.runtimeDir),
    logDir: option('--log-dir', paths.logDir),
    staticRoot: option('--static-root', paths.staticRoot),
    cliDll: option('--cli', paths.cliDll),
    dotnetPath: option('--dotnet', paths.dotnetPath),
    cliArgs: optionValues('--cli-arg'),
    onHttpShutdown: () => {
      if (stop) stop('http-shutdown').catch(() => process.exit(1));
      else shutdownRequestedDuringStartup = true;
    },
    ...(args.includes('--external-backend') ? {
      externalBackend: { port: externalBackendPort() },
    } : {}),
  });
} catch (error) {
  process.stderr.write(`gateway startup failed: ${error.name}: ${error.message}\n`);
  process.exitCode = 1;
}

if (gateway) {
  const ready = {
    type: 'ready', origin: gateway.origin, token: gateway.token, csrf: gateway.csrf,
    bootstrapSecret: gateway.bootstrapSecret, gatewayPid: gateway.gatewayPid,
    backendPid: gateway.backendPid, sessionPath: gateway.sessionPath,
  };
  if (process.send) {
    process.send(ready, error => {
      if (error) process.stderr.write('failed to deliver in-memory credentials over IPC\n');
    });
  } else {
    // Sanitized operational output only. Use IPC for credentials.
    process.stdout.write(JSON.stringify({
      type: 'ready', origin: gateway.origin, gatewayPid: gateway.gatewayPid,
      backendPid: gateway.backendPid, credentialsDelivery: 'ipc-only',
    }) + '\n');
  }

  let stopping = false;
  const exit = code => {
    // Cleanup (session/control/lock/backend/logger) has completed before this is
    // called. Exit explicitly so pooled loopback keep-alive handles cannot delay
    // process termination for ~15s after a clean shutdown request.
    process.exit(code);
  };
  stop = async (reason, code = 0) => {
    if (stopping) return;
    stopping = true;
    try { await gateway.close(reason); } catch { code = 1; }
    exit(code);
  };
  if (shutdownRequestedDuringStartup) {
    // The session file can become visible before createGateway finishes ACL
    // hardening and returns. Honor an authenticated shutdown that arrived in
    // that window instead of dropping it.
    stop('http-shutdown').catch(() => exit(1));
  }
  process.once('SIGINT', () => { stop('SIGINT').catch(() => exit(1)); });
  process.once('SIGTERM', () => { stop('SIGTERM').catch(() => exit(1)); });
  process.on('message', message => {
    if (message?.type === 'shutdown') stop('parent-ipc').catch(() => exit(1));
  });
  process.on('disconnect', () => {
    // The GUI is allowed to crash without stopping the recorder.
    if (process.send) process.send = undefined;
  });
  process.on('uncaughtException', error => {
    gateway.logger.log('uncaught-exception', { name: error?.name || 'Error' });
    stop('uncaught-exception', 1).catch(() => exit(1));
  });
  process.on('unhandledRejection', error => {
    gateway.logger.log('unhandled-rejection', { name: error?.name || 'Error' });
  });
}
