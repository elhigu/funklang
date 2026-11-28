import { test, expect } from '@playwright/test';
import { loctroFixture, hasLoctro } from '../tools/external-paths';

const FIXTURE = loctroFixture();

test('open loctro5, sidebar populates, file name displayed', async ({ page }) => {
  test.skip(!hasLoctro(), 'loctro5 fixture unavailable — set AKLANG_LOCTRO_FIXTURE');
  await page.goto('/');
  await expect(page.locator('#instr-list')).toBeAttached();
  await page.setInputFiles('#hidden-file-input', FIXTURE);
  await expect(page.locator('#file-name')).toHaveText('loctro5 3 chippisamplea.akp');
  await expect(page.locator('#instr-list .instr-row:not(.empty)').first()).toBeVisible();
});
