import { describe, expect, it } from 'vitest';
import { applyChoice, describeChoice } from '../src/sync/merge';
import { mergeDay, sync, type Entry, type Local, type Remote, type RemoteRow } from '../src/sync/engine';
import type { Day, Meal } from '../src/types';

/** Serveur factice : même règle que la base (une version plus ancienne est ignorée). */
function server(): Remote & { rows: Map<string, RemoteRow> } {
  const rows = new Map<string, RemoteRow>();
  let clock = Date.parse('2027-01-01T00:00:00Z');
  return {
    rows,
    async pull(since) { return [...rows.values()].filter((r) => !since || r.synced_at >= since).map((r) => structuredClone(r)); },
    async push(list) {
      for (const row of list) {
        const old = rows.get(`${row.kind}:${row.id}`);
        if (old && row.modified_at < old.modified_at) continue;
        rows.set(`${row.kind}:${row.id}`, { ...structuredClone(row), synced_at: new Date(++clock).toISOString() });
      }
    },
  };
}
function device() {
  const store = new Map<string, Entry>();
  let since: string | null = null;
  const local: Local = {
    async get(kind, id) { const e = store.get(`${kind}:${id}`); return e ? structuredClone(e) : null; },
    async put(e) { store.set(`${e.kind}:${e.id}`, structuredClone(e)); },
    async dirty() { return [...store.values()].filter((e) => e.dirty).map((e) => structuredClone(e)); },
    async clean(e) { const s = store.get(`${e.kind}:${e.id}`); if (!s) return; if (e.kind === 'settings') s.base = structuredClone(e.data); if (s.at === e.at) s.dirty = false; },
    async since() { return since; },
    async setSince(v) { since = v; },
  };
  const write = (day: Day, at: number) => store.set(`day:${day.date}`, { kind: 'day', id: day.date, data: day, at, dirty: true });
  const read = (date: string) => store.get(`day:${date}`)!.data as Day;
  return { local, write, read, store };
}
const meal = (uid: string, status: Meal['status'] = 'planned'): Meal => ({ uid, recipeId: uid, name: uid, items: [], sauce: 'none', locked: false, status });
const day = (lunch: Meal, water = 0): Day => ({ date: '2027-02-01', meals: { lunch }, extras: [], water, log: {} });
const T = Date.parse('2027-02-01T12:00:00Z');

describe('synchronisation', () => {
  it('une modification faite sur le téléphone arrive sur le PC, et inversement', async () => {
    const cloud = server(), phone = device(), pc = device();
    phone.write(day(meal('a')), T);
    await sync(phone.local, cloud, { first: true, now: T });
    await sync(pc.local, cloud, { first: true, now: T });
    expect(pc.read('2027-02-01').meals.lunch!.uid).toBe('a');
    pc.write(day(meal('a', 'eaten')), T + 1000);
    await sync(pc.local, cloud, { now: T + 1000 });
    await sync(phone.local, cloud, { now: T + 2000 });
    expect(phone.read('2027-02-01').meals.lunch!.status).toBe('eaten');
  });
  it('un nouvel appareil avec un menu généré reçoit celui du compte sans l’écraser', async () => {
    const cloud = server(), phone = device(), fresh = device();
    phone.write(day(meal('choisi')), T);
    await sync(phone.local, cloud, { first: true, now: T });
    fresh.write(day(meal('genere')), 0);
    await sync(fresh.local, cloud, { first: true, now: T + 5000 });
    expect(fresh.read('2027-02-01').meals.lunch!.uid).toBe('choisi');
    expect((cloud.rows.get('day:2027-02-01')!.data as Day).meals.lunch!.uid).toBe('choisi');
  });
  it('conflit hors connexion : le repas consommé et l’eau sont conservés', async () => {
    const cloud = server(), phone = device(), pc = device();
    phone.write(day(meal('a')), T);
    await sync(phone.local, cloud, { first: true, now: T });
    await sync(pc.local, cloud, { first: true, now: T });
    phone.write(day(meal('a', 'eaten'), 500), T + 1000);
    pc.write(day(meal('b'), 1000), T + 2000);
    await sync(pc.local, cloud, { now: T + 2000 });
    await sync(phone.local, cloud, { now: T + 3000 });
    await sync(pc.local, cloud, { now: T + 4000 });
    for (const d of [phone, pc]) expect(d.read('2027-02-01')).toMatchObject({ water: 1000, meals: { lunch: { uid: 'a', status: 'eaten' } } });
  });
  it('les réglages du compte l’emportent au premier rattachement, puis le plus récent', async () => {
    const cloud = server(), phone = device(), pc = device();
    const settings = (kcal: number, at: number): Entry => ({ kind: 'settings', id: 'settings', data: { kcal }, at, dirty: true });
    await phone.local.put(settings(2300, T));
    await sync(phone.local, cloud, { first: true, now: T });
    await pc.local.put(settings(1800, T + 9999));
    await sync(pc.local, cloud, { first: true, now: T + 9999 });
    expect(pc.store.get('settings:settings')!.data).toEqual({ kcal: 2300 });
    await pc.local.put(settings(2100, T + 20000));
    await sync(pc.local, cloud, { now: T + 20000 });
    await sync(phone.local, cloud, { now: T + 21000 });
    expect(phone.store.get('settings:settings')!.data).toEqual({ kcal: 2100 });
  });
  it('fusion d’une journée : les ajouts des deux appareils restent', () => {
    const a = { ...day(meal('x')), extras: [meal('e1', 'eaten')], log: { weight: 70 } };
    const b = { ...day(meal('x')), extras: [meal('e2', 'eaten')], log: { steps: 4000 } };
    const merged = mergeDay(a, b, 2, 1);
    expect(merged.extras.map((m) => m.uid)).toEqual(['e1', 'e2']);
    expect(merged.log).toEqual({ weight: 70, steps: 4000 });
  });
});

describe('Chef et objectifs entre deux appareils', () => {
  const settings = (patch: object, at: number): Entry => ({ kind: 'settings', id: 'settings', data: patch, at, dirty: true });
  it('10. frigo, objectif et mémoire culinaire passent du téléphone au PC', async () => {
    const cloud = server(), phone = device(), pc = device();
    const data = { pantry: { poulet: 800 }, tastes: { a: 'redo' }, chefHistory: [{ role: 'user', text: 'x' }], daily: { kcal: 2300 }, goalPlan: { kind: 'lean-bulk' } };
    phone.store.set('settings:settings', settings(data, T));
    await sync(phone.local, cloud, { now: T });
    await sync(pc.local, cloud, { first: true, now: T + 1 });
    expect(pc.store.get('settings:settings')!.data).toEqual(data);
  });
  it('11. deux comptes ont des espaces séparés', async () => {
    const mine = server(), theirs = server(), phone = device(), other = device();
    phone.store.set('settings:settings', settings({ tastes: { a: 'like' } }, T));
    await sync(phone.local, mine, { now: T });
    await sync(other.local, theirs, { first: true, now: T });
    expect(other.store.size).toBe(0);
  });
});

describe('réglages modifiés sur deux appareils', () => {
  const start = { pantry: { pates: 100 }, pantryExpiry: {}, favorites: ['x'], theme: 'dark', daily: { kcal: 2000 }, goalPlan: null };
  async function pair() {
    const cloud = server(), phone = device(), pc = device();
    phone.store.set('settings:settings', { kind: 'settings', id: 'settings', data: structuredClone(start), at: T, dirty: true });
    await sync(phone.local, cloud, { now: T });
    await sync(pc.local, cloud, { first: true, now: T + 1 });
    const edit = (d: ReturnType<typeof device>, patch: object, at: number) => {
      const e = d.store.get('settings:settings')!;
      d.store.set('settings:settings', { ...e, data: { ...(e.data as object), ...patch }, at, dirty: true });
    };
    const data = (d: ReturnType<typeof device>) => d.store.get('settings:settings')!.data as typeof start & Record<string, any>;
    return { cloud, phone, pc, edit, data };
  }
  it('frigo : les ajouts des deux appareils sont gardés ; un même aliment changé deux fois est signalé', async () => {
    const { cloud, phone, pc, edit, data } = await pair();
    edit(pc, { pantry: { pates: 100, riz: 500, poulet: 300 }, favorites: ['x', 'pc'] }, T + 1000);
    edit(phone, { pantry: { oeuf: 6, poulet: 800 }, favorites: ['x', 'tel'], theme: 'light' }, T + 2000);
    await sync(pc.local, cloud, { now: T + 3000 });
    const result = await sync(phone.local, cloud, { now: T + 4000 });
    await sync(pc.local, cloud, { now: T + 5000 });
    expect(data(pc).pantry).toEqual({ riz: 500, oeuf: 6, poulet: 800 });
    expect(data(phone)).toEqual(data(pc));
    expect(data(pc).favorites.sort()).toEqual(['pc', 'tel', 'x']);
    expect(data(pc).theme).toBe('light');
    expect(result.lost).toEqual(['frigo : poulet']);
  });
  it('deux objectifs différents : le plus récent l’emporte en entier, et c’est signalé', async () => {
    const { cloud, phone, pc, edit, data } = await pair();
    edit(pc, { daily: { kcal: 2500 }, goalPlan: { kind: 'lean-bulk' } }, T + 1000);
    edit(phone, { daily: { kcal: 1800 }, goalPlan: { kind: 'seche-progressive' } }, T + 2000);
    await sync(pc.local, cloud, { now: T + 3000 });
    const result = await sync(phone.local, cloud, { now: T + 4000 });
    expect(data(phone).daily).toEqual({ kcal: 1800 });
    expect(data(phone).goalPlan).toEqual({ kind: 'seche-progressive' });
    expect(result.lost).toEqual(['objectif']);
  });
});

describe('réglages modifiés sur deux appareils', () => {
  const start = { daily: { kcal: 2700, waterMl: 2000 }, pantry: {}, goalPlan: null };
  /** Le PC modifie d'abord, hors connexion ; le téléphone modifie ensuite et envoie. */
  async function pair(withBase: boolean, pcDaily: object, phoneDaily: object) {
    const cloud = server(), phone = device(), pc = device();
    phone.store.set('settings:settings', { kind: 'settings', id: 'settings', data: structuredClone(start), at: T, dirty: true });
    await sync(phone.local, cloud, { now: T });
    await sync(pc.local, cloud, { first: true, now: T + 1 });
    const edit = (d: ReturnType<typeof device>, daily: object, at: number) => {
      const e = d.store.get('settings:settings')!;
      // sans base : la modification a été faite sous l'ancienne version, qui n'en gardait pas
      d.store.set('settings:settings', { ...e, ...(withBase ? {} : { base: undefined }), data: { ...(e.data as typeof start), daily }, at, dirty: true });
    };
    edit(pc, pcDaily, T + 1000);
    edit(phone, phoneDaily, T + 2000);
    await sync(phone.local, cloud, { now: T + 3000 });
    const result = await sync(pc.local, cloud, { now: T + 4000 });
    const data = () => pc.store.get('settings:settings')!.data as typeof start;
    const keep = async (id: string, side: 'here' | 'there') => {
      const e = pc.store.get('settings:settings')!;
      pc.store.set('settings:settings', { ...e, data: applyChoice(e.data as any, result.choices.find((c) => c.id === id)!, side), at: T + 5000, dirty: true });
      await sync(pc.local, cloud, { now: T + 6000 });
      await sync(phone.local, cloud, { now: T + 7000 });
      return { pc: data().daily, phone: (phone.store.get('settings:settings')!.data as typeof start).daily };
    };
    return { result, data, keep };
  }
  it('réglages différents, version commune : les deux sont gardés sans rien demander', async () => {
    const { result, data } = await pair(true, { kcal: 2345, waterMl: 2000 }, { kcal: 2700, waterMl: 2750 });
    expect(data().daily).toEqual({ kcal: 2345, waterMl: 2750 });
    expect(result.choices).toEqual([]);
  });
  it('même réglage : le conflit montre les deux valeurs et le choix s’applique aux deux appareils', async () => {
    for (const side of ['here', 'there'] as const) {
      const { result, keep } = await pair(true, { kcal: 2345, waterMl: 2000 }, { kcal: 2450, waterMl: 2000 });
      expect(result.choices.map((c) => describeChoice(c))).toEqual([{ label: 'Calories par jour', here: '2345 kcal', there: '2450 kcal' }]);
      const kcal = side === 'here' ? 2345 : 2450;
      expect(await keep('daily.kcal', side)).toEqual({ pc: { kcal, waterMl: 2000 }, phone: { kcal, waterMl: 2000 } });
    }
  });
  it('sans version commune : rien n’est perdu, chaque valeur différente est proposée', async () => {
    const { result, keep } = await pair(false, { kcal: 2345, waterMl: 2000 }, { kcal: 2700, waterMl: 2750 });
    expect(result.choices.map((c) => c.id).sort()).toEqual(['daily.kcal', 'daily.waterMl']);
    expect(await keep('daily.kcal', 'here')).toEqual({ pc: { kcal: 2345, waterMl: 2750 }, phone: { kcal: 2345, waterMl: 2750 } });
  });
});
