import type { Recipe, Slot } from '../types';
/** Ce que le Chef reçoit : l'alimentation et les objectifs partagés avec le coach, rien sur les performances ou le corps. */
import type { ISODate } from '../core/date';
import { RECIPE_BY_ID } from '../data/recipes';
import { SLOTS } from '../types';
import { planFor } from './calendar';
import type { World } from './coach';
import { foodExcluded } from './generator';
import { GOAL_KINDS } from './goals';
import { allMeals, mealTotals } from './nutrition';

/** Gemma oublie souvent le créneau d’un plat : celui choisi à l’écran s’applique, sinon le plat serait écarté. */
export const withSlot = (actions: unknown[], slot: Slot): unknown[] =>
  actions.map((a) => { const x = a as { type?: string; slot?: string } | null; return x && (x.type === 'recipe' || x.type === 'meal') && !x.slot ? { ...x, slot } : a; });

export function chefContext(world: World, date: ISODate, ideas: Recipe[] = []) {
  const { settings: s, foods, today } = world;
  const day = world.days[date];
  const name = (id: string) => RECIPE_BY_ID[id]?.name ?? id;
  return {
    aujourdhui: today, jourConcerne: date,
    objectif: s.goalPlan ? GOAL_KINDS[s.goalPlan.kind].label : s.cycles.at(-1)?.goal ?? 'maintien',
    nutrition: { kcal: s.daily.kcal, proteines: [s.daily.proteinMin, s.daily.proteinMax], glucides: s.daily.carbs, lipides: s.daily.fat },
    ciblesParRepas: s.targets,
    exclusions: [...s.excludedTerms, ...s.excludedFoods.map((id) => foods[id]?.name ?? id)],
    allergies: s.profile?.allergies ?? [], regime: s.profile?.diet,
    aliments: Object.values(foods).filter((f) => !foodExcluded(f.id, foods, s)).map((f) => `${f.id}${f.unit === 'g' ? '' : ` (${f.unit})`}`),
    stock: Object.fromEntries(Object.entries(s.pantry).filter(([id]) => foods[id])),
    aUtiliserVite: s.pantryExpiry,
    appareils: s.appliances, cuisineMinutes: s.profile?.cookMinutes, habitudes: s.profile?.habits, budgetSemaine: s.budgetWeek,
    platsAimes: s.favorites.map(name), platsMoinsAimes: Object.entries(s.tastes).filter(([, v]) => v === 'dislike').map(([id]) => name(id)),
    platsRefuses: s.refusedRecipes.map(name), dejaProposes: s.chefSeen.slice(-20).map(name),
    repasDuJour: day ? [...SLOTS.flatMap((k) => (day.meals[k] ? [`${k} : ${day.meals[k]!.name} (${day.meals[k]!.status})`] : [])), ...day.extras.map((m) => `en plus : ${m.name}`)] : [],
    dejaConsomme: day ? Math.round(allMeals(day).filter((m) => m.status === 'eaten').reduce((n, m) => n + mealTotals(m, foods).kcal, 0)) : 0,
    seanceDuJour: planFor(date, s).label,
    // les plats affichés à l'écran, pour comprendre « le deuxième »
    platsProposes: ideas.map((r, i) => ({ rang: i + 1, nom: r.name, ingredients: r.items.map((x) => ({ food: x.food, qty: x.qty })) })),
  };
}
