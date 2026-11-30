import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const localDotnet = path.resolve(root, '../../experiments/tools/dotnet/dotnet.exe');
const project = path.join(root, 'BackendHost/BackendHost.csproj');
const result = spawnSync(localDotnet, [
  'build', project, '--configuration', 'Release', '--nologo',
  '-p:RestoreIgnoreFailedSources=true', '-p:NuGetAudit=false',
], { cwd: root, stdio: 'inherit', env: { ...process.env, DOTNET_CLI_TELEMETRY_OPTOUT: '1' } });
if (result.error) throw result.error;
process.exit(result.status ?? 1);
