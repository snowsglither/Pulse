// Captures avec données fictives, horloge figée au 4 janvier 2027. Lancer après « npm run preview ».
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const URL = process.env.PULSE_URL ?? 'http://localhost:4173/';
const OUT = process.env.PULSE_OUT ?? 'docs/captures';
const pages = (process.env.PULSE_PAGES ?? 'aujourdhui,entrainement,nutrition,courses,calendrier,progression,parametres').split(',');
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const errors = [];
for (const [name, viewport, mobile] of [['desktop', { width: 1366, height: 850 }, false], ['mobile', { width: 390, height: 844 }, true]]) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile, locale: 'fr-BE', timezoneId: 'Europe/Brussels', serviceWorkers: 'block' });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.clock.setFixedTime(new Date('2027-01-04T19:00:00+01:00'));
  await page.goto(URL);
  await page.getByText('Repas du jour').waitFor();
  const checks = page.getByRole('button', { name: /^J’ai mangé/ });
  await checks.first().click();
  await checks.first().click();
  for (const p of pages) {
    await page.goto(`${URL}#/${p}`);
    await page.waitForTimeout(900);
    await page.evaluate(() => Promise.all([...document.images].filter((i) => i.loading !== 'lazy').map((i) => i.decode().catch(() => {}))));
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (overflow > 0) errors.push(`défilement horizontal ${name} ${p} : ${overflow}px`);
    await page.screenshot({ path: `${OUT}/${name}-${p}.png`, fullPage: p !== 'aujourdhui' });
  }
  await context.close();
}
await browser.close();
console.log(errors.length ? errors.join('\n') : 'Aucune erreur ni débordement.');
