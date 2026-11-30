import path from 'node:path';
import { createGateway, gatewayPaths } from '../src/gateway.js';

const paths = gatewayPaths();
const value = name => {
  const at = process.argv.indexOf(name);
  return at < 0 ? null : path.resolve(process.argv[at + 1]);
};
const gateway = await createGateway({
  runtimeDir: value('--runtime-dir') || paths.runtimeDir,
  logDir: value('--log-dir') || paths.logDir,
  staticRoot: value('--static-root') || paths.staticRoot,
});
process.send({
  type: 'ready', origin: gateway.origin, token: gateway.token, csrf: gateway.csrf,
  bootstrapSecret: gateway.bootstrapSecret, gatewayPid: process.pid,
  backendPid: gateway.backendPid, backendPort: gateway.backendPort, sessionPath: gateway.sessionPath, controlPath: gateway.controlPath,
});
process.on('message', async message => {
  if (message?.type === 'crash') process.exit(99);
  if (message?.type === 'stop') {
    await gateway.close('selftest-child-stop');
    process.exit(0);
  }
});
process.on('SIGTERM', async () => {
  await gateway.close('selftest-child-SIGTERM');
  process.exit(0);
});