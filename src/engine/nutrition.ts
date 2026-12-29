import type { Day, Food, Item, Meal, SnapshotItem, Totals } from '../types';
import { SLOTS } from '../types';

export const ZERO: Totals = { kcal: 0, p: 0, c: 0, f: 0, fib: 0, fibPartial: false };
export const add = (a: Totals, b: Totals): Totals => ({
  kcal: a.kcal + b.kcal, p: a.p + b.p, c: a.c + b.c, f: a.f + b.f, fib: a.fib + b.fib, fibPartial: a.fibPartial || b.fibPartial,
});
export const sum = (list: Totals[]) => list.reduce(add, ZERO);

export function itemTotals(item: Item, foods: Record<string, Food>): SnapshotItem {
  const food = foods[item.food];
  if (!food) return { ...ZERO, name: item.food, qty: item.qty, unit: 'g', fibPartial: true };
  const k = (food.unit === 'piece' ? item.qty * (food.gramsPerUnit ?? 1) : item.qty) / 100;
  return {
    name: food.name, qty: item.qty, unit: food.unit,
    kcal: food.kcal * k, p: food.p * k, c: food.c * k, f: food.f * k,
    fib: (food.fib ?? 0) * k, fibPartial: food.fib == null,
  };
}
export const itemsTotals = (items: Item[], foods: Record<string, Food>) => sum(items.map((i) => itemTotals(i, foods)));

export function mealTotals(meal: Meal, foods: Record<string, Food>): Totals {
  if (meal.snapshot) return meal.snapshot.totals;
  if (meal.manual) return { kcal: meal.manual.kcal, p: meal.manual.p, c: meal.manual.c ?? 0, f: meal.manual.f ?? 0, fib: meal.manual.fib ?? 0, fibPartial: meal.manual.fib == null };
  return itemsTotals(meal.items, foods);
}
export function mealDetail(meal: Meal, foods: Record<string, Food>): SnapshotItem[] {
  return meal.snapshot?.items ?? meal.items.map((i) => itemTotals(i, foods));
}
/** Cocher fige les valeurs ; décocher les libère. */
export function setStatus(meal: Meal, status: Meal['status'], foods: Record<string, Food>): Meal {
  const { snapshot: _old, ...rest } = meal;
  if (status !== 'eaten') return { ...rest, status };
  const items = mealDetail(meal, foods);
  return { ...rest, status, snapshot: { items, totals: mealTotals(meal, foods) } };
}
export const allMeals = (day: Day): Meal[] => [...SLOTS.flatMap((s) => (day.meals[s] ? [day.meals[s]!] : [])), ...day.extras];

export function dayTotals(day: Day, foods: Record<string, Food>) {
  const meals = allMeals(day);
  return {
    planned: sum(meals.filter((m) => m.status !== 'skipped').map((m) => mealTotals(m, foods))),
    eaten: sum(meals.filter((m) => m.status === 'eaten').map((m) => mealTotals(m, foods))),
  };
}
export type ProteinState = 'en cours' | 'atteint' | 'dépassé';
export const proteinState = (grams: number, min: number, max: number): ProteinState => {
  const g = Math.round(grams);
  return g < min ? 'en cours' : g <= max ? 'atteint' : 'dépassé';
};
