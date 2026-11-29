// funklang/src/codegen/loop-norm.ts
// AmigaKlang V1.5 `Patch.NormalizeLoop` (AmigaKlang.Core/Patch.cs): the loop
// offset is rounded UP to even and clamped to 0..(sampleLength-2) (even); the
// loop length is always sampleLength - offset. V1.5 applies it to every
// instrument on load (PatchFile.LoadPatch → CheckLoopParams) and on every edit.
export function normalizeLoop(sampleLength: number, loopOffset: number): { off: number; len: number } {
  const sl = sampleLength | 0;
  const max = Math.max(0, sl - 2) & ~1;
  const rounded = (Math.max(0, loopOffset | 0) + 1) & ~1;
  const off = Math.min(Math.max(rounded, 0), max);
  return { off, len: sl - off };
}
