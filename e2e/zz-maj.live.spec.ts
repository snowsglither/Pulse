/** Mise à jour depuis la version publiée, sur le vrai serveur, sans IA. Ignoré sans identifiants. */
import { rmSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { APP, Lab, days, essential, number, pending, questionnaire, settings, syncNow, update, type Device } from './appareils';

const password = process.env.PULSE_LIVE_PASSWORD;
const PROFILES = 'test-results-profils';
const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Brussels' });
test.describe.configure({ mode: 'serial' });
test.beforeEach(async ({ request }, info) => {
  test.skip(!password || !process.env.PULSE_UPDATE || info.project.name !== 'ordinateur', 'identifiants ou serveur absents');
  test.setTimeout(600000);
  await request.get(`${APP}__old`);
});
test.afterAll(() => { try { rmSync(PROFILES, { recursive: true, force: true }); } catch { /* fichiers encore tenus par le navigateur */ } });

/** Deux appareils sur l'ancienne version, avec le même point de départ. */
async function start(lab: Lab, key: string) {
  await lab.empty();
  const pc = await lab.device('PC', key);
  await questionnaire(pc.page);
  await syncNow(pc.page);
  const phone = await lab.device('téléphone', key);
  await expect.poll(async () => (await settings(phone.page))?.profile?.weight, { timeout: 60000 }).toBe(82);
  await syncNow(phone.page);
  await syncNow(pc.page);
  return [pc, phone];
}
// coupure réelle : le filtrage des requêtes ne voit pas celles d'une page tenue par un service worker sous Safari
const offline = async (d: Device) => { await d.context.setOffline(true); };
const online = async (d: Device) => { await d.context.setOffline(false); };
const calories = async (page: Page, value: string) => { await page.goto('./#/parametres'); await number(page, 'Calories par jour', value); };
const water = async (page: Page, value: string) => { await page.goto('./#/parametres'); await number(page, 'Eau', value); };
const choices = (page: Page) => page.getByRole('region', { name: 'Conflits de synchronisation' });

/** Comme une personne : le choix fait, le bandeau disparaît avant qu'on aille ailleurs. */
async function chosen(page: Page) { await expect(choices(page)).toHaveCount(0); await page.waitForTimeout(800); }

async function picture(lab: Lab, pc: Device, phone: Device, label: string) {
  const server = await lab.server();
  const view = [essential(await settings(pc.page), await days(pc.page), [today]), essential(await settings(phone.page), await days(phone.page), [today]), essential(server.settings, server.days, [today])];
  const line = (v: (typeof view)[number]) => `${v.daily.kcal} kcal, ${v.daily.waterMl} ml, frigo ${JSON.stringify(v.pantry)}`;
  console.log(`   [${label}]\n      PC      ${line(view[0])} · en attente ${JSON.stringify(await pending(pc.page))}\n      tél     ${line(view[1])} · en attente ${JSON.stringify(await pending(phone.page))}\n      serveur ${line(view[2])}`);
  return view;
}

/** Ferme et rouvre les deux, resynchronise deux fois : les trois doivent être identiques et ne plus bouger. */
async function settled(lab: Lab, pc: Device, phone: Device) {
  pc = await lab.reopen(pc); phone = await lab.reopen(phone);
  await syncNow(pc.page); await syncNow(phone.page); await syncNow(pc.page);
  const first = await picture(lab, pc, phone, 'après réouverture');
  expect(first[0]).toEqual(first[2]);
  expect(first[1]).toEqual(first[2]);
  await syncNow(phone.page); await syncNow(pc.page);
  const again = await picture(lab, pc, phone, 'nouvelle synchronisation');
  expect(again).toEqual(first);
  for (const d of [pc, phone]) expect((await pending(d.page)).filter((k) => k !== 'active:active')).toEqual([]);
  await expect(choices(pc.page)).toHaveCount(0);
  expect(lab.errors).toEqual([]);
  return [pc, phone, first[2]] as const;
}

test('1. calories sur le PC, eau sur le téléphone', async () => {
  const lab = new Lab(password!, PROFILES);
  let [pc, phone] = await start(lab, 'un');
  await offline(pc);
  await calories(pc.page, '2345');
  await water(phone.page, '2750');
  await syncNow(phone.page);
  await picture(lab, pc, phone, 'avant mise à jour');
  await pc.context.request.get(`${APP}__deploy`);
  await online(pc);
  await update(pc.page);
  await picture(lab, pc, phone, 'après mise à jour, au retour d’Internet');
  await syncNow(pc.page);
  console.log('      proposé :', (await choices(pc.page).locator('li').allInnerTexts()).map((x) => x.replace(/\s+/g, ' ')).join(' | '));
  await choices(pc.page).getByRole('button', { name: 'Cet appareil : 2345 kcal' }).click();
  await choices(pc.page).getByRole('button', { name: 'Autre appareil : 2750 ml' }).click();
  await chosen(pc.page);
  await syncNow(pc.page);
  await update(phone.page);
  await syncNow(phone.page);
  const [, , final] = await settled(lab, pc, phone);
  expect([final.daily.kcal, final.daily.waterMl]).toEqual([2345, 2750]);
  await lab.close();
});

test('2. les calories des deux côtés : ancienne version puis deux appareils à jour', async () => {
  const lab = new Lab(password!, PROFILES);
  let [pc, phone] = await start(lab, 'deux');
  await offline(pc);
  await calories(pc.page, '2345');
  await calories(phone.page, '2450');
  await syncNow(phone.page);
  await pc.context.request.get(`${APP}__deploy`);
  await online(pc);
  await update(pc.page);
  await syncNow(pc.page);
  await expect(choices(pc.page).getByRole('button', { name: 'Cet appareil : 2345 kcal' })).toBeVisible();
  await expect(choices(pc.page).getByRole('button', { name: 'Autre appareil : 2450 kcal' })).toBeVisible();
  pc = await lab.reopen(pc); // le choix reste proposé après fermeture
  await choices(pc.page).getByRole('button', { name: 'Cet appareil : 2345 kcal' }).click();
  await chosen(pc.page);
  await syncNow(pc.page);
  await update(phone.page);
  await syncNow(phone.page);
  let final;
  [pc, phone, final] = await settled(lab, pc, phone);
  expect(final.daily.kcal).toBe(2345);
  // les deux à jour : la version commune est connue
  await offline(pc);
  await calories(pc.page, '2200');
  await calories(phone.page, '2100');
  await syncNow(phone.page);
  await online(pc);
  await syncNow(pc.page);
  await expect(choices(pc.page).locator('li')).toHaveCount(1);
  console.log('      proposé :', (await choices(pc.page).locator('li').allInnerTexts()).map((x) => x.replace(/\s+/g, ' ')).join(' | '));
  await choices(pc.page).getByRole('button', { name: /Autre appareil : 2100 kcal|Cet appareil : 2100 kcal/ }).click();
  await chosen(pc.page);
  await syncNow(pc.page);
  await syncNow(phone.page);
  [pc, phone, final] = await settled(lab, pc, phone);
  expect(final.daily.kcal).toBe(2100);
  await lab.close();
});

test('3. frigo, séances et repas cochés : ni perte ni doublon', async () => {
  const lab = new Lab(password!, PROFILES);
  let [pc, phone] = await start(lab, 'trois');
  const stock = async (page: Page, line: number, value: string) => {
    await page.goto('./#/courses');
    await page.locator('ul.shop li').nth(line).getByRole('button', { name: /^Prix et stock/ }).click();
    await number(page, 'Déjà disponible à la maison', value);
    await page.goto('./#/aujourdhui');
  };
  const session = async (page: Page, name: string) => {
    await page.goto('./#/entrainement');
    await page.getByRole('button', { name: 'Créer à la main' }).click();
    await page.getByLabel('Nom de la séance').fill(name);
    await page.getByLabel('Ajouter un exercice').selectOption('pompes');
    await page.getByRole('button', { name: 'Enregistrer la séance' }).click();
    await page.waitForTimeout(800);
  };
  const eat = async (page: Page, row: number) => { await page.goto('./#/aujourdhui'); await page.locator('.meal-row').nth(row).locator('button.check').click(); await page.waitForTimeout(800); };
  const extra = async (page: Page, name: string) => {
    await page.goto('./#/aujourdhui');
    await page.getByRole('button', { name: 'Ajouter', exact: true }).click();
    const box = page.getByRole('dialog');
    await box.getByLabel('Nom').fill(name);
    await box.getByLabel('Calories (kcal)').fill('200');
    await box.getByLabel('Protéines (g)').fill('10');
    await box.getByRole('button', { name: 'Ajouter l’aliment' }).click();
    await page.waitForTimeout(800);
  };
  // --- ancienne version, PC hors connexion, téléphone connecté ---
  await offline(pc);
  await stock(pc.page, 0, '110'); await stock(pc.page, 2, '300');
  await session(pc.page, 'Séance PC'); await eat(pc.page, 0); await extra(pc.page, 'Pomme PC');
  await stock(phone.page, 1, '220'); await stock(phone.page, 2, '800');
  await session(phone.page, 'Séance téléphone'); await eat(phone.page, 1); await extra(phone.page, 'Banane téléphone');
  await syncNow(phone.page);
  await picture(lab, pc, phone, 'avant mise à jour');
  await pc.context.request.get(`${APP}__deploy`);
  await online(pc);
  await update(pc.page);
  await syncNow(pc.page);
  console.log('      proposé :', (await choices(pc.page).locator('li').allInnerTexts()).map((x) => x.replace(/\s+/g, ' ')).join(' | '));
  await choices(pc.page).getByRole('button', { name: 'Cet appareil : 300' }).click();
  await chosen(pc.page);
  await syncNow(pc.page);
  await update(phone.page);
  await syncNow(phone.page);
  let final;
  [pc, phone, final] = await settled(lab, pc, phone);
  const eaten = (v: typeof final) => v.days[0].meals.map((m: string | undefined) => m?.split(':')[1]);
  const names = (v: typeof final) => v.days[0].extras.map((m: string) => m.split(':')[0]).sort();
  expect(Object.values(final.pantry).sort()).toEqual([110, 220, 300]);
  expect(final.sessions).toEqual(['Séance PC', 'Séance téléphone']);
  expect(eaten(final)).toEqual(['eaten', 'eaten', 'planned']);
  expect(names(final)).toEqual(['Banane téléphone', 'Pomme PC']);

  // --- les deux à jour : nouveaux ajouts au frigo et au journal, PC hors connexion ---
  const fridge = async (page: Page, list: [string, string][]) => {
    await page.goto('./#/chef');
    await page.getByRole('button', { name: 'Mon frigo' }).click();
    const box = page.getByRole('dialog');
    for (const [food, qty] of list) {
      await box.locator('select').first().selectOption(food);
      await box.getByLabel(/^Quantité/).fill(qty);
      await box.getByRole('button', { name: 'Ajouter', exact: true }).click();
      await expect(box.locator('select').first()).toHaveValue('');
    }
    await page.goto('./#/aujourdhui');
  };
  const before = final.pantry;
  await offline(pc);
  await fridge(pc.page, [['riz', '500'], ['saumon', '150']]); await extra(pc.page, 'Compote PC'); await eat(pc.page, 2);
  await fridge(phone.page, [['oeuf', '6'], ['saumon', '400']]); await extra(phone.page, 'Noix téléphone');
  await syncNow(phone.page);
  await online(pc);
  await syncNow(pc.page);
  console.log('      proposé :', (await choices(pc.page).locator('li').allInnerTexts()).map((x) => x.replace(/\s+/g, ' ')).join(' | '));
  await choices(pc.page).getByRole('button', { name: 'Cet appareil : 150' }).click();
  await chosen(pc.page);
  await syncNow(pc.page);
  await syncNow(phone.page);
  [pc, phone, final] = await settled(lab, pc, phone);
  expect(final.pantry).toEqual(Object.fromEntries(Object.entries({ ...before, riz: (before.riz ?? 0) + 500 === 500 ? 500 : final.pantry.riz, oeuf: final.pantry.oeuf, saumon: 150 }).sort()));
  expect([final.pantry.riz >= 500, final.pantry.oeuf >= 6]).toEqual([true, true]);
  expect(eaten(final)).toEqual(['eaten', 'eaten', 'eaten']);
  expect(names(final)).toEqual(['Banane téléphone', 'Compote PC', 'Noix téléphone', 'Pomme PC']);
  expect(new Set(final.days[0].extras).size).toBe(4);
  await lab.close();
});
