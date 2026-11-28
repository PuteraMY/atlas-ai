import { request as httpRequest } from 'node:http';
import { expect, test } from '@playwright/test';
// Allow the existing five-second client timeout plus browser scheduling overhead.
const deadlineAssertionTimeoutMs = 7_000;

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

test('rules-first production serving exposes process probes and validates diagnosis requests', async ({ request }) => {
  const health = await request.get('/api/healthz');
  expect(health.status()).toBe(200);
  expect(await health.json()).toEqual({ status: 'ok' });
  expect(health.headers()['cache-control']).toBe('no-store');
  const ready = await request.head('/api/readyz');
  expect(ready.status()).toBe(200);
  expect(await ready.text()).toBe('');
  expect((await request.post('/api/readyz')).status()).toBe(405);
  expect((await request.post('/api/diagnose', { data: { scenario: 'x'.repeat(256) } })).status()).toBe(413);
  expect((await request.post('/api/diagnose', { data: { scenario: 'invalid' } })).status()).toBe(400);
  expect((await request.post('/api/diagnose', { data: { scenario: 'errors' } })).status()).toBe(200);
});

test('production sheds a bounded burst and recovers', async ({ request }) => {
  const send = () => request.post('/api/diagnose', { data: { scenario: 'errors' } });
  const responses = await Promise.all(Array.from({ length: 72 }, send));
  const statuses = responses.map(response => response.status());
  expect(statuses).toContain(200);
  expect(statuses).toContain(429);
  expect(statuses.every(status => status === 200 || status === 429)).toBe(true);
  expect(responses.find(response => response.status() === 429)?.headers()['retry-after']).toBe('1');
  await expect.poll(async () => (await send()).status()).toBe(200);
});

test('production restricts browser cross-site API access and serves only build assets', async ({ request }) => {
  const home = await request.get('/');
  expect(home.status()).toBe(200);
  expect(home.headers()['content-security-policy']).toContain("frame-ancestors 'none'");
  expect((await request.get('/package.json')).status()).toBe(404);
  const blocked = await request.post('/api/diagnose', {
    headers: { 'Sec-Fetch-Site': 'cross-site' }, data: { scenario: 'errors' },
  });
  expect(blocked.status()).toBe(403);
  expect((await request.post('/api/diagnose', {
    headers: { 'Content-Type': 'application/json' }, data: '{',
  })).status()).toBe(400);
});

test('production bounds incomplete diagnosis uploads', async ({ baseURL }) => {
  const status = await new Promise<number | undefined>((resolve, reject) => {
    const req = httpRequest(new URL('/api/diagnose', baseURL), {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': '21' },
    }, res => {
      res.resume();
      res.once('end', () => { resolve(res.statusCode); req.destroy(); });
    });
    req.once('error', reject);
    req.setTimeout(4_000, () => req.destroy(new Error('No upload deadline response')));
    req.write('{');
  });
  expect(status).toBe(408);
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

test('desktop sidebar collapses by keyboard and moves its active indicator', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const sidebar = page.locator('.sidebar');
  const toggle = sidebar.locator('.sidebar-toggle');
  const indicator = sidebar.locator('.scenario-indicator');
  const shell = page.locator('.shell');
  await expect(shell).toHaveCSS('transition-property', 'grid-template-columns');
  await expect(shell).toHaveCSS('transition-timing-function', 'cubic-bezier(0.22, 1.14, 0.36, 1)');
  await expect(toggle).toHaveAccessibleName('Collapse sidebar');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(indicator).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)');
  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(toggle).toBeFocused();
  await expect(toggle).toHaveAccessibleName('Expand sidebar');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  const errors = sidebar.getByRole('button', { name: 'Error surge', exact: true });
  await expect(errors).toHaveAttribute('title', 'Error surge');
  await expect(errors.locator('.nav-text')).toBeHidden();
  await expect(indicator).toHaveCSS('transition-property', 'transform');
  await errors.click();
  await expect(errors).toHaveAttribute('aria-pressed', 'true');
  // The compact reference sidebar uses shorter rows; assert alignment, not legacy pixels.
  await expect.poll(async () => {
    const selected = await errors.boundingBox();
    const highlight = await indicator.boundingBox();
    if (!selected || !highlight) return 999;
    return Math.abs(selected.y - highlight.y);
  }).toBeLessThan(2);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(indicator).toHaveCSS('transition-duration', '0s');
  await page.getByRole('button', { name: /Switch language to Bahasa Melayu/ }).click();
  await expect(toggle).toHaveAccessibleName('Kembangkan bar sisi');
  const selected = sidebar.getByRole('button', { name: 'Lonjakan ralat', exact: true });
  await expect(selected).toHaveAttribute('title', 'Lonjakan ralat');
  await expect(sidebar.getByRole('link', { name: 'Pemantauan Simulasi' })).toHaveAttribute('title', 'Pemantauan Simulasi');
  await expect(sidebar.getByRole('link', { name: 'Pemantauan Simulasi' })).toHaveAttribute('href', '#signals');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(selected.locator('.nav-text')).toBeVisible();
  await expect(selected).toHaveAttribute('aria-pressed', 'true');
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
  await page.route('**/api/diagnose', () => {}, { times: 1 });
  await page.getByRole('button', { name: 'Check on server' }).click();
  await expect(page.getByRole('status')).toContainText('Server check timed out', { timeout: deadlineAssertionTimeoutMs });
  await page.getByRole('button', { name: 'Retry server check' }).click();
  await expect(page.getByRole('status')).toContainText('Server confirmed');
});

test.describe('mobile Bahasa Melayu', () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' });
  test('keeps keyboard focus in the scenario drawer and returns it on dismissal', async ({ page }) => {
    const trigger = page.getByRole('button', { name: 'Open scenario menu' });
    const drawer = page.getByRole('dialog', { name: 'Scenario menu' });
    await expect(page.getByRole('button', { name: 'Error surge', exact: true })).toBeHidden();
    await trigger.focus();
    await page.keyboard.press('Enter');
    await expect(drawer.getByRole('button', { name: 'Close scenario menu' })).toBeFocused();
    const navLinks = drawer.locator('.reference-side-links a');
    await expect(navLinks.first()).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(navLinks.first()).toBeFocused();
    for (let i = 1; i < await navLinks.count(); i++) {
      await page.keyboard.press('Tab');
    }
    await expect(navLinks.last()).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(drawer.getByRole('button', { name: 'Reset scenario' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await expect(trigger).toBeFocused();
    await trigger.tap();
    await drawer.getByRole('link', { name: 'Signal explorer' }).tap();
    await expect(drawer).toBeHidden();
    await expect(page).toHaveURL(/#signals$/);
  });

  test('inspects a touched observation, follows citations and recovers with reduced motion', async ({ page }) => {
    await page.getByRole('button', { name: 'Switch language to Bahasa Melayu' }).tap();
    await expect(page.locator('html')).toHaveAttribute('lang', 'ms');
    const trigger = page.getByRole('button', { name: 'Buka menu senario' });
    await trigger.tap();
    const drawer = page.getByRole('dialog', { name: 'Menu senario' });
    await expect(drawer).toBeVisible();
    await drawer.getByRole('button', { name: 'Lonjakan ralat', exact: true }).tap();
    await expect(drawer).toBeHidden();
    await expect(trigger).toBeFocused();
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
