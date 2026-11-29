/*
 * synthnodes.h -- the AmigaKlang synth functions, AmigaKlang V1.5 edition
 * (funklang C export).
 *
 * Derived from synthnodes.h of AmigaKlang V1.00 (exe_creator) by
 * Jochen "Virgill" Feldkoetter, with Dan/Lemon's sample & hold. funklang
 * (Mikael Lepistoe) updated it to sound exactly like the AmigaKlang V1.5
 * renderer (AmigaKlang.Core Dsp.cs / Renderer.cs), verified sample for sample
 * by compiling it natively against funklang's bit-exact engine. The synthesis
 * design is Virgill's.
 *
 * Changes against V1.00:
 *   - plain C99: no GNU nested functions (include it at file scope), all state
 *     here, 32-bit maths that wraps exactly where V1.5 wraps;
 *   - V1.5's decay table; enva / envd take their numbers as literals;
 *   - onepole_flt: unsigned cutoff, mode 1 clamped;
 *   - the delay / comb write positions (dci / cfi) and the noise generator run
 *     on from instrument to instrument (clr_buf leaves them; synth() seeds the
 *     noise once per pass);
 *   - dly_cyc has its own lines; a reverb has its own 8-comb bank (16 + slot*8);
 *   - chordgen: a voice at or past the end of its source is silent;
 *   - clone (16.16 phase, transpose, forward / reverse / hold) is a function;
 *   - imported_sample, the Sample Mixer (op 25) and bytebeat (op 26);
 *   - the V1.5 loop generator (crossfade min(loop length, loop offset) long,
 *     ending at the loop end);
 *   - V1.5's sample & hold (the counter form of Dsp.sh).
 *
 * Assumes what every mainstream compiler does: int of 32 bits or more, two's
 * complement, and >> of a negative value shifting arithmetically.
 */
#ifndef KLANG_SYNTHNODES_H
#define KLANG_SYNTHNODES_H

#include <stdint.h>
#include <string.h>

#ifndef KLANG_NO_TYPES /* define it when <exec/types.h> already has these */
typedef signed char BYTE;
typedef unsigned char UBYTE;
typedef short WORD;
typedef unsigned short UWORD;
#endif

typedef char klang_check_int[(sizeof(int) >= 4) ? 1 : -1];
typedef char klang_check_short[(sizeof(short) == 2) ? 1 : -1];
typedef char klang_check_shift[((-1 >> 1) == -1) ? 1 : -1];

/* ---- exact integer helpers ------------------------------------------- */

/* The low 16 bits as a signed value (C#'s (short) cast). */
static inline short w16(long x) {
	x &= 0xFFFFL;
	return (short)(x >= 0x8000L ? x - 0x10000L : x);
}
/* The low 8 bits as a signed value ((sbyte) / BYTE). */
static inline int sb8(long x) {
	x &= 0xFFL;
	return (int)(x >= 0x80L ? x - 0x100L : x);
}
/* a * b with 32-bit wrap-around (C# unchecked int maths). */
static inline int32_t mul32(int32_t a, int32_t b) {
	uint32_t p = (uint32_t)a * (uint32_t)b;
	return p >= 0x80000000UL ? -(int32_t)(~p) - 1 : (int32_t)p;
}
static inline short clamp(int32_t val) {
	val = val > 32767 ? 32767 : val;
	val = val < -32768 ? -32768 : val;
	return (short)val;
}
static inline int klang_abs(int val) { return val < 0 ? -val : val; }

/* ---- state ------------------------------------------------------------ */

static const short decayTable[128] = {
	32767, 32767, 32767, 16384, 10922, 8192, 6553, 4681, 3640, 2978, 2520, 2048, 1724, 1489, 1310, 1129,
	992, 885, 799, 712, 642, 585, 537, 489, 448, 414, 385, 356, 330, 309, 289, 270,
	254, 239, 225, 212, 201, 190, 181, 171, 163, 155, 148, 141, 134, 129, 123, 118,
	113, 108, 104, 100, 96, 93, 89, 86, 83, 80, 77, 75, 72, 70, 68, 65,
	63, 61, 60, 58, 56, 54, 53, 51, 50, 49, 47, 46, 45, 44, 43, 41,
	40, 39, 38, 38, 37, 36, 35, 34, 33, 33, 32, 31, 30, 30, 29, 29,
	28, 27, 27, 26, 26, 25, 25, 24, 24, 23, 23, 22, 22, 22, 21, 21,
	20, 20, 19, 19, 19, 18, 18, 18, 17, 17, 17, 17, 16, 16, 16, 16
};

#define KLANG_COMBS 144 /* 16 cmb_flt_n lines + a reverb bank per slot (16 + slot*8) */

static short counter_saw[16], counter_tri[16], counter_sine[16], counter_pulse[16];
static short counter_sh[16], buffer_sh[16];
static uint32_t g_x1, g_x2, g_x3;                /* noise: seeded once per pass */
static short dci[16];                            /* dly_cyc write positions: carried */
static short buffercyc[16][2048];
static short cfi[KLANG_COMBS];                   /* comb write positions: carried */
static short buffern[KLANG_COMBS][2048];
static short lpf[16], hpf[16], bpf[16], pole[16];
static long long clonepos[16];                   /* 16.16 */
static int mixsrc[16][4], mixstep[16][4], mixvol[16][4];
static long long mixpos[16][4];                  /* 16.16 */
static short ADSR_Mode[16];
static int32_t ADSR_Value[16], ADSR_SustainCounter[16];

/* Once per pass over the patch (V1.5 Renderer.RenderAll). */
static inline void klang_seed_noise(void) {
	g_x1 = 0x67452301UL; g_x2 = 0xEFCDAB89UL; g_x3 = 0;
}

/* Per instrument (V1.5 Dsp.Reset): everything but the noise and dci / cfi. */
static inline void clr_buf(void) {
	int l, k;
	memset(counter_saw, 0, sizeof counter_saw); memset(counter_tri, 0, sizeof counter_tri);
	memset(counter_sine, 0, sizeof counter_sine); memset(counter_pulse, 0, sizeof counter_pulse);
	memset(counter_sh, 0, sizeof counter_sh); memset(buffer_sh, 0, sizeof buffer_sh);
	memset(buffercyc, 0, sizeof buffercyc); memset(buffern, 0, sizeof buffern);
	memset(lpf, 0, sizeof lpf); memset(hpf, 0, sizeof hpf); memset(bpf, 0, sizeof bpf); memset(pole, 0, sizeof pole);
	memset(clonepos, 0, sizeof clonepos);
	memset(ADSR_Mode, 0, sizeof ADSR_Mode); memset(ADSR_Value, 0, sizeof ADSR_Value);
	memset(ADSR_SustainCounter, 0, sizeof ADSR_SustainCounter);
	for (l = 0; l < 16; l++)
		for (k = 0; k < 4; k++) { mixsrc[l][k] = -1; mixpos[l][k] = 0; mixstep[l][k] = 0; mixvol[l][k] = 0; }
}

/* ---- the ops (instance = the slot index) ------------------------------ */

static inline short vol(short val, int gain) {
	return w16(((int32_t)val * (gain & 0xFF)) >> 7);
}

static inline short distortion(short val, int gain) {
	int v = clamp(((int32_t)val * (gain & 0xFF)) >> 5);
	v >>= 1;
	return w16((long)w16(((int32_t)v * (32767 - klang_abs(v))) >> 16) * 8);
}

static inline short osc_saw(int instance, short freq, int gain) {
	counter_saw[instance] = w16((long)counter_saw[instance] + freq);
	return vol(counter_saw[instance], gain);
}

/* V1.5 sample & hold: the value is taken every step*step/4 + 1 samples. */
static inline short sh(int instance, short val1, int step) {
	short num = w16(((step & 0xFF) * (step & 0xFF)) >> 2);
	if (counter_sh[instance] == 0) buffer_sh[instance] = val1;
	if (counter_sh[instance] == num) counter_sh[instance] = -1;
	counter_sh[instance] = w16((long)counter_sh[instance] + 1);
	return buffer_sh[instance];
}

static inline short osc_tri(int instance, short freq, int gain) {
	short num = counter_tri[instance] = w16((long)counter_tri[instance] + freq);
	if (num < 0) num = w16(~(long)num);
	num = w16((long)num - 16384);
	num = w16((long)num * 2);
	return vol(num, gain);
}

static inline short osc_sine(int instance, short freq, int gain) {
	short num;
	counter_sine[instance] = w16((long)counter_sine[instance] + freq);
	num = w16((long)counter_sine[instance] - 16384);
	return vol(w16((long)w16(((int32_t)num * (32767 - klang_abs(num))) >> 16) * 8), gain);
}

static inline short osc_pulse(int instance, short freq, int gain, int dutycycle) {
	counter_pulse[instance] = w16((long)counter_pulse[instance] + freq);
	return vol(counter_pulse[instance] >= ((dutycycle & 0xFF) - 63) * 512 ? 32767 : -32768, gain);
}

static inline short osc_noise(int sample, int gain) {
	(void)sample;
	g_x1 ^= g_x2; g_x3 = (g_x3 + g_x2) & 0xFFFFFFFFUL; g_x2 = (g_x2 + g_x1) & 0xFFFFFFFFUL;
	return vol(w16((long)(g_x3 & 0xFFFFUL)), gain);
}

/* attack: 0..127 (funklang reads a larger one as 0; V1.5 would fail on it) */
static inline short enva(int sample, int attack, int sustain, int gain) {
	int a = sb8(attack);
	int32_t buf = mul32(sample, decayTable[a < 0 ? 0 : a]) >> 8;
	(void)sustain;
	if (buf > 32767) buf = 32767;
	return vol(w16(buf), gain);
}

static inline short envd(int sample, int decay, int sustain, int gain) {
	int d = sb8(decay);
	short sustain16 = w16((long)sb8(sustain) * 256);
	int32_t buf = 32767 - (mul32(sample, decayTable[d < 0 ? 0 : d]) >> 8);
	if (buf < sustain16) buf = sustain16;
	return vol(w16(buf), gain);
}

static inline short add(short val1, short val2) { return clamp((int32_t)val1 + val2); }

static inline short mul(short val1, short val2) { return w16(((int32_t)val1 * val2) >> 15); }

static inline short dly_cyc(int instance, short val, short delay, int gain) {
	if (delay > 2047) delay = 2047;
	buffercyc[instance][dci[instance]] = vol(val, gain);
	dci[instance] = w16((long)dci[instance] + 1);
	if (dci[instance] >= delay) dci[instance] = 0;
	return buffercyc[instance][dci[instance]];
}

static inline short cmb_flt_n(int instance, short val, short delay, int feedback, int gain) {
	short out;
	if (delay > 2047) delay = 2047;
	buffern[instance][cfi[instance]] = add(val, vol(buffern[instance][cfi[instance]], feedback));
	out = buffern[instance][cfi[instance]];
	cfi[instance] = w16((long)cfi[instance] + 1);
	if (cfi[instance] >= delay) cfi[instance] = 0;
	return vol(out, gain);
}

static inline short reverb(int instance, short val, int feedback, int gain) {
	int b = 16 + instance * 8;
	int32_t buf = cmb_flt_n(b, val, 557, feedback, gain);
	buf += cmb_flt_n(b + 1, val, 593, feedback, gain);
	buf += cmb_flt_n(b + 2, val, 641, feedback, gain);
	buf += cmb_flt_n(b + 3, val, 677, feedback, gain);
	buf += cmb_flt_n(b + 4, val, 709, feedback, gain);
	buf += cmb_flt_n(b + 5, val, 743, feedback, gain);
	buf += cmb_flt_n(b + 6, val, 787, feedback, gain);
	buf += cmb_flt_n(b + 7, val, 809, feedback, gain);
	return clamp(buf);
}

static inline short ctrl(short val) { return (short)((val >> 9) + 64); }

static inline short sv_flt_n(int instance, short val, short cutoff, int resonance, int mode) {
	int r = resonance & 0xFF;
	lpf[instance] = clamp((int32_t)lpf[instance] + (bpf[instance] >> 7) * cutoff);
	hpf[instance] = clamp((int32_t)val - lpf[instance] - (bpf[instance] >> 7) * r);
	bpf[instance] = clamp((int32_t)bpf[instance] + (hpf[instance] >> 7) * cutoff);
	switch (mode & 0xFF) {
	case 0: return lpf[instance];
	case 1: return hpf[instance];
	case 2: return bpf[instance];
	case 3: return clamp((int32_t)hpf[instance] + bpf[instance]);
	}
	return 0;
}

static inline short onepole_flt(int instance, short val, int cutoff, int mode) {
	int c = cutoff & 0xFF;
	pole[instance] = clamp((int32_t)pole[instance] - c * (pole[instance] >> 7) + c * (val >> 7));
	switch (mode & 0xFF) {
	case 0: return pole[instance];
	case 1: return clamp((int32_t)val - pole[instance]);
	}
	return 0;
}

static inline int32_t chord_at(const BYTE *src, int length, int32_t position) {
	return position >= length ? 0 : (int32_t)src[position] * 128;
}

/* Voices n1..n3 (1..12 semitones up) over source src (length samples). */
static inline short chordgen(int sample, const BYTE *src, int length, int n1, int n2, int n3, int shift) {
	static const int mult[12] = { 271, 287, 304, 322, 342, 362, 383, 203, 215, 228, 483, 2 };
	static const int shr[12] = { 8, 8, 8, 8, 8, 8, 8, 7, 7, 7, 8, 0 };
	int32_t buf = chord_at(src, length, sample);
	int n;
	n1 &= 0xFF; n2 &= 0xFF; n3 &= 0xFF; shift &= 0xFF;
	for (n = 1; n <= 12; n++)
		if (n1 == n || n2 == n || n3 == n)
			buf += chord_at(src, length, (((int32_t)sample * mult[n - 1]) >> shr[n - 1]) + shift);
	return clamp(buf);
}

/* Clone of instrument src: mode 0 forward, 1 reverse, else it holds `hold`.
 * transpose -32768 = one octave down, 0 = as is, 32767 = almost one up. */
static inline short clone(int instance, const BYTE *src, int length, int offset, short transpose, int mode, short hold) {
	long long pos = clonepos[instance] >> 16;
	long long o = offset & 0xFFFF;
	short out;
	if (src == 0 || pos + o >= length) return 0;
	if (mode == 0) out = w16((long)src[pos + o] * 256);
	else if (mode == 1) { long long r = length - pos - o; out = r < length ? w16((long)src[r] * 256) : 0; }
	else out = hold;
	clonepos[instance] += 65536 + (transpose < 0 ? transpose : 2 * (long)transpose);
	return out;
}

static inline short imported_sample(int sample, const BYTE *data, int length) {
	return data != 0 && sample < length ? w16((long)data[sample] * 256) : 0;
}

static inline short adsr(int instance, int32_t attackAmount, int32_t decayAmount, int32_t sustainLevel,
	int32_t sustainLength, int32_t releaseAmount, int32_t peak) {
	int32_t val = ADSR_Value[instance];
	switch (ADSR_Mode[instance]) {
	case 0: val += attackAmount; if (val >= peak) { val = peak; ADSR_Mode[instance] = 1; } break;
	case 1: val -= decayAmount; if (val <= sustainLevel) { val = sustainLevel; ADSR_Mode[instance] = 2; } break;
	case 2: ADSR_SustainCounter[instance]++; if (ADSR_SustainCounter[instance] > sustainLength) ADSR_Mode[instance] = 3; break;
	case 3: val -= releaseAmount; if (val < 0) val = 0; break;
	}
	ADSR_Value[instance] = val;
	return w16(val >> 8);
}

/* Sample Mixer: n events of (row, track, source, step, volume) -- a row of
 * rowLength samples starts the notes of that row; each track plays an earlier
 * instrument once at a 16.16 step. */
static inline short samplemixer(int instance, int sample, int rowLength, int n, const int *ev,
	BYTE *const *base, const int *lengths) {
	int row = sample / rowLength, e, j;
	int32_t sum = 0;
	if (row < 16 && sample % rowLength == 0)
		for (e = 0; e < n; e++) {
			const int *x = ev + 5 * e;
			if (x[0] != row) continue;
			mixsrc[instance][x[1]] = x[2];
			mixpos[instance][x[1]] = 0;
			mixstep[instance][x[1]] = x[3];
			mixvol[instance][x[1]] = x[4];
		}
	for (j = 0; j < 4; j++) {
		int src = mixsrc[instance][j];
		long long p;
		if (src < 0) continue;
		p = mixpos[instance][j] >> 16;
		if (p >= lengths[src]) { mixsrc[instance][j] = -1; continue; }
		sum += (int32_t)base[src][p] * mixvol[instance][j] * 4;
		mixpos[instance][j] += mixstep[instance][j];
	}
	return clamp(sum);
}

/* ---- bytebeat: 16-bit unsigned maths, x/0 = x%0 = 0, shifts of 16+ give 0 ---- */
static inline unsigned bb_neg(unsigned a) { return (0x10000UL - a) & 0xFFFFU; }
static inline unsigned bb_not(unsigned a) { return ~a & 0xFFFFU; }
static inline unsigned bb_lnot(unsigned a) { return a == 0; }
static inline unsigned bb_mul(unsigned a, unsigned b) { return (unsigned)(((unsigned long)a * b) & 0xFFFFUL); }
static inline unsigned bb_div(unsigned a, unsigned b) { return b ? a / b : 0; }
static inline unsigned bb_mod(unsigned a, unsigned b) { return b ? a % b : 0; }
static inline unsigned bb_add(unsigned a, unsigned b) { return (a + b) & 0xFFFFU; }
static inline unsigned bb_sub(unsigned a, unsigned b) { return (a + 0x10000UL - b) & 0xFFFFU; }
static inline unsigned bb_shl(unsigned a, unsigned b) { b &= 0x3F; return b < 16 ? (unsigned)(((unsigned long)a << b) & 0xFFFFUL) : 0; }
static inline unsigned bb_shr(unsigned a, unsigned b) { b &= 0x3F; return b < 16 ? a >> b : 0; }
static inline unsigned bb_lt(unsigned a, unsigned b) { return a < b; }
static inline unsigned bb_le(unsigned a, unsigned b) { return a <= b; }
static inline unsigned bb_gt(unsigned a, unsigned b) { return a > b; }
static inline unsigned bb_ge(unsigned a, unsigned b) { return a >= b; }
static inline unsigned bb_eq(unsigned a, unsigned b) { return a == b; }
static inline unsigned bb_ne(unsigned a, unsigned b) { return a != b; }
static inline unsigned bb_and(unsigned a, unsigned b) { return a & b; }
static inline unsigned bb_xor(unsigned a, unsigned b) { return a ^ b; }
static inline unsigned bb_or(unsigned a, unsigned b) { return a | b; }
static inline unsigned bb_land(unsigned a, unsigned b) { return a != 0 && b != 0; }
static inline unsigned bb_lor(unsigned a, unsigned b) { return a != 0 || b != 0; }

/* The formula's value as a sample (V1.5 Bytebeat.Sample). */
static inline short bytebeat(unsigned value, int gain) {
	short s = w16(((long)(value & 0xFF) - 128) * 256);
	return w16(((int32_t)s * (gain & 0xFF)) >> 7);
}

/* ---- after an instrument ------------------------------------------------ */

/* V1.5 loop generator: the last min(loopLength, loopOffset) samples of the loop
 * are crossfaded with the ones loopLength before them. */
static inline void loopgen(BYTE *smp, int length, int loopOffset, int loopLength) {
	int fd = loopLength < loopOffset ? loopLength : loopOffset, start, i;
	int32_t step, rise = 0, fall = 8388352;
	if (fd <= 0) return;
	start = loopOffset + loopLength - fd;
	step = 8388352 / fd;
	for (i = 0; i < fd; i++) {
		int a = start + i, b = a - loopLength;
		if (a >= 0 && a < length && b >= 0)
			smp[a] = (BYTE)sb8(((int32_t)smp[a] * (fall >> 8) + (int32_t)smp[b] * (rise >> 8)) * 2 >> 16);
		rise += step;
		fall -= step;
	}
}

/* V1.5 4-bit ADPCM (Adpcm.Decode): length 8-bit samples from (length+1)/2 bytes. */
static inline void adpcm_decode(const UBYTE *packed, int length, BYTE *out) {
	static const int steps[8] = { 57, 57, 57, 57, 77, 102, 128, 153 };
	int32_t value = 0, step = 127;
	int i;
	for (i = 0; i < length; i++) {
		int nib = (i & 1) == 0 ? packed[i >> 1] >> 4 : packed[i >> 1] & 0xF;
		int32_t d = ((2 * (nib & 7) + 1) * step) >> 3;
		value = (nib & 8) ? value - d : value + d;
		value = value < -32768 ? -32768 : value > 32767 ? 32767 : value;
		step = (step * steps[nib & 7]) >> 6;
		step = step < 127 ? 127 : step > 24576 ? 24576 : step;
		out[i] = (BYTE)sb8(value >> 8);
	}
}

#endif /* KLANG_SYNTHNODES_H */
