/**
 * Deux appareils sur le vrai serveur, sans aucun appel à l'IA. Ignoré sans PULSE_LIVE_PASSWORD.
 * Utilise le compte fictif essai-a et remet le lieu d'origine : les séances enregistrées ne changent pas.
 */
import { devices, expect, test, type Page } from '@playwright/test';

const password = process.env.PULSE_LIVE_PASSWORD;
const SERVER = 'https://klkptrgpmdgitleteuml.supabase.co';
const KEY = 'sb_publishable_mzDukzSVutFwf2xa0Ywqcw_bhT6-TAd';

test.skip(!password, 'identifiants absents');
test.setTimeout(200000);

async function device(browser: any, options: object) {
  const context = await browser.newContext({ ...options, locale: 'fr-BE', timezoneId: 'Europe/Brussels', serviceWorkers: 'block', baseURL: 'http://localhost:4173/' });
  const page: Page = await context.newPage();
  const ai: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/functions/v1/coach')) ai.push(r.url()); });
  page.on('dialog', (d) => d.accept());
  await page.goto('./');
  await page.getByLabel('E-mail').fill('essai-a@test.invalid');
  await page.getByLabel('Mot de passe').fill(password!);
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await page.getByRole('checkbox', { name: /J’accepte que mes données/ }).check();
  await page.getByRole('button', { name: 'Continuer' }).click();
  await page.locator('a[href="#/calendrier"]:visible').first().waitFor({ timeout: 60000 });
  return { page, context, ai };
}
async function sync(page: Page) {
  await page.goto('./#/parametres');
  await page.getByRole('button', { name: 'Synchroniser maintenant' }).click({ timeout: 60000 });
  await expect(page.getByText(/Synchronisé :/)).toBeVisible({ timeout: 30000 });
}
async function cardio(page: Page) {
  await page.goto('./#/calendrier');
  await page.getByRole('button', { name: /mercredi 30 décembre/i }).click();
  await page.getByRole('button', { name: 'Séance', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Cardio Maison', level: 2 })).toBeVisible();
}
const place = (page: Page) => page.getByRole('group', { name: 'Lieu', exact: true }).locator('[aria-pressed=true]');

test('même séance sur deux appareils, choix de lieu synchronisé puis annulé, visiteur anonyme exclu', async ({ browser }) => {
  const get = async () => {
    const auth = await (await fetch(`${SERVER}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'essai-a@test.invalid', password }) })).json();
    const rows = await (await fetch(`${SERVER}/rest/v1/records?select=data&kind=eq.settings`, { headers: { apikey: KEY, Authorization: `Bearer ${auth.access_token}` } })).json();
    return JSON.stringify(rows[0].data.sessions);
  };
  const before = await get();

  const pc = await device(browser, devices['Desktop Chrome']);
  const phone = await device(browser, devices['Pixel 7']);
  for (const d of [pc, phone]) {
    await cardio(d.page);
    await expect(place(d.page)).toHaveText('Maison');
    await expect(d.page.locator('article.exercise small').first()).toContainText('5×3 min');
  }
  await phone.page.getByRole('group', { name: 'Lieu', exact: true }).getByText('Salle').click();
  await phone.page.getByRole('button', { name: 'Garder cette adaptation' }).click();
  await phone.page.waitForTimeout(4000);
  await sync(phone.page);
  await sync(pc.page);
  await cardio(pc.page);
  await expect(place(pc.page)).toHaveText('Salle');

  await pc.page.getByRole('button', { name: 'Revenir à l’original' }).click();
  await expect(place(pc.page)).toHaveText('Maison');
  await pc.page.waitForTimeout(4000);
  await sync(pc.page);
  await sync(phone.page);
  await cardio(phone.page);
  await expect(place(phone.page)).toHaveText('Maison');
  await phone.page.reload();
  await cardio(phone.page); // un rechargement revient à aujourd'hui : on rouvre le 30
  await expect(place(phone.page)).toHaveText('Maison');

  expect(await get(), 'séances enregistrées intactes').toBe(before);
  expect([...pc.ai, ...phone.ai], 'aucun appel IA').toEqual([]);
  const anonymous = await fetch(`${SERVER}/rest/v1/records?select=*`, { headers: { apikey: KEY } });
  const rows = await anonymous.json();
  expect(Array.isArray(rows) ? rows : []).toEqual([]);
  await pc.context.close();
  await phone.context.close();
});
