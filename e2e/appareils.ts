/** Deux appareils sur le vrai serveur, d'abord sur l'ancienne version (servie en local), sans IA. */
import { chromium, devices, expect, webkit, type BrowserContext, type Page } from '@playwright/test';

export const APP = process.env.PULSE_APP ?? 'http://localhost:4180/';
/** PULSE_ENGINE=webkit : le moteur de Safari. */
const SAFARI = process.env.PULSE_ENGINE === 'webkit';
const DEVICE = { PC: SAFARI ? 'Desktop Safari' : 'Desktop Chrome', 'téléphone': SAFARI ? 'iPhone 13' : 'Pixel 7' } as const;
const SERVER = 'https://klkptrgpmdgitleteuml.supabase.co';
const KEY = 'sb_publishable_mzDukzSVutFwf2xa0Ywqcw_bhT6-TAd';
export const REST = `${SERVER}/rest/v1/**`;
export const EMAIL = 'essai-e@test.invalid';

export const read = <T,>(page: Page, store: string) => page.evaluate((s) => new Promise<any>((resolve) => { const req = indexedDB.open('pulse'); req.onsuccess = () => { const all = req.result.transaction(s).objectStore(s).getAll(); all.onsuccess = () => resolve(all.result); }; }), store) as Promise<T>;
export const settings = (page: Page) => page.evaluate(() => new Promise<any>((resolve) => { const req = indexedDB.open('pulse'); req.onsuccess = () => { const one = req.result.transaction('kv').objectStore('kv').get('settings'); one.onsuccess = () => resolve(one.result); }; }));
export const days = (page: Page) => read<any[]>(page, 'days');
export const pending = async (page: Page) => (await read<any[]>(page, 'sync')).filter((x) => x.dirty).map((x) => x.key).sort();

export class Lab {
  errors: string[] = [];
  private token = '';
  private user = '';
  private contexts: BrowserContext[] = [];
  constructor(private password: string, private profiles: string) {}

  private async login() {
    if (this.token) return;
    const r = await fetch(`${SERVER}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: KEY, 'content-type': 'application/json' }, body: JSON.stringify({ email: EMAIL, password: this.password }) });
    const json = await r.json() as any;
    this.token = json.access_token; this.user = json.user.id;
  }
  private rest(path: string, method = 'GET') {
    return fetch(`${SERVER}/rest/v1/${path}`, { method, headers: { apikey: KEY, authorization: `Bearer ${this.token}` } });
  }
  /** Ne vide que le compte temporaire : la règle du serveur limite à ses propres lignes, le filtre le répète. */
  async empty() { await this.login(); expect((await this.rest(`records?user_id=eq.${this.user}`, 'DELETE')).ok).toBe(true); }
  async server(): Promise<{ settings: any; days: any[] }> {
    await this.login();
    const rows = await (await this.rest(`records?user_id=eq.${this.user}&select=kind,id,data`)).json() as any[];
    return { settings: rows.find((r) => r.kind === 'settings')?.data, days: rows.filter((r) => r.kind === 'day').map((r) => r.data) };
  }

  /** Chaque appareil a son propre profil de navigateur sur le disque : on peut le fermer puis le rouvrir. */
  private async launch(name: 'PC' | 'téléphone', key: string) {
    const context = await (SAFARI ? webkit : chromium).launchPersistentContext(`${this.profiles}/${key}-${name === 'PC' ? 'pc' : 'tel'}`, { ...devices[DEVICE[name]], locale: 'fr-BE', timezoneId: 'Europe/Brussels', baseURL: APP });
    this.contexts.push(context);
    context.setDefaultTimeout(30000);
    const page = context.pages()[0] ?? await context.newPage();
    this.watch(page, name);
    await page.goto('./');
    return { context, page, name, key };
  }
  async device(name: 'PC' | 'téléphone', key: string) {
    const d = await this.launch(name, key);
    await d.page.getByLabel('E-mail').fill(EMAIL);
    await d.page.getByLabel('Mot de passe').fill(this.password);
    await d.page.getByRole('button', { name: 'Se connecter' }).click();
    await d.page.getByRole('checkbox', { name: /J’accepte que mes données/ }).check();
    await d.page.getByRole('button', { name: 'Continuer' }).click();
    return d;
  }
  async reopen(d: Device) {
    await d.context.close();
    const next = await this.launch(d.name, d.key);
    await next.page.locator('main h1').waitFor();
    return next;
  }
  watch(page: Page, name: string) {
    page.on('dialog', (d) => d.accept());
    page.on('pageerror', (e) => this.errors.push(`${name} : ${e.message}`));
  }
  async close() { await Promise.all(this.contexts.map((c) => c.close().catch(() => {}))); }
}
export type Device = { context: BrowserContext; page: Page; name: 'PC' | 'téléphone'; key: string };

export async function syncNow(page: Page) {
  await page.goto('./#/parametres');
  const now = page.getByRole('button', { name: 'Synchroniser maintenant' }), enable = page.getByRole('button', { name: 'Activer la synchronisation' });
  await expect(now.or(enable)).toBeVisible({ timeout: 40000 });
  if (await enable.isVisible()) await enable.click({ timeout: 5000 }).catch(() => {});
  await now.click();
  await page.waitForTimeout(3500);
}
export const number = async (page: Page, label: string, value: string) => { const field = page.getByLabel(label, { exact: false }).first(); await field.fill(value); await field.blur(); await page.waitForTimeout(500); };
export const version = async (page: Page) => {
  await page.goto('./#/aujourdhui');
  await page.locator('main h1').waitFor();
  // Safari peut recharger la page : on attend le bouton propre à la nouvelle version avant de conclure
  return page.getByRole('button', { name: /Mes objectifs/ }).waitFor({ timeout: 6000 }).then(() => 'nouvelle', () => 'ancienne');
};

/** Premier appareil : questionnaire du compte vide, puis envoi. */
export async function questionnaire(page: Page) {
  await page.getByLabel('Âge (16 ans minimum)').fill('30');
  await page.getByLabel('Taille (cm)').fill('178');
  await page.getByLabel('Poids (kg)').fill('82');
  await page.getByLabel('Objectif principal').selectOption('maintien');
  for (let i = 0; i < 12; i++) {
    const create = page.getByRole('button', { name: 'Créer mon programme' });
    if (await create.isVisible()) { await create.click(); break; }
    if (await page.getByText('Jours disponibles').isVisible()) for (const n of [0, 2, 4]) await page.getByRole('checkbox').nth(n).check();
    await page.getByRole('button', { name: 'Suivant' }).click();
  }
  await page.waitForTimeout(5000);
}

export async function update(page: Page) {
  await page.goto('./#/aujourdhui');
  // comme en fermant puis rouvrant l'application : la nouvelle version s'installe en arrière-plan
  for (let attempt = 1; attempt <= 8; attempt++) {
    await page.reload();
    await page.locator('main h1').waitFor();
    if ((await version(page)) === 'nouvelle') { console.log(`      nouvelle version après ${attempt} rechargement(s)`); return; }
    await page.waitForTimeout(6000);
  }
  expect(await version(page)).toBe('nouvelle');
}

/** Ce qui doit être identique sur chaque appareil et sur le serveur. */
export function essential(settings: any, list: any[], dates: string[]) {
  return {
    daily: settings.daily,
    pantry: Object.fromEntries(Object.entries(settings.pantry).sort()),
    sessions: settings.sessions.map((s: any) => s.name).sort(),
    days: dates.map((date) => {
      const day = list.find((d) => d.date === date);
      return {
        date,
        meals: ['breakfast', 'lunch', 'dinner'].map((slot) => day?.meals[slot] && `${day.meals[slot].recipeId ?? day.meals[slot].name}:${day.meals[slot].status}`),
        extras: (day?.extras ?? []).map((m: any) => `${m.name}:${m.status}:${m.uid}`).sort(),
      };
    }),
  };
}
