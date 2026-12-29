import { addDays, diffDays, endOfMonth, range, type ISODate } from '../core/date';
import type { Day, Food, Price, Settings, Store } from '../types';
import { allMeals } from './nutrition';

export type Period = 'today' | '3' | '7' | 'month' | 'custom';
export function periodRange(period: Period, date: ISODate, from?: ISODate, to?: ISODate): [ISODate, ISODate] {
  if (period === 'custom' && from && to) return from <= to ? [from, to] : [to, from];
  if (period === 'month') return [date, endOfMonth(date)];
  return [date, addDays(date, period === '3' ? 2 : period === '7' ? 6 : 0)];
}

/** Quantités nécessaires : repas encore à manger, plus les ajouts manuels. */
export function needs(days: Record<ISODate, Day>, from: ISODate, to: ISODate, extras: Settings['shoppingExtras'] = []): Record<string, number> {
  const out: Record<string, number> = {};
  for (const d of range(from, to)) {
    if (!days[d]) continue;
    for (const meal of allMeals(days[d])) {
      if (meal.status !== 'planned') continue;
      for (const item of meal.items) out[item.food] = (out[item.food] ?? 0) + item.qty;
    }
  }
  for (const x of extras) out[x.food] = (out[x.food] ?? 0) + x.qty;
  return out;
}

export const PRICE_MAX_AGE = 30;
/** Un prix ancien ou une promotion expirée n'est jamais présenté comme actuel. */
export function isCurrent(price: Price, date: ISODate): boolean {
  if (price.validFrom && date < price.validFrom) return false;
  if (price.validTo) return date <= price.validTo;
  return !!price.checkedAt && diffDays(date, price.checkedAt) <= PRICE_MAX_AGE;
}
export function priceFor(food: string, store: Store, prices: Price[], date: ISODate) {
  const list = prices.filter((p) => p.food === food && p.store === store && p.packQty > 0 && p.price > 0);
  // un prix saisi à la main prime sur le catalogue ; puis le plus récent
  const sorted = list.sort((a, b) => Number(isCurrent(b, date)) - Number(isCurrent(a, date))
    || Number(b.origin === 'manuel') - Number(a.origin === 'manuel') || (b.checkedAt ?? '').localeCompare(a.checkedAt ?? ''));
  return sorted[0] ? { price: sorted[0], current: isCurrent(sorted[0], date) } : null;
}
export interface Line {
  food: Food; need: number; stock: number; toBuy: number;
  packs: number | null; bought: number | null; rest: number | null; cost: number | null; usedCost: number | null;
  price: Price | null; current: boolean;
}
export function shoppingLines(need: Record<string, number>, foods: Record<string, Food>, stock: Record<string, number>, store: Store, prices: Price[], date: ISODate): Line[] {
  return Object.entries(need).filter(([id]) => foods[id]).map(([id, qty]) => {
    const owned = Math.min(qty, stock[id] ?? 0);
    const toBuy = Math.max(0, qty - owned);
    const found = priceFor(id, store, prices, date);
    const base = { food: foods[id], need: qty, stock: owned, toBuy, price: found?.price ?? null, current: !!found?.current };
    if (!found) return { ...base, packs: null, bought: null, rest: null, cost: null, usedCost: null };
    const packs = Math.ceil(toBuy / found.price.packQty - 1e-9);
    const bought = packs * found.price.packQty;
    return {
      ...base, packs, bought, rest: bought - toBuy,
      cost: found.current ? packs * found.price.price : null,
      usedCost: found.current ? (toBuy / found.price.packQty) * found.price.price : null,
    };
  }).sort((a, b) => a.food.aisle.localeCompare(b.food.aisle, 'fr') || a.food.name.localeCompare(b.food.name, 'fr'));
}
export function basket(lines: Line[]) {
  const wanted = lines.filter((l) => l.toBuy > 0);
  const priced = wanted.filter((l) => l.cost != null);
  return {
    total: priced.reduce((s, l) => s + l.cost!, 0), used: priced.reduce((s, l) => s + l.usedCost!, 0),
    priced: priced.length, items: wanted.length, complete: wanted.length > 0 && priced.length === wanted.length,
  };
}
/** Le magasin le moins cher n'est désigné que si les trois paniers sont complets. */
export function compareStores(need: Record<string, number>, foods: Record<string, Food>, stock: Record<string, number>, prices: Price[], date: ISODate) {
  const stores = (['colruyt', 'lidl', 'aldi'] as Store[]).map((store) => ({ store, ...basket(shoppingLines(need, foods, stock, store, prices, date)) }));
  const cheapest = stores.every((s) => s.complete) ? [...stores].sort((a, b) => a.total - b.total)[0].store : null;
  return { stores, cheapest };
}
