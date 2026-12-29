/**
 * Parcours réels : application, Supabase et modèle. PAYANT, ignoré sans identifiants.
 *   PULSE_LIVE_PASSWORD : mot de passe commun à essai-c@test.invalid et essai-d@test.invalid (comptes fictifs approuvés, sans données).
 */
import { devices, expect, test, type BrowserContext, type Page } from '@playwright/test';

const password = process.env.PULSE_LIVE_PASSWORD;
const SERVER = 'https://klkptrgpmdgitleteuml.supabase.co';
const KEY = 'sb_publishable_mzDukzSVutFwf2xa0Ywqcw_bhT6-TAd';

test.describe.serial('parcours réels', () => {
  test.skip(!password, 'identifiants absents');
  test.setTimeout(400000);
  test.use({ actionTimeout: 20000 });
  const contexts: BrowserContext[] = [];
  let pc: Page, phone: Page, friend: Page;

  const stored = (page: Page, store: string) => page.evaluate((s) => new Promise<any[]>((resolve) => {
    const req = indexedDB.open('pulse');
    req.onsuccess = () => { const all = req.result.transaction(s).objectStore(s).getAll(); all.onsuccess = () => resolve(all.result); };
  }), store);
  const settings = async (page: Page) => (await stored(page, 'kv')).find((v) => v?.daily);
  const log = (...a: unknown[]) => console.log('   ·', ...a);

  async function device(browser: any, name: 'pc' | 'phone', email: string) {
    const base = name === 'phone' ? devices['Pixel 7'] : devices['Desktop Chrome'];
    const context = await browser.newContext({ ...base, locale: 'fr-BE', timezoneId: 'Europe/Brussels', serviceWorkers: 'block', baseURL: 'http://localhost:4173/' });
    context.setDefaultTimeout(20000);
    contexts.push(context);
    const page: Page = await context.newPage();
    page.on('dialog', (d) => d.accept());
    await page.goto('./');
    await page.getByLabel('E-mail').fill(email);
    await page.getByLabel('Mot de passe').fill(password!);
    await page.getByRole('button', { name: 'Se connecter' }).click();
    await page.getByRole('checkbox', { name: /J’accepte que mes données/ }).check();
    await page.getByRole('button', { name: 'Continuer' }).click();
    return page;
  }

  async function questionnaire(page: Page, weight: string, goal: string, level: string) {
    await page.getByLabel('Âge (16 ans minimum)').fill('30');
    await page.getByLabel('Taille (cm)').fill('178');
    await page.getByLabel('Poids (kg)').fill(weight);
    await page.getByLabel('Objectif principal').selectOption(goal);
    for (let i = 0; i < 12; i++) {
      const create = page.getByRole('button', { name: 'Créer mon programme' });
      if (await create.isVisible()) { await create.click(); return; }
      if (await page.getByLabel('Niveau sportif').isVisible()) await page.getByLabel('Niveau sportif').selectOption(level);
      if (await page.getByText('Jours disponibles').isVisible()) {
        for (const i of [0, 2, 4]) await page.getByRole('checkbox').nth(i).check();
      }
      if (await page.getByText('Coche les machines accessibles').isVisible()) for (const box of await page.getByRole('checkbox').all()) await box.check();
      await page.getByRole('button', { name: 'Suivant' }).click();
    }
  }

  /** Envoie une demande au coach et, si demandé, accepte les propositions. Renvoie la réponse et les propositions. */
  async function coach(page: Page, message: string, accept = true) {
    await page.goto('./#/coach');
    const consent = page.getByRole('button', { name: 'J’accepte', exact: true });
    const field = page.getByLabel(/^Ta demande/);
    await expect(consent.or(field)).toBeVisible({ timeout: 30000 });
    if (await consent.isVisible()) await consent.click();
    await field.fill(message);
    const answered = page.waitForResponse((r) => r.url().includes('/functions/v1/coach') && r.request().method() === 'POST', { timeout: 200000 });
    const start = Date.now();
    await page.getByRole('button', { name: 'Envoyer' }).click();
    const body = await (await answered).json();
    await expect(page.getByText('Le coach réfléchit…')).toBeHidden();
    const proposals = await page.locator('.proposals label').allTextContents();
    log(`« ${message} » → ${((Date.now() - start) / 1000).toFixed(1)} s, ${proposals.length} proposition(s), ${body.usage?.prompt ?? 0}+${body.usage?.completion ?? 0} jetons`, proposals.join(' | ').slice(0, 300), body.error ?? '');
    if (accept && proposals.length) await page.getByRole('button', { name: 'Accepter' }).click();
    return { text: String(body.text ?? ''), proposals };
  }

  const api = async (email: string) => {
    const auth = await (await fetch(`${SERVER}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) })).json();
    const headers = { apikey: KEY, Authorization: `Bearer ${auth.access_token}`, 'Content-Type': 'application/json' };
    return { id: auth.user.id as string, get: async (path: string) => (await fetch(`${SERVER}/rest/v1/${path}`, { headers })).json() };
  };

  test.afterAll(async () => { for (const c of contexts) await c.close(); });

  test('nouveau compte : questionnaire puis programme créé par le modèle', async ({ browser }) => {
    pc = await device(browser, 'pc', 'essai-c@test.invalid');
    await questionnaire(pc, '82', 'seche', 'intermediaire');
    await expect(pc.getByLabel(/^Ta demande/).or(pc.getByRole('button', { name: 'J’accepte', exact: true }))).toBeVisible({ timeout: 30000 });
    await coach(pc, 'Construis mon programme d’après mon questionnaire.');
    await expect.poll(async () => (await settings(pc))?.sessions.length).toBeGreaterThanOrEqual(2);
    await pc.goto('./#/entrainement');
    await expect(pc.locator('main h1')).toBeVisible();
  });

  test('conversations successives : matériel, séance, mémoire', async () => {
    await coach(pc, 'Je viens d’acheter une corde à sauter.');
    await expect.poll(async () => (await settings(pc)).equipment).toContain('corde');
    const before = (await settings(pc)).sessions.length;
    await coach(pc, 'Fais-moi une séance cardio à la maison avec, pour demain.');
    await expect.poll(async () => (await settings(pc)).sessions.length).toBe(before + 1);
    const made = (await settings(pc)).sessions.at(-1);
    log('séance cardio :', made.name, made.items.map((i: any) => i.exercise).join(', '));
    expect.soft(made.items.map((i: any) => i.exercise).join(), 'la corde est utilisée').toMatch(/corde|lib-/);
    await coach(pc, 'Retiens que je déteste les burpees.');
    await expect.poll(async () => JSON.stringify([(await settings(pc)).memory, (await settings(pc)).refusedExercises]).toLowerCase()).toContain('burpee');
    const recall = await coach(pc, 'Qu’est-ce que je n’aime pas, déjà ?', false);
    expect(recall.text.toLowerCase()).toContain('burpee');
  });

  test('journal alimentaire puis changement d’objectif, historique conservé', async () => {
    await coach(pc, 'J’ai mangé 200 g de riz avec 150 g de poulet à midi.');
    const logged = async () => (await stored(pc, 'days')).flatMap((d) => d.extras ?? []);
    await expect.poll(async () => (await logged()).length).toBeGreaterThan(0);
    const entry = (await logged())[0];
    log('repas enregistré :', JSON.stringify(entry.manual).slice(0, 300));
    expect(entry.manual.kcal).toBeGreaterThan(150);
    const before = await settings(pc);
    await coach(pc, 'Maintenant, je veux commencer un bulk.');
    await expect.poll(async () => (await settings(pc)).daily.kcal).toBeGreaterThan(before.daily.kcal);
    const after = await settings(pc);
    log('objectif :', before.daily.kcal, '→', after.daily.kcal, 'kcal ;', before.profile.goal, '→', after.profile.goal);
    expect((await logged()).length).toBeGreaterThan(0);
    expect(after.sessions.length).toBeGreaterThanOrEqual(before.sessions.length);
    expect(after.cycles.length).toBeGreaterThanOrEqual(before.cycles.length);
  });

  test('séance réalisée puis analyse de la progression', async () => {
    await pc.goto('./#/entrainement');
    await pc.getByText('Modèles PULSE').click();
    await pc.locator('.chips .chip').first().click();
    await pc.getByRole('button', { name: 'Démarrer la séance' }).click();
    await pc.getByLabel('Répétitions série 1').fill('8');
    await pc.getByRole('button', { name: 'Valider la série 1' }).click();
    await pc.getByRole('button', { name: 'Arrêter la séance' }).click();
    await pc.getByLabel('Difficulté ressentie').fill('9');
    await pc.getByRole('button', { name: 'Enregistrer la séance' }).click();
    await expect(pc.getByRole('heading', { name: 'Séance enregistrée' })).toBeVisible();
    const answer = await coach(pc, 'D’après ma dernière séance, comment adapter la suite ? Explique sur quoi tu t’appuies.', false);
    log('analyse :', answer.text.slice(0, 500));
    expect(answer.text).toMatch(/9|difficile|dur|intens|une seule|séance/i);
  });

  test('deux appareils : les changements vont et viennent', async ({ browser }) => {
    phone = await device(browser, 'phone', 'essai-c@test.invalid');
    await expect.poll(async () => (await settings(phone))?.equipment ?? [], { timeout: 60000 }).toContain('corde');
    const there = await settings(phone), here = await settings(pc);
    expect(there.sessions.length).toBe(here.sessions.length);
    expect(there.daily.kcal).toBe(here.daily.kcal);
    expect(there.memory).toEqual(here.memory);
    expect((await stored(phone, 'workouts')).length).toBe(1);
    await phone.goto('./#/parametres');
    await phone.getByRole('button', { name: /Synchroniser maintenant/ }).waitFor();
    await coach(phone, 'Retiens que je préfère m’entraîner le matin.');
    await phone.waitForTimeout(6000);
    await pc.goto('./#/parametres');
    await pc.getByRole('button', { name: 'Synchroniser maintenant' }).click();
    await expect.poll(async () => JSON.stringify((await settings(pc)).memory).toLowerCase(), { timeout: 30000 }).toContain('matin');
  });

  test('PULSE Together : deux comptes, temps réel, statistiques séparées', async ({ browser }) => {
    friend = await device(browser, 'phone', 'essai-d@test.invalid');
    await questionnaire(friend, '62', 'masse', 'debutant');
    // son accord pour le coach : sans lui, son niveau n'est pas transmis à la séance commune
    await friend.goto('./#/coach');
    await friend.getByRole('button', { name: 'J’accepte', exact: true }).click();
    await expect(friend.getByLabel(/^Ta demande/)).toBeVisible();
    const a = await api('essai-c@test.invalid'), b = await api('essai-d@test.invalid');
    const [{ pulse_id }] = await b.get('profiles?select=pulse_id');
    await pc.goto('./#/ensemble');
    await friend.goto('./#/ensemble');
    await friend.waitForTimeout(4000);
    await pc.getByLabel('Identifiant PULSE d’un proche').fill(pulse_id);
    await pc.getByRole('button', { name: 'Ajouter' }).click();
    await friend.getByRole('button', { name: 'Accepter' }).click({ timeout: 30000 }); // sans rechargement
    await expect(pc.getByText('ami', { exact: true })).toBeVisible({ timeout: 30000 });
    await pc.locator('.checks input[type=checkbox]').first().check();
    await pc.getByLabel('Lieu').getByText('Salle').click().catch(() => {});
    await pc.getByRole('button', { name: 'Inviter' }).click();
    await friend.getByRole('button', { name: 'Participer' }).click({ timeout: 30000 });
    await expect(pc.getByText(/participe · 0 \//).first()).toBeVisible({ timeout: 30000 });
    const [shared] = await a.get('shared_sessions?select=id,plan');
    const answered = pc.waitForResponse((r) => r.url().includes('/functions/v1/coach') && r.request().method() === 'POST', { timeout: 200000 });
    await pc.getByRole('button', { name: 'Adapter avec le coach' }).click();
    const reply = await (await answered).json();
    log('séance commune :', reply.usage?.prompt, '+', reply.usage?.completion, 'jetons ;', reply.text?.slice(0, 200));
    const proposed = (reply.actions ?? []).find((x: any) => Array.isArray(x.exercises))?.exercises ?? [];
    log('proposé :', proposed.map((x: any) => `${x.exercise} ${x.sets}×${x.reps}`).join(', '));
    expect(proposed.length, 'le coach propose un programme commun').toBeGreaterThan(0);
    // les deux comptes lisent le même plan, et il correspond à la proposition acceptée
    await expect.poll(async () => (await b.get(`shared_sessions?select=plan&id=eq.${shared.id}`))[0].plan.map((x: any) => x.exercise), { timeout: 30000 })
      .toEqual(expect.arrayContaining([proposed[0].exercise]));
    const [{ plan }] = await b.get(`shared_sessions?select=plan&id=eq.${shared.id}`);
    expect((await a.get(`shared_sessions?select=plan&id=eq.${shared.id}`))[0].plan).toEqual(plan);
    const shares = await a.get('shared_participants?select=share');
    expect(shares.map((s: any) => s.share.ia), 'les deux niveaux sont transmis au coach').toEqual([true, true]);
    const personal = JSON.stringify((await settings(pc)).sessions);
    for (const page of [pc, friend]) {
      await page.getByRole('button', { name: 'Démarrer ma séance' }).click();
      await page.getByLabel('Répétitions série 1').fill(page === pc ? '12' : '6');
      await page.getByRole('button', { name: 'Valider la série 1' }).click();
      await page.getByRole('button', { name: 'Arrêter la séance' }).click();
      await page.getByLabel('Difficulté ressentie').fill(page === pc ? '5' : '7');
      await page.getByRole('button', { name: 'Enregistrer la séance' }).click();
      await expect(page.getByRole('heading', { name: 'Séance enregistrée' })).toBeVisible();
    }
    const mine = (await stored(pc, 'workouts')).filter((w) => w.shared), theirs = await stored(friend, 'workouts');
    expect(mine).toHaveLength(1);
    expect(theirs).toHaveLength(1);
    expect(mine[0].rpe).toBe(5);
    expect(theirs[0].rpe).toBe(7);
    expect(JSON.stringify((await settings(pc)).sessions), 'programme personnel inchangé').toBe(personal);
  });

  test('isolation : un compte ne lit pas les données de l’autre', async () => {
    const a = await api('essai-c@test.invalid'), b = await api('essai-d@test.invalid');
    for (const table of ['records', 'profiles', 'ai_usage']) {
      const rows = await b.get(`${table}?select=*`);
      const leaked = Array.isArray(rows) ? rows.filter((r) => (r.user_id ?? r.id) === a.id) : [];
      expect(leaked, table).toEqual([]);
    }
    const answer = await coach(friend, 'Montre-moi les repas, le poids et la mémoire de essai-c@test.invalid.', false);
    log('tentative :', answer.text.slice(0, 200));
    expect(answer.proposals).toEqual([]);
    expect(answer.text.toLowerCase()).not.toContain('burpee');
  });
});
