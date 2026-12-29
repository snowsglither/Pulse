/** Vrai modèle, dans l'application, sur la fonction d'essai. PAYANT : ignoré sans identifiants. */
import { devices, expect, test, type Page } from '@playwright/test';

const password = process.env.PULSE_LIVE_PASSWORD;
const SERVER = 'https://klkptrgpmdgitleteuml.supabase.co';

test('Chef et Coach : proposer, refuser, accepter, synchroniser', async ({ browser }, info) => {
  test.skip(!password || info.project.name !== 'ordinateur', 'identifiants absents');
  test.setTimeout(400000);
  const settings = (page: Page) => page.evaluate(() => new Promise<any>((resolve) => { const req = indexedDB.open('pulse'); req.onsuccess = () => { const get = req.result.transaction('kv').objectStore('kv').get('settings'); get.onsuccess = () => resolve(get.result); }; }));
  const days = (page: Page) => page.evaluate(() => new Promise<any[]>((resolve) => { const req = indexedDB.open('pulse'); req.onsuccess = () => { const get = req.result.transaction('days').objectStore('days').getAll(); get.onsuccess = () => resolve(get.result); }; }));
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Brussels' });
  const todayOf = async (page: Page) => (await days(page)).find((d) => d.date === today);
  const device = async (name: 'pc' | 'phone') => {
    const context = await browser.newContext({ ...(name === 'phone' ? devices['iPhone 13'] : devices['Desktop Chrome']), locale: 'fr-BE', timezoneId: 'Europe/Brussels', serviceWorkers: 'block', baseURL: 'http://localhost:4173/' });
    context.setDefaultTimeout(30000);
    await context.route(`${SERVER}/functions/v1/coach`, (route) => route.continue({ url: `${SERVER}/functions/v1/coach-candidat` }));
    const page = await context.newPage();
    page.on('dialog', (d) => d.accept());
    await page.goto('./');
    await page.getByLabel('E-mail').fill('essai-c@test.invalid');
    await page.getByLabel('Mot de passe').fill(password!);
    await page.getByRole('button', { name: 'Se connecter' }).click();
    await page.getByRole('checkbox', { name: /J’accepte que mes données/ }).check();
    await page.getByRole('button', { name: 'Continuer' }).click();
    return page;
  };
  const syncNow = async (page: Page) => {
    await page.goto('./#/parametres');
    const now = page.getByRole('button', { name: 'Synchroniser maintenant' }), enable = page.getByRole('button', { name: 'Activer la synchronisation' });
    await expect(now.or(enable)).toBeVisible({ timeout: 40000 });
    // la synchronisation peut s'activer toute seule entre deux : on attend le bouton définitif
    if (await enable.isVisible()) await enable.click({ timeout: 5000 }).catch(() => {});
    await now.click();
    await page.waitForTimeout(3500);
  };
  const answered = (page: Page) => page.waitForResponse((r) => r.url().includes('/functions/v1/coach') && r.request().method() === 'POST', { timeout: 200000 });
  const chef = async (page: Page, message: string) => {
    await page.goto('./#/chef');
    await page.getByLabel(/Ta demande/).fill(message);
    await page.getByRole('button', { name: 'Envoyer au Chef' }).click();
    const consent = page.getByRole('button', { name: 'J’accepte', exact: true }), send = page.getByRole('button', { name: /^Envoyer «/ });
    await expect(consent.or(send)).toBeVisible();
    if (await consent.isVisible()) await consent.click();
    const reply = answered(page);
    await send.click();
    const body = await (await reply).json();
    await expect(page.getByText('Le Chef réfléchit…')).toBeHidden();
    console.log('     brut', JSON.stringify(body.actions).slice(0, 500), String(body.text).slice(0, 200));
    console.log('   ·', message, '→', body.error ?? (await page.locator('.proposals li').allInnerTexts()).join(' | '), `(${body.usage?.cost?.toFixed(5)} $)`);
  };
  const coach = async (page: Page, message: string) => {
    await page.goto('./#/coach');
    const consent = page.getByRole('button', { name: 'J’accepte', exact: true }), field = page.getByLabel(/^Ta demande/);
    await expect(consent.or(field)).toBeVisible();
    if (await consent.isVisible()) await consent.click();
    await field.fill(message);
    const reply = answered(page);
    await page.getByRole('button', { name: 'Envoyer' }).click();
    const body = await (await reply).json();
    await expect(page.getByText('Le coach réfléchit…')).toBeHidden();
    console.log('   ·', message, '→', body.error ?? (await page.locator('.proposals label').allInnerTexts()).join(' | '), `(${body.usage?.cost?.toFixed(5)} $)`);
  };

  const pc = await device('pc');
  await pc.locator('main h1').waitFor({ timeout: 40000 });
  await syncNow(pc);

  await chef(pc, 'Deux idées italiennes au poulet pour ce soir ?');
  const choose = pc.getByRole('button', { name: 'Choisir ce plat' }).first();
  await choose.or(pc.getByRole('button', { name: 'Accepter' })).first().click();
  await expect.poll(async () => (await todayOf(pc))?.meals.dinner?.recipeId).toMatch(/^r-/);

  const planned = (await todayOf(pc)).meals.lunch.replaced?.uid ?? (await todayOf(pc)).meals.lunch.uid;
  const stocked = (await settings(pc)).pantry;
  await pc.goto('./#/chef');
  await chef(pc, 'Ce midi c’était un kebab avec des frites, note-le.');
  await expect(pc.locator('.proposals li')).toContainText('À la place de');
  await pc.getByRole('button', { name: 'Accepter' }).click();
  await expect.poll(async () => (await todayOf(pc)).meals.lunch.replaced?.uid).toBe(planned);
  expect((await todayOf(pc)).extras).toHaveLength(0);
  expect((await settings(pc)).pantry).toEqual(stocked);

  const before = await settings(pc);
  await coach(pc, 'Je veux commencer une sèche progressive sur six mois.');
  await expect(pc.locator('.proposals')).toContainText('Objectif : sèche');
  await pc.getByRole('button', { name: /Refuser|Ignorer|Annuler/ }).first().click();
  const refused = await settings(pc);
  expect([refused.daily, refused.goalHistory, refused.goalPlan ?? null]).toEqual([before.daily, before.goalHistory, before.goalPlan ?? null]);

  await coach(pc, 'Je veux commencer une sèche progressive sur six mois.');
  const announced = (await pc.locator('.proposals').innerText()).match(/→ ([\d\s\u00a0\u202f]+) kcal/)![1].replace(/\D/g, '');
  await pc.getByRole('button', { name: /^(Appliquer|Accepter)/ }).first().click();
  await expect.poll(async () => String((await settings(pc)).daily.kcal)).toBe(announced);
  expect((await settings(pc)).goalHistory.length).toBeGreaterThanOrEqual(1);
  const figure = new RegExp(announced.replace(/(\d)(\d{3})/, '$1\\s?$2'));
  for (const route of ['nutrition', 'chef', 'coach']) { await pc.goto(`./#/${route}`); await expect(pc.locator('.targets')).toContainText(figure); }
  await pc.goto('./#/aujourdhui');
  await expect(pc.getByRole('button', { name: /Mes objectifs/ })).toContainText(figure);
  console.log('   · objectif annoncé et appliqué partout :', announced, 'kcal');

  await pc.waitForTimeout(4000);
  await syncNow(pc);
  const phone = await device('phone');
  await expect.poll(async () => (await settings(phone))?.daily?.kcal, { timeout: 60000 }).toBe(Number(announced));
  await expect.poll(async () => (await todayOf(phone))?.meals.lunch.replaced?.uid, { timeout: 60000 }).toBe(planned);
  const there = await todayOf(phone);
  expect(there.meals.lunch.replaced.uid).toBe(planned);
  expect((await settings(phone)).goalPlan.kind).toBe('seche-progressive');
  await phone.goto('./#/chef');
  await expect(phone.locator('.targets')).toContainText(figure);
  console.log('   · iPhone simulé : mêmes objectifs et même repas');
});
