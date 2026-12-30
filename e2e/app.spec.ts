import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { PROFIL_FICTIF } from '../tests/profil-fictif';
import { fakeSession, SERVER } from './fausse-session';

/** Toutes les données sont fictives. */
const NOON = new Date('2027-01-04T12:00:00+01:00');
async function open(page: Page, hash = '', at = NOON) {
  await page.clock.setFixedTime(at);
  await page.goto(`./${hash}`);
  await page.locator('main h1').waitFor();
}
const stored = (page: Page, store: string) => page.evaluate((s) => new Promise<any[]>((resolve) => {
  const req = indexedDB.open('pulse');
  req.onsuccess = () => { const all = req.result.transaction(s).objectStore(s).getAll(); all.onsuccess = () => resolve(all.result); };
}), store);
async function importProfile(page: Page) {
  await page.goto('./#/parametres');
  await page.locator('input[type=file]').setInputFiles({ name: 'profil.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(PROFIL_FICTIF)) });
  await expect(page.getByText('Profil importé.')).toBeVisible();
}
/** Planifie un modèle pour le jour affiché : plus aucune séance n'est imposée. */
async function useTemplate(page: Page, title: string) {
  await page.getByText('Modèles PULSE').click();
  await page.locator('.chips .chip').filter({ hasText: title }).first().click();
  await expect(page.getByRole('heading', { name: title, level: 2 })).toBeVisible();
}
const names = (page: Page) => page.locator('.meal-name span').allTextContents();

// le service worker contournerait le faux serveur (WebKit) : bloqué, sauf pour le parcours hors connexion
test.use({ serviceWorkers: 'block' });
test.beforeEach(async ({ page }) => {
  // session et compte fictifs : le serveur n'est jamais joint pendant ces parcours
  await fakeSession(page);
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('dialog', (d) => d.accept());
  (page as any).problems = problems;
});
test.afterEach(async ({ page }) => { expect((page as any).problems).toEqual([]); });

test('cocher un repas recalcule tout, actualiser conserve les menus', async ({ page }) => {
  await open(page);
  const before = await names(page);
  expect(before).toHaveLength(3);
  const protein = page.getByRole('progressbar', { name: 'Protéines' });
  await expect(protein).toHaveAttribute('aria-valuenow', '0');
  await page.getByRole('button', { name: /^J’ai mangé/ }).first().click();
  await expect(protein).not.toHaveAttribute('aria-valuenow', '0');
  await page.reload();
  await page.locator('.meal-name').first().waitFor();
  expect(await names(page)).toEqual(before);
  await expect(page.getByRole('button', { name: /^Décocher/ })).toHaveCount(1);
  await page.getByRole('button', { name: /^Décocher/ }).click();
  await expect(protein).toHaveAttribute('aria-valuenow', '0');
});

test('fiche repas : quantité, verrou, favori, courses, changement de repas', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: /^Ouvrir Dîner/ }).click();
  const sheet = page.getByRole('dialog');
  const kcal = sheet.locator('.macro-chips span').first();
  const before = await kcal.textContent();
  const qty = sheet.locator('.qty input').first();
  await qty.fill('400');
  await qty.blur();
  await expect(kcal).not.toHaveText(before!);
  await sheet.getByRole('button', { name: 'Ajouter aux favoris' }).click();
  await expect(sheet.getByRole('button', { name: 'Favori' })).toBeVisible();
  await sheet.getByRole('button', { name: 'Ajouter à mes courses' }).click();
  await sheet.getByRole('button', { name: 'Verrouiller' }).click();
  await expect(sheet.getByRole('button', { name: 'Déverrouiller' })).toBeVisible();
  await sheet.getByRole('button', { name: 'Déverrouiller' }).click();
  await sheet.getByRole('button', { name: 'Changer le repas' }).click();
  const choice = page.getByRole('dialog').locator('.pick button:not([disabled])').first();
  const wanted = await choice.locator('b').textContent();
  await choice.click();
  await expect(page.getByRole('dialog').locator('h2')).toHaveText(wanted!);
  await page.keyboard.press('Escape');
  await expect(page.locator('.meal-name span').nth(1)).toHaveText(wanted!);
});

test('aliment hors programme, eau et pas', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Ajouter', exact: true }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: 'Calories directes' }).click();
  await sheet.getByLabel('Nom').fill('Barre fictive');
  await sheet.getByLabel('Calories (kcal)').fill('200');
  await sheet.getByLabel('Protéines (g)').fill('12,5');
  await sheet.getByRole('button', { name: 'Ajouter l’aliment' }).click();
  await expect(page.getByText('Barre fictive')).toBeVisible();
  await page.getByRole('button', { name: '+ 500 ml' }).click();
  await expect(page.getByText('0,5 / 2 L')).toBeVisible();
  await page.getByLabel('Pas du jour').fill('1234');
  await page.getByLabel('Pas du jour').blur();
  await expect.poll(async () => (await stored(page, 'days')).find((d) => d.date === '2027-01-04')?.log.steps).toBe(1234);
});

test('séance : validation série par série, pause, reprise après fermeture, bilan', async ({ page, context }) => {
  await open(page, '#/entrainement');
  await useTemplate(page, 'Tirage');
  await page.getByRole('button', { name: 'Démarrer la séance' }).click();
  await page.getByLabel('Répétitions série 1').fill('7');
  await page.getByRole('button', { name: 'Valider la série 1' }).click();
  await expect(page.getByRole('timer')).toBeVisible();
  await page.getByRole('button', { name: 'Exercice suivant' }).click();
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByText('Séance en pause')).toBeVisible();
  await expect.poll(async () => (await stored(page, 'kv')).some((v) => v?.pausedAt)).toBe(true);
  await page.close();

  const again = await context.newPage();
  await fakeSession(again);
  again.on('dialog', (d) => d.accept());
  await again.clock.setFixedTime(new Date('2027-01-04T12:10:00+01:00'));
  await again.goto('./#/seance');
  await expect(again.getByText('Séance en pause')).toBeVisible();
  await again.getByRole('button', { name: 'Reprendre' }).click();
  await expect(again.getByText('exercice 2 /')).toBeVisible();
  await again.getByRole('button', { name: 'Arrêter la séance' }).click();
  await again.getByLabel('Difficulté ressentie').fill('6');
  await again.getByRole('button', { name: 'Enregistrer la séance' }).click();
  await expect(again.getByRole('heading', { name: 'Séance enregistrée' })).toBeVisible();
  const workouts = await stored(again, 'workouts');
  expect(workouts).toHaveLength(1);
  expect(workouts[0].exercises[0].sets[0]).toMatchObject({ reps: 7, done: true });
  await again.close();
});

test('Maison / Salle, changer d’exercice et déplacer une séance', async ({ page }) => {
  await open(page, '#/entrainement');
  await useTemplate(page, 'Tirage');
  await expect(page.getByText('Tractions pronation')).toBeVisible();
  await page.getByRole('group', { name: 'Lieu' }).getByRole('button', { name: 'Salle' }).click();
  await expect(page.getByText('Tirage vertical à la poulie')).toBeVisible();
  await page.locator('.exercise-head').first().click();
  await page.getByLabel('Remplacer cet exercice').selectOption('tirage-neutre');
  await expect(page.locator('.exercise-head b').first()).toHaveText('Tirage prise neutre');
  await page.getByLabel('Déplacer au').fill('2027-01-08');
  await page.getByRole('button', { name: 'Déplacer' }).click();
  await expect.poll(async () => (await stored(page, 'kv')).some((v) => v?.moves?.length === 1)).toBe(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Séance déplacée', level: 2 })).toBeVisible();
  await page.goto('./#/calendrier');
  await expect(page.getByRole('button', { name: /8 janvier 2027 : Tirage/ })).toBeVisible();
});

test('profil importé : examens sans séance imposée, lancement manuel possible, pas et bilan', async ({ page }) => {
  await open(page, '', new Date('2027-01-05T09:00:00+01:00'));
  await importProfile(page);
  await page.goto('./#/aujourdhui');
  await expect(page.getByRole('heading', { name: 'Examen' })).toBeVisible();
  await expect(page.getByText('Aucun objectif de pas ce jour-là')).toBeVisible();
  await page.getByRole('button', { name: 'Lancer une séance' }).click();
  await useTemplate(page, 'Corps entier express');
  await page.getByText('Précautions pour toi').click();
  await expect(page.getByText('Consigne fictive.')).toBeVisible();
  await page.getByRole('button', { name: 'Démarrer la séance' }).click();
  await expect(page.getByRole('button', { name: 'Valider la série 1' })).toBeVisible();
  await page.clock.setFixedTime(new Date('2027-01-20T09:00:00+01:00'));
  await page.goto('./#/aujourdhui');
  await page.reload();
  await page.locator('.meal-name').first().waitFor();
  await expect(page.getByText('Bilan proposé.')).toHaveCount(0);
  await page.clock.setFixedTime(new Date('2027-01-25T09:00:00+01:00'));
  await page.reload();
  await expect(page.getByText('Bilan proposé.')).toBeVisible();
});

test('calendrier : ajouter, remplacer et annuler une séance n’importe quel jour', async ({ page }) => {
  await open(page, '#/calendrier');
  const select = page.getByLabel('Séance ce jour-là (ajouter, remplacer, annuler)');
  await expect(select).toHaveValue('none');
  await select.selectOption('C');
  await expect(page.getByRole('button', { name: /4 janvier 2027 : Poussée/ })).toBeVisible();
  await select.selectOption('B');
  await expect(page.getByRole('button', { name: /4 janvier 2027 : Jambes avant/ })).toBeVisible();
  await select.selectOption('none');
  await expect(page.getByRole('button', { name: /4 janvier 2027 : Séance annulée/ })).toBeVisible();
});

test('février puis l’année suivante : l’historique reste', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: /^J’ai mangé/ }).first().click();
  for (const at of ['2027-02-01T08:00:00+01:00', '2028-02-29T08:00:00+01:00']) {
    await page.clock.setFixedTime(new Date(at));
    await page.reload();
    await expect(page.locator('.meal-name')).toHaveCount(3);
  }
  const days = await stored(page, 'days');
  expect(days.find((d) => d.date === '2027-01-04').meals.breakfast.status).toBe('eaten');
});

test('export, suppression puis import restaurent tout', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: /^J’ai mangé/ }).first().click();
  const before = await names(page);
  await page.goto('./#/parametres');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Exporter (JSON)' }).click()]);
  const json = readFileSync(await download.path(), 'utf8');
  await page.getByRole('button', { name: 'Tout supprimer' }).click();
  await expect(page.getByText('Données supprimées.')).toBeVisible();
  await page.locator('input[type=file]').setInputFiles({ name: 'sauvegarde.json', mimeType: 'application/json', buffer: Buffer.from(json) });
  await expect(page.getByText('Import terminé.')).toBeVisible();
  await page.goto('./#/aujourdhui');
  await expect(page.getByRole('button', { name: /^Décocher/ })).toHaveCount(1);
  expect(await names(page)).toEqual(before);
});

test('anciennes données : migration automatique et import de l’ancien format', async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('seeded')) {
      localStorage.setItem('seeded', '1');
      localStorage.setItem('demo-jan27-v1', JSON.stringify({ log: { 2: { kg: '70', steps: '3200', notes: 'exemple fictif' } }, food: {}, prices: { c: 9 }, cart: {} }));
    }
  });
  await open(page);
  await expect.poll(async () => (await stored(page, 'days')).find((d) => d.date === '2027-01-02')?.log.weight).toBe(70);
  await page.goto('./#/parametres');
  const old = { id: 'suivi-v1', db: { log: { 3: { waist: '80' } }, food: {}, prices: {}, cart: {} } };
  await page.locator('input[type=file]').setInputFiles({ name: 'ancien.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(old)) });
  await expect(page.getByText('Import terminé.')).toBeVisible();
  const days = await stored(page, 'days');
  expect(days.find((d) => d.date === '2027-01-03').log.waist).toBe(80);
  expect(days.find((d) => d.date === '2027-01-02').log.weight).toBe(70);
});

test('une mise à jour avec de nouveaux réglages conserve les données', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: /^J’ai mangé/ }).first().click();
  // simule des réglages enregistrés par une version plus ancienne, sans certains champs
  await page.evaluate(() => new Promise<void>((resolve) => {
    const req = indexedDB.open('pulse');
    req.onsuccess = () => {
      const tx = req.result.transaction('kv', 'readwrite');
      tx.objectStore('kv').put({ theme: 'light' }, 'settings');
      tx.oncomplete = () => resolve();
    };
  }));
  await page.reload();
  await expect(page.getByRole('button', { name: /^Décocher/ })).toHaveCount(1);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});

test('exclure un aliment le retire des menus', async ({ page }) => {
  await open(page, '#/parametres');
  await page.getByLabel('Ajouter une exclusion').fill('poulet');
  await page.getByRole('button', { name: 'Exclure', exact: true }).click();
  await expect.poll(async () => (await stored(page, 'days')).filter((d) => d.date >= '2027-01-04')
    .flatMap((d) => Object.values(d.meals) as any[]).some((m) => m.items.some((i: any) => i.food === 'poulet'))).toBe(false);
});

test('courses, progression, journal et photos', async ({ page }) => {
  await open(page, '#/courses');
  await expect(page.locator('.shop li').first()).toBeVisible();
  await page.getByRole('button', { name: 'Aldi' }).click();
  await page.locator('.shop input[type=checkbox]:not([disabled])').first().check();
  await page.getByRole('button', { name: 'Comparer' }).click();
  await expect(page.getByText(/Aucun classement|Panier le moins cher/)).toBeVisible();
  await page.getByRole('button', { name: 'Mois' }).click();
  await page.goto('./#/progression');
  await page.getByLabel('Poids', { exact: false }).first().waitFor();
  await page.locator('.field', { hasText: 'Tour de taille au nombril' }).locator('input').fill('80,5');
  await page.locator('.field', { hasText: 'Tour de taille au nombril' }).locator('input').blur();
  await page.getByLabel('Mesure affichée').selectOption('waist');
  await expect(page.locator('.chart figcaption')).toContainText('80,5 cm');
  await page.getByLabel(/J’accepte que mes photos/).check();
  const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpVhwAAAABJRU5ErkJggg==', 'base64');
  await page.locator('input[type=file]').setInputFiles({ name: 'test.png', mimeType: 'image/png', buffer: pixel });
  await expect(page.locator('.photos img')).toHaveCount(1);
  await page.getByRole('button', { name: 'Supprimer la photo' }).click();
  await expect(page.locator('.photos img')).toHaveCount(0);
});

for (const width of [320, 375, 390, 430, 768, 1366, 1920, 2560]) {
  test(`aucun défilement horizontal à ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width < 800 ? 800 : 1000 });
    await open(page);
    for (const p of ['aujourdhui', 'entrainement', 'nutrition', 'courses', 'calendrier', 'progression', 'parametres']) {
      await page.goto(`./#/${p}`);
      await page.locator('main h1').waitFor();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), p).toBeLessThanOrEqual(0);
    }
  });
}

test.describe('installation', () => {
test.use({ serviceWorkers: 'allow' });
test('hors connexion après installation ; seule la vérification du compte sort', async ({ page, context }) => {
  // le service worker de WebKit échappe à page.route : la réponse fictive est donnée dans la page
  await page.addInitScript((server) => {
    const real = window.fetch.bind(window);
    window.fetch = (input, init) => (String(input instanceof Request ? input.url : input).startsWith(`${server}/rest/v1/profiles`) && navigator.onLine
      ? Promise.resolve(new Response(JSON.stringify({ role: 'owner', status: 'approved', pulse_id: 'PLS-ESSAI000', display_name: 'Essai' }), { headers: { 'content-type': 'application/json' } }))
      : real(input, init));
  }, SERVER);
  const external: string[] = [];
  context.on('request', (r) => { if (!r.url().startsWith('http://localhost:4173/') && !/^(data|blob):/.test(r.url())) external.push(r.url()); });
  await open(page);
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('.meal-name')).toHaveCount(3);
  await expect(page.getByText('Hors connexion')).toBeVisible();
  for (const p of ['entrainement', 'courses', 'progression']) {
    await page.goto(`./#/${p}`);
    await expect(page.locator('main h1')).toBeVisible();
  }
  const missing = await page.evaluate(async () => {
    const images = (await (await caches.open((await caches.keys())[0])).keys()).filter((r) => r.url.includes('/img/'));
    return images.length;
  });
  expect(missing).toBeGreaterThan(0);
  expect(external.filter((url) => !url.startsWith(`${SERVER}/rest/v1/profiles`))).toEqual([]);
});
});

test('sans IA, moins de temps donne une séance plus courte', async ({ page }) => {
  await importProfile(page);
  await page.goto('./#/entrainement');
  await useTemplate(page, 'Tirage');
  const count = await page.locator('article.exercise').count();
  await page.goto('./#/coach');
  await page.getByLabel('Temps disponible').selectOption('20');
  await page.getByRole('button', { name: 'Adapter', exact: true }).click();
  await page.goto('./#/entrainement');
  await expect(page.locator('article.exercise').first()).toBeVisible();
  expect(await page.locator('article.exercise').count()).toBeLessThan(count);
});

test('coach, Together et confidentialité s’affichent sans débordement', async ({ page }) => {
  for (const [hash, title] of [['coach', 'Coach'], ['ensemble', 'PULSE Together'], ['administration', 'Administration']]) {
    await open(page, `#/${hash}`);
    await expect(page.getByRole('heading', { name: title, exact: true }).first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  }
  await page.goto('./#/confidentialite');
  await expect(page.getByRole('heading', { name: 'Confidentialité', exact: true })).toBeVisible();
});

test('fermé par défaut : sans compte, aucune donnée ni menu, même si le serveur ne répond pas', async ({ browser }) => {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const page = await context.newPage();
  await page.route(`${SERVER}/**`, (route) => route.abort());
  for (const hash of ['', '#/entrainement', '#/parametres', '#/administration']) {
    await page.goto(`http://localhost:4173/${hash}`);
    await expect(page.getByRole('button', { name: 'Se connecter' })).toBeVisible();
    await expect(page.locator('.meal-name')).toHaveCount(0);
  }
  await page.goto('http://localhost:4173/#/confidentialite');
  await expect(page.getByRole('heading', { name: 'Confidentialité', exact: true })).toBeVisible();
  await context.close();
});

test('séance composée à la main, dupliquée, supprimée ; fiche de la bibliothèque ajoutée', async ({ page }) => {
  await open(page, '#/entrainement');
  await page.getByRole('button', { name: 'Créer à la main' }).click();
  await page.getByLabel('Nom de la séance').fill('Ma séance fictive');
  await page.getByLabel('Ajouter un exercice').selectOption('pompes');
  await page.getByLabel('Chercher dans la bibliothèque étendue').fill('crunch');
  await page.locator('.chips .chip').first().click();
  await page.getByRole('button', { name: 'Enregistrer la séance' }).click();
  await page.getByRole('button', { name: 'Planifier Ma séance fictive' }).click();
  await expect(page.getByRole('heading', { name: 'Ma séance fictive', level: 2 })).toBeVisible();
  await expect(page.locator('article.exercise')).toHaveCount(2);
  await page.reload();
  await expect(page.locator('article.exercise')).toHaveCount(2); // la fiche adoptée reste connue après rechargement
  const open_ = page.getByRole('button', { name: 'Voir Ma séance fictive', exact: true });
  await open_.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Dupliquer' }).click();
  await expect(page.locator('.library-row').filter({ hasText: 'Ma séance fictive (copie)' })).toBeVisible();
  await open_.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer' }).click();
  await expect(open_).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test('propositions du coach (serveur simulé) : séance, matériel, repas noté, objectif, annulation', async ({ page }) => {
  const rice = { name: 'Riz cuit fictif', grams: 200, kcal: 150, p: 3, c: 33, f: 0.5, fib: 1, source: 'CIQUAL 2025', approx: true };
  const actions = [
    { type: 'equipment', add: ['corde'] },
    { type: 'create', name: 'Jambes bras pecs', location: 'gym', date: '2027-01-04', exercises: ['presse-cuisses', 'curl-marteau', 'developpe-halteres'].map((exercise) => ({ exercise, sets: 3, reps: '10' })) },
    { type: 'log', date: '2027-01-04', label: 'Midi', items: [rice] },
    { type: 'goal', goal: 'masse' },
    { type: 'remember', text: 'Préfère la salle le lundi' },
  ];
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  await page.route(`${SERVER}/rest/v1/rpc/ai_status`, (route) => route.fulfill({ headers: cors, json: [{ enabled: true, used: 0, quota: 300, cost: 0, budget: 5, consent: true }] }));
  await page.route(`${SERVER}/functions/v1/coach`, (route) => route.fulfill({ headers: cors, json: route.request().method() === 'OPTIONS' ? {} : { text: 'Proposition fictive.', actions, usage: { prompt: 1, completion: 1, cost: 0 } } }));
  await open(page, '#/coach');
  const ask = async () => {
    await page.getByRole('textbox').last().fill('demande fictive');
    await page.getByRole('textbox').last().press('Enter');
    await expect(page.getByText(/Nouvelle séance « Jambes bras pecs »/)).toBeVisible();
  };
  await ask();
  const settings = async () => (await stored(page, 'kv')).find((v) => v?.daily);
  const kcalBefore = (await settings())?.daily.kcal;
  // la demande ne parle pas de sport : avec un changement d'objectif, la séance n'est qu'une option décochée
  const sport = page.getByRole('checkbox', { name: /Jambes bras pecs/ });
  await expect(sport).not.toBeChecked();
  await expect(page.getByRole('checkbox', { name: /Objectif/ })).toBeChecked();
  await sport.check();
  await page.getByRole('button', { name: /^Accepter|^Appliquer/ }).click();
  await expect.poll(async () => (await settings())?.sessions.length).toBe(1);
  const after = await settings();
  expect(after.equipment).toContain('corde');
  expect(after.memory[0].text).toBe('Préfère la salle le lundi');
  expect(after.daily.kcal).toBeGreaterThan(kcalBefore ?? 0);
  await expect.poll(async () => (await stored(page, 'days')).find((d) => d.date === '2027-01-04')?.extras[0]?.manual.kcal).toBe(300);
  await page.getByRole('button', { name: 'Annuler les derniers changements' }).click();
  await expect.poll(async () => (await settings())?.sessions.length).toBe(0);
  await expect.poll(async () => (await stored(page, 'days')).find((d) => d.date === '2027-01-04')?.extras.length).toBe(0);
  await ask();
  await page.getByRole('checkbox', { name: /Jambes bras pecs/ }).check();
  await page.getByRole('button', { name: /^Accepter|^Appliquer/ }).click();
  await page.goto('./#/entrainement');
  await expect(page.getByRole('heading', { name: 'Jambes bras pecs', level: 2 })).toBeVisible();
  await expect(page.locator('article.exercise')).toHaveCount(3);
});

test('coach indisponible : message clair, le reste fonctionne', async ({ page }) => {
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  await page.route(`${SERVER}/rest/v1/rpc/ai_status`, (route) => route.fulfill({ headers: cors, json: [{ enabled: true, used: 0, quota: 300, cost: 0, budget: 5, consent: true }] }));
  await page.route(`${SERVER}/functions/v1/coach`, (route) => route.abort());
  await open(page, '#/coach');
  await page.getByRole('textbox').last().fill('demande fictive');
  await page.getByRole('textbox').last().press('Enter');
  await expect(page.getByText(/Le coach est indisponible/)).toBeVisible();
  await page.goto('./#/entrainement');
  await useTemplate(page, 'Poussée');
});

test('deux conflits choisis coup sur coup : le second choix n’annule pas le premier', async ({ page }) => {
  await open(page, '#/aujourdhui');
  await page.evaluate(() => new Promise<void>((resolve) => {
    const req = indexedDB.open('pulse');
    req.onsuccess = () => {
      const tx = req.result.transaction('kv', 'readwrite');
      tx.objectStore('kv').put([{ id: 'daily.kcal', key: 'daily', field: 'kcal', here: 2345, there: 2700 }, { id: 'daily.waterMl', key: 'daily', field: 'waterMl', here: 2500, there: 2750 }], 'conflits');
      tx.oncomplete = () => resolve();
    };
  }));
  await page.reload();
  const region = page.getByRole('region', { name: 'Conflits de synchronisation' });
  await expect(region.locator('li')).toHaveCount(2);
  // les deux boutons sont actionnés avant que l'écran ait été redessiné
  await region.evaluate((el) => {
    const buttons = [...el.querySelectorAll('button')];
    buttons.find((b) => b.textContent === 'Cet appareil : 2345 kcal')!.click();
    buttons.find((b) => b.textContent === 'Autre appareil : 2750 ml')!.click();
  });
  await expect(region).toHaveCount(0);
  await expect.poll(async () => { const d = (await stored(page, 'kv')).find((v) => v?.daily)?.daily; return [d?.kcal, d?.waterMl]; }).toEqual([2345, 2750]);
  await page.reload();
  await expect(region).toHaveCount(0);
});
