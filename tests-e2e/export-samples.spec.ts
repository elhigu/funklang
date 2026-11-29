// EXPORT · sample files: download the current instrument's WAV, all WAVs (.zip), a
// new XM and the test .mod, then write the samples into an uploaded .mod and see a
// non-module refused. Runs at desktop and phone width.
import { test, expect, type Page, type Download } from '@playwright/test';
import { readFileSync } from 'node:fs';

const PATCH = 'public/examples/patches/example_patch.akp';

/** A 2-pattern ProTracker M.K. module with no samples (built here, no file in the repo). */
function song(): Buffer {
  const b = Buffer.alloc(1084 + 2 * 1024);
  b.write('e2e song', 0, 'latin1');
  b[950] = 2; b[952] = 0; b[953] = 1;
  b.write('M.K.', 1080, 'latin1');
  b[1084 + 1024 + 3] = 0x42;
  return b;
}

async function openExport(page: Page): Promise<void> {
  await page.goto('/');
  await page.setInputFiles('#hidden-file-input', PATCH);
  const hamburger = page.locator('#menu-toggle');
  if (await hamburger.isVisible()) await hamburger.click();
  await page.locator('#btn-export-code').click();
  await expect(page.locator('#code-export-overlay')).not.toHaveClass(/hidden/);
}

const bytes = async (d: Download): Promise<Buffer> => readFileSync((await d.path())!);

for (const vp of [{ name: 'desktop', width: 1280, height: 900 }, { name: 'phone', width: 390, height: 844 }]) {
  test(`EXPORT sample files: WAV, zip, XM, test .mod, into an existing .mod (${vp.name})`, async ({ page }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await openExport(page);
    const status = page.locator('#export-status');

    const click = async (id: string): Promise<Download> => {
      const [d] = await Promise.all([page.waitForEvent('download'), page.locator(`#${id}`).click()]);
      return d;
    };

    const wav = await click('dl-wav');
    expect(wav.suggestedFilename()).toMatch(/^01 .*\.wav$/);
    expect((await bytes(wav)).subarray(0, 4).toString('latin1')).toBe('RIFF');

    const zip = await click('dl-wav-all');
    expect(zip.suggestedFilename()).toBe('AmigaKlang-wav.zip');
    expect((await bytes(zip)).readUInt32LE(0)).toBe(0x04034b50);
    await expect(status).toContainText('samples written to AmigaKlang-wav.zip');

    const xm = await click('dl-xm');
    expect(xm.suggestedFilename()).toBe('exemusic.xm');
    expect((await bytes(xm)).subarray(0, 17).toString('latin1')).toBe('Extended Module: ');
    await expect(status).toContainText('16 bit mono');

    const test = await click('dl-test-mod');
    expect(test.suggestedFilename()).toBe('funklang-test.mod');
    expect((await bytes(test)).subarray(1080, 1084).toString('latin1')).toBe('M.K.');
    await expect(status).toContainText('instruments at C-3');

    const [into] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#up-mod').setInputFiles({ name: 'mysong.mod', mimeType: 'application/octet-stream', buffer: song() }),
    ]);
    expect(into.suggestedFilename()).toBe('mysong.mod');
    const out = await bytes(into);
    expect(out.subarray(0, 8).toString('latin1')).toBe('e2e song');
    expect(out[1084 + 1024 + 3]).toBe(0x42);
    await expect(status).toContainText('updated mysong.mod');

    await page.locator('#up-xm').setInputFiles({ name: 'nope.xm', mimeType: 'application/octet-stream', buffer: song() });
    await expect(status).toHaveText('Not an XM file (Extended Module 1.04)!!');

    // Everything reachable on a phone: the section fits the screen width.
    const box = (await page.locator('.code-export-samples').boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(vp.width + 1);
    await page.locator('.code-export-samples').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `test-results/export-samples-${vp.name}.png` });
  });
}

test('EXPORT: write the patch into one of AmigaKlang\'s example songs (the loaded example\'s own song is preselected)', async ({ page }) => {
  await page.goto('/');
  await page.setInputFiles('#hidden-file-input', 'public/examples/patches/Virgill - colombia.akp');
  const hamburger = page.locator('#menu-toggle');
  if (await hamburger.isVisible()) await hamburger.click();
  await page.locator('#btn-export-code').click();
  const sel = page.locator('#ex-song');
  await expect(sel).toHaveValue('Virgill-colombia.mod');
  await expect(sel.locator('option')).toHaveCount(16); // the label + 15 songs
  const [d] = await Promise.all([page.waitForEvent('download'), page.locator('#dl-ex-song').click()]);
  expect(d.suggestedFilename()).toBe('Virgill-colombia.mod');
  const out = await bytes(d);
  const orig = readFileSync('public/examples/songs/Virgill-colombia.mod');
  expect(out.subarray(950, 1084)).toEqual(orig.subarray(950, 1084)); // the song (order list) is kept
  await expect(page.locator('#export-status')).toContainText('updated Virgill-colombia.mod');
});
