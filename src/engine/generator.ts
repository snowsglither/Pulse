import { addDays, mondayOf, range, type ISODate } from '../core/date';
import { RECIPES, RECIPE_BY_ID, SAUCES } from '../data/recipes';
import { ALLERGIES } from './program';
import type { Day, Food, Item, Meal, Recipe, RecipeSlot, SauceId, Settings, Slot } from '../types';
import { SLOTS } from '../types';
import { allMeals, itemsTotals } from './nutrition';
import { momentAllows } from './moments';
import { inFamily } from '../../supabase/functions/coach/families';

export type Rng = () => number;
export const uid = (): string => (globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36));
export const emptyDay = (date: ISODate): Day => ({ date, meals: {}, extras: [], water: 0, log: {} });

const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/œ/g, 'oe');

/** Restriction médicale : allergie ou intolérance déclarée. Aucune demande ne la lève. */
export function isMedical(foodId: string, foods: Record<string, Food>, settings: Settings): boolean {
  const declared = (settings.profile?.allergies ?? []).flatMap((a) => ALLERGIES[a]?.foods ?? []);
  if (settings.medicalFoods?.includes(foodId) || declared.includes(foodId)) return true;
  const name = ' ' + plain(foods[foodId]?.name ?? foodId) + ' ';
  return (settings.medicalTerms ?? []).some((term) => { const t = plain(term.trim()).replace(/s$/, ''); return inFamily(foodId, term) || (t.length > 1 && name.includes(' ' + t)); });
}

export function foodExcluded(foodId: string, foods: Record<string, Food>, settings: Settings): boolean {
  if (settings.excludedFoods.includes(foodId) || settings.medicalFoods?.includes(foodId)) return true;
  if (!settings.extendedFoods && foods[foodId]?.extra && !settings.acceptedFoods?.includes(foodId)) return true;
  if (foodId === 'whey' && !settings.useWhey) return true;
  const name = ' ' + plain(foods[foodId]?.name ?? foodId) + ' ';
  return [...settings.excludedTerms, ...(settings.medicalTerms ?? [])].some((term) => {
    if (inFamily(foodId, term)) return true;
    const t = plain(term.trim()).replace(/s$/, '');
    // mot entier (avec pluriel) : « fruit » n'exclut pas un autre mot qui le contient
    return t.length > 1 && new RegExp(`[^a-z]${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}s?[^a-z]`).test(name);
  });
}
export function recipeItems(recipe: Recipe, sauce: SauceId = recipe.sauce): Item[] {
  return [...recipe.items.map((i) => ({ ...i })), ...SAUCES[sauce].items.map((i) => ({ ...i }))];
}
export function recipeAllowed(recipe: Recipe, foods: Record<string, Food>, settings: Settings): boolean {
  if (settings.refusedRecipes.includes(recipe.id)) return false;
  const titles: Record<string, Food> = { _: { ...Object.values(foods)[0], name: recipe.name } };
  return recipeItems(recipe).every((i) => !foodExcluded(i.food, foods, settings))
    && !foodExcluded('_', titles, { ...settings, excludedFoods: [], useWhey: true });
}

const LIMITS = { protein: [0.6, 1.7], carb: [0.4, 1.7], fat: [0.3, 1.6] } as const;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Ajuste les portions aux calories et protéines visées, dans des bornes raisonnables. */
export function fitPortions(base: Item[], target: [number, number], foods: Record<string, Food>, potatoMax: number): Item[] {
  const factor = { protein: 1, carb: 1, fat: 1 };
  const build = () => {
    const scaled = base.map((i) => {
      const k = i.role === 'protein' || i.role === 'carb' || i.role === 'fat' ? factor[i.role] : 1;
      let qty = i.qty * k;
      if (foods[i.food]?.unit === 'piece') qty = Math.max(1, Math.round(qty));
      else qty = Math.max(5, Math.round(qty / 5) * 5);
      return { ...i, qty };
    });
    let potatoes = 0;
    return scaled.map((i) => {
      if (i.food !== 'pdt') return i;
      const qty = Math.min(i.qty, Math.max(0, potatoMax - potatoes));
      potatoes += qty;
      return { ...i, qty };
    });
  };
  const [kcal, protein] = target;
  for (let round = 0; round < 6; round++) {
    for (const [role, key, goal] of [['protein', 'p', protein], ['carb', 'kcal', kcal], ['fat', 'kcal', kcal]] as const) {
      const current = build();
      const total = itemsTotals(current, foods)[key];
      const share = itemsTotals(current.filter((i) => i.role === role), foods)[key];
      if (share <= 0) continue;
      const wanted = factor[role] * ((share + goal - total) / share);
      factor[role] = clamp(wanted, LIMITS[role][0], LIMITS[role][1]);
    }
  }
  return build();
}

/** Vrai si ce repas convient à son moment, avec la même tolérance que la génération pour les régimes très restreints. */
export function momentFits(items: Item[], slot: RecipeSlot, settings: Settings, foods: Record<string, Food>): boolean {
  const usual = RECIPES.filter((r) => r.slot === slot && recipeAllowed(r, foods, settings) && momentAllows(recipeItems(r), slot, { ...settings, moments: {} }));
  return momentAllows(items, slot, settings, [], usual.length >= 5);
}

export function makeMeal(recipe: Recipe, settings: Settings, foods: Record<string, Food>, sauce: SauceId = recipe.sauce): Meal {
  const target: [number, number] = recipe.slot === 'snack' ? [300, 22] : settings.targets[recipe.slot];
  return {
    uid: uid(), recipeId: recipe.id, name: recipe.name, sauce, locked: false, status: 'planned',
    items: fitPortions(recipeItems(recipe, sauce), target, foods, settings.potatoMax),
  };
}

const recipeIds = (day: Day | undefined) => new Set(day ? allMeals(day).map((m) => m.recipeId).filter(Boolean) as string[] : []);
const tunaInWeek = (days: Record<ISODate, Day>, date: ISODate) =>
  range(mondayOf(date), addDays(mondayOf(date), 6))
    .flatMap((d) => (days[d] ? allMeals(days[d]) : []))
    .filter((m) => m.status !== 'skipped' && m.items.some((i) => i.food === 'thon')).length;

export interface Context {
  settings: Settings; foods: Record<string, Food>; rng?: Rng;
  isExamPeriod?: (date: ISODate) => boolean;
}
export function candidates(slot: RecipeSlot, date: ISODate, days: Record<ISODate, Day>, ctx: Context, current?: string | null) {
  const possible = RECIPES.filter((r) => r.slot === slot && recipeAllowed(r, ctx.foods, ctx.settings));
  // un régime très restreint qui ne laisserait presque rien le matin garde les autres plats compatibles ;
  // les choix « jamais » et « seulement » de la personne restent appliqués
  const usual = possible.filter((r) => momentAllows(recipeItems(r), slot, { ...ctx.settings, moments: {} }));
  const pool = usual.length >= 5 ? usual : possible;
  const chosen = pool.filter((r) => momentAllows(recipeItems(r), slot, ctx.settings, [], usual.length >= 5));
  const allowed = chosen.length ? chosen : pool;
  const day = days[date] ?? emptyDay(date);
  const sameDay = recipeIds(day);
  const tunaFull = tunaInWeek(days, date) - (current && RECIPE_BY_ID[current]?.protein === 'thon' ? 1 : 0) >= 2;
  const strict = allowed.filter((r) =>
    !sameDay.has(r.id) && r.id !== current
    && !recipeIds(days[addDays(date, -1)]).has(r.id) && !recipeIds(days[addDays(date, 1)]).has(r.id)
    && !(tunaFull && r.items.some((i) => i.food === 'thon')));
  return { allowed, strict };
}

/** Choisit une recette. La veille et le lendemain sont des interdits absolus ; 3 jours d'écart sont une préférence. */
export function pickRecipe(slot: RecipeSlot, date: ISODate, days: Record<ISODate, Day>, ctx: Context, current?: string | null): Recipe | null {
  const rng = ctx.rng ?? Math.random;
  const { strict } = candidates(slot, date, days, ctx, current);
  if (!strict.length) return null;
  const owned = new Set([...Object.keys(ctx.settings.pantry).filter((k) => ctx.settings.pantry[k] > 0)]);
  const exam = ctx.isExamPeriod?.(date) ?? false;
  const sameDayProteins = allMeals(days[date] ?? emptyDay(date)).map((m) => RECIPE_BY_ID[m.recipeId ?? '']?.protein);
  const previous = RECIPE_BY_ID[days[addDays(date, -1)]?.meals[slot as Slot]?.recipeId ?? '']?.protein;
  const scored = strict.map((r) => {
    let score = rng() * 3;
    for (let back = 2; back <= 5; back++) {
      if (recipeIds(days[addDays(date, -back)]).has(r.id)) score -= back <= 3 ? 20 : 4;
      if (recipeIds(days[addDays(date, back)]).has(r.id)) score -= back <= 3 ? 20 : 4;
    }
    if (sameDayProteins.includes(r.protein)) score -= 4;
    if (previous === r.protein) score -= 3;
    if (ctx.settings.favorites.includes(r.id)) score += 0.8;
    if (exam && r.prep + r.cook > 20) score -= 5;
    const profile = ctx.settings.profile;
    if (profile && r.prep + r.cook > profile.cookMinutes) score -= 6;
    if (profile) score += r.items.filter((i) => profile.likedFoods.includes(i.food)).length * 0.6;
    score += r.items.filter((i) => owned.has(i.food)).length * 0.3;
    return { r, score };
  });
  return scored.sort((a, b) => b.score - a.score)[0].r;
}

export interface Result { days: Record<ISODate, Day>; changed: ISODate[]; problems: string[] }
const keep = (m: Meal) => m.locked || m.status !== 'planned';

/**
 * Remplit les créneaux vides. Avec `replace`, renouvelle les repas ni verrouillés ni consommés.
 * Ne modifie jamais un repas consommé, sauté ou verrouillé.
 */
export function generate(dates: ISODate[], source: Record<ISODate, Day>, ctx: Context, replace?: (meal: Meal, date: ISODate, slot: Slot) => boolean): Result {
  const days = { ...source };
  const changed = new Set<ISODate>();
  const problems = new Set<string>();
  const old = new Map<string, string>();
  for (const date of dates) {
    const day = days[date] ?? emptyDay(date);
    const meals = { ...day.meals };
    for (const slot of SLOTS) {
      const meal = meals[slot];
      if (meal && !keep(meal) && replace?.(meal, date, slot)) {
        old.set(date + slot, meal.recipeId ?? '');
        delete meals[slot];
        changed.add(date);
      }
    }
    days[date] = { ...day, meals };
  }
  for (const date of dates) {
    for (const slot of SLOTS) {
      if (days[date].meals[slot]) continue;
      const previous = old.get(date + slot);
      const recipe = pickRecipe(slot, date, days, ctx, previous) ?? (previous ? pickRecipe(slot, date, days, ctx) : null);
      if (!recipe) {
        problems.add('Aucune recette compatible pour au moins un repas : les exclusions et les règles de variété ne laissent pas assez de choix. Les exclusions restent appliquées.');
        continue;
      }
      days[date] = { ...days[date], meals: { ...days[date].meals, [slot]: makeMeal(recipe, ctx.settings, ctx.foods) } };
      changed.add(date);
    }
  }
  return { days, changed: [...changed], problems: [...problems] };
}

export const violates = (meal: Meal, foods: Record<string, Food>, settings: Settings) =>
  meal.items.some((i) => foodExcluded(i.food, foods, settings))
  || (!!meal.recipeId && !!RECIPE_BY_ID[meal.recipeId] && !recipeAllowed({ ...RECIPE_BY_ID[meal.recipeId], items: [], sauce: 'none' }, foods, settings));

/** Écart notable entre le menu et les cibles : on l'affiche au lieu de le cacher. */
export function compromise(planned: { kcal: number; p: number }, settings: Settings): string | null {
  const notes: string[] = [];
  const kcal = settings.targets.breakfast[0] + settings.targets.lunch[0] + settings.targets.dinner[0];
  if (Math.abs(planned.kcal - kcal) > kcal * 0.07) notes.push(`${Math.round(planned.kcal)} kcal prévues pour ${kcal} visées`);
  if (planned.p < settings.daily.proteinMin) notes.push(`${Math.round(planned.p)} g de protéines pour ${Math.round(settings.daily.proteinMin)} g minimum`);
  return notes.length ? `Compromis du jour : ${notes.join(' et ')}.` : null;
}
