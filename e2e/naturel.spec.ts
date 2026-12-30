import { expect, test, type Page } from '@playwright/test';
import { fakeSession } from './fausse-session';

/** Demandes en langage naturel et journal libre, sans appel au serveur ni à l'IA. */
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
async function seed(page: Page) {
  await open(page, 'aujourdhui');
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const req = indexedDB.open('pulse');
    req.onsuccess = () => {
      const tx = req.result.transaction(['kv'], 'readwrite');
      tx.objectStore('kv').put({ useWhey: true, potatoMax: 300, profile: { age: 30, sex: 'homme', height: 180, weight: 80, goal: 'seche', level: 'debutant', experience: '', trainingDays: [0, 2, 4], minutes: 60, activity: 'moyenne', budgetWeek: null, constraints: [], medical: '', customGoal: '', place: 'both', difficulty: 'normale', likedFoods: [], allergies: [], diet: 'tout', cookMinutes: 40, habits: '' } }, 'settings');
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
const card = (page: Page) => page.locator('section.card, .card').filter({ has: page.getByRole('button', { name: 'Autre proposition' }) }).last();

test('toutes les phrases d’exemple donnent une réponse utile', async ({ page }) => {
  await seed(page);
  await open(page, 'chef');
  await say(page, 'Demain matin je veux soit des flocons d’avoine avec des protéines soit des œufs avec je sais pas moi choisis.');
  await expect(card(page)).toContainText(/déjeuner/i);
  await expect(card(page)).toContainText('j’ai choisi');
  await expect(card(page)).toContainText('protéines');
  for (const name of ['Ajouter à mon planning', 'J’ai mangé', 'Autre proposition', 'Modifier', 'Enregistrer la recette']) await expect(card(page).getByRole('button', { name, exact: true })).toBeVisible();
  await expect(card(page).getByRole('button', { name: 'J’ai mangé', exact: true })).toBeDisabled();
  await card(page).getByRole('button', { name: 'Ajouter à mon planning' }).click();
  await expect(page.getByText(/Ajouté au déjeuner du/)).toBeVisible();

  await open(page, 'chef');
  for (const [text, wanted] of [
    ['J’ai envie de pâtes ce soir.', /Pâtes/], ['Fais-moi un truc avec des œufs.', /Œuf/], ['J’ai la flemme, trouve quelque chose en 5 minutes.', /cuisson 0 min|préparation [1-5] min/],
    ['Choisis pour moi.', /Portions calculées/], ['Il me reste 600 calories.', /600 kcal/], ['Je veux un déjeuner sucré.', /déjeuner/i], ['Je veux quelque chose de salé.', /protéines/],
    ['Je veux des frites avec une viande, choisis laquelle.', /Pommes de terre/], ['Surprends-moi.', /Portions calculées/],
  ] as const) {
    await say(page, text);
    await expect(card(page)).toContainText(wanted);
  }
  await say(page, 'J’ai plus de poulet.');
  await expect(page.getByText(/Retirer : /)).toBeVisible();
  await page.getByRole('button', { name: 'Annuler' }).last().click();
  await say(page, 'Remplace juste la sauce.');
  await expect(page.getByText(/Seule la sauce change|Aucun repas prévu/)).toBeVisible();
  await say(page, 'Je veux le même repas qu’hier exceptionnellement.');
  await expect(page.getByText(/enregistré hier|Comme hier/)).toBeVisible();
});

test('préférences par moment, journal libre et comparaison prévu / consommé', async ({ page }) => {
  await seed(page);
  await open(page, 'chef');
  await say(page, 'Tous les matins je veux soit des œufs, soit des flocons d’avoine avec de la whey, varie les préparations.');
  await page.getByRole('button', { name: 'Mémoriser' }).click();
  await expect(page.getByText(/Déjeuner : .*seulement avec/)).toBeVisible();
  await say(page, 'Ne me propose plus jamais de pommes de terre le matin.');
  await page.getByRole('button', { name: 'Mémoriser' }).click();
  await expect(page.getByText(/Déjeuner : jamais Pommes de terre/)).toBeVisible();

  await say(page, 'Ce matin j’ai mangé 3 œufs, 2 tartines avec du beurre et un verre de lait.');
  await expect(page.locator('.draft')).toHaveCount(4);
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(page.getByText('Le reste de la journée')).toBeVisible();
  await say(page, 'J’ai oublié de compter la mayonnaise.');
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await say(page, 'Enlève la mayonnaise, je ne l’ai pas mangée.');
  await page.getByRole('button', { name: 'Confirmer' }).click();
  await say(page, 'J’ai mangé seulement la moitié du plat.');
  await expect(page.getByText(/Compter la moitié/)).toBeVisible();
  await page.getByRole('button', { name: 'Confirmer' }).click();
  await say(page, 'Finalement j’ai pris un durum à midi.');
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();

  await open(page, 'nutrition');
  await page.getByRole('button', { name: /Ouvrir Dîner/ }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByText(/^Prévu : .*Consommé :/)).toBeVisible();
  for (const name of ['Modifier les portions', 'J’ai mangé autre chose', '+ Ajouter un aliment']) await expect(sheet.getByRole('button', { name })).toBeVisible();
  await sheet.getByRole('button', { name: 'Revenir au repas prévu' }).click();
  await page.getByRole('button', { name: /Ouvrir Dîner/ }).click();
  await expect(page.getByRole('dialog').getByRole('button', { name: 'J’ai sauté ce repas' })).toBeVisible();
});

test('« J’ai mangé autre chose » : composer, étiquette, mes aliments', async ({ page }) => {
  await seed(page);
  await open(page, 'nutrition');
  await page.getByRole('button', { name: /Ouvrir Dîner/ }).click();
  let sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: 'J’ai mangé autre chose' }).click();
  await sheet.getByRole('button', { name: 'Étiquette' }).click();
  await sheet.getByLabel('Produit').fill('Whey fictive vanille');
  await sheet.getByLabel('Calories pour 100 g').fill('380');
  await sheet.getByLabel('Protéines').fill('78');
  await sheet.getByLabel('Portion habituelle (g)').fill('30');
  await sheet.getByRole('button', { name: 'Enregistrer le produit' }).click();
  await sheet.getByRole('button', { name: 'Chercher / composer' }).click();
  await sheet.getByLabel(/Rechercher un aliment/).fill('riz cuit');
  await sheet.locator('.chip', { hasText: /Riz/ }).first().click();
  await expect(sheet.locator('.draft')).toHaveCount(2);
  await sheet.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(sheet.getByText('Le reste de la journée')).toBeVisible();
  await sheet.getByRole('button', { name: /Garder mon planning|Fermer/ }).last().click();
  await expect(page.locator('.meal-row').nth(1)).toContainText('Whey fictive');
  // un clic depuis « Mes aliments »
  await page.getByRole('button', { name: '+ Ajouter', exact: true }).click();
  sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: 'Mes aliments' }).click();
  await sheet.locator('.chip', { hasText: 'Whey fictive' }).first().click();
  await expect(sheet.locator('.draft')).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test('code-barres : seul le numéro part, le produit est gardé', async ({ page }) => {
  await seed(page);
  const asked: string[] = [];
  const product = { product_name: 'Produit fictif', brands: 'Marque', serving_quantity: 40, nutriments: { 'energy-kcal_100g': 250, proteins_100g: 10, carbohydrates_100g: 30, fat_100g: 8 } };
  await page.route('https://world.openfoodfacts.org/**', (r) => { asked.push(r.request().url()); return r.fulfill({ json: { product }, headers: { 'access-control-allow-origin': '*' } }); });
  await open(page, 'nutrition');
  await page.getByRole('button', { name: '+ Ajouter', exact: true }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: 'Code-barres' }).click();
  await sheet.getByLabel('Numéro du code-barres').fill('5400000000000');
  await sheet.getByRole('button', { name: 'Chercher le produit' }).click();
  await expect(sheet.locator('.draft')).toHaveCount(1);
  await expect(sheet.getByText('100 kcal', { exact: false }).first()).toBeVisible();
  expect(asked).toHaveLength(1);
  expect(asked[0]).toContain('/5400000000000.json');
});

/** Gemma simulé : aucun appel réel. */
async function fakeAi(page: Page, answer: unknown) {
  const sent: any[] = [];
  const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  await page.route(/\/rest\/v1\/rpc\/ai_status/, (r) => r.fulfill({ headers, json: [{ enabled: true, consent: true, used: 0, quota: 100, cost: 0, budget: 1 }] }));
  await page.route(/\/functions\/v1\/coach/, (r) => {
    if (r.request().method() !== 'POST') return r.fulfill({ status: 200, headers });
    sent.push(r.request().postDataJSON());
    return answer ? r.fulfill({ headers, json: { compris: answer } }) : r.fulfill({ status: 502, headers, json: { error: 'modèle indisponible' } });
  });
  return sent;
}

test('Chef IA activé : Gemma lit la phrase, PULSE calcule', async ({ page }) => {
  await seed(page);
  const sent = await fakeAi(page, { genre: 'cook', jour: 1, moment: 'breakfast', choisir: true, options: [{ aliments: ['avoine'] }], idee: { nom: 'Bol inventé du matin', aliments: ['avoine', 'lait', 'whey'], etapes: ['Mélange et laisse reposer.'] } });
  await open(page, 'chef');
  await expect(page.getByText('Chef IA activé', { exact: false })).toBeVisible();
  await say(page, 'un truc nouveau demain mat1');
  await expect(page.getByRole('heading', { name: 'Bol inventé du matin' })).toBeVisible();
  await expect(page.getByText('Demande comprise par Gemma.')).toBeVisible();
  expect(sent).toHaveLength(1);
  expect(Object.keys(sent[0].context).sort()).toEqual(['aliments', 'aujourdhui']);
});

test('Gemma indisponible : les règles locales prennent le relais', async ({ page }) => {
  await seed(page);
  await fakeAi(page, null);
  await open(page, 'chef');
  await expect(page.getByText('Chef IA activé', { exact: false })).toBeVisible();
  await say(page, 'J’ai envie de pâtes ce soir.');
  await expect(page.getByText('Gemma indisponible : demande comprise sans IA.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ajouter à mon planning' })).toBeVisible();
});

test('restriction médicale et correction des menus enregistrés', async ({ page }) => {
  await seed(page);
  await open(page, 'parametres');
  await page.getByLabel('Ajouter une restriction médicale').fill('produit laitier');
  await page.getByLabel('Ajouter une restriction médicale').press('Enter');
  await open(page, 'nutrition');
  const banner = page.getByRole('region', { name: 'Menus à corriger' });
  await expect(banner).toBeVisible();
  await banner.getByRole('button', { name: 'Corriger les menus' }).click();
  await expect(banner).toHaveCount(0);
  await open(page, 'chef');
  await say(page, 'je veux du lait demain matin');
  await expect(page.getByText('contraire à tes restrictions médicales', { exact: false })).toBeVisible();
});
