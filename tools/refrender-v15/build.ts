// npm run oracle:build — builds the V1.5 oracle harness against the real
// AmigaKlang.Core.dll resolved by tools/external-paths.ts.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { dotnetBin, v15CoreDll } from '../external-paths';

const dll = v15CoreDll();
if (!existsSync(dll)) {
  console.error(`AmigaKlang.Core.dll not found at ${dll} (set AKLANG_V15_CORE_DLL)`);
  process.exit(1);
}
const dotnet = dotnetBin();
if (!dotnet) {
  console.error('no dotnet SDK 8 found (set DOTNET, or put dotnet on PATH)');
  process.exit(1);
}
const here = import.meta.dirname;
execFileSync(dotnet, ['build', here, '-c', 'Release', '-o', join(here, 'out'), `-p:CoreDll=${dll}`, '-nologo', '-v', 'q'], {
  stdio: 'inherit',
  env: { ...process.env, DOTNET_CLI_TELEMETRY_OPTOUT: '1', DOTNET_NOLOGO: '1' },
});
console.log(`built ${join(here, 'out', 'RefRenderV15.dll')}`);
