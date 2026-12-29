import type { AppData, Day, DayLog, Meal, Price, Slot } from '../types';
import { emptyDay, uid } from './generator';

/** Anciennes versions : clé « suivi-v1 » et clés finissant par « -jan27-v1 ». */
export const isLegacyKey = (key: string) => key === 'suivi-v1' || key.endsWith('-jan27-v1');

const FOOD_MAP: Record<string, string> = {
  c: 'poulet', d: 'dinde', b: 'hache', t: 'thon', e: 'oeuf', l: 'lait', g: 'gouda', k: 'creme',
  r: 'riz', a: 'pates', w: 'pain', p: 'pdt', h: 'haricots', v: 'brocoli', o: 'huile', m: 'mayo', x: 'whey',
};
const NAMES: Record<string, string> = {
  D1: 'Poulet grillé et riz', D2: 'Pâtes crémeuses à la dinde', D3: 'Pâtes au thon et gouda', D4: 'Riz sauté, œufs et poulet',
  D5: 'Dinde et frites maison', D6: 'Pâtes gratinées au poulet', D7: 'Riz à la dinde, gouda fondu', S1: 'Potatoes et bœuf haché',
  S2: 'Poulet rôti et quartiers de pommes de terre', S3: 'Bol de riz à la dinde', S4: 'Pâtes au bœuf et crème', S5: 'Poulet sauce fromage et pâtes',
  S6: 'Riz au thon et mayonnaise', S7: 'Omelette au poulet et potatoes', C0: 'Œufs, tartines et lait', C1: 'Tartines au gouda et lait',
  C2: 'Shaker vanille et tartines', C3: 'Pâtes au poulet froid', SX: 'Sandwich poulet et gouda, légumes',
};
const NUMBERS: [string, keyof DayLog][] = [
  ['kg', 'weight'], ['waist', 'waist'], ['chest', 'chest'], ['left', 'arm'], ['leg', 'thigh'], ['sleep', 'sleep'],
  ['energy', 'energy'], ['hunger', 'hunger'], ['stress', 'stress'], ['sore', 'soreness'], ['steps', 'steps'],
];
const TEXTS: [string, string][] = [
  ['activity', 'Activité'], ['meals', 'Repas'], ['pain', 'Douleurs'], ['notes', 'Notes'], ['right', 'Bras D (cm)'],
  ['kcal', 'kcal réelles'], ['prot', 'Protéines réelles (g)'], ['carbs', 'Glucides (g)'], ['fat', 'Lipides (g)'], ['rpe', 'Effort /10'],
];
type Legacy = { log?: Record<string, any>; food?: Record<string, any>; prices?: Record<string, any>; review?: string; photoNote?: string };

/** Accepte la valeur brute du localStorage ou une sauvegarde JSON `{id, db:{…}}`. */
export function readLegacy(raw: unknown): Legacy | null {
  const data = raw && typeof raw === 'object' && 'db' in raw ? (raw as { db: unknown }).db : raw;
  if (!data || typeof data !== 'object') return null;
  const d = data as Legacy;
  return d.log && typeof d.log === 'object' && d.food && typeof d.food === 'object' ? d : null;
}

/** Fusionne sans écraser : une donnée déjà saisie dans PULSE reste prioritaire. */
export function mergeLegacy(data: AppData, legacy: Legacy): AppData {
  const days = { ...data.days };
  const dateOf = (i: string) => (Number(i) >= 1 && Number(i) <= 30 ? `2027-01-${String(i).padStart(2, '0')}` : null);
  const get = (date: string): Day => days[date] ?? emptyDay(date);

  for (const [i, log] of Object.entries(legacy.log ?? {})) {
    const date = dateOf(i);
    if (!date || !log || typeof log !== 'object') continue;
    const day = get(date);
    const next: DayLog = { ...day.log };
    for (const [from, to] of NUMBERS) {
      const v = Number(log[from]);
      if (log[from] !== '' && log[from] != null && Number.isFinite(v) && next[to] == null) (next as any)[to] = v;
    }
    const lines = TEXTS.filter(([k]) => log[k] != null && log[k] !== '').map(([k, label]) => `${label} : ${log[k]}`);
    if (log.trained) lines.unshift('Séance déclarée réalisée.');
    if (lines.length && !next.note) next.note = lines.join('\n');
    const water = Number(log.water) > 0 && !day.water ? Math.round(Number(log.water) * 1000) : day.water;
    days[date] = { ...day, log: next, water };
  }
  for (const [i, meals] of Object.entries(legacy.food ?? {})) {
    const date = dateOf(i);
    if (!date || !Array.isArray(meals)) continue;
    const day = get(date);
    const converted: Meal[] = meals.flatMap((entry: any) => {
      if (!Array.isArray(entry) || !entry[1] || typeof entry[1] !== 'object') return [];
      const items = Object.entries(entry[1] as Record<string, unknown>)
        .filter(([k, q]) => FOOD_MAP[k] && Number(q) > 0)
        .map(([k, q]) => ({ food: FOOD_MAP[k], qty: Number(q), role: 'fixed' as const }));
      if (!items.length) return [];
      return [{ uid: uid(), recipeId: null, name: NAMES[entry[0]] ?? 'Repas importé', items, sauce: 'none' as const, locked: true, status: 'planned' as const }];
    });
    if (!converted.length) continue;
    const slots: (Slot | 'extra')[] = ['lunch', 'extra', 'dinner'];
    const merged = { ...day.meals };
    const extras = [...day.extras];
    converted.forEach((meal, n) => {
      const slot = slots[n] ?? 'extra';
      if (slot === 'extra') { if (!extras.some((x) => x.name === meal.name)) extras.push(meal); }
      else if (!merged[slot] || (merged[slot]!.status === 'planned' && !merged[slot]!.locked)) merged[slot] = meal;
    });
    days[date] = { ...day, meals: merged, extras };
  }
  const prices: Price[] = Object.entries(legacy.prices ?? {}).flatMap(([k, v]) => {
    const value = Number(v);
    if (!FOOD_MAP[k] || !(value > 0)) return [];
    const id = `ancien-${FOOD_MAP[k]}`;
    if (data.settings.customPrices.some((p) => p.id === id)) return [];
    // ancien prix sans date : conservé, mais jamais présenté comme actuel
    return [{ id, food: FOOD_MAP[k], store: 'colruyt' as const, product: 'Ancien prix saisi', packQty: k === 'e' ? 1 : 1000, price: value, checkedAt: null, origin: 'manuel' as const }];
  });
  const texts = [legacy.review, legacy.photoNote].filter((t): t is string => typeof t === 'string' && !!t.trim());
  const analysis = [data.settings.analysis, ...texts.filter((t) => !data.settings.analysis.includes(t))].filter(Boolean).join('\n\n');
  return { ...data, days, settings: { ...data.settings, analysis, customPrices: [...data.settings.customPrices, ...prices] } };
}
