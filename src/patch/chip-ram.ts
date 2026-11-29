// src/patch/chip-ram.ts
//
// Exact resident (play-time) chip-RAM usage of a patch, mirroring the AllocMem
// calls in exe_creator/main-executable.c:479-481. All MEMF_CHIP. The transient
// 24*2048*2 precalc work buffer is intentionally excluded: it is freed before
// playback and assumed to fit.
import type { Patch } from './types';
import { totalStoredImportLength } from './queries';

/** Empty ProTracker module template: 1084-byte header + one 1024-byte pattern. */
export const MOD_LENGTH_EMPTY = 1084 + 1024; // 2108

export interface ChipUsage {
  /** Σ generated-sample bytes (allocation stride = sampleLength per instrument). */
  sampleBytes: number;
  /** Σ imported-sample bytes stored in the exe (V1.5 `TotalStoredImportLength`: ADPCM counts half). */
  importBytes: number;
  /** Empty ProTracker module template bytes. */
  modBytes: number;
  /** Total resident chip-RAM. */
  residentTotal: number;
}

export function chipUsage(patch: Patch, modLengthEmpty: number = MOD_LENGTH_EMPTY): ChipUsage {
  let sampleBytes = 0;
  for (const ins of patch.instruments) {
    sampleBytes += Math.max(0, ins.sampleLength | 0);
  }
  const importBytes = totalStoredImportLength(patch);
  const modBytes = modLengthEmpty | 0;
  return { sampleBytes, importBytes, modBytes, residentTotal: sampleBytes + importBytes + modBytes };
}
