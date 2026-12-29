import { expect, test, type Page } from '@playwright/test';
import { fakeSession } from './fausse-session';

/** PULSE Chef et « Mes objectifs », sans aucun appel au serveur ni à l'IA. */
test.use({ serviceWorkers: 'block' });
test.beforeEach(async ({ page }) => {
  await fakeSession(page);
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('dialog', (d) => d.accept());
  (page as any).problems = problems;
  await page.clock.setFixedTime(new Date('2027-02-01T12:00:00+01:00'));
});
test.afterEach(async ({ page }) => { expect((page as any).problems).toEqual([]); });

async function open(page: Page, route: string) {
  await page.goto(`./#/${route}`);
  await page.locator('main h1').waitFor();
}
/** Réglages fictifs : passe le questionnaire. */
async function seed(page: Page) {
  await open(page, 'aujourdhui');
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const req = indexedDB.open('pulse');
    req.onsuccess = () => {
      const tx = req.result.transaction(['kv'], 'readwrite');
      tx.objectStore('kv').put({ extendedFoods: true, profile: { age: 30, sex: 'homme', height: 180, weight: 90, goal: 'maintien', level: 'debutant', experience: '', trainingDays: [0, 2, 4], minutes: 60, activity: 'moyenne', budgetWeek: null, constraints: [], medical: '', customGoal: '', place: 'both', difficulty: 'normale', likedFoods: [], allergies: [], diet: 'tout', cookMinutes: 40, habits: '' } }, 'settings');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    };
  }));
  await page.reload();
  await page.locator('main h1').waitFor();
}
const say = async (page: Page, text: string) => {
  await page.getByLabel(/Ta demande/).fill(text);
  await page.getByRole('button', { name: 'Envoyer au Chef' }).click();
};
const noOverflow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

test('frigo, trois recettes, remplacement et ajout au programme', async ({ page }) => {
  await seed(page);
  await open(page, 'chef');
  await say(page, 'J’ai acheté 1 kg de poulet, 500 g de riz et six œufs');
  await page.getByRole('button', { name: 'Confirmer' }).click();
  await say(page, 'Propose-moi trois plats différents pour ce soir avec du poulet et du riz');
  const ideas = page.locator('.pick li');
  await expect(ideas).toHaveCount(3);
  const names = await ideas.locator('b').allTextContents();
  expect(new Set(names).size).toBe(3);
  await ideas.first().locator('button').click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: 'Remplacer', exact: true }).first().click();
  await sheet.locator('.note .chip').first().click();
  await expect(sheet.locator('ol.steps li').first()).toContainText('Remplacement');
  await sheet.getByRole('button', { name: 'Ajouter à mon programme' }).click();
  await open(page, 'nutrition');
  await expect(page.locator('.meal-row').nth(2)).toContainText(/.+/);
  await noOverflow(page);
});

test('repas imprévu : remplace le repas prévu, se corrige et s’annule', async ({ page }) => {
  await seed(page);
  await open(page, 'nutrition');
  const planned = await page.locator('.meal-row .meal-name span').nth(1).textContent();
  await open(page, 'chef');
  await page.getByLabel('Créneau').selectOption('lunch');
  await say(page, 'Finalement, j’ai mangé un kebab avec des frites');
  await expect(page.getByText(/probablement entre/)).toBeVisible();
  await page.getByLabel(/Quantité : kebab/).fill('300');
  await page.getByLabel(/Quantité : kebab/).blur();
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(page.getByText(/remplace «/)).toBeVisible();
  await open(page, 'nutrition');
  await expect(page.locator('.meal-row')).toHaveCount(3);
  await expect(page.locator('.meal-row').nth(1)).toContainText('kebab');
  // correction après enregistrement : les totaux suivent la quantité, et le repas remplacé n'est pas perdu
  const kebab = () => page.evaluate(() => new Promise<{ kcal: number; grams: number; meals: number; extras: number }>((resolve) => { const req = indexedDB.open('pulse'); req.onsuccess = () => { const get = req.result.transaction('days').objectStore('days').getAll(); get.onsuccess = () => { const day = get.result.find((d: any) => d.meals.lunch?.manual); const m = day.meals.lunch.manual; const item = m.items.find((i: any) => /kebab/i.test(i.name)); resolve({ kcal: m.kcal, grams: item.grams, meals: Object.keys(day.meals).length, extras: day.extras.length }); }; }; }));
  const first = await kebab();
  await page.locator('.meal-row').nth(1).getByRole('button', { name: /Ouvrir/ }).click();
  const field = page.getByRole('dialog').getByRole('spinbutton').first();
  await field.fill('200');
  await field.blur();
  await expect.poll(async () => (await kebab()).grams).toBe(200);
  const second = await kebab();
  expect(second.kcal).toBeLessThan(first.kcal);
  expect([second.meals, second.extras]).toEqual([first.meals, first.extras]);
  await page.keyboard.press('Escape');
  await open(page, 'chef');
  await page.getByRole('button', { name: 'Annuler', exact: true }).click();
  await open(page, 'nutrition');
  await expect(page.locator('.meal-row').nth(1)).toContainText(planned!);
});

test('objectif : comparaison avant validation, puis mêmes chiffres partout', async ({ page }) => {
  await seed(page);
  await open(page, 'objectifs');
  await page.getByLabel('Objectif principal').selectOption('seche-moderee');
  await page.getByRole('button', { name: 'Calculer la proposition' }).click();
  await expect(page.getByRole('alert')).toContainText('Confirme');
  await page.getByLabel(/Mon poids et mon activité sont à jour/).check();
  await page.getByLabel(/déjà dans tes pas/).selectOption('non');
  await page.getByRole('button', { name: 'Calculer la proposition' }).click();
  await expect(page.getByRole('table')).toBeVisible();
  const kcal = (await page.getByRole('row', { name: /Calories/ }).locator('td').nth(1).textContent())!.replace(/\D/g, '');
  await noOverflow(page);
  const before = await page.evaluate(() => new Promise<string>((resolve) => { const req = indexedDB.open('pulse'); req.onsuccess = () => { const get = req.result.transaction('kv').objectStore('kv').get('settings'); get.onsuccess = () => resolve(JSON.stringify([get.result.daily, get.result.goalHistory])); }; }));
  await page.getByRole('button', { name: 'Annuler' }).click();
  await page.reload();
  expect(await page.evaluate(() => new Promise<string>((resolve) => { const req = indexedDB.open('pulse'); req.onsuccess = () => { const get = req.result.transaction('kv').objectStore('kv').get('settings'); get.onsuccess = () => resolve(JSON.stringify([get.result.daily, get.result.goalHistory])); }; }))).toBe(before);
  await page.getByLabel('Objectif principal').selectOption('seche-moderee');
  await page.getByLabel(/Mon poids et mon activité sont à jour/).check();
  await page.getByLabel(/déjà dans tes pas/).selectOption('non');
  await page.getByRole('button', { name: 'Calculer la proposition' }).click();
  await page.getByRole('button', { name: 'Accepter' }).click();
  const same = new RegExp(`Objectif du jour : ${kcal.replace(/(\d)(\d{3})/, '$1\\s?$2')} kcal`);
  for (const route of ['nutrition', 'chef', 'coach']) { await open(page, route); await expect(page.locator('.targets')).toContainText(same); }
  await open(page, 'aujourdhui');
  await expect(page.getByRole('button', { name: /Mes objectifs/ })).toContainText(new RegExp(kcal.replace(/(\d)(\d{3})/, '$1\\s?$2')));
  await page.reload();
  await open(page, 'objectifs');
  await expect(page.locator('.card').first()).toContainText('Sèche modérée');
});

test('frigo et Chef tiennent sur un petit écran', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await seed(page);
  await open(page, 'chef');
  await noOverflow(page);
  await page.getByRole('button', { name: 'Mon frigo' }).click();
  await page.getByRole('dialog').locator('select').first().selectOption('oeuf');
  await page.getByRole('dialog').getByLabel(/^Quantité/).fill('6');
  await page.getByRole('dialog').getByRole('button', { name: 'Ajouter', exact: true }).click();
  await expect(page.getByRole('dialog').getByLabel(/^Stock :/)).toHaveValue('6');
  await noOverflow(page);
});

test('conversation : trois plats, un seul adapté, puis un repas imprévu sans toucher au stock', async ({ page }) => {
  await seed(page);
  await open(page, 'chef');
  const pantry = () => page.evaluate(() => new Promise<Record<string, number>>((resolve) => { const req = indexedDB.open('pulse'); req.onsuccess = () => { const get = req.result.transaction('kv').objectStore('kv').get('settings'); get.onsuccess = () => resolve(get.result.pantry); }; }));
  await say(page, 'J’ai acheté 1 kg de poulet, 500 g de riz et six œufs');
  await page.getByRole('button', { name: 'Confirmer' }).click();
  await say(page, 'J’ai du poulet, du riz et des œufs. Propose-moi trois plats différents, seulement avec ce que j’ai.');
  const names = page.locator('.pick li b');
  await expect(names).toHaveCount(3);
  await expect(page.locator('.pick')).not.toContainText('il manque');
  const before = await names.allTextContents();
  await say(page, 'Finalement, je n’ai plus d’œufs. Adapte le deuxième plat.');
  await expect.poll(async () => Object.keys(await pantry()).sort()).toEqual(['poulet', 'riz']);
  const after = await names.allTextContents();
  console.log('   · plats', JSON.stringify(before), '→', JSON.stringify(after));
  expect([after[0], after[2]]).toEqual([before[0], before[2]]);
  await say(page, 'J’ai mangé autre chose, un kebab avec des frites.');
  await expect(page.getByText(/Portions supposées/)).toContainText('g');
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  expect(await pantry()).toEqual({ poulet: 1000, riz: 500 });
});
