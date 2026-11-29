# The funklang `.bin` — format & how it's built

The **CODE** export panel produces a raw m68k binary (the ~2 KB file, e.g.
`testing-patch.bin` = 2024 bytes). This is the **asm path**: the byte-exact
reimplementation of *Aklang2Asm V1.23 by Dan/Lemon* (shipped with AmigaKlang V1.5), assembled with vasm. It is
the same routine the original tool's **Export ASM Source** writes (AmigaKlang
V1.5 no longer has the old gcc-compiled "Export Amiga Binary" route).

## What the bytes are

A single position-independent routine, **`AK_Generate`**, followed by its data
tables (`AK_Vars`, sample-length table, decay/chord tables, work offsets, etc.).
There is **no header, no relocation table, no hunk** — it is the literal machine
code+data, ready to `incbin` and call. Position independence comes from the very
first instruction:

```
AK_Generate:
        lea     AK_Vars(pc),a5      ; all state addressed PC-relative via a5
```

So you may place the blob at any address and `jsr` to its first byte.

### Calling convention (from the Aklang2Asm header)

Set these registers, then `jsr AK_Generate` (offset 0 of the blob):

| Reg | Meaning |
|-----|---------|
| `a0` | Sample Buffer start address (output; the rendered samples land here) |
| `a1` | temporary work buffer of `AK_TMP_LEN` bytes (an `equ` in the generated asm; freeable after rendering) |
| `a2` | External samples address (need not be chip RAM; freeable after rendering) |
| `a3` | Rendering-progress address (see modes below) |

Progress reporting is controlled by two `equ`s emitted into the asm:

- `AK_USE_PROGRESS equ 1` — enable writing progress to `(a3)`
- `AK_FINE_PROGRESS equ 0` — progress is a **byte** = current instrument number
- `AK_FINE_PROGRESS equ 1` — progress is a **long** = current sample byte

Also emitted as `equ`s for buffer sizing: `AK_FINE_PROGRESS_LEN`, `AK_SMP_LEN`
(total bytes of all 31 internal samples), `AK_EXT_SMP_LEN` (external samples).

### The external sample data (`Isamp.raw`)

The imported samples are **not** inside the `.bin`; `a2` must point at them. The
EXPORT panel offers them as **`Isamp.raw`** (only when the patch has imports) —
the same bytes AmigaKlang V1.5 writes for its exe build
(`ExeCreator.BuildImportedSamples`), `AK_EXT_SMP_LEN` bytes long:

1. every **non-ADPCM** import, in slot order (1–12), **delta-coded** with one
   running delta across all of them (`out[i] = s[i] − s[i−1]`, mod 256, starting
   from 0). `AK_Generate` undoes this in place (`.DeltaLoop`), so the buffer must
   be writable and is changed by the call;
2. then every **ADPCM** import's packed data, in slot order: (n + 1) / 2 bytes,
   two 4-bit nibbles per byte, high nibble first (V1.5 `Adpcm.Encode`). These are
   decoded on the fly while rendering (`AK_AdpcmNext`), not in place.

Without ADPCM imports, slot k's data starts at the sum of the lengths before it
(the `.ExtSmpAdrLoop`); with any ADPCM import, aklang2asm 1.23 writes each used
slot's offset into `AK_ExtSmpAddr` explicitly (`lea off(a2),a6`). The data need
not be in chip RAM and can be freed once rendering is done:

```
        lea     samples,a0          ; AK_SMP_LEN bytes, chip RAM
        lea     work,a1             ; AK_TMP_LEN bytes
        lea     Isamp,a2            ; the external samples
        lea     progress,a3
        jsr     AK_Generate
        ...
Isamp:  incbin  "Isamp.raw"
```

## How it's compiled (toolchain)

```
patch (.akp)
  │  emitAkGenerate()          src/asm/akgen/  — byte-exact TS port of Aklang2Asm V1.23
  ▼
m68k assembly (Motorola syntax, the AK_Generate routine + data)
  │  vasm  (vasmm68k_mot, vasm 2.0e)  -Fbin
  ▼
raw .bin
```

- **`emitAkGenerate`** (`src/asm/akgen/`) reproduces Aklang2Asm's output
  byte-for-byte. Verified: all 24 ops and 14/14 oracle-accepted real patches
  assemble to **identical bytes** vs the real `aklang2asm.exe` (re-checked under
  `mono`). CI freezes the oracle bytes (`tests/asm/akgen/`) so this holds without
  needing mono in CI.
- **vasm** runs in the browser as WebAssembly (`src/asm/vasm/vasm-m68k.{mjs,wasm}`,
  vasm 2.0e Emscripten build). `assembleM68k(src, {format:'bin'})` →
  raw bytes. The same pipeline is wrapped by `assembleBin(patch)` in
  `src/asm/assemble-bin.ts`.
- Output format is vasm **`-Fbin`** (raw binary). vasm can also emit Amiga hunk
  with `-Fhunk` if a linkable object is ever needed; the export uses raw.

### Native equivalent (no browser)

Identical result outside the browser:

```sh
# 1. patch → Dan-script → asm  (the author's tool, .NET, run under mono)
mono exe_creator/aklang2asm.exe script.txt exemusic.asm -pf
# 2. asm → raw bin
vasmm68k_mot -Fbin -o exemusic.bin exemusic.asm
```

`emitDanScript(patch)` (`src/codegen/emit-inst.ts`) produces `script.txt`. The
harness `groundtruth/harness/asm-bin.ts` (`npm run asm:bin`) automates exactly this
as the live oracle.

