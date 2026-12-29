/** Synchronisation indépendante de l’interface et de Supabase (testable avec de faux appareils). */
import type { Day, Meal, Slot } from '../types';
import { mergeSettings } from './merge';

export type Kind = 'settings' | 'day' | 'workout' | 'active';
export interface Row { kind: Kind; id: string; data: unknown; modified_at: string }
export interface RemoteRow extends Row { synced_at: string }
export interface Remote { pull(since: string | null): Promise<RemoteRow[]>; push(rows: Row[]): Promise<void> }
/** at : date de la dernière modification faite à la main (0 = menu généré automatiquement). */
export interface Entry { kind: Kind; id: string; data: unknown; at: number; dirty: boolean; /** Réglages : dernière version commune avec le serveur. */ base?: unknown }
export interface Local {
  get(kind: Kind, id: string): Promise<Entry | null>;
  put(entry: Entry): Promise<void>;
  dirty(): Promise<Entry[]>;
  /** Envoyé : n’efface le drapeau que si rien n’a changé entre-temps. */
  clean(entry: Entry): Promise<void>;
  since(): Promise<string | null>;
  setSince(value: string): Promise<void>;
}

export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = (o: object) => Object.keys(o).filter((k) => (o as Record<string, unknown>)[k] !== undefined);
  const left = keys(a), right = keys(b);
  return left.length === right.length && left.every((k) => same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/** Conflit sur une journée : le plus récent l’emporte, sauf qu’un repas consommé ou sauté n’est jamais effacé. */
export function mergeDay(local: Day, remote: Day, localAt: number, remoteAt: number): Day {
  const [base, other] = localAt > remoteAt ? [local, remote] : [remote, local];
  const meals: Day['meals'] = {};
  for (const slot of ['breakfast', 'lunch', 'dinner'] as Slot[]) {
    const x = base.meals[slot], y = other.meals[slot];
    const meal: Meal | undefined = x?.status === 'planned' && y && y.status !== 'planned' ? y : x ?? y;
    if (meal) meals[slot] = meal;
  }
  const extras = [...base.extras, ...other.extras.filter((m) => !base.extras.some((n) => n.uid === m.uid))];
  return { ...other, ...base, meals, extras, water: Math.max(base.water, other.water), log: { ...other.log, ...base.log } };
}

/** Signalé quand la fusion a dû se faire sans savoir ce qui avait été supprimé. */
export const UNSHARED = 'éléments supprimés avant la mise à jour (ils peuvent être réapparus)';

/** first : premier rattachement d’un appareil. Le compte en ligne l’emporte, sans perdre ce qui a été consommé. */
export async function sync(local: Local, remote: Remote, { first = false, now = Date.now() } = {}) {
  const since = first ? null : await local.since();
  const rows = await remote.pull(since);
  let changed = 0, latest = since;
  const lost: string[] = [];
  let aside: unknown;
  for (const row of rows) {
    if (!latest || row.synced_at > latest) latest = row.synced_at;
    const remoteAt = Date.parse(row.modified_at);
    const mine = await local.get(row.kind, row.id);
    const takeRemote = async () => {
      if (!mine || !same(mine.data, row.data)) changed++;
      await local.put({ kind: row.kind, id: row.id, data: row.data, at: remoteAt, dirty: false, ...(row.kind === 'settings' ? { base: row.data } : {}) });
    };
    if (!mine) await takeRemote();
    else if (same(mine.data, row.data)) await takeRemote();
    else if (row.kind === 'day' && (first || mine.dirty)) {
      const merged = mergeDay(mine.data as Day, row.data as Day, first ? 0 : mine.at, first ? Math.max(1, remoteAt) : remoteAt);
      if (same(merged, row.data)) await takeRemote();
      else {
        if (!same(merged, mine.data)) changed++;
        await local.put({ ...mine, data: merged, at: Math.max(now, remoteAt + 1), dirty: true });
      }
    } else if (row.kind === 'settings' && !first && mine.dirty && !mine.base && since && row.synced_at <= since) {
      // le compte n'a pas bougé depuis la dernière synchronisation : la modification locale est simplement plus récente
      await local.put({ ...mine, base: row.data, at: Math.max(mine.at, remoteAt + 1), dirty: true });
    } else if (row.kind === 'settings' && !first && mine.dirty) {
      // sans version commune (modification faite avant la mise à jour), rien n'est retiré : les deux côtés sont gardés
      const merged = mergeSettings((mine.base ?? {}) as Record<string, unknown>, mine.data as Record<string, unknown>, row.data as Record<string, unknown>, mine.at > remoteAt);
      lost.push(...merged.lost);
      if (!mine.base && !same(merged.data, row.data)) lost.push(UNSHARED);
      // sans version commune, on ne sait pas qui a changé quoi : la version de l'appareil est gardée de côté
      if (!mine.base && !same(merged.data, mine.data)) aside = mine.data;
      if (same(merged.data, row.data)) await takeRemote();
      else {
        if (!same(merged.data, mine.data)) changed++;
        // la date reste celle de la vraie modification (sinon une simple synchronisation la ferait paraître plus récente)
        await local.put({ ...mine, data: merged.data, base: row.data, at: Math.max(mine.at, remoteAt + 1), dirty: true });
      }
    } else if (first || remoteAt >= mine.at) await takeRemote();
    else await local.put({ ...mine, dirty: true });
  }
  const pending = await local.dirty();
  if (pending.length) {
    await remote.push(pending.map((e) => ({ kind: e.kind, id: e.id, data: e.data, modified_at: new Date(e.at).toISOString() })));
    for (const entry of pending) await local.clean(entry);
  }
  if (latest) await local.setSince(latest);
  return { pulled: changed, pushed: pending.length, lost, aside };
}
