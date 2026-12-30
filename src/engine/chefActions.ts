/** Corrections demandées à la conversation : moitié d'un plat, retrait d'un aliment non consommé. */
import type { Day, Food, Meal, Slot } from '../types';
import { SLOTS } from '../types';
import { logMeal } from './coach';
import { findFoods } from './chef';
import { plain, undoMeal } from './journal';
import { allMeals, mealTotals, setStatus } from './nutrition';

const replaceIn = (day: Day, uid: string, next: Meal | null): Day => {
  const slot = (Object.keys(day.meals) as Slot[]).find((s) => day.meals[s]!.uid === uid);
  if (!slot) return { ...day, extras: next ? day.extras.map((m) => (m.uid === uid ? next : m)) : day.extras.filter((m) => m.uid !== uid) };
  const meals = { ...day.meals };
  if (next) meals[slot] = next; else delete meals[slot];
  return { ...day, meals };
};
export interface Change { title: string; meal: string; before: number; after: number; next: Day }
const change = (day: Day, old: Meal, next: Meal | null, title: string, foods: Record<string, Food>, result?: Day): Change =>
  ({ title, meal: old.name, before: mealTotals(old, foods).kcal, after: next ? mealTotals(next, foods).kcal : 0, next: result ?? replaceIn(day, old.uid, next) });

/** Le repas visé : celui du créneau nommé, sinon le dernier consommé. */
export function targetMeal(day: Day, slot?: Slot): Meal | undefined {
  if (slot && day.meals[slot]) return day.meals[slot];
  const eaten = allMeals(day).filter((m) => m.status === 'eaten');
  return eaten.at(-1);
}
export function half(day: Day, foods: Record<string, Food>, slot?: Slot): Change | null {
  const meal = targetMeal(day, slot);
  if (!meal) return null;
  let next: Meal;
  if (meal.manual?.items) next = { ...logMeal(meal.name, meal.manual.items.map((i) => ({ ...i, grams: Math.round(i.grams / 2) })), meal.uid), replaced: meal.replaced };
  else if (meal.manual) {
    const m = meal.manual;
    next = setStatus({ ...meal, status: 'planned', snapshot: undefined, manual: { ...m, quantity: 'la moitié', kcal: m.kcal / 2, p: m.p / 2, c: m.c == null ? null : m.c / 2, f: m.f == null ? null : m.f / 2, fib: m.fib == null ? m.fib : m.fib / 2 } }, 'eaten', foods);
  } else next = setStatus({ ...meal, status: 'planned', items: meal.items.map((i) => ({ ...i, qty: foods[i.food]?.unit === 'piece' ? Math.max(0.5, i.qty / 2) : Math.round(i.qty / 2) })) }, 'eaten', foods);
  return change(day, meal, next, 'Compter la moitié', foods);
}
/** « Enlève le shaker » : l'aliment seul si le repas en contient d'autres, sinon le repas entier. */
export function remove(day: Day, sentence: string, foods: Record<string, Food>, slot?: Slot): Change | null {
  const t = plain(sentence);
  const wanted = findFoods(sentence, foods);
  const words = t.split(/[^a-z]+/).filter((w) => w.length > 3 && !['enleve', 'retire', 'supprime', 'efface', 'mange', 'pris'].includes(w));
  const named = (s: string) => words.some((w) => plain(s).includes(w)) || (/shake/.test(t) && /shake|whey/.test(plain(s)));
  const meals = [...day.extras].reverse().concat([...SLOTS].reverse().flatMap((s) => (day.meals[s] && (!slot || s === slot) ? [day.meals[s]!] : [])))
    .filter((m) => m.status !== 'skipped');
  // d'abord ce qui a été compté comme mangé
  for (const meal of meals.sort((a, b) => Number(b.status === 'eaten') - Number(a.status === 'eaten'))) {
    const logged = meal.manual?.items;
    const hits = logged ? logged.filter((i) => named(i.name) || findFoods(i.name, foods).some((f) => wanted.includes(f))) : meal.items.filter((i) => wanted.includes(i.food));
    if (hits.length && logged && hits.length < logged.length) {
      const next = { ...logMeal(meal.name, logged.filter((i) => !hits.includes(i as never)), meal.uid), replaced: meal.replaced };
      return change(day, meal, next, `Retirer ${(hits as typeof logged).map((i) => i.name).join(', ')}`, foods);
    }
    if (hits.length && !logged && hits.length < meal.items.length) {
      const next = setStatus({ ...meal, status: 'planned', items: meal.items.filter((i) => !hits.includes(i as never)) }, meal.status, foods);
      return change(day, meal, next, `Retirer ${wanted.map((f) => foods[f].name).join(', ')}`, foods);
    }
    if (hits.length || named(meal.name)) {
      const isSlot = SLOTS.some((s) => day.meals[s]?.uid === meal.uid);
      // un repas noté s'annule (le prévu revient) ; un repas prévu coché par erreur est marqué non pris
      const result = meal.manual ? undoMeal(day, meal.uid) : isSlot ? replaceIn(day, meal.uid, setStatus(meal, 'skipped', foods)) : replaceIn(day, meal.uid, null);
      return change(day, meal, null, 'Retirer du journal', foods, result);
    }
  }
  return null;
}
