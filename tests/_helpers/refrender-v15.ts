// Node-side helper for the AmigaKlang V1.5 oracle harness (tools/refrender-v15).
// Build it first with `npm run oracle:build`; suites skip while it is absent.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { dotnetBin, v15FormatFixturesDir } from '../../tools/external-paths';

const DLL = resolve(import.meta.dirname, '../../tools/refrender-v15/out/RefRenderV15.dll');

export const hasRefrenderV15 = (): boolean => existsSync(DLL) && dotnetBin() !== undefined;

const cache = new Map<string, Buffer>();

function run(mode: 'render' | 'wide' | 'script' | 'save' | 'isamp' | 'wavout', akpPath: string): Buffer {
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

/** V1.5 `ExeCreator.BuildImportedSamples` — the `Isamp.raw` bytes the exe embeds for `akpPath`. */
export function refIsampV15(akpPath: string): Uint8Array {
  return new Uint8Array(run('isamp', akpPath));
}

/** V1.5 `Wav.WriteInstrument` for each of the 31 instruments (the .wav "Save actual sample" writes). */
export function refWavOutV15(akpPath: string): Uint8Array[] {
  const buf = run('wavout', akpPath);
  const res: Uint8Array[] = [];
  let o = 0;
  for (let i = 0; i < 31; i++) {
    const len = buf.readInt32LE(o); o += 4;
    res.push(new Uint8Array(buf.subarray(o, o + len)).slice()); o += len;
  }
  return res;
}

/** What a V1.5 module writer returns: the bytes, or its PatchFormatException message. */
export type RefModule = { ok: true; bytes: Uint8Array } | { ok: false; error: string };

function runModule(mode: 'mod' | 'xm', akpPath: string, srcPath?: string): RefModule {
  const args = [DLL, mode, akpPath, ...(srcPath ? [srcPath] : [])];
  try {
    const out = execFileSync(dotnetBin()!, args, {
      maxBuffer: 256 * 1024 * 1024,
      env: { ...process.env, DOTNET_CLI_TELEMETRY_OPTOUT: '1', DOTNET_NOLOGO: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { ok: true, bytes: new Uint8Array(out) };
  } catch (e) {
    const err = e as { status?: number; stdout?: Buffer };
    const text = err.stdout?.toString('utf8') ?? '';
    if (err.status === 3 && text.startsWith('ERROR ')) return { ok: false, error: text.slice(6) };
    throw e;
  }
}

/** V1.5 `ModFile.WithSamples(src, patch, renderer)` — "Export samples to amiga mod" (new when no src). */
export const refModV15 = (akpPath: string, srcPath?: string): RefModule => runModule('mod', akpPath, srcPath);

/** V1.5 `XmFile.WithSamples(src, patch, RenderWide, …)` — "Export samples to XM" (new when no src). */
export const refXmV15 = (akpPath: string, srcPath?: string): RefModule => runModule('xm', akpPath, srcPath);

/** V1.5 `Wav.Read(file).Data`: what V1.5's *Import sample* stores for a WAV file. */
export function refWavV15(wavPath: string): Int8Array {
  const out = execFileSync(dotnetBin()!, [DLL, 'wav', wavPath], {
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, DOTNET_CLI_TELEMETRY_OPTOUT: '1', DOTNET_NOLOGO: '1' },
  });
  return new Int8Array(out.buffer, out.byteOffset, out.length).slice();
}

/** One input as the REAL V1.5 `Adpcm` codes it (`RefRenderV15 adpcm`). */
export interface RefAdpcm {
  /** `Adpcm.Encode(data, length)`: (length + 1) / 2 packed bytes, high nibble first. */
  packed: Uint8Array;
  /** `Adpcm.Decode(packed, length)`: the 8-bit samples the renderer plays. */
  decoded: Int8Array;
  /** `Adpcm.DecodeWide(packed, length)`: the 16-bit decoder values. */
  wide: Int16Array;
}

/** V1.5 `Adpcm.Encode` / `Decode` / `DecodeWide` for each 8-bit input. */
export function refAdpcmV15(inputs: readonly Int8Array[]): RefAdpcm[] {
  const dir = mkdtempSync(join(tmpdir(), 'funklang-adpcm-'));
  const path = join(dir, 'cases.bin');
  const total = inputs.reduce((n, d) => n + 4 + d.length, 4);
  const inBuf = Buffer.alloc(total);
  let o = 0;
  inBuf.writeInt32LE(inputs.length, o); o += 4;
  for (const d of inputs) {
    inBuf.writeInt32LE(d.length, o); o += 4;
    Buffer.from(d.buffer, d.byteOffset, d.length).copy(inBuf, o); o += d.length;
  }
  writeFileSync(path, inBuf);
  const buf = execFileSync(dotnetBin()!, [DLL, 'adpcm', path], {
    maxBuffer: 1024 * 1024 * 1024,
    env: { ...process.env, DOTNET_CLI_TELEMETRY_OPTOUT: '1', DOTNET_NOLOGO: '1' },
  });
  const out: RefAdpcm[] = [];
  o = 0;
  for (const d of inputs) {
    const n = buf.readInt32LE(o); o += 4;
    const packed = new Uint8Array(buf.subarray(o, o + n)).slice(); o += n;
    const decoded = new Int8Array(buf.subarray(o, o + d.length)).slice(); o += d.length;
    const wide = new Int16Array(d.length);
    for (let i = 0; i < d.length; i++) wide[i] = buf.readInt16LE(o + 2 * i);
    o += 2 * d.length;
    out.push({ packed, decoded, wide });
  }
  return out;
}

/**
 * The V1.5-written file-format fixtures (`RefRenderV15 make-fixtures`, written by
 * `npm run oracle:build`) with the given extension, sorted; [] when absent.
 */
export function v15FormatFixtures(ext: '.akp' | '.aki'): string[] {
  const dir = v15FormatFixturesDir();
  return existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(ext)).sort().map((f) => join(dir, f)) : [];
}

/** One formula as the REAL V1.5 `Bytebeat` sees it (`RefRenderV15 bytebeat`). */
export interface RefBytebeat {
  ok: boolean;
  /** ok: the parsed tree in prefix form after constant folding, e.g. `(Mul t (Or (Shr t #5) (Shr t #8)))`; else the TryParse error. */
  text: string;
  /** `Bytebeat.Compact(formula)`. */
  compact: string;
  /** ok: `Bytebeat.Eval` for t = 0..65535. */
  evals?: Uint16Array;
}

/** V1.5 `Bytebeat.TryParse` / `Eval` / `Compact` for each formula. */
export function refBytebeatV15(formulas: readonly string[]): RefBytebeat[] {
  const dir = mkdtempSync(join(tmpdir(), 'funklang-bb-'));
  const path = join(dir, 'formulas.json');
  writeFileSync(path, JSON.stringify(formulas), 'utf8');
  const buf = execFileSync(dotnetBin()!, [DLL, 'bytebeat', path], {
    maxBuffer: 1024 * 1024 * 1024,
    env: { ...process.env, DOTNET_CLI_TELEMETRY_OPTOUT: '1', DOTNET_NOLOGO: '1' },
  });
  const out: RefBytebeat[] = [];
  let o = 0;
  const str = (): string => { const n = buf.readInt32LE(o); o += 4; const s = buf.subarray(o, o + n).toString('utf8'); o += n; return s; };
  for (let k = 0; k < formulas.length; k++) {
    const ok = buf.readInt32LE(o) === 1; o += 4;
    const text = str();
    const compact = str();
    if (ok) {
      const evals = new Uint16Array(65536);
      for (let t = 0; t < 65536; t++) evals[t] = buf.readUInt16LE(o + 2 * t);
      o += 2 * 65536;
      out.push({ ok, text, compact, evals });
    } else out.push({ ok, text, compact });
  }
  return out;
}
