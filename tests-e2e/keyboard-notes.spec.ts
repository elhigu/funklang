// The tracker keyboard (AmigaKlang V1.5): Z…M / Q…P play the instrument at the
// OCT octave and set NOTE; "," is C-3 at octave 2. Typing in a field does not play.
import { test, expect, type Page } from '@playwright/test';

async function freshInstrument(page: Page): Promise<void> {
  await page.goto('/');
  await page.evaluate(() => {
    const w = window as unknown as { __starts: number };
    w.__starts = 0;
    const orig = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...a: Parameters<typeof orig>) { w.__starts++; return orig.apply(this, a); };
  });
  await page.locator('.instr-list .instr-row.empty').first().click();
  await page.locator('[data-empty-insert="0"]').click();
  await page.locator('.op-picker-btn', { hasText: 'osc_saw' }).first().click();
}
/** The top bar's selects sit in the ☰ menu on narrower windows. */
async function pick(page: Page, sel: string, value: string): Promise<void> {
  const menu = page.locator('#menu-toggle');
  if (await menu.isVisible()) await menu.click();
  await page.locator(sel).selectOption(value);
  if (await menu.isVisible()) await menu.click();
}
const starts = (page: Page): Promise<number> => page.evaluate(() => (window as unknown as { __starts: number }).__starts);

test('the keyboard plays notes like AmigaKlang: "," = C-3 at OCT 2; OCT moves the rows', async ({ page }) => {
  await freshInstrument(page);
  await expect(page.locator('#oct-select')).toHaveValue('2');
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  const before = await starts(page);
  await page.keyboard.press('Comma');
  await expect(page.locator('#note-select')).toHaveValue('C-3');
  await expect.poll(() => starts(page)).toBeGreaterThan(before);
  await page.keyboard.press('KeyZ');
  await expect(page.locator('#note-select')).toHaveValue('C-2');
  await pick(page, '#oct-select', '1');
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('KeyQ');
  await expect(page.locator('#note-select')).toHaveValue('C-2');
  await page.keyboard.press('KeyP');
  await expect(page.locator('#note-select')).toHaveValue('E-3');
});

test('typing a name does not play notes', async ({ page }) => {
  await freshInstrument(page);
  await pick(page, '#note-select', 'A-2');
  const name = page.locator('.instr-name-input').first();
  await name.click();
  await name.press('KeyZ');
  await expect(page.locator('#note-select')).toHaveValue('A-2');
});

test('a loop-generator instrument loops while the key is held and stops on release (V1.5 NoteOff)', async ({ page }) => {
  await freshInstrument(page);
  await page.evaluate(() => {
    const w = window as unknown as { __loops: boolean[]; __stops: number };
    w.__loops = []; w.__stops = 0;
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...a: Parameters<typeof start>) { w.__loops.push(this.loop); return start.apply(this, a); };
    const stop = AudioBufferSourceNode.prototype.stop;
    AudioBufferSourceNode.prototype.stop = function (...a: Parameters<typeof stop>) { w.__stops++; return stop.apply(this, a); };
  });
  await page.locator('.slots .slot-corner-insert').last().click();
  await page.locator('.op-picker-btn', { hasText: 'loop_gen' }).first().click();
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  const st = (): Promise<{ loops: boolean[]; stops: number }> =>
    page.evaluate(() => { const w = window as unknown as { __loops: boolean[]; __stops: number }; return { loops: w.__loops, stops: w.__stops }; });
  const before = await st();
  await page.keyboard.down('KeyZ');
  await expect.poll(async () => (await st()).loops.slice(before.loops.length)).toContain(true);
  const held = await st();
  await page.keyboard.up('KeyZ');
  await expect.poll(async () => (await st()).stops).toBeGreaterThan(held.stops);
});
