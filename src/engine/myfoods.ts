/** Bibliothèque personnelle : produits enregistrés, aliments récents et repas fréquents, tirés du journal. */
import type { Day, Food, LoggedItem, Product, Settings } from '../types';
import { plain, type Own } from './journal';
import { allMeals } from './nutrition';

export const ownFoods = (settings: Settings, foods: Record<string, Food>): Own[] => [
  ...settings.products.map((p) => ({ keys: [plain(p.name), ...(p.brand ? [plain(`${p.name} ${p.brand}`), plain(`${p.brand} ${p.name}`)] : [])], name: p.brand ? `${p.name} (${p.brand})` : p.name, kcal: p.kcal, p: p.p, c: p.c, f: p.f, fib: p.fib, portion: p.portion, unit: p.unit, source: p.source })),
  ...([['whey', ['whey', 'proteine', 'shake proteine'], 30], ['avoine', ['flocon d\'avoine', 'flocon', 'avoine', 'porridge'], 50]] as const).flatMap(([id, keys, portion]) => {
    const f = foods[id];
    return f ? [{ keys: [...keys], name: f.name, kcal: f.kcal, p: f.p, c: f.c, f: f.f, fib: f.fib, portion, unit: 'g' as const, source: 'Catalogue PULSE' }] : [];
  }),
];
export const productItem = (p: Product, grams = p.portion): LoggedItem =>
  ({ name: p.brand ? `${p.name} (${p.brand})` : p.name, grams, kcal: p.kcal, p: p.p, c: p.c, f: p.f, fib: p.fib, source: p.source, approx: false });

const newest = (days: Record<string, Day>) => Object.values(days).sort((a, b) => b.date.localeCompare(a.date));
export function recentItems(days: Record<string, Day>, limit = 12): LoggedItem[] {
  const seen = new Map<string, LoggedItem>();
  for (const d of newest(days)) for (const m of allMeals(d)) for (const i of m.manual?.items ?? []) if (!seen.has(i.name)) seen.set(i.name, i);
  return [...seen.values()].slice(0, limit);
}
/** Repas notés au moins deux fois, le plus fréquent d'abord. */
export function frequentMeals(days: Record<string, Day>, limit = 6): { label: string; items: LoggedItem[]; times: number }[] {
  const count = new Map<string, { label: string; items: LoggedItem[]; times: number }>();
  for (const d of newest(days)) for (const m of allMeals(d)) {
    if (!m.manual?.items?.length) continue;
    const key = m.manual.items.map((i) => i.name).sort().join('|');
    const old = count.get(key);
    if (old) old.times++; else count.set(key, { label: m.name, items: m.manual.items, times: 1 });
  }
  return [...count.values()].filter((x) => x.times > 1).sort((a, b) => b.times - a.times).slice(0, limit);
}
