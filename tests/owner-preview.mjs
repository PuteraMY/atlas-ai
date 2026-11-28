import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import process from 'node:process';
import { chromium } from '@playwright/test';

// Load exactly the distributable HTML, then disconnect before exercising the dashboard.
const html = await readFile(process.argv[2]);
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE });
const server = createServer((request, response) => {
  if (request.url !== '/') {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(html);
});
try {
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  const root = `http://127.0.0.1:${server.address().port}/`;
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const httpRequests = [];
  page.on('request', request => {
    if (/^https?:/.test(request.url())) httpRequests.push(request.url());
  });
  await page.goto(root);
  await page.context().setOffline(true);
  await page.getByRole('link', { name: 'Start investigation' }).click();
  await page.getByRole('heading', { name: 'Error surge' }).waitFor();
  await page.getByRole('button', { name: /First threshold crossing/ }).click();
  const cursor = page.getByRole('slider');
  assert.match(await cursor.getAttribute('aria-valuetext'), /09:40 · 6.1%/);
  await page.getByRole('link', { name: 'Inspect observation' }).click();
  assert.match(await cursor.getAttribute('aria-valuetext'), /09:55 · 11.8%/);
  await page.getByRole('button', { name: 'Check on server' }).click();
  await page.getByRole('status').filter({ hasText: 'Server check failed' }).waitFor();
  await page.getByRole('button', { name: /Switch language/ }).click();
  assert.equal(await page.locator('html').getAttribute('lang'), 'ms');
  assert(await page.evaluate(async () => {
    const { fonts, images } = globalThis.document;
    await fonts.ready;
    return [...images].every(image => image.naturalWidth > 0) && fonts.check('16px "Space Grotesk"');
  }));
  assert.deepEqual(httpRequests, [root]);
} finally {
  await browser.close();
  server.close();
}
