import { openDB, type IDBPDatabase } from 'idb';
import type { AppData, Day, Photo, Settings, Workout } from '../types';

export const DB_NAME = 'pulse';
/** Version du schéma. Une montée de version ajoute, ne supprime jamais de données. */
export const SCHEMA = 1;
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
    },
  });
  return handle;
}
export async function loadData(defaults: Settings): Promise<AppData> {
  const db = await database();
  const stored = (await db.get('kv', 'settings')) as Partial<Settings> | undefined;
  const days = (await db.getAll('days')) as Day[];
  return {
    // les nouveaux réglages d'une mise à jour reçoivent leur valeur par défaut
    settings: { ...defaults, ...stored, daily: { ...defaults.daily, ...stored?.daily }, targets: { ...defaults.targets, ...stored?.targets } },
    days: Object.fromEntries(days.map((d) => [d.date, d])),
    workouts: (await db.getAll('workouts')) as Workout[],
    active: ((await db.get('kv', 'active')) as Workout | undefined) ?? null,
  };
}
export async function saveSettings(s: Settings) { await (await database()).put('kv', s, 'settings'); }
export async function saveDays(days: Day[]) {
  const tx = (await database()).transaction('days', 'readwrite');
  const puts = days.map((d) => tx.store.put(d));
  tx.commit?.(); // valider tout de suite : la page peut être fermée juste après
  await Promise.all([...puts, tx.done]);
}
export async function saveActive(w: Workout | null) {
  const db = await database();
  if (w) await db.put('kv', w, 'active'); else await db.delete('kv', 'active');
}
export async function saveWorkout(w: Workout) { await (await database()).put('workouts', w); }
export const getMeta = async <T>(key: string) => (await (await database()).get('kv', key)) as T | undefined;
export async function setMeta(key: string, value: unknown) { await (await database()).put('kv', value, key); }
export const listPhotos = async () => (await (await database()).getAll('photos')) as Photo[];
export async function savePhoto(p: Photo) { await (await database()).put('photos', p); }
export async function deletePhoto(id: string) { await (await database()).delete('photos', id); }

/** Remplace tout le contenu en une seule transaction : un import raté ne laisse rien à moitié. */
export async function replaceAll(data: AppData, photos: Photo[] | null) {
  const db = await database();
  const tx = db.transaction(['kv', 'days', 'workouts', 'photos'], 'readwrite');
  const ops: Promise<unknown>[] = [tx.objectStore('kv').put(data.settings, 'settings'), tx.objectStore('days').clear(), tx.objectStore('workouts').clear()];
  ops.push(data.active ? tx.objectStore('kv').put(data.active, 'active') : tx.objectStore('kv').delete('active'));
  for (const d of Object.values(data.days)) ops.push(tx.objectStore('days').put(d));
  for (const w of data.workouts) ops.push(tx.objectStore('workouts').put(w));
  if (photos) { ops.push(tx.objectStore('photos').clear()); for (const p of photos) ops.push(tx.objectStore('photos').put(p)); }
  await Promise.all([...ops, tx.done]);
}
export async function wipeAll() {
  const db = await database();
  const tx = db.transaction(['kv', 'days', 'workouts', 'photos'], 'readwrite');
  await Promise.all([...['kv', 'days', 'workouts', 'photos'].map((s) => tx.objectStore(s).clear()), tx.done]);
}
