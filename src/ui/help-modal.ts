// The keyboard-shortcuts / behaviour reference modal. Pure presentation:
// a large static HTML blob plus its open/close wiring, extracted from
// app.ts so the controller isn't carrying ~110 lines of <tr> markup.
//
// Per the project rule, this is where help content lives now — UX-behaviour
// changes update the rows here (in the same commit as the behaviour change).

/** The overlay markup. Interpolated into app.ts's root template. */
export function helpOverlayHtml(): string {
  return `
      <div id="help-overlay" class="help-overlay hidden" role="dialog" aria-modal="true" aria-labelledby="help-title">
        <div class="help-card">
          <div class="help-head">
            <span id="help-title">FUNKLANG.WEB</span>
            <button class="help-close" id="help-close" aria-label="Close">✕</button>
          </div>
          <div class="help-body">
            <div class="help-intro">
              <p>New here? <strong>LOAD&nbsp;EXAMPLE</strong> pulls one of AmigaKlang's example
              patches straight into the editor (they ship with funklang, by kind permission of
              their authors — see ABOUT), or use <strong>OPEN&nbsp;PATCH</strong> for your own
              <code>.akp</code>. Build
              sound from synthetic operators; samples already in a loaded <code>.akp</code>
              play and export too — importing <em>new</em> ones (wav/raw/mic) just isn't in
              the editor yet.</p>
              <div class="example-loader">
                <button id="load-example-btn" class="load-example-btn" type="button" title="Browse and load an example patch from AmigaKlang's GitHub">LOAD&nbsp;EXAMPLE ▾</button>
                <div id="example-list" class="example-list hidden"></div>
              </div>
            </div>

            <h3>Playback</h3>
            <table class="help-kbd"><tbody>
              <tr><td>Every edit</td><td>Auto-plays the selected output (always on)</td></tr>
              <tr><td><kbd>Space</kbd> / top-bar ▶</td><td>Replay the selected output on demand</td></tr>
              <tr><td>🔊 on a slot</td><td>Make that slot the playback output + audition it</td></tr>
              <tr><td><kbd>Z</kbd>…<kbd>M</kbd>, <kbd>Q</kbd>…<kbd>P</kbd></td><td>Play the instrument at a note, like AmigaKlang's keyboard: the lower row (Z S X D C V G B H N J M , L . ; /) starts at C of the top bar's <strong>OCT</strong> (1–3), the upper row (Q 2 W 3 E R 5 T 6 Y 7 U I 9 O 0 P) one octave higher; <kbd>,</kbd> is C-3 at OCT 2. Notes stop at B-3. The note becomes the top bar's NOTE, so Space replays it. A loop-generator instrument loops while the key is held; anything else plays once. Not while typing in a field or with a popup open</td></tr>
            </tbody></table>

            <h3>Instruments (sidebar)</h3>
            <table class="help-kbd"><tbody>
              <tr><td>Click / <kbd>↑</kbd><kbd>↓</kbd> / wheel</td><td>Select an instrument (auditions if auto-play is on)</td></tr>
              <tr><td>Drag a row</td><td>Reorder; clone/chordgen sources auto-rewire (links that break Klang's lower-index rule reset to 01), and Sample Mixer patterns follow the moved instruments</td></tr>
              <tr><td>Hover a row → ✕</td><td>Reset that instrument (confirms first)</td></tr>
            </tbody></table>

            <h3>Knobs / sliders</h3>
            <table class="help-kbd"><tbody>
              <tr><td>Click / drag</td><td>Set value (freq knobs use a soft taper so the low end is reachable)</td></tr>
              <tr><td>Wheel / <kbd>↑</kbd><kbd>↓</kbd><kbd>←</kbd><kbd>→</kbd></td><td>Step (hold <kbd>Shift</kbd> for ×16; even-only fields step by 2)</td></tr>
              <tr><td>Double-click</td><td>Type an exact value · <kbd>Right-click</kbd> resets to default</td></tr>
              <tr><td>Touch (phone/tablet)</td><td>Opens the value tuner: big slider + ±1/±10/±100 rollers, live waveform; swipe up/down to walk params</td></tr>
              <tr><td><kbd>Tab</kbd></td><td>Moves between value sliders + the source picker (other controls are mouse-only)</td></tr>
              <tr><td>BASE (header)</td><td>Switch all numbers dec/hex (inputs accept either, e.g. <code>0x10</code>)</td></tr>
            </tbody></table>

            <h3>Waveform (top view)</h3>
            <table class="help-kbd"><tbody>
              <tr><td>Wheel / drag</td><td>Zoom (around the cursor) / pan the view window</td></tr>
              <tr><td>Two-finger drag (touch)</td><td>Up/down zooms, side-to-side pans the waveform</td></tr>
              <tr><td>Drag the pink edge</td><td>Retune the loop offset (snaps to the valid even position)</td></tr>
            </tbody></table>

            <h3>Slots (phases)</h3>
            <table class="help-kbd"><tbody>
              <tr><td>Click row / op name</td><td>Select the phase / change its op (op picker)</td></tr>
              <tr><td>✕ · drag # · <kbd>+</kbd> corners</td><td>Delete · reorder · insert a slot before/after</td></tr>
              <tr><td>Empty instrument</td><td>Click the <kbd>+</kbd> placeholder — the first slot auto-names it and sets an 8 KB length</td></tr>
              <tr><td>▶ on a clone slot</td><td>Expand the source instrument inline</td></tr>
              <tr><td>clone transpose</td><td>Playback speed of the cloned sample: −32768 = one octave down, 0 = original, 32767 = one octave up. Wire it to v1–v4 for pitch bends or vibrato</td></tr>
              <tr><td>loop_gen</td><td>Always pinned to the last slot; only one per instrument. The loop runs from its offset to the end; the offset can be anywhere (even, from 0) and starts at half the sample when the op is added. The end of the loop is crossfaded with the part before the offset (0 = no crossfade)</td></tr>
              <tr><td>mul const</td><td>Integer knob and the float sidecar share one value (val / 32767 ≈ −1..1)</td></tr>
              <tr><td>imported (sample)</td><td>Plays one of the patch's 12 import slots (AmigaKlang V1.5; an empty slot reads <em>(empty)</em>) — fill them from <strong>SAMPLES</strong> in the top menu. An import flagged ADPCM plays its 4-bit ADPCM-decoded sound, like V1.5 on the Amiga</td></tr>
              <tr><td>bytebeat</td><td>AmigaKlang V1.5's Bytebeat: a formula over the sample number t makes the sound (the low byte is the sample). Type it in the formula box: every edit that parses is applied and played as you type (an edit that doesn't shows its error and the last good formula keeps playing); <kbd>Enter</kbd> or clicking away applies the box as it is, <kbd>Esc</kbd> puts back the formula from before the typing; or pick one of V1.5's examples. Numbers 0–65535 or <code>0x..</code>, C operators <code>* / % + - &lt;&lt; &gt;&gt; &lt; &lt;= &gt; &gt;= == != &amp; ^ | &amp;&amp; || ?:</code> and unary <code>- ~ !</code>; unsigned 16 bit (overflow wraps, x/0 = 0, shifts by 16 or more give 0), at most 120 characters. A formula that doesn't parse shows its error under the box, the slot is silent and the instrument turns red. A new bytebeat starts with <code>t*(t&gt;&gt;5|t&gt;&gt;8)</code> at gain 128; changing the op away from bytebeat drops the formula</td></tr>
              <tr><td>samplemixer</td><td>AmigaKlang V1.5's Sample Mixer plays the patterns of a loaded V1.5 patch (4 tracks of earlier instruments, each note one-shot, pitch relative to C-3). funklang has no pattern editor, so the op is not in the picker; the slot shows its pattern number read-only, with its speed, length in samples and the instruments it plays</td></tr>
              <tr><td>⋯ menu (header)</td><td>IMPORT / EXPORT <code>.aki</code> + REMOVE for the active instrument</td></tr>
            </tbody></table>

            <h3>Validation (red = needs fixing)</h3>
            <table class="help-kbd"><tbody>
              <tr><td>Red instrument row</td><td>A slot has an unwired var-source (a v1–v4 no slot writes), a REQUIRED input left "—" (e.g. reverb/filters/add — the patch won't even assemble), a bad clone source, a bytebeat formula that doesn't parse, or a Sample Mixer whose pattern names an instrument that is not rendered before it (AmigaKlang V1.5's rules) — fix the red control</td></tr>
              <tr><td>Red dropdown / (unset)</td><td>That v1–v4 is written by NO slot — it's silence; or a required input is "—". (clone source must be a lower-numbered instrument)</td></tr>
              <tr><td>Cyan dropdown / (feedback #N)</td><td>That v1–v4 is written only by a LATER slot (phase N). The variable bank persists across samples, so the read picks up phase N's value from the PREVIOUS sample — a deliberate one-sample feedback loop, not an error</td></tr>
              <tr><td>Loop edge (top wave-view)</td><td>Drag the pink left edge to retune the loop offset (snaps to the valid even position)</td></tr>
            </tbody></table>

            <h3>File &amp; history</h3>
            <table class="help-kbd"><tbody>
              <tr><td><kbd>Ctrl</kbd>+<kbd>S</kbd> / <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd></td><td>Save / Save as…</td></tr>
              <tr><td><kbd>Ctrl</kbd>+<kbd>Z</kbd> / <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd></td><td>Undo / Redo (drags coalesce into one undo)</td></tr>
              <tr><td>Open / save <code>.akp</code> · <code>.aki</code></td><td>AmigaKlang V1.5 files round-trip intact: Sample Mixer patterns, imports 9–12 and their ADPCM flags, bytebeat formulas and the exe text are kept on save, even where funklang has no editor for them yet</td></tr>
              <tr><td>Autosave / REVERT AUTOSAVE</td><td>Snapshot to localStorage every minute (30 min kept); restore from the panel</td></tr>
              <tr><td><kbd>?</kbd> or <kbd>Esc</kbd></td><td>Toggle / close this help</td></tr>
            </tbody></table>

            <h3>SAMPLES (sample library)</h3>
            <table class="help-kbd"><tbody>
              <tr><td>The list</td><td>The patch's 12 import slots: name, length, ADPCM and the bytes each takes. All of them share AmigaKlang V1.5's <strong>32767-byte</strong> budget (shown red when over, with a <em>Sample block too big</em> message — nothing is trimmed for you, but EXPORT refuses the <code>.asm</code> / <code>.bin</code> / <code>Isamp.raw</code> until it fits); an <strong>ADPCM</strong> slot is stored 4-bit and counts half — the patch keeps the 8-bit sample, the Amiga decodes it (a little noisier). ▶ plays a slot, ✕ clears it, the box toggles ADPCM. Clicking a slot, or the mouse wheel over the list (previous / next, wrapping, like the instrument list), selects it and plays it; the list scrolls to keep it in view, and a finger scrolls it. The editor below it shows the selected slot</td></tr>
              <tr><td>Select a slot</td><td>Loads it into the editor: wave view, trim, channel, rate, name (ADPCM is the box in its list row). While this session still has the slot's original audio, everything comes back as you left it. A slot without it (filled from a patch file, or after a reload) shows its stored data, and channel and rate are hidden — load the original audio again to change them. Its trim is a selection: <em>✂ TRIM</em> cuts the slot to it (one undo step) and the wave view then shows the shorter sample; ▶ plays the selection. The original audio is never saved in the <code>.akp</code></td></tr>
              <tr><td>LOAD…</td><td>Any audio your browser can decode (WAV, MP3, OGG, FLAC, M4A …) or a RAW file (8-bit signed, as V1.5); a WAV is read like V1.5 at its own rate. It is written into the selected slot at once (the first empty slot when none is selected): mixed channels, 16574 Hz, all of it (up to 65534 samples), named after the file (a name another slot uses gets a number)</td></tr>
              <tr><td>Live edits</td><td>Every change — channel, rate, trim, ADPCM, name — goes into the slot as you make it; there is no Save. <kbd>Ctrl</kbd>+<kbd>Z</kbd> undoes one gesture at a time (a whole drag, a knob move, the load itself)</td></tr>
              <tr><td>channel</td><td>left, right or mixed (the average of all channels, like V1.5). A mono file has nothing to choose: the radios are disabled and say <em>mono</em></td></tr>
              <tr><td>rate</td><td>A slider like the op knobs: the rate the sample is stored at, from 2000 Hz up to the file's own rate (or 16574). <strong>16574 Hz</strong> plays it at its original pitch at C-3; a lower rate takes fewer bytes, loses highs and plays faster / higher</td></tr>
              <tr><td>Trim</td><td>Drag the start and end handles of the band in the wave view, or drag inside the band to move the whole selection (same length; one finger on a phone; two fingers zoom / pan; the wheel zooms; drag outside the band pans), or use the start / end sliders. The selection is at least 2 samples, always even, and at most 65534 samples (the per-sample limit). Going over the 32767-byte block is allowed while you edit; the budget turns red</td></tr>
              <tr><td><kbd>Space</kbd> / ▶</td><td>Play the slot as the Amiga will (8-bit at the chosen rate, ADPCM-decoded when on) at the popup's <strong>note</strong> (default C-3; the top bar's NOTE doesn't apply here)</td></tr>
              <tr><td>Drag a slot</td><td>Drag a slot onto another slot to move it there: with a mouse grab the row anywhere, with a finger use its ⠿ handle (a finger on the row scrolls the list); a full slot swaps places. Imported ops follow, so the patch sounds the same; one undo step. <kbd>Esc</kbd> closes the popup</td></tr>
            </tbody></table>

            <h3>Size &amp; EXPORT</h3>
            <p>The footer shows the patch's <strong>exact</strong> exported <code>.bin</code>
            size in bytes (<span class="size-raw">amber</span>), and after <code>→</code> the
            <strong>shrinkled</strong> size (<span class="size-packed">green</span>, the
            Shrinkler-packed bytes that actually ship), plus resident chip-RAM — all computed
            in-browser (a byte-for-byte port of <code>Aklang2Asm</code> 1.23 + vasm-WebAssembly,
            then Shrinkler-WASM). A <span class="size-spin">⟳</span> spins while a new patch
            assembles; results cache. Click the footer for a per-phase breakdown; the op
            picker shows each op's exact size delta. <strong>EXPORT</strong> (top menu)
            downloads the <code>.asm</code>, the exact <code>.bin</code>, and
            a <code>.mod</code> (every instrument's rendered sample baked into an empty
            ProTracker module, ready to load in a tracker) and, when the patch has imported
            samples, <code>Isamp.raw</code> — the sample data the <code>.bin</code> reads
            through <code>a2</code> (AmigaKlang V1.5's file). Like V1.5's <em>Export ASM Source
            (16 bit)</em> and <em>(Archimedes)</em>, it also offers <code>exemusic16.asm</code>
            (16-bit samples, one routine per instrument, for Platon42's UNZ player) and
            <code>arcmusic.asm</code> (ARM code for the Acorn Archimedes, 8-bit samples) —
            identical to <code>Aklang2Asm</code> 1.23 <code>-unz</code> / <code>-arm</code>, as
            text only (funklang assembles neither); a button greys out, its tooltip saying why,
            where <code>Aklang2Asm</code> itself refuses the patch for that target. Patches the generator can't build
            (e.g. a required input left unwired) read <em>size unavailable</em>. Like
            AmigaKlang V1.5, EXPORT lists the errors instead of the <code>.asm</code> /
            <code>.bin</code> (and the two other asm files) while a bytebeat formula doesn't parse or a Sample Mixer names an
            instrument that isn't rendered before it (<em>Error in instruments</em>).</p>
            <h3>EXPORT · C</h3>
            <p><strong>⬇ C (.zip)</strong> is the patch as portable C (funklang extra; AmigaKlang V1.5
            itself has no C export): compiled with any C compiler it renders every instrument
            sample for sample like AmigaKlang V1.5 — handy for using the instruments on other
            platforms. The zip holds <code>Inst.h</code> (per instrument, <code>vN = op(args);</code>),
            <code>Ilen.h</code>, <code>Iset.h</code>, <code>synthnodes.h</code> (the synth functions,
            updated to V1.5), <code>synth.c</code> (<code>synth()</code> renders all instruments),
            a host <code>main.c</code> + <code>Makefile</code> that write each instrument as
            <code>.raw</code> and V1.5's <code>.wav</code>, and <code>Isamp.raw</code> when there are
            imports — the layout of the original AmigaKlang's C framework. <strong>⬇ Inst.h</strong>
            downloads that file alone. A bytebeat formula that doesn't parse or a mixer naming later instruments still
            exports (silent there, as in V1.5); only the unsupported vocoder is refused (the
            buttons' tooltip says where).</p>
            <h3>EXPORT · sample files</h3>
            <table class="help-kbd"><tbody>
              <tr><td>⬇ .wav / ⬇ all .wav</td><td>The current instrument, or every instrument longer than 2 samples (one <code>.zip</code>), as AmigaKlang V1.5 writes them: 8 bit mono at 16574 Hz (C-3); a loop-generator instrument carries its loop in the <code>smpl</code> chunk</td></tr>
              <tr><td>⬇ .mod · .mod into existing… · example song</td><td>A new ProTracker module, or pick one of yours: its song stays and all its sample data is replaced by the 31 instruments (V1.5's <em>Export samples to amiga mod</em>; the download keeps your file's name). Or choose one of AmigaKlang's 15 <strong>example songs</strong> and press ⬇ into song (with an example patch loaded, its own song is preselected)</td></tr>
              <tr><td>⬇ .xm · .xm into existing…</td><td>16-bit samples from AmigaKlang V1.5's 16-bit render: a new 12-channel XM, or pick an XM (1.04): its song and instrument settings stay, the samples are replaced. C-3 of the Amiga is C-5 in the XM</td></tr>
              <tr><td>⬇ test .mod</td><td>funklang extra: the .mod with a song that plays every instrument at C-3, one after the other (speed 1, 20 ms rows) — once, a looped one then its loop twice before a C00 cut — with 0.5 s of silence between. Play it in any tracker, or give it to the original AmigaKlang's <em>Export Amiga Exe</em> to hear the Amiga render the same sounds. Instruments that don't fit in 64 patterns are listed and left out of the song</td></tr>
              <tr><td>A file that isn't a module</td><td>Refused with V1.5's message under the buttons; nothing is downloaded</td></tr>
            </tbody></table>
            <p>The bottom-right badge is an activity light: it blinks
            <strong>ASSEMBLING</strong> / <strong>SHRINKLING</strong> while the .bin is being
            built or packed, <strong>PLAYING</strong> while audio sounds, and rests at a
            steady <strong>READY</strong> when idle.</p>

            <p class="help-foot">Mac: use <kbd>⌘</kbd> wherever <kbd>Ctrl</kbd> is listed.
            Version, credits &amp; changelog are under <strong>ABOUT</strong> (top menu).</p>
          </div>
        </div>
      </div>`;
}

export interface HelpModal {
  /** Open if closed, close if open. */
  toggle(): void;
  /** Close the overlay. */
  hide(): void;
  /** Is the overlay currently visible? */
  isOpen(): boolean;
}

/**
 * Wire the help modal's buttons + outside-click. Call once after the root
 * template (which must include `helpOverlayHtml()`) is in the DOM. Returns
 * control handles so the global keyboard handler can drive Esc / `?`.
 */
export function wireHelp(root: HTMLElement): HelpModal {
  const overlay = root.querySelector('#help-overlay') as HTMLElement;
  const closeBtn = root.querySelector('#help-close') as HTMLButtonElement;
  const isOpen = (): boolean => !overlay.classList.contains('hidden');
  const hide = (): void => overlay.classList.add('hidden');
  const show = (): void => overlay.classList.remove('hidden');
  const toggle = (): void => (isOpen() ? hide() : show());
  (root.querySelector('#btn-help') as HTMLButtonElement).addEventListener('click', toggle);
  closeBtn.addEventListener('click', hide);
  overlay.addEventListener('click', (ev) => {
    if (ev.target === overlay) hide();   // outside click closes
  });
  return { toggle, hide, isOpen };
}
