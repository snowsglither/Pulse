/** Conflit de frigo entre deux appareils sur le vrai serveur. Aucun appel IA. Ignoré sans identifiants. */
import { devices, expect, test, type BrowserContext, type Page } from '@playwright/test';

const password = process.env.PULSE_LIVE_PASSWORD;
const REST = 'https://klkptrgpmdgitleteuml.supabase.co/rest/v1/**';

test('frigo modifié sur les deux appareils avant synchronisation', async ({ browser }, info) => {
  test.skip(!password || info.project.name !== 'ordinateur', 'identifiants absents');
  test.setTimeout(300000);
  const settings = (page: Page) => page.evaluate(() => new Promise<any>((resolve) => {
    const req = indexedDB.open('pulse');
    req.onsuccess = () => { const get = req.result.transaction('kv').objectStore('kv').get('settings'); get.onsuccess = () => resolve(get.result); };
  }));
  const device = async (name: 'pc' | 'phone') => {
    const context: BrowserContext = await browser.newContext({ ...(name === 'phone' ? devices['Pixel 7'] : devices['Desktop Chrome']), locale: 'fr-BE', timezoneId: 'Europe/Brussels', serviceWorkers: 'block', baseURL: 'http://localhost:4173/' });
    context.setDefaultTimeout(20000);
    const page = await context.newPage();
    page.on('dialog', (d) => d.accept());
    await page.goto('./');
    await page.getByLabel('E-mail').fill('essai-c@test.invalid');
    await page.getByLabel('Mot de passe').fill(password!);
    await page.getByRole('button', { name: 'Se connecter' }).click();
    await page.getByRole('checkbox', { name: /J’accepte que mes données/ }).check();
    await page.getByRole('button', { name: 'Continuer' }).click();
    return { context, page };
  };
  const syncNow = async (page: Page) => {
    await page.goto('./#/parametres');
    const now = page.getByRole('button', { name: 'Synchroniser maintenant' });
    const enable = page.getByRole('button', { name: 'Activer la synchronisation' });
    await expect(now.or(enable)).toBeVisible({ timeout: 40000 });
    if (await enable.isVisible()) await enable.click({ timeout: 5000 }).catch(() => {});
    await now.click();
    await page.waitForTimeout(3500);
  };
  const add = async (page: Page, food: string, qty: string) => {
    const sheet = page.getByRole('dialog');
    await sheet.locator('select').first().selectOption(food);
    await sheet.getByLabel(/^Quantité/).fill(qty);
    await sheet.getByRole('button', { name: 'Ajouter', exact: true }).click();
    await expect(sheet.locator('select').first()).toHaveValue('');
  };
  const fridge = async (page: Page) => { await page.goto('./#/chef'); await page.getByRole('button', { name: 'Mon frigo' }).click(); };

  const pc = await device('pc');
  await pc.page.getByLabel('Âge (16 ans minimum)').or(pc.page.locator('main h1')).first().waitFor({ timeout: 40000 });
  if (await pc.page.getByLabel('Âge (16 ans minimum)').isVisible()) {
    await pc.page.getByLabel('Âge (16 ans minimum)').fill('30');
    await pc.page.getByLabel('Taille (cm)').fill('178');
    await pc.page.getByLabel('Poids (kg)').fill('82');
    await pc.page.getByLabel('Objectif principal').selectOption('maintien');
    for (let i = 0; i < 12; i++) {
      const create = pc.page.getByRole('button', { name: 'Créer mon programme' });
      if (await create.isVisible()) { await create.click(); break; }
      if (await pc.page.getByText('Jours disponibles').isVisible()) for (const n of [0, 2, 4]) await pc.page.getByRole('checkbox').nth(n).check();
      await pc.page.getByRole('button', { name: 'Suivant' }).click();
    }
  }
  await pc.page.waitForTimeout(6000);
  await syncNow(pc.page);
  const phone = await device('phone');
  await expect.poll(async () => (await settings(phone.page))?.profile?.weight, { timeout: 60000 }).toBeTruthy();
  await syncNow(phone.page);
  await syncNow(pc.page);
  // point de départ commun : frigo vide des deux côtés
  for (const page of [pc.page, phone.page]) expect(Object.keys((await settings(page)).pantry)).toEqual([]);

  await pc.context.route(REST, (r) => r.abort());
  await phone.context.route(REST, (r) => r.abort());
  await fridge(pc.page); await add(pc.page, 'riz', '500'); await add(pc.page, 'poulet', '300');
  await fridge(phone.page); await add(phone.page, 'oeuf', '6'); await add(phone.page, 'poulet', '800');
  console.log('   · PC avant', JSON.stringify((await settings(pc.page)).pantry), '— téléphone avant', JSON.stringify((await settings(phone.page)).pantry));

  await pc.context.unroute(REST); await syncNow(pc.page);
  await phone.context.unroute(REST); await syncNow(phone.page);
  await expect(phone.page.locator('p.warning[role=alert]')).toContainText('frigo : Blanc de poulet', { ignoreCase: true });
  const toasts = await phone.page.locator('p.warning[role=alert]').allInnerTexts();
  await syncNow(pc.page); await syncNow(phone.page);
  console.log('   · PC après', JSON.stringify((await settings(pc.page)).pantry), '— téléphone après', JSON.stringify((await settings(phone.page)).pantry), '— avertissement :', JSON.stringify(toasts));
  await pc.context.close(); await phone.context.close();
});

test('les deux comptes sont séparés', async ({ request }, info) => {
  test.skip(!password || info.project.name !== 'ordinateur', 'identifiants absents');
  const SERVER = 'https://klkptrgpmdgitleteuml.supabase.co', KEY = 'sb_publishable_mzDukzSVutFwf2xa0Ywqcw_bhT6-TAd';
  const login = async (email: string) => {
    const answer = await (await request.post(`${SERVER}/auth/v1/token?grant_type=password`, { headers: { apikey: KEY }, data: { email, password } })).json();
    return { id: answer.user.id as string, headers: { apikey: KEY, Authorization: `Bearer ${answer.access_token}` } };
  };
  const a = await login('essai-c@test.invalid'), b = await login('essai-d@test.invalid');
  const rows = async (who: typeof a, query: string) => await (await request.get(`${SERVER}/rest/v1/${query}`, { headers: who.headers })).json();
  expect((await rows(a, 'records?select=kind')).length).toBeGreaterThan(0);
  expect(await rows(b, `records?select=kind&user_id=eq.${a.id}`)).toEqual([]);
  expect(await rows(b, `ai_usage?select=id&user_id=eq.${a.id}`)).toEqual([]);
  expect(await rows(b, `profiles?select=id&id=eq.${a.id}`)).toEqual([]);
  const forged = await request.post(`${SERVER}/rest/v1/records`, { headers: b.headers, data: { user_id: a.id, kind: 'settings', id: 'intrus', data: {}, modified_at: new Date().toISOString() } });
  expect(forged.ok()).toBe(false);
  const patched = await request.patch(`${SERVER}/rest/v1/records?user_id=eq.${a.id}`, { headers: { ...b.headers, Prefer: 'return=representation' }, data: { data: {} } });
  expect(patched.ok() ? await patched.json() : []).toEqual([]);
});
