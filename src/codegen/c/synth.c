/*
 * synth.c -- renders every instrument of the patch, exactly like AmigaKlang V1.5
 * (funklang C export). The counterpart of synth() in AmigaKlang V1.00's
 * exe_creator/main-binary.c, with V1.5's whole-patch pass:
 *   - instruments render in order 0..numinstruments-1, each for exactly
 *     SmpLength samples, sample = (BYTE)(v1 >> 8);
 *   - the noise generator is seeded once per pass, the delay / comb write
 *     positions run on from instrument to instrument;
 *   - clone / chordgen read instruments rendered earlier (a later one reads
 *     silence, the instrument itself the samples written so far);
 *   - the loop generator runs after its instrument.
 *
 * synth(ModAdr, ImpAdr, progress):
 *   ModAdr   gen_length bytes (Iset.h); every instrument's 8-bit sample, one
 *            after the other (BaseAdr[k], SmpLength[k] after the call)
 *   ImpAdr   the imp_length bytes of Isamp.raw (unused when imp_length is 0)
 *   progress optional; receives the instrument being rendered
 */
#include "Iset.h"
#include "synthnodes.h"

int SmpLength[31];
int repeat_offset[31];
int repeat_length[31];
UBYTE samplename_flag[31];
const char *InstName[31];
int ImpLength[12];
UBYTE ImpAdpcm[12];
BYTE *BaseAdr[32];
const BYTE *BaseImpAdr[12];

static BYTE ImpPlay[imp_play_length + 1]; /* the decoded imports */

static void synth_imports(const UBYTE *src) {
	BYTE *slot[12], *dst = ImpPlay;
	long n = 0;
	UBYTE last = 0;
	int k, i;
	for (k = 0; k < 12; k++) { slot[k] = dst; BaseImpAdr[k] = dst; dst += ImpLength[k]; }
	for (k = 0; k < 12; k++) {       /* delta-coded, one running delta */
		if (ImpAdpcm[k]) continue;
		for (i = 0; i < ImpLength[k]; i++) {
			last = (UBYTE)((last + src[n++]) & 0xFF);
			slot[k][i] = (BYTE)sb8(last);
		}
	}
	for (k = 0; k < 12; k++) {       /* then the ADPCM data */
		if (!ImpAdpcm[k]) continue;
		adpcm_decode(src + n, ImpLength[k], slot[k]);
		n += (ImpLength[k] + 1) / 2;
	}
}

void synth(void *ModAdr, const void *ImpAdr, char *progress) {
	int instrument, smp, k;
	short v0, v1, v2, v3, v4;

	#include "Ilen.h"

	BaseAdr[0] = (BYTE *)ModAdr;
	for (k = 0; k < 31; k++) BaseAdr[k + 1] = BaseAdr[k] + SmpLength[k];
	if (gen_length > 0) memset(ModAdr, 0, (size_t)gen_length);
	synth_imports((const UBYTE *)ImpAdr);
	klang_seed_noise();

	for (instrument = 0; instrument < numinstruments; instrument++) {
		if (progress) *progress = (char)instrument;
		if (SmpLength[instrument] <= 0) continue;
		clr_buf();
		v0 = 0; v1 = 0; v2 = 0; v3 = 0; v4 = 0;
		for (smp = 0; smp < SmpLength[instrument]; smp++) {
			#include "Inst.h"
			BaseAdr[instrument][smp] = (BYTE)sb8(v1 >> 8);
		}
		if (samplename_flag[instrument] == 'l')
			loopgen(BaseAdr[instrument], SmpLength[instrument], repeat_offset[instrument], repeat_length[instrument]);
	}
	(void)v0; (void)v2; (void)v3; (void)v4;
}
