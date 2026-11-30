// The bytebeat formula plays as you type: every edit that compiles is applied and
// auditioned while the field keeps the focus (no Enter / leaving needed).
import { test, expect } from '@playwright/test';

test('typing a formula that compiles plays it without leaving the field', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    const w = window as unknown as { __starts: number };
    w.__starts = 0;
    const orig = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...a: Parameters<typeof orig>) { w.__starts++; return orig.apply(this, a); };
  });
  await page.locator('.instr-list .instr-row.empty').first().click();
  await page.locator('[data-empty-insert="0"]').click();
  await page.locator('.op-picker-btn', { hasText: 'bytebeat' }).first().click();
  const starts = (): Promise<number> => page.evaluate(() => (window as unknown as { __starts: number }).__starts);

  const formula = page.locator('input.bytebeat-formula');
  await formula.click();
  await formula.press('End');
  const before = await starts();
  await formula.pressSequentially('*3');
  await expect.poll(starts).toBeGreaterThan(before);
  await expect(formula).toBeFocused();
  await expect(formula).toHaveValue(/\*3$/);
});

test('fixing a broken formula clears the red instrument while still typing', async ({ page }) => {
  await page.goto('/');
  await page.locator('.instr-list .instr-row.empty').first().click();
  await page.locator('[data-empty-insert="0"]').click();
  await page.locator('.op-picker-btn', { hasText: 'bytebeat' }).first().click();
  const row = page.locator('.instr-list .instr-row.active');
  const formula = page.locator('input.bytebeat-formula');
  await formula.fill('t*');
  await formula.press('Enter'); // V1.5 applies a broken formula: the slot is silent, the instrument red
  await expect(row).toHaveClass(/invalid/);
  await formula.click();
  await formula.press('End');
  await formula.pressSequentially('3');
  await expect(row).not.toHaveClass(/invalid/);
  await expect(formula).toBeFocused();
});
