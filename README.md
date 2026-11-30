# funklang

**A browser reimplementation of AmigaKlang — design Commodore Amiga synth
instruments in the browser and export the real, byte-identical Amiga code.**

🎛️ **Live: https://funklang.mkael.net**

AmigaKlang (by Jochen "Virgill" Feldkötter) is a demoscene tool that renders
instrument samples *with code* instead of storing them — saving precious memory in
Amiga demos and intros. funklang is a from-scratch, fully client-side
reimplementation of its editor and code generator: everything (audio preview, m68k
assembly, the final `.bin`) runs in the browser, no server and no toolchain.

It is faithful where it counts: the audio engine matches the current AmigaKlang
(V1.5) **sample-for-sample**, and the exported `.bin` matches its generator
(`Aklang2Asm` 1.23) **byte-for-byte**.

## What it does

- **Edit instruments** — up to 31 instruments, each a chain of *phases* (operators:
  oscillators, envelopes, filters, FX, cross-instrument clone/chordgen…). Live
  knobs, drag-to-reorder, per-note audition, undo/redo, autosave, `.akp`/`.aki`
  load & save.
- **Hear it instantly** — a bit-exact reimplementation of the AmigaKlang rendering
  core plays your instrument as you tweak it.
- **Export real Amiga code** — the **CODE** button generates, entirely in-browser:
  - the m68k **`.asm`** (`AK_Generate` routine), and
  - the exact Amiga **`.bin`**, with its exact byte size,
  - the instruments as portable **C** (see below), and
  - the rendered samples as **WAV**, **XM** (16 bit) or **ProTracker `.mod`** —
    new, or written into a module you upload (its song is kept), byte-identical
    to AmigaKlang V1.5's exports — plus a **test `.mod`** that plays every
    instrument in turn at C-3 (compare it by ear with the original AmigaKlang's
    *Export Amiga Exe* of the same `.mod`).
- **Know the size exactly** — the footer shows the patch's *real* assembled `.bin`
  byte count (not an estimate); click it for a per-phase breakdown of what each
  phase costs.

## The `.bin` format (and how to use it)

The exported `.bin` is a single **position-independent m68k routine, `AK_Generate`**,
followed by its data tables — raw bytes, no header, no relocation. Drop it into your
demo with `incbin` and call it. Set these registers and `jsr` to offset 0:

| Reg | Meaning |
|-----|---------|
| `a0` | sample buffer start (output) |
| `a1` | temporary work buffer of `AK_TMP_LEN` bytes (the `equ` at the top of the `.asm`; freeable after rendering) |
| `a2` | external samples address (used when the patch has imported samples — EXPORT offers them as `Isamp.raw`) |
| `a3` | rendering-progress address |

It's the same blob the original tool's **Export ASM** route produces (the author's
`Aklang2Asm`), assembled with vasm. Full details, including the progress modes, are
in **[docs/bin-format.md](docs/bin-format.md)**.

EXPORT also offers AmigaKlang V1.5's two other asm sources, as text: `exemusic16.asm`
(`Aklang2Asm -unz`: 16-bit samples, one routine per instrument, for Platon42's UNZ player)
and `arcmusic.asm` (`Aklang2Asm -arm`: ARM code for the Acorn Archimedes), both identical
to `Aklang2Asm` 1.23's.

## The C export

**⬇ C (.zip)** is the patch as portable C99, to use the instruments on other platforms
(AmigaKlang V1.5 itself has no C export; this is funklang's). Compiled with any C
compiler it renders every instrument **sample for sample like AmigaKlang V1.5** —
`tests/codegen/c-export-native.test.ts` compiles it with the host gcc for every
corpus, V1.5 and example patch (plus random ones) and compares against funklang's
engine and the real V1.5 renderer. The files keep the layout of the original
AmigaKlang V1.00 C framework (`exe_creator`):

| File | What |
|------|------|
| `Inst.h` | per instrument `if (instrument == k) { vN = op(args); }` (also downloadable alone) |
| `Ilen.h`, `Iset.h` | lengths, loops, names, import sizes |
| `synthnodes.h` | the synth functions, derived from Virgill's and updated to V1.5 |
| `synth.c` | `synth(ModAdr, ImpAdr, progress)`: renders all instruments into `gen_length` bytes |
| `main.c`, `Makefile` | host program: `make && ./render` writes each instrument's `.raw` and V1.5's `.wav` |
| `Isamp.raw` | the imported samples (V1.5's file), when the patch has some |

Only the vocoder (unsupported in funklang) is refused.

## Limitations

- **Samples are imported in the browser** (SAMPLES in the top menu: any audio the
  browser decodes, or WAV / RAW read like AmigaKlang V1.5), but funklang only
  resamples, trims and converts to 8-bit — there is no sample editor (no
  normalise, fades, filters or recording).
- The Amiga `.exe` (Shrinkler-packed executable music) and Atari `.prg` export routes
  of the original tool are out of scope; funklang focuses on the demo `.bin`.

## Bugs & feedback

funklang is a young reimplementation, so **bug reports and feature requests are very
welcome** — please open an issue:
**<https://github.com/elhigu/funklang/issues>**

Especially valuable are cases where funklang **doesn't match the original AmigaKlang** —
a patch that sounds different, or an exported `.asm` / `.bin` that differs from what the
real tool produces. The audio engine aims to be sample-for-sample and the assembly
byte-for-byte against `Aklang2Asm`, so *any* such mismatch is a bug worth reporting —
ideally with the `.akp` attached so it can be reproduced.

It's also very likely there are **browser incompatibilities** and rough edges in
**responsiveness and mobile / touch-screen support** that still need fine-tuning. Reports
here help a lot — please include your browser, OS, and (for touch issues) the device.

## Development

```sh
npm install
npm run dev          # Vite dev server
npm test             # Vitest: unit + bit-exact DSP + byte-exact asm
npm run typecheck    # tsc --noEmit (strict)
npm run build        # production build (bundles the vasm-WASM size worker)
./deploy.sh "msg"    # build + publish to funklang.mkael.net
```

Architecture and module map: **[docs/architecture.md](docs/architecture.md)**.
Contributor/agent conventions (incl. the release process): **[AGENTS.md](AGENTS.md)**.
Version history: **[CHANGELOG.md](CHANGELOG.md)**.

## Credits

funklang stands entirely on the shoulders of the AmigaKlang ecosystem and its
authors. All synthesis design, the `.bin` format, and the code-generation approach
are theirs; funklang is a reimplementation, not original synth research. Full
attribution and third-party terms (incl. the bundled vasm/Emscripten) are in
**[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)**.

- **AmigaKlang & AmigaKlang GUI** — Jochen **"Virgill" Feldkötter**
  (Alcatraz / Haujobb / Maniacs of Noise). The synth, the editor, the rendering core.
- **4Klang** — **Gopher** / Alcatraz — the "big brother" modular-synth lineage
  AmigaKlang follows.
- **Aklang2Asm** — **Dan / Lemon** — the patch→m68k-asm generator that
  `src/asm/akgen/` reproduces byte-for-byte, including its 16-bit `-unz` output (for
  **Platon42**'s UNZ player) and its `-arm` output.
- **ArchieKlang** — **kieran / Bitshifters** — the Acorn Archimedes ARM code generator
  (akp2arc.py, https://github.com/kieranhj/archieklang) behind Aklang2Asm's `-arm`.
- **Shrinkler** — **Blueberry** — the executable cruncher used by the original tool.
- **LSP & STrinkler (Atari playback)** — **Leonard / Oxygene**.
- Thanks credited by the original tool: Hellfire, Bartman, Antiriad, Leonard, and the
  tips crew (Soundy, H0ffman, Bifat, Stingray, Aceman, Juice, Tecon).
- **Example patches and songs** (LOAD EXAMPLE; EXPORT → example song) — AmigaKlang's example patches and songs by Virgill, JosSs, Juice,
  Nah-Kolor (Magnar & Curt Cool), Tecon, Teo, Virgill & Assassin and Virgill & Maze, bundled
  in `public/examples/patches/` with permission.
- **vasm** (m68k assembler, compiled here to WebAssembly without any modifications) — **Volker Barthelmann &
  Frank Wille**.

### Links

- Live app: https://funklang.mkael.net
- AmigaKlang Pouët: https://www.pouet.net/prod.php?which=85351
- Published site repo: https://github.com/elhigu/funklang.mkael.net

funklang reimplementation by **Mikael Lepistö** (elhigu / funktion).
AmigaKlang © Jochen "Virgill" Feldkötter.
