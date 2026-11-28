import assert from 'node:assert/strict';
import process from 'node:process';
import { URL } from 'node:url';
import { previewProxy } from './preview-proxy.mjs';
import { chromium } from '@playwright/test';

const site = new URL(process.env.DEMO_URL);
if (!(site.protocol === 'https:' || site.origin.startsWith('http://127.0.0.1:'))) throw new Error('Use HTTPS outside loopback');
if (!process.env.DEMO_JUDGE_PASSWORD) throw new Error('A preview password is required');
const browser = await chromium.launch({ proxy: previewProxy(site), executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE });
try {
  const anonymous = await browser.newContext();
  const denied = await anonymous.request.get(site.origin);
  assert.equal(denied.status(), 401);
  await anonymous.close();
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce',
    httpCredentials: { origin: site.origin, username: 'judge', password: process.env.DEMO_JUDGE_PASSWORD, send: 'always' },
  });
  for (const route of ['healthz', 'readyz']) {
    const probe = await context.request.get(new URL('/api/' + route, site).href);
    assert.equal(probe.status(), 200);
    assert.equal((await probe.json()).status, route === 'readyz' ? 'ready' : 'ok');
  }
  const url = new URL('/api/diagnose', site).href;
  for (const scenario of ['healthy', 'errors', 'latency', 'saturation']) {
    for (const accept of ['application/json', 'application/vnd.atlas.diagnosis.v2+json']) {
      const reply = await context.request.post(url, { data: { scenario }, headers: { Accept: accept } });
      assert.equal(reply.status(), 200);
      assert.match(reply.headers()['cache-control'], /no-store/);
      const diagnosis = await reply.json();
      assert.equal(diagnosis.scenario, scenario);
      assert.equal(diagnosis.result.fallbackReason, 'disabled');
      assert.equal(diagnosis.result.evidence.length, 3);
      if (accept.includes('v2')) {
        assert.equal(diagnosis.status.requiresApproval, true);
        assert.equal(diagnosis.prediction.value, null);
      }
    }
  }
  assert.equal((await context.request.post(url, { data: {} })).status(), 400);
  assert.equal((await context.request.post(url, { data: { scenario: 'errors' }, headers: { 'Sec-Fetch-Site': 'cross-site' } })).status(), 403);
  const page = await context.newPage();
  await page.goto(site.origin);
  await page.getByRole('link', { name: 'Start investigation' }).tap();
  await page.getByRole('button', { name: /First threshold crossing/ }).tap();
  assert.match(await page.getByRole('slider').getAttribute('aria-valuetext'), /09:40 · 6.1%/);
  await page.getByRole('link', { name: 'Inspect observation' }).tap();
  assert.match(await page.getByRole('slider').getAttribute('aria-valuetext'), /09:55 · 11.8%/);
  await page.getByRole('button', { name: 'Check on server' }).tap();
  await page.getByRole('status').filter({ hasText: 'Server confirmed' }).waitFor();
  await page.getByRole('button', { name: /Switch language/ }).tap();
  assert.equal(await page.locator('html').getAttribute('lang'), 'ms');
  assert(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth));
  process.stdout.write('Verified authenticated mobile replay, both API contracts, health, security and BM.\n');
} finally { await browser.close(); }
