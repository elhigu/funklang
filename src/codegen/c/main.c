/*
 * main.c -- funklang C export host renderer (portable C99).
 *
 *   cc -O2 -o render main.c
 *   ./render [-o DIR] [-i Isamp.raw]
 *
 * Renders the patch like AmigaKlang V1.5 and writes, per instrument,
 *   "AmigaKlang NN name.raw"  the 8-bit signed Amiga sample (every instrument with samples)
 *   "AmigaKlang NN name.wav"  V1.5's "Export all WAVs" file (instruments longer than 2 samples):
 *                             8-bit mono at 16574 Hz (C-3), the loop in a smpl chunk
 * NN is the instrument number in hex (01..1F).
 */
#include <stdio.h>
#include <stdlib.h>
#include "synth.c"

#define WAV_RATE 16574L      /* V1.5 Wav.ExportRate: Paula C-3 */
#define WAV_PERIOD_NS 60335L /* round(1e9 / WAV_RATE) */

static void put16(FILE *f, long v) { fputc((int)(v & 0xFF), f); fputc((int)((v >> 8) & 0xFF), f); }
static void put32(FILE *f, long v) { put16(f, v & 0xFFFF); put16(f, (v >> 16) & 0xFFFF); }
static void tag(FILE *f, const char *t) { fwrite(t, 1, 4, f); }

/* V1.5 Patch.NormalizeLoop: the loop start the WAV's smpl chunk gets. */
static long loop_start(long length, long offset) {
	long max = (length - 2 > 0 ? length - 2 : 0) & ~1L;
	long rounded = ((offset > 0 ? offset : 0) + 1) & ~1L;
	return rounded < max ? rounded : max;
}

/* V1.5 Wav.Write. */
static int write_wav(const char *path, const BYTE *smp, long length, long loop) {
	long padded = length + (length & 1), i, k;
	int has_loop = loop >= 0 && loop < length;
	long smpl = has_loop ? 60 : 0;
	FILE *f = fopen(path, "wb");
	if (!f) return 0;
	tag(f, "RIFF"); put32(f, 36 + padded + (has_loop ? 8 + smpl : 0));
	tag(f, "WAVE"); tag(f, "fmt "); put32(f, 16);
	put16(f, 1); put16(f, 1); put32(f, WAV_RATE); put32(f, WAV_RATE); put16(f, 1); put16(f, 8);
	tag(f, "data"); put32(f, length);
	for (i = 0; i < length; i++) fputc((smp[i] + 128) & 0xFF, f);
	if (length & 1) fputc(0, f);
	if (has_loop) {
		long fields[15] = { 0, 0, WAV_PERIOD_NS, 60, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0 };
		fields[11] = loop; fields[12] = length - 1;
		tag(f, "smpl"); put32(f, smpl);
		for (k = 0; k < 15; k++) put32(f, fields[k]);
	}
	return fclose(f) == 0;
}

static int write_raw(const char *path, const BYTE *smp, long length) {
	FILE *f = fopen(path, "wb");
	if (!f) return 0;
	if (length > 0 && fwrite(smp, 1, (size_t)length, f) != (size_t)length) { fclose(f); return 0; }
	return fclose(f) == 0;
}

/* "DIR/AmigaKlang NN name.ext", with V1.5's SafeFileName ("<>|:*?\/ and controls -> _). */
static void file_name(char *out, size_t cap, const char *dir, int k, const char *ext) {
	char name[512];
	size_t i;
	snprintf(name, sizeof name, "%s", InstName[k] ? InstName[k] : "");
	for (i = 0; name[i]; i++) {
		unsigned char c = (unsigned char)name[i];
		if (c < 0x20 || strchr("\"<>|:*?\\/", c)) name[i] = '_';
	}
	snprintf(out, cap, "%s/AmigaKlang %02X %s.%s", dir, k + 1, name, ext);
}

int main(int argc, char **argv) {
	const char *dir = ".", *isamp = "Isamp.raw";
	char path[1024];
	BYTE *mod;
	UBYTE *imp;
	int a, k, failed = 0;

	for (a = 1; a < argc; a++) {
		if (strcmp(argv[a], "-o") == 0 && a + 1 < argc) dir = argv[++a];
		else if (strcmp(argv[a], "-i") == 0 && a + 1 < argc) isamp = argv[++a];
		else { fprintf(stderr, "usage: %s [-o DIR] [-i Isamp.raw]\n", argv[0]); return 2; }
	}
	mod = (BYTE *)calloc((size_t)gen_length + 1, 1);
	imp = (UBYTE *)calloc((size_t)imp_length + 1, 1);
	if (!mod || !imp) { fprintf(stderr, "out of memory\n"); return 1; }
	if (imp_length > 0) {
		FILE *f = fopen(isamp, "rb");
		size_t got = f ? fread(imp, 1, (size_t)imp_length, f) : 0;
		if (f) fclose(f);
		if (got != (size_t)imp_length) {
			fprintf(stderr, "%s: need the %ld bytes of imported samples (use -i)\n", isamp, (long)imp_length);
			return 1;
		}
	}

	synth(mod, imp, NULL);

	for (k = 0; k < numinstruments; k++) {
		long len = SmpLength[k];
		if (len <= 0) continue;
		file_name(path, sizeof path, dir, k, "raw");
		if (!write_raw(path, BaseAdr[k], len)) { perror(path); failed = 1; }
		if (len <= 2) continue;
		file_name(path, sizeof path, dir, k, "wav");
		if (!write_wav(path, BaseAdr[k], len,
			samplename_flag[k] == 'l' ? loop_start(len, repeat_offset[k]) : -1)) { perror(path); failed = 1; }
	}
	free(mod);
	free(imp);
	return failed;
}
