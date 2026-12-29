import { expect, test, type Page } from '@playwright/test';
import { IDS, JOURS, REGLAGES, SEANCES_FAITES } from '../tests/seances-essai';
import { fakeSession } from './fausse-session';

/** Régressions : la séance ouverte doit être celle qui a été enregistrée. Aucun appel au serveur ni à l'IA. */
test.use({ serviceWorkers: 'block' });
test.beforeEach(async ({ page }) => {
  await fakeSession(page);
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('dialog', (d) => d.accept());
  (page as any).problems = problems;
});
test.afterEach(async ({ page }) => { expect((page as any).problems).toEqual([]); });

async function seed(page: Page, at = '2026-12-29T12:00:00+01:00', extra: object = {}) {
  await page.clock.setFixedTime(new Date(at));
  await page.goto('./');
  await page.locator('main h1').waitFor();
  await page.evaluate(({ settings, days, workouts }) => new Promise<void>((resolve, reject) => {
    const req = indexedDB.open('pulse');
    req.onsuccess = () => {
      const tx = req.result.transaction(['kv', 'days', 'workouts'], 'readwrite');
      tx.objectStore('kv').put(settings, 'settings');
      for (const d of days) tx.objectStore('days').put({ meals: {}, extras: [], water: 0, log: {}, ...d });
      for (const w of workouts) tx.objectStore('workouts').put(w);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    };
  }), { settings: { ...REGLAGES, ...extra }, days: JOURS, workouts: SEANCES_FAITES });
  await page.reload();
  await page.locator('main h1').waitFor();
}
const exercises = (page: Page) => page.locator('article.exercise .exercise-head b').allTextContents();
const place = (page: Page) => page.getByRole('group', { name: 'Lieu', exact: true }).locator('[aria-pressed=true]');
const nav = (page: Page, name: string) => page.locator(`a[href="#/${name}"]:visible`).first().click();
async function openDay(page: Page, label: RegExp) {
  await nav(page, 'calendrier');
  const cell = page.locator('.month button', { has: page.locator('span') }).and(page.getByRole('button', { name: label }));
  await page.getByRole('button', { name: 'Aujourd’hui', exact: true }).click();
  if (!(await cell.count())) await page.getByRole('button', { name: 'Mois suivant' }).click();
  await cell.first().click();
  await page.getByRole('button', { name: 'Séance', exact: true }).click();
}

test('Calendrier → Séance : Cardio Maison reste une séance de corde à la maison', async ({ page }) => {
  await seed(page);
  await openDay(page, /mercredi 30 décembre/i);
  await expect(place(page)).toHaveText('Maison');
  expect(await exercises(page)).toEqual(['Corde à sauter à allure modérée']);
  await expect(page.locator('article.exercise small').first()).toContainText('5×3 min');
});

test('Aujourd’hui → Voir la séance : même contenu', async ({ page }) => {
  await seed(page, '2026-12-30T12:00:00+01:00');
  await nav(page, 'aujourdhui');
  await page.getByRole('button', { name: /Voir la séance/ }).click();
  await expect(place(page)).toHaveText('Maison');
  expect(await exercises(page)).toEqual(['Corde à sauter à allure modérée']);
});

test('Full Body C : six exercices en salle aux deux dates, quel que soit l’ordre d’ouverture', async ({ page }) => {
  await seed(page);
  for (const label of [/vendredi 8 janvier/i, /mercredi 30 décembre/i, /vendredi 1 janvier|vendredi 1er janvier/i, /lundi 4 janvier/i, /vendredi 1 janvier|vendredi 1er janvier/i]) {
    await openDay(page, label);
    const cardio = String(label).includes('30');
    await expect(place(page)).toHaveText(cardio ? 'Maison' : 'Salle');
    if (!cardio) expect(await exercises(page)).toHaveLength(6);
  }
});

test('changement de lieu : ce qui change est expliqué, et peut être refusé', async ({ page }) => {
  await seed(page);
  await openDay(page, /vendredi 8 janvier/i);
  const original = await exercises(page);
  await page.getByRole('group', { name: 'Lieu', exact: true }).getByText('Maison').click();
  const changes = page.getByRole('region', { name: 'Adaptation proposée' });
  await expect(changes).toContainText('Tirage prise neutre');
  await expect(changes).toContainText('aucun équivalent');
  await changes.getByRole('button', { name: 'Revenir à l’original' }).click();
  await expect(place(page)).toHaveText('Salle');
  expect(await exercises(page)).toEqual(original);
  // acceptée, l'adaptation vaut pour ce jour seulement
  await page.getByRole('group', { name: 'Lieu', exact: true }).getByText('Maison').click();
  await changes.getByRole('button', { name: 'Garder cette adaptation' }).click();
  await nav(page, 'aujourdhui');
  await nav(page, 'entrainement');
  await expect(place(page)).toHaveText('Maison');
  await openDay(page, /vendredi 15 janvier/i);
  await expect(place(page)).toHaveText('Salle');
  expect(await exercises(page)).toEqual(original);
});

test('cardio emmené en salle : du cardio, jamais un exercice de mollets', async ({ page }) => {
  await seed(page);
  await openDay(page, /mercredi 30 décembre/i);
  await page.getByRole('group', { name: 'Lieu', exact: true }).getByText('Salle').click();
  await expect(page.locator('main')).not.toContainText('Mollets debout · 5');
  expect((await exercises(page)).join()).toMatch(/Vélo|Rameur|Elliptique|tapis/i);
});

test('résumé et durée calculés sur la séance affichée', async ({ page }) => {
  await seed(page);
  await openDay(page, /mercredi 30 décembre/i);
  const summary = page.locator('.session-head');
  await expect(summary).toContainText('1 exercice');
  await expect(summary).toContainText('Effort 15 min');
});

test('calendrier : des noms lisibles, et les deux séances du 29 visibles', async ({ page }) => {
  await seed(page);
  await nav(page, 'calendrier');
  await expect(page.locator('.month')).not.toContainText('s-');
  await expect(page.getByRole('button', { name: /mercredi 30 décembre/i })).toContainText('Cardio');
  await page.getByRole('button', { name: /mardi 29 décembre/i }).click();
  await expect(page.getByText(/Réalisé/)).toHaveCount(2);
});

test('fiche d’exercice absente : l’application reste utilisable et la séance intacte', async ({ page }) => {
  const sessions = REGLAGES.sessions.map((s) => (s.id === IDS.cardio ? { ...s, items: [...s.items, { exercise: 'fiche-disparue', sets: 2, reps: '10', rest: 30 }] } : s));
  await seed(page, '2026-12-30T12:00:00+01:00', { sessions, library: [{ id: 'lib-incomplete', name: 'Fiche incomplète' }] });
  for (let i = 0; i < 4; i++) {
    for (const route of ['nutrition', 'entrainement', 'calendrier']) await nav(page, route);
  }
  await nav(page, 'entrainement');
  await expect(page.locator('article.exercise')).toHaveCount(2);
  await page.locator('article.exercise .exercise-head').nth(1).click();
  await expect(page.locator('main h1')).toHaveText('Entraînement');
  await page.getByRole('button', { name: 'Démarrer la séance' }).click();
  await expect(page.getByRole('navigation').first()).toBeAttached();
  await page.getByRole('button', { name: /Exercice suivant|Suivant/ }).click();
  await expect(page.locator('.live h1')).toBeVisible();
});

test('Mes séances : voir tout le contenu sans rien programmer', async ({ page }) => {
  await seed(page);
  await nav(page, 'entrainement');
  await page.getByRole('button', { name: 'Voir Full Body C' }).click();
  const sheet = page.getByRole('dialog');
  for (const text of ['Salle', 'Fentes statiques', 'Tirage prise neutre', '3×8-12', 'Repos 90 s', 'Matériel']) await expect(sheet).toContainText(text);
  for (const action of ['Planifier', 'Modifier cette occurrence', 'Modifier le modèle']) await expect(sheet.getByRole('button', { name: action })).toBeVisible();
});

test('cible calorique : l’écart entre objectif du jour et repas est expliqué', async ({ page }) => {
  await seed(page);
  await nav(page, 'nutrition');
  await expect(page.locator('main')).toContainText(/2\s?900/);
  await expect(page.locator('main')).toContainText('arrondi');
});
