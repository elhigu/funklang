// EXPORT · C: the .zip with the whole C export and Inst.h alone download, at desktop
// and phone width. (That the C is bit-exact is tests/codegen/c-export-native.test.ts.)
import { test, expect, type Page, type Download } from '@playwright/test';
import { readFileSync } from 'node:fs';

const PATCH = 'public/examples/patches/example_patch.akp';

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
  test(`EXPORT C: .zip and Inst.h (${vp.name})`, async ({ page }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await openExport(page);
    const click = async (id: string): Promise<Download> => {
      const [d] = await Promise.all([page.waitForEvent('download'), page.locator(`#${id}`).click()]);
      return d;
    };
    const zip = await click('dl-c-zip');
    expect(zip.suggestedFilename()).toBe('exemusic-c.zip');
    const z = await bytes(zip);
    expect(z.subarray(0, 2).toString('latin1')).toBe('PK');
    for (const name of ['Inst.h', 'Ilen.h', 'Iset.h', 'synthnodes.h', 'synth.c', 'main.c', 'Makefile']) {
      expect(z.includes(Buffer.from(name)), name).toBe(true);
    }
    const inst = await click('dl-inst-h');
    expect(inst.suggestedFilename()).toBe('Inst.h');
    expect((await bytes(inst)).toString('utf8')).toContain('if (instrument == 0) {');
  });
}
