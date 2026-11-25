import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.notice')).toContainText('AI inference is disabled');
});

test('follows the error incident, inspects citations by keyboard and confirms against the real handler', async ({ page }) => {
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to diagnostics' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();
  await page.getByRole('button', { name: 'Error surge', exact: true }).click();
  const cursor = page.getByRole('slider');
  await page.getByRole('button', { name: /First threshold crossing/ }).focus();
  await page.keyboard.press('Enter');
  await expect(cursor).toBeFocused();
  await expect(cursor).toHaveAttribute('aria-valuetext', '09:40 · 6.1% · Threshold 5%');
  await page.keyboard.press('ArrowLeft');
  await expect(cursor).toHaveAttribute('aria-valuetext', '09:35 · 4.1% · Threshold 5%');
  await page.keyboard.press('Home');
  await expect(cursor).toHaveValue('0');
  await page.keyboard.press('End');
  await expect(cursor).toHaveValue('11');
  await page.getByText('Observation table', { exact: true }).click();
  await expect(page.getByRole('table').getByRole('row')).toHaveCount(13);
  await page.getByRole('button', { name: /synthetic:cpu:09:55/ }).click();
  await expect(cursor).toBeFocused();
  await expect(cursor).toHaveAttribute('aria-valuetext', '09:55 · 38% · Threshold 85%');
  await expect(page.getByRole('heading', { name: 'CPU utilization', exact: true })).toBeVisible();
  const response = page.waitForResponse('**/api/diagnose');
  await page.getByRole('button', { name: 'Check on server' }).click();
  const reply = await response;
  expect(reply.request().postDataJSON()).toEqual({ scenario: 'errors' });
  expect((await reply.json()).result.fallbackReason).toBe('disabled');
  await expect(page.getByRole('status')).toContainText('Server confirmed');
});

test('keeps the local finding through a network failure and a successful retry', async ({ page, context }) => {
  await page.getByRole('button', { name: 'Error surge', exact: true }).click();
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Check on server' }).click();
  await expect(page.getByRole('status')).toContainText('Server check failed');
  await expect(page.getByRole('heading', { name: 'Elevated request failures' })).toBeVisible();
  await context.setOffline(false);
  await page.getByRole('button', { name: 'Retry server check' }).click();
  await expect(page.getByRole('status')).toContainText('Server confirmed');
});

test('switching scenarios during a pending check restores the new local result', async ({ page }) => {
  await page.route('**/api/diagnose', () => {});
  await page.getByRole('button', { name: 'Check on server' }).click();
  await expect(page.getByRole('status')).toContainText('Checking evidence');
  await page.getByRole('button', { name: 'CPU saturation', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Compute saturation detected' })).toBeVisible();
  await expect(page.getByRole('status')).toContainText('Local assessment');
  await expect(page.getByRole('slider')).toHaveAttribute('aria-valuetext', /Threshold 85%/);
});

test('labels a client deadline and allows a fresh confirmation', async ({ page }) => {
  await page.clock.install();
  await page.route('**/api/diagnose', () => {}, { times: 1 });
  await page.getByRole('button', { name: 'Check on server' }).click();
  await page.clock.fastForward(17_000);
  await expect(page.getByRole('status')).toContainText('Server check timed out');
  await page.getByRole('button', { name: 'Retry server check' }).click();
  await expect(page.getByRole('status')).toContainText('Server confirmed');
});

test.describe('mobile Bahasa Melayu', () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' });
  test('inspects a touched observation, follows citations and recovers with reduced motion', async ({ page }) => {
    await page.getByRole('button', { name: 'Switch language to Bahasa Melayu' }).tap();
    await expect(page.locator('html')).toHaveAttribute('lang', 'ms');
    await page.getByRole('button', { name: 'Lonjakan ralat', exact: true }).tap();
    await expect(page.locator('.replay')).toHaveCSS('animation-name', 'none');
    await expect(page.locator('.scenario').first()).toHaveCSS('transition-duration', '0s');
    await expect(page.getByRole('heading', { name: 'Kegagalan permintaan meningkat' })).toBeVisible();
    await page.getByRole('button', { name: /Ambang pertama dicapai/ }).tap();
    const cursor = page.getByRole('slider', { name: 'Pilih cerapan carta' });
    await expect(cursor).toHaveAttribute('aria-valuetext', '09:40 · 6.1% · Ambang 5%');
    await cursor.tap({ position: { x: 8, y: 20 } });
    await expect(cursor).toHaveValue('0');
    await page.getByRole('button', { name: 'Cerapan seterusnya' }).tap();
    await expect(cursor).toHaveValue('1');
    await page.getByRole('button', { name: /synthetic:latency:09:55/ }).tap();
    await expect(cursor).toHaveAttribute('aria-valuetext', '09:55 · 139 ms · Ambang 450 ms');
    await page.route('**/api/diagnose', route => route.abort(), { times: 1 });
    await page.getByRole('button', { name: 'Semak pada pelayan' }).tap();
    await expect(page.getByRole('status')).toContainText('Semakan pelayan gagal');
    await page.getByRole('button', { name: 'Cuba semula' }).tap();
    await expect(page.getByRole('status')).toContainText('Pelayan mengesahkan');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
});
