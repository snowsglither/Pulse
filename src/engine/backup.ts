import { defaultSettings } from '../data/defaults';
import { FOOD_IDS } from '../data/foods';
import type { AppData, Photo, Settings } from '../types';
import { mergeLegacy, readLegacy } from './migrate';

export const BACKUP_VERSION = 1;
export interface PhotoFile { id: string; date: string; view: string; type: string; data: string }
export interface Backup extends AppData { app: 'pulse'; version: number; exportedAt: string; photos?: PhotoFile[] }

export const makeBackup = (data: AppData, now: string, photos?: PhotoFile[]): Backup =>
  ({ app: 'pulse', version: BACKUP_VERSION, exportedAt: now, ...data, ...(photos ? { photos } : {}) });

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
function validMeal(m: unknown, added: Set<unknown>): boolean {
  return isObject(m) && typeof m.name === 'string' && ['planned', 'eaten', 'skipped'].includes(m.status as string)
    && Array.isArray(m.items) && m.items.every((i) => isObject(i) && (FOOD_IDS.has(i.food as string) || added.has(i.food)) && Number.isFinite(i.qty) && (i.qty as number) >= 0);
}
export class ImportError extends Error {}

export function parseBackup(text: string, current: AppData, defaults: Settings): { data: AppData; photos?: PhotoFile[]; legacy: boolean } {
  let json: any;
  try { json = JSON.parse(text); } catch { throw new ImportError('Ce fichier n’est pas un JSON lisible.'); }
  if (json?.app !== 'pulse') {
    const legacy = readLegacy(json);
    if (!legacy) throw new ImportError('Format non reconnu : ce n’est ni une sauvegarde PULSE ni une ancienne sauvegarde.');
    return { data: mergeLegacy(current, legacy), legacy: true };
  }
  if (!Number.isInteger(json.version) || json.version > BACKUP_VERSION) throw new ImportError('Sauvegarde créée par une version plus récente de PULSE. Mets l’application à jour.');
  if (!isObject(json.settings) || !isObject(json.days) || !Array.isArray(json.workouts)) throw new ImportError('Sauvegarde incomplète.');
  const added = new Set<unknown>((Array.isArray(json.settings.myFoods) ? json.settings.myFoods : []).map((f: any) => f?.id));
  for (const [date, day] of Object.entries(json.days as Record<string, any>)) {
    const meals = isObject(day) && isObject(day.meals) && Array.isArray(day.extras) ? [...Object.values(day.meals), ...day.extras] : null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !meals || day.date !== date || !meals.every((m) => validMeal(m, added))) throw new ImportError(`Données invalides au ${date}.`);
  }
  if (!json.workouts.every((w: any) => isObject(w) && typeof w.id === 'string' && Array.isArray(w.exercises))) throw new ImportError('Historique des séances invalide.');
  return {
    data: {
      settings: { ...defaults, ...(json.settings as Partial<Settings>) },
      days: json.days, workouts: json.workouts, active: json.active ?? null,
    },
    photos: Array.isArray(json.photos) ? json.photos : undefined,
    legacy: false,
  };
}
export async function encodePhoto(p: Photo): Promise<PhotoFile> {
  const bytes = new Uint8Array(p.bytes);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { id: p.id, date: p.date, view: p.view, type: p.type, data: btoa(binary) };
}
export function decodePhoto(f: PhotoFile): Photo {
  if (!/^image\/(jpeg|png|webp|heic|heif)$/.test(f.type)) throw new ImportError('Photo au format non autorisé.');
  const binary = atob(f.data);
  return { id: f.id, date: f.date, view: f.view, type: f.type, bytes: Uint8Array.from(binary, (c) => c.charCodeAt(0)).buffer };
}

/** Fichier de profil : réglages personnels à fusionner, sans toucher à l’historique. Liste blanche, types vérifiés. */
const PROFILE_KEYS = ['targets', 'daily', 'excludedTerms', 'potatoMax', 'exceptions', 'planning', 'week', 'loads', 'medicalNote', 'cycles', 'stepRanges', 'firstReview'] as const;
export function readProfile(text: string): Partial<Settings> | null {
  let json: { type?: unknown; settings?: Record<string, unknown> };
  try { json = JSON.parse(text); } catch { return null; }
  if (json?.type !== 'pulse-profile') return null;
  const reference = defaultSettings() as unknown as Record<string, unknown>;
  const kind = (v: unknown) => (Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v);
  const out: Record<string, unknown> = {};
  for (const key of PROFILE_KEYS) {
    const value = json.settings?.[key];
    if (value === undefined) continue;
    const expected = key === 'firstReview' ? 'string' : kind(reference[key]);
    if (kind(value) !== expected) throw new ImportError(`Profil invalide : « ${key} ».`);
    out[key] = value;
  }
  return out as Partial<Settings>;
}
