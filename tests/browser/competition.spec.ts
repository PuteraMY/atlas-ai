import { expect, test } from '@playwright/test';
// The existing client aborts an unanswered diagnosis request after five seconds.
const diagnosisRequestDeadlineMs = 5_000;

test('rejects a mismatched server reply and preserves the cited observation through retry', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Error surge', exact: true }).click();
  const citation = page.getByRole('button', { name: /synthetic:errors:09:55/ });
  await citation.click();
  const cursor = page.getByRole('slider');
  const value = '09:55 · 11.8% · Threshold 5%';
  await expect(cursor).toHaveAttribute('aria-valuetext', value);
  await page.route('**/api/diagnose', async route => {
    // Both scenarios use the same timestamp and IDs. Different values must be rejected.
    const reply = await route.fetch({ postData: { scenario: 'healthy' } });
    const body = await reply.json();
    await route.fulfill({ json: { ...body, scenario: 'errors' } });
  }, { times: 1 });
  await page.getByRole('button', { name: 'Check on server' }).click();
  await expect(page.getByRole('status')).toContainText('Server check failed');
  await expect(cursor).toHaveAttribute('aria-valuetext', value);
  await expect(citation).toContainText('11.8%');
  await page.getByRole('button', { name: 'Retry server check' }).click();
  await expect(page.getByRole('status')).toContainText('AI inference is disabled');
  await expect(cursor).toHaveAttribute('aria-valuetext', value);
});

test('topology tracks replay and transfers keyboard focus to the selected signal', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Error surge', exact: true }).click();
  await page.getByRole('button', { name: /synthetic:errors:09:55/ }).click();
  const topology = page.getByRole('region', { name: 'Simulated topology' });
  await expect(topology.locator('time')).toHaveText('09:55');
  await expect(topology.getByRole('button', { name: /11.8%/ })).toHaveAttribute('aria-pressed', 'true');
  const cpu = topology.getByRole('button', { name: /CPU/ });
  await cpu.press('Enter');
  await expect(cpu).toHaveAttribute('aria-pressed', 'true');
  const cursor = page.getByRole('slider');
  await expect(cursor).toBeFocused();
  await cursor.press('Home');
  await expect(topology.locator('time')).toHaveText('09:00');
  await page.getByRole('button', { name: /Switch language to Bahasa Melayu/ }).click();
  await expect(page.getByRole('region', { name: 'Topologi simulasi' }).locator('time')).toHaveText('09:00');
});

test('replay playback, seek cancellation and bilingual controls stay synchronized', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Error surge', exact: true }).click();
  const play = page.getByRole('button', { name: 'Play replay' });
  const progress = page.getByRole('progressbar', { name: 'Replay progress' });
  const topology = page.getByRole('region', { name: 'Simulated topology' });
  await expect(progress).toHaveAttribute('value', '12');
  await play.click();
  await expect(page.getByRole('button', { name: 'Pause' })).toHaveAttribute('aria-pressed', 'true');
  await expect(progress).toHaveAttribute('value', '1');
  await expect(topology.locator('time')).toHaveText('09:00');
  await page.getByRole('slider').focus();
  await page.getByRole('slider').press('End');
  await expect(page.getByRole('button', { name: 'Play replay' })).toHaveAttribute('aria-pressed', 'false');
  await expect(progress).toHaveAttribute('value', '12');
  await expect(topology.locator('time')).toHaveText('09:55');
  await page.getByRole('button', { name: 'Switch language to Bahasa Melayu' }).click();
  await expect(page.getByRole('button', { name: 'Main ulang tayang' })).toBeVisible();
  await expect(page.getByRole('progressbar', { name: 'Kemajuan ulang tayang' })).toHaveAttribute('value', '12');
  await expect(page.getByText('Telemetri langsung tidak disambungkan')).toBeVisible();
});

test('pausing replay freezes the cursor until playback resumes', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Error surge', exact: true }).click();
  await page.getByRole('button', { name: 'Play replay' }).click();
  const progress = page.getByRole('progressbar', { name: 'Replay progress' });
  await expect(progress).toHaveAttribute('value', '1');
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByRole('button', { name: 'Play replay' })).toHaveAttribute('aria-pressed', 'false');
  const pausedAt = await progress.getAttribute('value');
  await page.waitForTimeout(1200);
  await expect(progress).toHaveAttribute('value', pausedAt!);
  await page.getByRole('button', { name: 'Play replay' }).click();
  await expect.poll(async () => Number(await progress.getAttribute('value'))).toBeGreaterThan(Number(pausedAt));
});

test('replay stops on the final tick and restarts from the first observation', async ({ page }) => {
  await page.clock.install();
  await page.goto('/');
  const cursor = page.getByRole('slider');
  await cursor.press('ArrowLeft');
  await expect(cursor).toHaveValue('10');
  const play = page.getByRole('button', { name: 'Play replay' });
  await play.click();
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  await page.clock.runFor(900);
  await expect(cursor).toHaveValue('11');
  await expect(play).toBeVisible({ timeout: 500 });
  await play.click();
  await expect(cursor).toHaveValue('0');
});

test('reset restores the latest healthy observation and keeps keyboard focus', async ({ page }) => {
  await page.goto('/');
  const play = page.getByRole('button', { name: 'Play replay' });
  await play.click();
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  const reset = page.getByRole('button', { name: 'Reset scenario' });
  await reset.press('Enter');
  await expect(play).toBeVisible();
  await expect(page.getByRole('slider')).toHaveValue('11');
  await expect(reset).toBeFocused();
});

test('offers retry after a validated provider fallback', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Error surge', exact: true }).click();
  await page.route('**/api/diagnose', async route => {
    const reply = await route.fetch();
    const body = await reply.json();
    await route.fulfill({ json: { ...body, result: { ...body.result, fallbackReason: 'provider-error' } } });
  }, { times: 1 });
  await page.getByRole('button', { name: 'Check on server' }).click();
  await expect(page.getByRole('status')).toContainText('AI provider unavailable');
  await page.getByRole('button', { name: 'Retry server check' }).click();
  await expect(page.getByRole('status')).toContainText('AI inference is disabled');
});

test('moves the cloud layers in opposite directions with a mouse and clears motion on leave', async ({ page }) => {
  await page.goto('/');
  const hero = page.locator('.cloud-hero');
  const bounds = (await hero.boundingBox())!;
  const layers = hero.locator('.cloud-hero__near, .cloud-hero__far');
  const offsets = () => layers.evaluateAll(nodes => nodes.map(node => new DOMMatrix(getComputedStyle(node).transform).m41));
  await page.mouse.move(bounds.x + bounds.width * 0.8, bounds.y + bounds.height * 0.7);
  await expect.poll(async () => {
    const [far, near] = await offsets();
    return far < -0.5 && near > 2;
  }).toBe(true);
  await page.mouse.move(0, 0);
  await expect.poll(offsets).toEqual([0, 0]);
});

test('resets active cloud parallax when reduced motion is enabled', async ({ page }) => {
  await page.goto('/');
  const hero = page.locator('.cloud-hero');
  const art = hero.locator('.cloud-hero__art');
  const offset = () => art.evaluate(node => (node as SVGElement).style.getPropertyValue('--cloud-x'));
  const bounds = (await hero.boundingBox())!;
  await page.mouse.move(bounds.x + bounds.width * 0.8, bounds.y + bounds.height * 0.7);
  await expect.poll(offset).not.toBe('');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect.poll(offset).toBe('');
  await page.mouse.move(bounds.x + bounds.width * 0.2, bounds.y + bounds.height * 0.7);
  await expect(hero.locator('.cloud-hero__near')).toHaveCSS('transform', 'none');
  expect(await offset()).toBe('');
});

test('keeps the bilingual dashboard within the viewport at competition widths', async ({ page }, info) => {
  test.setTimeout(60_000);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto('/');
  for (const width of [320, 390, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    for (const language of ['en', 'ms']) {
      if (language === 'ms') await page.getByRole('button', { name: 'Switch language to Bahasa Melayu' }).click();
      await expect(page.locator('html')).toHaveAttribute('lang', language);
      const desktop = page.locator('.sidebar');
      const drawerTrigger = page.locator('.drawer-trigger');
      if (width < 801) {
        await expect(desktop).toBeHidden();
        await expect(drawerTrigger).toBeVisible();
        await drawerTrigger.click();
        const drawer = page.getByRole('dialog', { name: language === 'ms' ? 'Menu senario' : 'Scenario menu' });
        await expect(drawer).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(drawer).toBeHidden();
      } else {
        await expect(desktop).toBeVisible();
        await expect(drawerTrigger).toBeHidden();
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${width}px ${language}`).toBeLessThanOrEqual(width);
      await page.screenshot({ path: info.outputPath(`${width}-${language}.png`), animations: 'disabled' });
    }
    await page.getByRole('button', { name: /Tukar bahasa ke bahasa Inggeris/ }).click();
  }
  expect(errors).toEqual([]);
});

test('moves keyboard focus from the mobile drawer to the linked section', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Open scenario menu' }).press('Enter');
  const drawer = page.getByRole('dialog');
  await drawer.getByRole('link', { name: 'Incident assessment' }).press('Enter');
  await expect(drawer).toBeHidden();
  await expect(page).toHaveURL(/#assessment$/);
  await expect(page.getByRole('region', { name: 'Incident assessment' })).toBeFocused();
  await expect(page.getByRole('button', { name: 'Play replay' })).toHaveCSS('min-height', '44px');
});

test('captures the desktop rehearsal', async ({ page }, info) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Error surge', exact: true }).click();
  await page.getByRole('button', { name: 'Check on server' }).click();
  await expect(page.getByRole('status')).toContainText('AI inference is disabled');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath('desktop-en.png'), fullPage: true, animations: 'disabled' });
});

test.describe('390px mobile rehearsal', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test('keeps the cloud illustration static on touch without reduced motion', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/');
    const hero = page.locator('.cloud-hero');
    await expect(hero).toBeVisible();
    expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
    await hero.tap();
    await expect(hero.locator('.cloud-hero__near')).toHaveCSS('transform', 'none');
    expect(await hero.locator('.cloud-hero__art').evaluate(node => (node as SVGElement).style.getPropertyValue('--cloud-x'))).toBe('');
  });

  test('captures the error surge and verifies evidence alignment', async ({ page }, info) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Open scenario menu' }).tap();
    const reset = page.getByRole('dialog').getByRole('button', { name: 'Reset scenario' });
    await expect(reset).toHaveCSS('width', '44px');
    await expect(reset).toHaveCSS('height', '44px');
    await page.screenshot({ path: info.outputPath('mobile-390-drawer.png'), animations: 'disabled' });
    await page.getByRole('button', { name: 'Error surge', exact: true }).tap();
    await page.getByRole('button', { name: /synthetic:errors:09:55/ }).tap();
    await expect(page.getByRole('slider')).toHaveAttribute('aria-valuetext', '09:55 · 11.8% · Threshold 5%');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath('mobile-390-en.png'), fullPage: true, animations: 'disabled' });
  });
});

test.describe('narrow mobile rehearsal', () => {
  test.use({ viewport: { width: 320, height: 740 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' });
  test('keeps keyboard evidence usable offline and translates an in-flight deadline', async ({ page, context }, info) => {
    await page.clock.install();
    await page.goto('/');
    await page.getByRole('button', { name: 'Open scenario menu' }).tap();
    await page.getByRole('button', { name: 'CPU saturation', exact: true }).tap();
    await page.route('**/api/diagnose', () => {}, { times: 1 });
    await page.getByRole('button', { name: 'Check on server' }).tap();
    await expect(page.getByRole('status')).toContainText('Checking evidence');
    await page.getByRole('button', { name: 'Switch language to Bahasa Melayu' }).tap();
    await expect(page.getByRole('status')).toContainText('Menyemak bukti');
    await page.clock.fastForward(diagnosisRequestDeadlineMs);
    await expect(page.getByRole('status')).toContainText('Masa semakan pelayan tamat');
    await context.setOffline(true);
    await page.getByRole('button', { name: 'Cuba semula' }).tap();
    await expect(page.getByRole('status')).toContainText('Semakan pelayan gagal');
    const summary = page.getByText('Jadual cerapan', { exact: true });
    await summary.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('table').getByRole('row')).toHaveCount(13);
    await page.getByRole('button', { name: /synthetic:cpu:09:55/ }).focus();
    await page.keyboard.press('Enter');
    const cursor = page.getByRole('slider', { name: 'Pilih cerapan carta' });
    await expect(cursor).toBeFocused();
    await expect(cursor).toHaveAttribute('aria-valuetext', '09:55 · 99% · Ambang 85%');
    await page.keyboard.press('Home');
    await expect(cursor).toHaveValue('0');
    await expect(page.locator('.replay')).toHaveCSS('animation-name', 'none');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await context.setOffline(false);
    await page.getByRole('button', { name: 'Cuba semula' }).tap();
    await expect(page.getByRole('status')).toContainText('Inferens AI dinyahaktifkan');
    await page.screenshot({ path: info.outputPath('mobile-bm.png'), fullPage: true, animations: 'disabled' });
    await page.getByRole('button', { name: /Tukar bahasa ke bahasa Inggeris/ }).tap();
    await expect(page.getByRole('status')).toContainText('Server confirmed');
    await expect(page.getByRole('slider')).toHaveValue('0');
  });
});

test('starts the featured investigation and traces its advisory to the source', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Start investigation' }).press('Enter');
  await expect(page.getByRole('heading', { name: 'Error surge' })).toBeVisible();
  await expect(page).toHaveURL(/#assessment$/);
  const thumbnail = page.getByRole('button', { name: 'Toggle incident preview' });
  await thumbnail.press('Enter');
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  await thumbnail.press('Space');
  await expect(thumbnail).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('button', { name: /First threshold crossing/ }).click();
  await expect(page.getByRole('slider')).toHaveAttribute('aria-valuetext', /09:40 · 6.1%/);
  await page.getByRole('link', { name: 'Inspect observation' }).press('Enter');
  const cursor = page.getByRole('slider');
  await expect(cursor).toBeFocused();
  await expect(cursor).toHaveAttribute('aria-valuetext', '09:55 · 11.8% · Threshold 5%');
});
