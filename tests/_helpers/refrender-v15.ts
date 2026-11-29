// Node-side helper for the AmigaKlang V1.5 oracle harness (tools/refrender-v15).
// Build it first with `npm run oracle:build`; suites skip while it is absent.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { dotnetBin, v15FormatFixturesDir } from '../../tools/external-paths';

const DLL = resolve(import.meta.dirname, '../../tools/refrender-v15/out/RefRenderV15.dll');

export const hasRefrenderV15 = (): boolean => existsSync(DLL) && dotnetBin() !== undefined;

const cache = new Map<string, Buffer>();

function run(mode: 'render' | 'wide' | 'script' | 'save', akpPath: string): Buffer {
  const key = `${mode}\0${akpPath}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const out = execFileSync(dotnetBin()!, [DLL, mode, akpPath], {
    maxBuffer: 256 * 1024 * 1024,
    env: { ...process.env, DOTNET_CLI_TELEMETRY_OPTOUT: '1', DOTNET_NOLOGO: '1' },
  });
  cache.set(key, out);
  return out;
}

/** 31 instruments of V1.5 `Renderer.RenderAll` 8-bit samples (length = samplelength). */
export function refRenderV15(akpPath: string): Int8Array[] {
  const buf = run('render', akpPath);
  const res: Int8Array[] = [];
  let o = 0;
  for (let i = 0; i < 31; i++) {
    const len = buf.readInt32LE(o); o += 4;
    res.push(new Int8Array(buf.subarray(o, o + len)).slice()); o += len;
  }
  return res;
}

/** 31 instruments of V1.5 `Renderer.RenderWide` 16-bit samples. */
export function refRenderWideV15(akpPath: string): Int16Array[] {
  const buf = run('wide', akpPath);
  const res: Int16Array[] = [];
  let o = 0;
  for (let i = 0; i < 31; i++) {
    const len = buf.readInt32LE(o); o += 4;
    const a = new Int16Array(len);
    for (let j = 0; j < len; j++) a[j] = buf.readInt16LE(o + 2 * j);
    o += 2 * len;
    res.push(a);
  }
  return res;
}

/** The exact V1.5 `ExeCreator.BuildScript` text (script.txt) for a patch. */
export function refScriptV15(akpPath: string): string {
  return run('script', akpPath).toString('utf8');
}

/** The .akp bytes AmigaKlang V1.5 writes after loading `akpPath` (load → save). */
export function refSaveV15(akpPath: string): Uint8Array {
  return new Uint8Array(run('save', akpPath));
}

/**
 * The V1.5-written file-format fixtures (`RefRenderV15 make-fixtures`, written by
 * `npm run oracle:build`) with the given extension, sorted; [] when absent.
 */
export function v15FormatFixtures(ext: '.akp' | '.aki'): string[] {
  const dir = v15FormatFixturesDir();
  return existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(ext)).sort().map((f) => join(dir, f)) : [];
}
