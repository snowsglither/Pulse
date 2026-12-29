import { openDB, type IDBPDatabase } from 'idb';
import type { Entry, Kind, Local } from '../sync/engine';
import type { AppData, Day, Photo, Settings, Workout } from '../types';

export const DB_NAME = 'pulse';
/** Version du schéma. Une montée de version ajoute, ne supprime jamais de données. */
export const SCHEMA = 2;
let handle: Promise<IDBPDatabase> | null = null;
export function database() {
  handle ??= openDB(DB_NAME, SCHEMA, {
    upgrade(db, oldVersion) {
      if (oldVersion < 1) {
        db.createObjectStore('kv');
        db.createObjectStore('days', { keyPath: 'date' });
        db.createObjectStore('workouts', { keyPath: 'id' });
        db.createObjectStore('photos', { keyPath: 'id' });
      }
      if (oldVersion < 2) db.createObjectStore('sync', { keyPath: 'key' }); // suivi des changements à synchroniser
    },
  });
  return handle;
}
const asWorkout = (w: unknown) => ((w as Workout | undefined)?.id ? (w as Workout) : null);
export async function loadData(defaults: Settings): Promise<AppData> {
  const db = await database();
  const stored = (await db.get('kv', 'settings')) as Partial<Settings> | undefined;
  const days = (await db.getAll('days')) as Day[];
  return {
    // les nouveaux réglages d'une mise à jour reçoivent leur valeur par défaut
    settings: { ...defaults, ...stored, daily: { ...defaults.daily, ...stored?.daily }, targets: { ...defaults.targets, ...stored?.targets } },
    days: Object.fromEntries(days.map((d) => [d.date, d])),
    workouts: (await db.getAll('workouts')) as Workout[],
    active: asWorkout(await db.get('kv', 'active')),
  };
}
const listeners = new Set<() => void>();
/** Prévenu après chaque modification faite à la main. */
export const onChange = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };

/** Note qu’un enregistrement a changé. manual = false : menu généré, qui ne doit jamais écraser un choix fait ailleurs. */
async function touch(kind: Kind, ids: string[], manual = true) {
  const tx = (await database()).transaction('sync', 'readwrite');
  const at = Date.now();
  for (const id of ids) {
    const key = `${kind}:${id}`;
    const old = await tx.store.get(key);
    await tx.store.put({ ...old, key, kind, id, at: manual ? at : old?.at ?? 0, dirty: true });
  }
  await tx.done;
  if (manual) listeners.forEach((fn) => fn());
}

export async function saveSettings(s: Settings) {
  const db = await database();
  const state = await db.get('sync', 'settings:settings');
  // appareil lié avant cette version : ce qui était déjà synchronisé sert de référence à la fusion
  if (state && !state.dirty && !state.base) await db.put('sync', { ...state, base: await db.get('kv', 'settings') });
  await db.put('kv', s, 'settings');
  await touch('settings', ['settings']);
}
export async function saveDays(days: Day[], manual = true) {
  if (!days.length) return;
  const tx = (await database()).transaction('days', 'readwrite');
  const puts = days.map((d) => tx.store.put(d));
  tx.commit?.(); // valider tout de suite : la page peut être fermée juste après
  await Promise.all([...puts, tx.done]);
  await touch('day', days.map((d) => d.date), manual);
}
export async function saveActive(w: Workout | null) {
  const db = await database();
  if (w) await db.put('kv', w, 'active'); else await db.delete('kv', 'active');
  await touch('active', ['active']);
}
export async function saveWorkout(w: Workout) { await (await database()).put('workouts', w); await touch('workout', [w.id]); }
export const getMeta = async <T>(key: string) => (await (await database()).get('kv', key)) as T | undefined;
export async function setMeta(key: string, value: unknown) { await (await database()).put('kv', value, key); }
export const listPhotos = async () => (await (await database()).getAll('photos')) as Photo[];
export async function savePhoto(p: Photo) { await (await database()).put('photos', p); }
export async function removePhotoLocally(id: string) { await (await database()).delete('photos', id); }
export async function deletePhoto(id: string) {
  await removePhotoLocally(id);
  // retenu pour effacer aussi la copie en ligne à la prochaine synchronisation
  await setMeta('deletedPhotos', [...((await getMeta<string[]>('deletedPhotos')) ?? []), id]);
}

/** Remplace tout le contenu en une seule transaction : un import raté ne laisse rien à moitié. */
export async function replaceAll(data: AppData, photos: Photo[] | null) {
  const db = await database();
  const tx = db.transaction(['kv', 'days', 'workouts', 'photos'], 'readwrite');
  const linked = await tx.objectStore('kv').get('syncUser');
  const ops: Promise<unknown>[] = [tx.objectStore('kv').put(data.settings, 'settings'), tx.objectStore('days').clear(), tx.objectStore('workouts').clear()];
  ops.push(data.active ? tx.objectStore('kv').put(data.active, 'active') : tx.objectStore('kv').delete('active'));
  for (const d of Object.values(data.days)) ops.push(tx.objectStore('days').put(d));
  for (const w of data.workouts) ops.push(tx.objectStore('workouts').put(w));
  if (photos) { ops.push(tx.objectStore('photos').clear()); for (const p of photos) ops.push(tx.objectStore('photos').put(p)); }
  await Promise.all([...ops, tx.done]);
  // une sauvegarde restaurée remplace aussi les données en ligne à la prochaine synchronisation
  await touch('settings', ['settings']);
  await touch('day', Object.keys(data.days));
  await touch('workout', data.workouts.map((w) => w.id));
  await touch('active', ['active']);
  if (linked) await setMeta('syncUser', linked);
}
export async function wipeAll() {
  const db = await database();
  const stores = ['kv', 'days', 'workouts', 'photos', 'sync'] as const;
  const tx = db.transaction(stores, 'readwrite');
  await Promise.all([...stores.map((s) => tx.objectStore(s).clear()), tx.done]);
}

/** Vue « synchronisation » du stockage local. */
export const localStore: Local = {
  async get(kind, id) {
    const db = await database();
    const data = kind === 'day' ? await db.get('days', id) : kind === 'workout' ? await db.get('workouts', id) : await db.get('kv', kind);
    const state = await db.get('sync', `${kind}:${id}`);
    if (data === undefined && !(kind === 'active' && state)) return null;
    return { kind, id, data: data ?? null, at: state?.at ?? 1, dirty: state?.dirty ?? false, base: state?.base };
  },
  async put({ kind, id, data, at, dirty, base }: Entry) {
    const db = await database();
    if (kind === 'day') await db.put('days', data);
    else if (kind === 'workout') await db.put('workouts', data);
    else if (data === null) await db.delete('kv', kind);
    else await db.put('kv', data, kind);
    await db.put('sync', { key: `${kind}:${id}`, kind, id, at, dirty, base });
  },
  async dirty() {
    const all = await (await database()).getAll('sync');
    const out: Entry[] = [];
    for (const s of all.filter((x) => x.dirty)) {
      const entry = await this.get(s.kind, s.id);
      if (entry && (entry.data !== null || s.kind === 'active')) out.push({ ...entry, data: entry.data ?? {}, at: s.at });
    }
    return out;
  },
  async clean(entry) {
    const db = await database();
    const key = `${entry.kind}:${entry.id}`;
    const state = await db.get('sync', key);
    // ce qui vient d'être envoyé devient la version commune, même si une nouvelle modification attend
    if (state) await db.put('sync', { ...state, ...(entry.kind === 'settings' ? { base: entry.data } : {}), dirty: state.at === entry.at ? false : state.dirty });
  },
  async since() { return (await getMeta<string>('syncSince')) ?? null; },
  async setSince(value) { await setMeta('syncSince', value); },
};

/** Au premier rattachement : tout ce qui existait avant le suivi des changements doit partir aussi. */
export async function trackExisting() {
  const db = await database();
  const keys: [Kind, string][] = [
    ...((await db.getAllKeys('days')) as string[]).map((id): [Kind, string] => ['day', id]),
    ...((await db.getAllKeys('workouts')) as string[]).map((id): [Kind, string] => ['workout', id]),
  ];
  if (await db.get('kv', 'settings')) keys.push(['settings', 'settings']);
  if (await db.get('kv', 'active')) keys.push(['active', 'active']);
  for (const [kind, id] of keys) {
    const key = `${kind}:${id}`;
    const state = await db.get('sync', key);
    await db.put('sync', { ...state, key, kind, id, at: state?.at ?? (kind === 'day' ? 0 : 1), dirty: true });
  }
}
