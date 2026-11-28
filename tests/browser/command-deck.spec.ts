import { expect, test } from '@playwright/test';

test('scenario command rail switches genuine synthetic cases and preserves evidence authority', async ({ page }) => {
  await page.goto('/');
  const cases = page.getByRole('group', { name: 'Select a simulated case' });
  const errors = cases.getByRole('button', { name: 'Load scenario: Error surge' });
  const healthy = cases.getByRole('button', { name: 'Load scenario: Healthy baseline' });
  await expect(healthy).toHaveAttribute('aria-pressed', 'true');
  await errors.click();
  await expect(errors).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('heading', { name: 'Error surge', exact: true })).toBeVisible();
  await expect(page.locator('.incident-context strong')).toHaveText('09:40');
  await expect(page.getByText('11.8%', { exact: false }).first()).toBeVisible();
  const evidence = page.getByRole('link', { name: 'View incident assessment and evidence' });
  await evidence.click();
  await expect(page).toHaveURL(/#assessment$/);
  await expect(page.getByRole('region', { name: 'Incident assessment' })).toBeVisible();
  await healthy.click();
  await expect(healthy).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.incident-context strong')).toHaveText('None');
  await expect(page.getByText('SIMULATED DATA')).toBeVisible();
});

test('command deck works at 320, 390 and 1440 pixels with a visible distinction between M2 and research AI', async ({ page }, testInfo) => {
  await page.goto('/');
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 920 });
    await expect(page.getByRole('heading', { name: 'Choose an incident to investigate' })).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if (width < 500) {
      await expect(page.locator('.case-deck-options')).toHaveCSS('overflow-x', 'auto');
      await expect(page.getByRole('button', { name: 'Open scenario menu' })).toBeVisible();
    }
    await page.screenshot({ path: testInfo.outputPath(`command-deck-${width}-en.png`), animations: 'disabled' });
    await page.getByRole('button', { name: 'Switch language to Bahasa Melayu' }).click();
    await expect(page.getByRole('heading', { name: 'Pilih senario untuk disiasat' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Muatkan senario: Lonjakan ralat' })).toHaveCount(1);
    await expect(page.getByText('Enjin bukti M2 aktif')).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if (width === 390) await page.screenshot({ path: testInfo.outputPath('command-deck-390-bm.png'), animations: 'disabled' });
    await page.getByRole('button', { name: /Tukar bahasa ke bahasa Inggeris/ }).click();
  }
});

test('reduced motion: incident selection remains keyboard-operable, read-only and evidence-cited', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const latency = page.getByRole('button', { name: 'Load scenario: Latency spike' });
  await latency.press('Enter');
  await expect(latency).toHaveAttribute('aria-pressed','true');
  await expect(page.getByRole('heading', { name: 'Latency spike' })).toBeVisible();
  await expect(page.locator('.incident-context strong')).toHaveText('09:45');
  await expect(page.getByRole('region', { name: 'Incident assessment' })).toBeVisible();
});
