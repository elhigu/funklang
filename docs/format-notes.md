# .akp / .aki File Format Notes

Verified against the decompiled `AmigaKlangGUI.Form1` (ilspycmd) — specifically the
`toolStripMenuItemSavePatch_Click` writer (~line 4549) and the
`toolStripMenuItemLoadPatch_Click` reader (~line 4605) in `/tmp/form1.cs`.

All multi-byte fields are little-endian (.NET `BinaryReader`/`BinaryWriter` default).
Strings are written via `BinaryWriter.Write(string)` — that is, a 7-bit-encoded
length prefix (LEB128, 1 byte for lengths < 128) followed by the UTF-8 bytes.

## High-level structure (.akp — whole patch)

```
+----------------------------------------+
| MAGIC : Int32 = 47110815 (0x02CEDA9F)  |
+----------------------------------------+
| INSTRUMENTS : 31 entries               |
|   each = NAME (LEB128+UTF8)            |
|        + samplelength (Int32)          |
|        + 20 SLOTS                      |
+----------------------------------------+
| IMPORTED_SAMPLES : 8 entries  (opt.)   |  (only if stream.Position < stream.Length)
|   each = NAME (LEB128+UTF8)            |
|        + importedlength (Int32)        |
|        + importedlength bytes (UInt8)  |
+----------------------------------------+
| V1.5 SECTIONS (opt., any number)       |  tag Int32 + version Int32 (1) + payload
+----------------------------------------+
```

Notes:
- Instrument count is **31** (fixed).
- Slot count per instrument is **20** (fixed).
- Imported sample count is **8** (not 9 — the save loop is `for (int k = 0; k < 8; k++)`).
- The imported-samples block is **optional** on load: the reader only consumes it if
  `stream.Position != stream.Length` after the 31 instruments. Saver always writes it.

## AmigaKlang V1.5 sections

AmigaKlang V1.5 (`AmigaKlang.Core/PatchFile.cs`) appends tagged sections after the
legacy imports. Tags are LE Int32; each is followed by an Int32 version (1).

| tag | Int32 | payload |
|-----|-------|---------|
| `AKSQ` | 1364413249 | 16 patterns × { speed UInt8, 16 rows × 4 tracks × { note, instrument, volume } UInt8 } |
| `AKIM` | 1296649025 | 12 ADPCM flags (Boolean = 1 byte), then imports 9–12 in the legacy import layout |
| `AKBB` | 1111640897 | Int32 count, then count × { instrument UInt8, slot UInt8, formula string } |
| `AKTX` | 1481919297 | the exe text (string) |

- **Written only when needed, in this order:** `AKSQ` when any pattern differs
  from the default (speed 6, all cells 0); `AKIM` when an import with data is
  flagged ADPCM, or slot 9–12 has data or a name other than `Sample_<n>`; `AKBB`
  when an instrument has a bytebeat (op 26) in slots 1–16 — one entry per
  bytebeat slot; `AKTX` when the text differs from
  `"AmigaKlang - (c) Virgill\nLeft mouse button quits."`.
- **Read in any order.** An unknown tag (`Error, unknown data after the imported
  samples`) or a version above 1 (`This patch needs a newer AmigaKlang`) is an error.
- **Load clamps patterns:** speed to 1..31; a note above 36 or an instrument above
  31 becomes 0; volume is capped at 64. Formula entries outside 31 instruments ×
  16 slots are dropped.
- Empty import slots are named `Sample_<n>` (V1.5 `Patch.DefaultImportName`),
  also when a file has no import block.

## Slot layout — exact field order (62 bytes per slot)

This is the on-disk order as read by `toolStripMenuItemLoadPatch_Click`:

```
offset  size  type    field
------  ----  ------  -----------------------------
   +0     4   Int32   arrayvar          (outVar)
   +4     4   Int32   arrayfunction     (fn)
   +8     1   UInt8   arrayinstance
   +9     2   Int16   arrayfrequency
  +11     2   Int16   arrayfrequencyval
  +13     1   UInt8   arraygain
  +14     1   UInt8   arraygainval
  +15     1   UInt8   arraywidth
  +16     1   UInt8   arraywidthval
  +17     2   Int16   arrayval1
  +19     2   Int16   arrayval1value
  +21     2   Int16   arrayval2
  +23     2   Int16   arrayval2value
  +25     4   Int32   loopoffset        (per-instrument, re-written every slot)
  +29     4   Int32   looplength        (per-instrument, re-written every slot)
------  ----
  =33 bytes per slot
```

Important quirks:
- `arrayinstance` **is** on disk (UInt8) — at offset +8, right after `fn`.
- `arraygain`, `arraygainval` **are** on disk (UInt8 pair) — at +13/+14. The clone
  op must include them.
- `arraywidth`, `arraywidthval` **are** on disk (UInt8 pair) — at +15/+16.
- `loopoffset` and `looplength` are per-instrument scalars but the code writes/reads
  them **inside the slot loop**, so they appear 20 times per instrument. The last
  value written wins on load. Faithful reimplementations must preserve this layout.

Per-instrument size:
- name: 1+N bytes
- samplelength: 4 bytes
- 20 slots × 33 bytes = 660 bytes
- total (excluding name): 664 bytes

## Single-instrument file (.aki)

Same slot layout. Header differs:

```
MAGIC : Int32 = 47110816  (0x02CEDAA0)
samplelength : Int32
20 SLOTS (same 33-byte layout as above)
```

The body is **668 bytes**: 4 (magic) + 4 (samplelength) + 20*33 (slots). No
instrument name is stored in .aki — the name is taken from the filename (without
extension).

AmigaKlang V1.5 (`SaveInstrument` / `LoadInstrument`) may append an `AKBB` section
(same layout as in `.akp`) when the instrument has a bytebeat slot; the instrument
byte is the instrument's index in the saving patch and is ignored on load. The
loader rejects files shorter than 668 bytes, and any tail that does not start with
the `AKBB` tag.
