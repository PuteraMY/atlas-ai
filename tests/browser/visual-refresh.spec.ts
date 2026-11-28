import { expect, test } from '@playwright/test';

test('first-fold status differentiates rules diagnosis and trained research without live claims', async ({ page }) => {
  await page.goto('/');
  const status = page.getByRole('group', { name: 'Workspace status' });
  await expect(status.getByText('SIMULATED DATA')).toBeVisible();
  await expect(status.getByText('M2 evidence engine active')).toBeVisible();
  const research = status.getByRole('link', { name: /3 experimental AI models/ });
  await expect(research).toBeVisible();
  await expect(status.getByText('Live telemetry not connected')).toBeVisible();
  await research.click();
  await expect(page).toHaveURL(/#experimental-ai-title$/);
  await expect(page.getByRole('heading', { name: 'Experimental model lab' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Run experimental AI models' })).toBeVisible();
});

test('first-fold design stays within 320–1920 px and translates without changing diagnostic meaning', async ({ page }, testInfo) => {
  await page.goto('/');
  for (const width of [320, 390, 768, 1280, 1920]) {
    await page.setViewportSize({ width, height: 850 });
    await expect.poll(async () => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await expect(page.getByRole('heading', { name: 'Cloud intelligence for incident response.' })).toBeVisible();
    if (width === 390 || width === 1280) {
      await page.screenshot({ path: testInfo.outputPath(`refresh-${width}-english.png`), animations: 'disabled' });
    }
    await page.getByRole('button', { name: 'Switch language to Bahasa Melayu' }).click();
    await expect(page.getByText('Enjin bukti M2 aktif')).toBeVisible();
    await expect(page.getByText('Telemetri langsung tidak disambungkan')).toBeVisible();
    await expect.poll(async () => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if (width === 390 || width === 1280) {
      await page.screenshot({ path: testInfo.outputPath(`refresh-${width}-malay.png`), animations: 'disabled' });
    }
    await page.getByRole('button', { name: /Tukar bahasa ke bahasa Inggeris/ }).click();
  }
});

test('data and research status are accessible even with reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const research = page.getByRole('link', { name: /3 experimental AI models/ });
  await research.press('Enter');
  await expect(page.getByRole('heading', { name: 'Experimental model lab' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Incident assessment' })).toBeVisible();
});
