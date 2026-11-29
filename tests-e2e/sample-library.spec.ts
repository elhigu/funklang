// SAMPLES (the sample library): load a WAV, drag the trim end handle, save it to
// a slot, then pick it in the imported-sample op. Runs at desktop and phone width.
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

for (const vp of [{ name: 'desktop', width: 1280, height: 900 }, { name: 'phone', width: 390, height: 844 }]) {
  test(`SAMPLES: load a WAV, trim it, save it to a slot (${vp.name})`, async ({ page }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await openSamples(page);
    await expect(page.locator('#smp-rows tr')).toHaveCount(12);
    await expect(page.locator('#smp-budget')).toHaveText('0 / 32767');

    await page.locator('#smp-file').setInputFiles({ name: 'tone.wav', mimeType: 'audio/wav', buffer: toneWav() });
    await expect(page.locator('#smp-source')).toContainText('44100 Hz · 2 ch');
    await expect(page.locator('#smp-end')).toHaveValue('16574'); // 1 s at the C-3 rate
    await expect(page.locator('#smp-speed')).toContainText('original pitch');

    // Drag the end handle (at the right edge) half-way back.
    const canvas = page.locator('#smp-wave canvas');
    await canvas.scrollIntoViewIfNeeded();
    const box = (await canvas.boundingBox())!;
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width - 2, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, y, { steps: 5 });
    await page.mouse.up();
    const end = Number(await page.locator('#smp-end').inputValue());
    expect(end).toBeGreaterThan(7000);
    expect(end).toBeLessThan(9500);
    expect(end % 2).toBe(0);

    if (vp.name === 'desktop') await page.screenshot({ path: 'test-results/samples-desktop.png' });
    else await page.screenshot({ path: 'test-results/samples-phone.png', fullPage: true });

    await page.locator('#smp-name').fill('e2e tone');
    await page.locator('#smp-save').click();
    await expect(page.locator('#smp-rows tr[data-slot="0"]')).toContainText('e2e tone');
    await expect(page.locator('#smp-budget')).toHaveText(`${end} / 32767`);

    await page.keyboard.press('Escape');
    await expect(page.locator('#samples-overlay')).toHaveClass(/hidden/);
  });
}

for (const vp of [{ name: 'desktop', width: 1280, height: 900 }, { name: 'phone', width: 390, height: 844 }]) {
  test(`SAMPLES: the mouse wheel over the slot list scrolls the list (${vp.name})`, async ({ page }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await openSamples(page);
    const list = page.locator('#smp-list');
    const dims = await list.evaluate((el) => ({ sh: el.scrollHeight, ch: el.clientHeight, oy: getComputedStyle(el).overflowY }));
    expect(dims.oy).toBe('auto');
    expect(dims.sh).toBeGreaterThan(dims.ch); // a bounded region: 12 rows don't all fit
    const box = (await page.locator('#smp-rows tr[data-slot="1"]').boundingBox())!;
    await page.mouse.move(box.x + 30, box.y + box.height / 2);
    await page.mouse.wheel(0, 120);
    await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    await expect(page.locator('#smp-rows tr[data-slot="11"]')).toBeInViewport();
  });
}
