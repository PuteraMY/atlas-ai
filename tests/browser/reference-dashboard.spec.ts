import { expect, test } from '@playwright/test';

test('approved cloud-operations reference keeps incident evidence and synthetic provenance', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 930 });
  await page.goto('/');
  await expect(page.getByRole('navigation', { name: 'Workspace navigation' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Overview', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Cloud intelligence for incident response.' })).toBeVisible();

  await page.getByRole('button', { name: 'Load scenario: Error surge' }).click();
  await page.getByRole('button', { name: 'Switch language to Bahasa Melayu' }).click();
  await expect(page.getByRole('heading', { name: 'Lonjakan ralat', exact: true })).toBeVisible();
  await expect(page.locator('.incident-context strong')).toHaveText('09:40');
  await expect(page.getByText('DATA SIMULASI')).toBeVisible();
  await expect(page.getByText('Telemetri langsung tidak disambungkan')).toBeVisible();
  await expect(page.getByText('Inferens AI dinyahaktifkan untuk diagnosis operasi.', { exact: false })).toBeVisible();

  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({path:testInfo.outputPath('atlas-reference-desktop-bm.png'),animations:'disabled'});
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(1440);
});

test('approved reference adapts to phone without pretending to monitor cloud', async ({ page }, testInfo) => {
  await page.setViewportSize({width:390,height:844});
  await page.goto('/');
  await page.getByRole('button',{name:'Load scenario: Error surge'}).click();
  await page.getByRole('button',{name:'Switch language to Bahasa Melayu'}).click();
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(page.getByText('DATA SIMULASI')).toBeVisible();
  await expect(page.getByRole('button',{name:'Buka menu senario'})).toBeVisible();
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({path:testInfo.outputPath('atlas-reference-mobile-bm.png'),animations:'disabled'});
  await page.getByRole('button',{name:'Buka menu senario'}).click();
  await expect(page.getByRole('dialog',{name:'Menu senario'})).toBeVisible();
  await expect(page.getByRole('link',{name:'Simulasi & Replay'})).toBeVisible();
  await page.getByRole('button',{name:'Tutup menu senario'}).click();
});

test('incident selection, evidence citations and trained AI research lab remain interactive', async ({page})=>{
  await page.goto('/');
  await page.getByRole('button',{name:'Load scenario: Error surge'}).click();
  await page.getByRole('link',{name:'View incident assessment and evidence'}).click();
  await expect(page).toHaveURL(/#assessment$/);
  await expect(page.getByRole('heading',{name:'Incident assessment'})).toBeVisible();
  await page.getByRole('link',{name:'3 experimental AI models'}).click();
  await expect(page.getByRole('heading',{name:'Experimental model lab'})).toBeVisible();
  await page.getByRole('button',{name:'Run experimental AI models'}).click();
  await expect(page.getByRole('region',{name:'Experimental AI results'})).toBeVisible();
  await expect(page.getByText('ML detector')).toBeVisible();
  await expect(page.getByText('Neural detector')).toBeVisible();
  await expect(page.getByText('Fused detector')).toBeVisible();
});
