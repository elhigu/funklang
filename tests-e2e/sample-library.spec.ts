// SAMPLES (the sample library): load a WAV (written to the slot at once), edit it
// live (channel, trim drag, name), undo, drag a sample to another slot (mouse and
// finger), and the wheel scrolls the slot list. Runs at desktop and phone width.
import { test, expect, type Page } from '@playwright/test';

/** A 1 s stereo 16-bit WAV at 44.1 kHz: a 440 Hz tone left, 220 Hz right. */
function toneWav(): Buffer {
  const rate = 44100, n = rate, ch = 2;
  const b = Buffer.alloc(44 + n * ch * 2);
  b.write('RIFF', 0); b.writeUInt32LE(b.length - 8, 4); b.write('WAVE', 8);
  b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(ch, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * ch * 2, 28); b.writeUInt16LE(ch * 2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(n * ch * 2, 40);
  for (let i = 0; i < n; i++) {
    b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * 20000), 44 + i * 4);
    b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 220 * i) / rate) * 20000), 46 + i * 4);
  }
  return b;
}

async function openSamples(page: Page): Promise<void> {
  await page.goto('/');
  const hamburger = page.locator('#menu-toggle');
  if (await hamburger.isVisible()) await hamburger.click();
  await page.locator('#btn-samples').click();
  await expect(page.locator('#samples-overlay')).not.toHaveClass(/hidden/);
}

const knobVal = (page: Page, host: string): Promise<number> =>
  page.locator(`${host} .kbar`).getAttribute('aria-valuenow').then(Number);

for (const vp of [{ name: 'desktop', width: 1280, height: 900 }, { name: 'phone', width: 390, height: 844 }]) {
  test(`SAMPLES: a loaded WAV goes straight into the slot; trim, channel, name write it live; undo (${vp.name})`, async ({ page }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await openSamples(page);
    await expect(page.locator('#smp-rows tr')).toHaveCount(12);
    await expect(page.locator('#smp-budget')).toHaveText('0 / 32767');

    await page.locator('#smp-file').setInputFiles({ name: 'tone.wav', mimeType: 'audio/wav', buffer: toneWav() });
    await expect(page.locator('#smp-source')).toContainText('44100 Hz · 2 ch');
    await expect(page.locator('#smp-rows tr[data-slot="0"]')).toContainText('tone');
    await expect(page.locator('#smp-budget')).toHaveText('16574 / 32767'); // 1 s at the C-3 rate, written at once
    expect(await knobVal(page, '#smp-end')).toBe(16574);
    expect(await knobVal(page, '#smp-rate')).toBe(16574);
    await expect(page.locator('#smp-play')).toHaveText('▶ play');

    // Channel: the radios can be changed (stereo file).
    await page.locator('.smp-channel label', { hasText: 'left' }).click();
    await expect(page.locator('input[name="smp-channel"][value="left"]')).toBeChecked();

    // Drag the end handle (at the right edge) half-way back.
    const canvas = page.locator('#smp-wave canvas');
    await canvas.scrollIntoViewIfNeeded();
    const box = (await canvas.boundingBox())!;
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width - 2, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, y, { steps: 5 });
    await page.mouse.up();
    const end = await knobVal(page, '#smp-end');
    expect(end).toBeGreaterThan(7000);
    expect(end).toBeLessThan(9500);
    expect(end % 2).toBe(0);
    await expect(page.locator('#smp-budget')).toHaveText(`${end} / 32767`);

    if (vp.name === 'desktop') await page.screenshot({ path: 'test-results/samples-desktop.png' });
    else await page.screenshot({ path: 'test-results/samples-phone.png', fullPage: true });

    await page.locator('#smp-name').fill('e2e tone');
    await page.locator('#smp-name').press('Tab');
    await expect(page.locator('#smp-rows tr[data-slot="0"]')).toContainText('e2e tone');

    // Undo: the name, then the whole trim drag (one step), in the open popup.
    await page.locator('#smp-play').focus();
    await page.keyboard.press('Control+z');
    await expect(page.locator('#smp-rows tr[data-slot="0"]')).not.toContainText('e2e tone');
    await page.keyboard.press('Control+z');
    await expect(page.locator('#smp-budget')).toHaveText('16574 / 32767');
    expect(await knobVal(page, '#smp-end')).toBe(16574);

    await page.keyboard.press('Escape');
    await expect(page.locator('#samples-overlay')).toHaveClass(/hidden/);
  });

  test(`SAMPLES: drag a sample to another slot (${vp.name})`, async ({ page, browserName }) => {
    void browserName;
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await openSamples(page);
    await page.locator('#smp-file').setInputFiles({ name: 'tone.wav', mimeType: 'audio/wav', buffer: toneWav() });
    await expect(page.locator('#smp-rows tr[data-slot="0"]')).toContainText('tone');
    const from = (await page.locator('#smp-rows tr[data-slot="0"] .smp-drag').boundingBox())!;
    const to = (await page.locator('#smp-rows tr[data-slot="3"]').boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2, to.y + to.height / 2, { steps: 6 });
    await page.mouse.up();
    await expect(page.locator('#smp-rows tr[data-slot="3"]')).toContainText('tone');
    await expect(page.locator('#smp-rows tr[data-slot="0"]')).toContainText('(empty)');
    await expect(page.locator('#smp-rows tr[data-slot="3"]')).toHaveClass(/smp-selected/);
    // With a mouse the row itself drags too: slot 4 back to slot 2 by its name.
    const name = (await page.locator('#smp-rows tr[data-slot="3"] .smp-name').boundingBox())!;
    const back = (await page.locator('#smp-rows tr[data-slot="1"]').boundingBox())!;
    await page.mouse.move(name.x + 10, name.y + name.height / 2);
    await page.mouse.down();
    await page.mouse.move(name.x + 10, back.y + back.height / 2, { steps: 6 });
    await page.mouse.up();
    await expect(page.locator('#smp-rows tr[data-slot="1"]')).toContainText('tone');
    await expect(page.locator('#smp-rows tr[data-slot="3"]')).toContainText('(empty)');
  });
}

test('SAMPLES: drag a sample to another slot with a finger (phone, touch)', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  await openSamples(page);
  await page.locator('#smp-file').setInputFiles({ name: 'tone.wav', mimeType: 'audio/wav', buffer: toneWav() });
  await expect(page.locator('#smp-rows tr[data-slot="0"]')).toContainText('tone');
  const from = (await page.locator('#smp-rows tr[data-slot="0"] .smp-drag').boundingBox())!;
  const to = (await page.locator('#smp-rows tr[data-slot="2"]').boundingBox())!;
  const cdp = await ctx.newCDPSession(page);
  const x = from.x + from.width / 2;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: from.y + from.height / 2 }] });
  for (let i = 1; i <= 6; i++) {
    const yy = from.y + from.height / 2 + ((to.y + to.height / 2 - (from.y + from.height / 2)) * i) / 6;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: yy }] });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(page.locator('#smp-rows tr[data-slot="2"]')).toContainText('tone');
  await expect(page.locator('#smp-rows tr[data-slot="0"]')).toContainText('(empty)');
  await ctx.close();
});

for (const vp of [{ name: 'desktop', width: 1280, height: 900 }, { name: 'phone', width: 390, height: 844 }]) {
  test(`SAMPLES: the mouse wheel over the slot list steps the slot; the list scrolls to keep it in view (${vp.name})`, async ({ page }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await openSamples(page);
    const list = page.locator('#smp-list');
    const dims = await list.evaluate((el) => ({ sh: el.scrollHeight, ch: el.clientHeight, oy: getComputedStyle(el).overflowY }));
    expect(dims.oy).toBe('auto');
    expect(dims.sh).toBeGreaterThan(dims.ch); // a bounded region: 12 rows don't all fit
    const box = (await page.locator('#smp-rows tr[data-slot="1"]').boundingBox())!;
    await page.mouse.move(box.x + 30, box.y + box.height / 2);
    for (let i = 0; i < 11; i++) await page.mouse.wheel(0, 120);
    await expect(page.locator('#smp-rows tr.smp-selected')).toHaveAttribute('data-slot', '10');
    await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    await expect(page.locator('#smp-rows tr[data-slot="10"]')).toBeInViewport();
    await page.mouse.wheel(0, -120);
    await expect(page.locator('#smp-rows tr.smp-selected')).toHaveAttribute('data-slot', '9');
    // Back up to the top: the selected row must sit fully below the sticky header.
    for (let k = 8; k >= 0; k--) {
      await page.mouse.wheel(0, -120);
      await expect(page.locator('#smp-rows tr.smp-selected')).toHaveAttribute('data-slot', String(k));
      await expect.poll(async () => {
        const head = (await page.locator('#smp-list thead').boundingBox())!;
        const row = (await page.locator(`#smp-rows tr[data-slot="${k}"]`).boundingBox())!;
        return row.y >= head.y + head.height - 1;
      }, { message: `slot ${k + 1} below the header` }).toBe(true);
    }
  });
}

test('SAMPLES: the sticky list header is opaque (rows scrolled under it do not show through)', async ({ page }) => {
  await openSamples(page);
  const th = page.locator('#smp-list thead th').first();
  const st = await th.evaluate((el) => {
    const cs = getComputedStyle(el);
    return { opacity: cs.opacity, bg: cs.backgroundColor, pos: cs.position };
  });
  expect(st.pos).toBe('sticky');
  expect(st.opacity).toBe('1');
  expect(st.bg).toMatch(/^rgb\(/); // a solid colour, not rgba / transparent
});

test('SAMPLES: a finger on the rate knob opens the touch tuner; Esc closes only the tuner (phone)', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  await openSamples(page);
  await page.locator('#smp-file').setInputFiles({ name: 'tone.wav', mimeType: 'audio/wav', buffer: toneWav() });
  await expect(page.locator('#smp-budget')).toHaveText('16574 / 32767');
  await page.locator('#smp-rate .kbar').tap();
  await expect(page.locator('#touch-tuner-overlay')).toBeVisible();
  const bar = (await page.locator('#touch-tuner-overlay .tt-knob .kbar').boundingBox())!;
  await page.mouse.click(bar.x + bar.width * 0.2, bar.y + bar.height / 2);
  await expect(page.locator('#smp-budget')).not.toHaveText('16574 / 32767');
  const rate = await knobVal(page, '#smp-rate');
  expect(rate).toBeLessThan(16574);
  await expect(page.locator('#smp-budget')).toHaveText(`${rate - (rate & 1)} / 32767`); // 1 s at the new rate, even
  await page.keyboard.press('Escape');
  await expect(page.locator('#touch-tuner-overlay')).toHaveCount(0);
  await expect(page.locator('#samples-overlay')).not.toHaveClass(/hidden/);
  await ctx.close();
});
