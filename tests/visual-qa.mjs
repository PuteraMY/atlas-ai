import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import process from 'node:process';

const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE });
const directory = 'docs/visual-qa';
try {
  await mkdir(directory, { recursive: true });
  for (const width of [1920, 1440, 768, 390, 320]) {
    const height = width >= 1440 ? 960 : width === 768 ? 950 : 830;
    const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' });
    await page.goto(process.env.DEMO_URL ?? 'http://127.0.0.1:8080');
    if (width <= 800) await page.getByRole('button', { name: 'Open scenario menu' }).click();
    await page.getByRole('button', { name: 'Error surge', exact: true }).click();
    if (width === 1440 || width === 320) {
      await page.getByRole('button', { name: /Switch language/ }).click();
    }
    const contentWidth = await page.evaluate(async () => {
      await globalThis.document.fonts.ready;
      await Promise.all([...globalThis.document.images].map(image => image.decode()));
      globalThis.scrollTo(0, 0);
      return globalThis.document.documentElement.scrollWidth;
    });
    if (contentWidth > width) throw new Error(`Content width ${contentWidth} exceeds ${width}px`);
    await page.screenshot({ path: `${directory}/phase6c-${width}.jpg`, fullPage: true, quality: 88 });
    await page.close();
  }
} finally {
  await browser.close();
}
