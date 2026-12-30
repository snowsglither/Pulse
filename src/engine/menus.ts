/** Menus déjà enregistrés devenus incompatibles : repérés, puis remplacés seulement à la demande. */
import { addDays, type ISODate } from '../core/date';
import type { Day, Food, Meal, Settings, Slot } from '../types';
import { SLOTS } from '../types';
import { candidates, emptyDay, foodExcluded, makeMeal, momentFits, pickRecipe, violates, type Context } from './generator';

export interface Issue { date: ISODate; slot: Slot | null; meal: Meal; locked: boolean; why: string }

/** Jamais le passé, les repas consommés ou sautés, ni ce qui a été noté à la main. */
export function menuIssues(days: Record<ISODate, Day>, settings: Settings, foods: Record<string, Food>, today: ISODate): Issue[] {
  const out: Issue[] = [];
  for (const day of Object.values(days)) {
    if (day.date < today) continue;
    const planned = [...SLOTS.flatMap((slot) => (day.meals[slot] ? [{ slot: slot as Slot | null, meal: day.meals[slot]! }] : [])), ...day.extras.map((meal) => ({ slot: null, meal }))];
    for (const { slot, meal } of planned) {
      if (meal.status !== 'planned' || meal.manual) continue;
      const excluded = violates(meal, foods, settings);
      if (!excluded && momentFits(meal.items, slot ?? 'snack', settings, foods)) continue;
      const names = meal.items.filter((i) => foodExcluded(i.food, foods, settings)).map((i) => foods[i.food]?.name);
      out.push({ date: day.date, slot, meal, locked: meal.locked, why: excluded ? (names.length ? `contient ${names.join(', ')}` : 'plat écarté') : 'ne convient pas à ce moment de la journée' });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** Remplace ce qui peut l'être. Sans remplaçant, le repas reste en place et il est signalé. */
export function fixMenus(days: Record<ISODate, Day>, ctx: Context, today: ISODate) {
  const next = { ...days };
  const changed = new Set<ISODate>();
  let replaced = 0, removed = 0;
  const left: Issue[] = [];
  for (const issue of menuIssues(days, ctx.settings, ctx.foods, today)) {
    if (issue.locked) { left.push(issue); continue; }
    const day = next[issue.date] ?? emptyDay(issue.date);
    if (!issue.slot) {
      next[issue.date] = { ...day, extras: day.extras.filter((m) => m.uid !== issue.meal.uid) };
      changed.add(issue.date);
      removed++;
      continue;
    }
    const without = { ...next, [issue.date]: { ...day, meals: { ...day.meals, [issue.slot]: undefined } } };
    const { allowed } = candidates(issue.slot, issue.date, without, ctx, issue.meal.recipeId);
    const around = [addDays(issue.date, -1), issue.date].map((d) => without[d]?.meals[issue.slot!]?.recipeId);
    const recipe = pickRecipe(issue.slot, issue.date, without, ctx, issue.meal.recipeId) ?? allowed.find((r) => r.id !== issue.meal.recipeId && !around.includes(r.id)) ?? allowed.find((r) => r.id !== issue.meal.recipeId);
    if (!recipe) { left.push(issue); continue; }
    next[issue.date] = { ...day, meals: { ...day.meals, [issue.slot]: makeMeal(recipe, ctx.settings, ctx.foods) } };
    changed.add(issue.date);
    replaced++;
  }
  return { days: next, changed: [...changed], replaced, removed, left };
}
export const signature = (s: Settings) => JSON.stringify([s.excludedFoods, s.excludedTerms, s.medicalFoods, s.medicalTerms, s.moments, s.useWhey]);
