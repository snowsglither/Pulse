/** Mise à jour depuis la version publiée, sur le vrai serveur, sans IA. Ignoré sans identifiants. */
import { devices, expect, test, type BrowserContext, type Page } from '@playwright/test';

const password = process.env.PULSE_LIVE_PASSWORD;
const APP = 'http://localhost:4180/';
const REST = 'https://klkptrgpmdgitleteuml.supabase.co/rest/v1/**';

test('ancienne version puis mise à jour : rien n’est perdu', async ({ browser, request }, info) => {
  test.skip(!password || !process.env.PULSE_UPDATE || info.project.name !== 'ordinateur', 'identifiants ou serveur absents');
  test.setTimeout(400000);
  await request.get(`${APP}__old`);
  const read = <T,>(page: Page, store: string) => page.evaluate((s) => new Promise<any>((resolve) => { const req = indexedDB.open('pulse'); req.onsuccess = () => { const all = req.result.transaction(s).objectStore(s).getAll(); all.onsuccess = () => resolve(all.result); }; }), store) as Promise<T>;
  const settings = async (page: Page) => (await read<any[]>(page, 'kv')).find((v) => v?.daily);
  const days = (page: Page) => read<any[]>(page, 'days');
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Brussels' });
  const errors: string[] = [];
  const device = async (name: 'pc' | 'phone') => {
    const context: BrowserContext = await browser.newContext({ ...(name === 'phone' ? devices['Pixel 7'] : devices['Desktop Chrome']), locale: 'fr-BE', timezoneId: 'Europe/Brussels', baseURL: APP });
    context.setDefaultTimeout(30000);
    const page = await context.newPage();
    page.on('dialog', (d) => d.accept());
    page.on('pageerror', (e) => errors.push(`${name} : ${e.message}`));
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
    const now = page.getByRole('button', { name: 'Synchroniser maintenant' }), enable = page.getByRole('button', { name: 'Activer la synchronisation' });
    await expect(now.or(enable)).toBeVisible({ timeout: 40000 });
    if (await enable.isVisible()) await enable.click({ timeout: 5000 }).catch(() => {});
    await now.click();
    await page.waitForTimeout(3500);
  };
  const number = async (page: Page, label: string, value: string) => { const field = page.getByLabel(label, { exact: false }).first(); await field.fill(value); await field.blur(); await page.waitForTimeout(500); };
  const version = async (page: Page) => { await page.goto('./#/aujourdhui'); return (await page.getByRole('button', { name: /Mes objectifs/ }).count()) ? 'nouvelle' : 'ancienne'; };

  const state = async (label: string, page: Page) => {
    const s = await settings(page);
    const meta = (await read<any[]>(page, 'sync')).find((x) => x.key === 'settings:settings');
    console.log(`     [${label}] kcal ${s.daily.kcal} eau ${s.daily.waterMl} · date ${meta?.at} dirty ${meta?.dirty} base ${meta?.base ? meta.base.daily.kcal + '/' + meta.base.daily.waterMl : 'aucune'}`);
  };
  // --- ancienne version sur les deux appareils ---
  const pc = await device('pc');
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
  await pc.page.waitForTimeout(5000);
  await syncNow(pc.page);
  const phone = await device('phone');
  await expect.poll(async () => (await settings(phone.page))?.profile?.weight, { timeout: 60000 }).toBe(82);
  await syncNow(phone.page);
  await syncNow(pc.page);
  expect(await version(pc.page)).toBe('ancienne');

  // --- hors synchronisation : le PC modifie sans pouvoir envoyer ---
  await pc.context.route(REST, (r) => r.abort());
  await pc.page.goto('./#/aujourdhui');
  await pc.page.getByRole('checkbox', { name: /mangé|Déjeuner/i }).first().click().catch(async () => { await pc.page.locator('.meal-row button').nth(1).click(); });
  await pc.page.goto('./#/parametres');
  await number(pc.page, 'Calories par jour', '2345');
  await pc.page.goto('./#/entrainement');
  await pc.page.getByRole('button', { name: 'Créer à la main' }).click();
  await pc.page.getByLabel('Nom de la séance').fill('Séance fictive de mise à jour');
  await pc.page.getByLabel('Ajouter un exercice').selectOption('pompes');
  await pc.page.getByRole('button', { name: 'Enregistrer la séance' }).click();
  await expect.poll(async () => (await settings(pc.page)).sessions.length).toBe(1);
  const eaten = (await days(pc.page)).find((d) => d.date === today).meals;
  expect(Object.values(eaten).filter((m: any) => m.status === 'eaten').length).toBe(1);
  // --- pendant ce temps, le téléphone envoie un autre changement ---
  await phone.page.goto('./#/parametres');
  await number(phone.page, 'Eau', '2750');
  await state('téléphone modifié', phone.page);
  await syncNow(phone.page);
  await state('téléphone synchronisé', phone.page);
  await state('PC hors ligne', pc.page);

  // --- mise à jour ---
  await request.get(`${APP}__deploy`);
  await pc.context.unroute(REST);
  await pc.page.goto('./#/aujourdhui');
  await pc.page.reload();
  await pc.page.locator('main h1').waitFor();
  await expect.poll(() => version(pc.page), { timeout: 60000 }).toBe('nouvelle');
  await state('PC à jour', pc.page);
  await syncNow(pc.page);
  await state('PC synchronisé', pc.page);
  // les calories modifiées sous l'ancienne version ne peuvent pas être départagées : elles sont proposées à la reprise
  const aside = pc.page.getByRole('region', { name: 'Valeurs mises de côté' });
  if ((await settings(pc.page)).daily.kcal !== 2345) {
    console.log('   · proposé à la reprise :', (await aside.locator('li').allInnerTexts()).join(' | ').replace(/\n/g, ' '));
    await aside.getByRole('listitem').filter({ hasText: 'Calories par jour' }).getByRole('button', { name: 'Reprendre' }).click();
    await aside.getByRole('button', { name: 'J’ai vérifié' }).click();
    await expect.poll(async () => (await settings(pc.page)).daily.kcal).toBe(2345);
    await syncNow(pc.page);
  }
  const after = await settings(pc.page);
  console.log('   · PC après mise à jour : kcal', after.daily.kcal, 'eau', after.daily.waterMl, 'séances', after.sessions.map((s: any) => s.name), 'repas', Object.values((await days(pc.page)).find((d) => d.date === today).meals).map((m: any) => m.status));
  expect(after.daily.kcal).toBe(2345);
  expect(after.sessions.map((s: any) => s.name)).toEqual(['Séance fictive de mise à jour']);
  expect(Object.values((await days(pc.page)).find((d) => d.date === today).meals).filter((m: any) => m.status === 'eaten').length).toBe(1);
  for (const route of ['entrainement', 'nutrition', 'courses']) { await pc.page.goto(`./#/${route}`); await expect(pc.page.locator('main h1')).toBeVisible(); }

  // --- téléphone encore ancien : il reçoit les nouvelles données sans se bloquer ---
  await request.get(`${APP}__old`);
  await syncNow(phone.page);
  for (const route of ['entrainement', 'nutrition', 'courses', 'aujourdhui']) { await phone.page.goto(`./#/${route}`); await expect(phone.page.locator('main h1')).toBeVisible(); }
  await request.get(`${APP}__deploy`);
  await phone.page.goto('./#/aujourdhui');
  await phone.page.reload();
  await expect.poll(() => version(phone.page), { timeout: 60000 }).toBe('nouvelle');
  await syncNow(phone.page);
  await syncNow(pc.page);
  await state('téléphone final', phone.page);
  await state('PC final', pc.page);
  expect((await settings(phone.page)).daily.kcal).toBe(2345);
  expect((await settings(phone.page)).sessions.length).toBe(1);

  // --- frigo : ajouts des deux côtés hors connexion ---
  const add = async (page: Page, food: string, qty: string) => {
    const box = page.getByRole('dialog');
    await box.locator('select').first().selectOption(food);
    await box.getByLabel(/^Quantité/).fill(qty);
    await box.getByRole('button', { name: 'Ajouter', exact: true }).click();
    await expect(box.locator('select').first()).toHaveValue('');
  };
  await pc.context.route(REST, (r) => r.abort());
  await phone.context.route(REST, (r) => r.abort());
  for (const [page, list] of [[pc.page, [['riz', '500'], ['poulet', '300']]], [phone.page, [['oeuf', '6'], ['poulet', '800']]]] as const) {
    await page.goto('./#/chef');
    await page.getByRole('button', { name: 'Mon frigo' }).click();
    for (const [food, qty] of list) await add(page, food, qty);
  }
  await pc.context.unroute(REST); await syncNow(pc.page);
  await phone.context.unroute(REST); await syncNow(phone.page);
  await expect(phone.page.locator('p.warning[role=alert]')).toContainText('frigo : Blanc de poulet');
  await syncNow(pc.page);
  console.log('   · frigo PC', JSON.stringify((await settings(pc.page)).pantry), '— téléphone', JSON.stringify((await settings(phone.page)).pantry));
  expect((await settings(pc.page)).pantry).toEqual({ riz: 500, oeuf: 6, poulet: 800 });
  expect((await settings(phone.page)).pantry).toEqual({ riz: 500, oeuf: 6, poulet: 800 });
  expect(errors).toEqual([]);
});
