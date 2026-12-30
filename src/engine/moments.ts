/** Moment de consommation : ce qui n'est pas proposé spontanément, et les préférences de la personne par repas. */
import type { Food, Item, MomentPref, RecipeSlot, Settings } from '../types';

const HEAVY_MORNING = ['pdt', 'patate_douce', 'riz', 'pates', 'semoule', 'boulgour', 'quinoa', 'sarrasin', 'polenta', 'poulet', 'dinde', 'porc', 'hache', 'steak', 'saumon', 'cabillaud', 'thon', 'sardine', 'crevettes', 'lentilles', 'pois_chiches', 'haricots_rouges', 'haricots', 'brocoli', 'courgette', 'carotte', 'tempeh', 'seitan', 'lardons'];
export const DEFAULT_AVOID: Record<RecipeSlot, string[]> = { breakfast: HEAVY_MORNING, lunch: [], dinner: [], snack: ['pdt', 'patate_douce', 'riz', 'steak', 'hache', 'lardons'] };
export const EMPTY_PREF: MomentPref = { avoid: [], allow: [], only: [] };
export const prefOf = (settings: Settings, slot: RecipeSlot): MomentPref => ({ ...EMPTY_PREF, ...settings.moments?.[slot] });

/** `asked` : aliments demandés explicitement ; ils passent la règle par défaut et « seulement », jamais un « jamais » choisi. */
export function momentAllows(items: Item[], slot: RecipeSlot, settings: Settings, asked: string[] = [], defaults = true): boolean {
  const pref = prefOf(settings, slot);
  if (items.some((i) => (pref.avoid.includes(i.food) || defaults && DEFAULT_AVOID[slot].includes(i.food) && !pref.allow.includes(i.food)) && !asked.includes(i.food))) return false;
  return asked.length > 0 || !pref.only.length || items.some((i) => pref.only.includes(i.food));
}

export function withPref(settings: Settings, slot: RecipeSlot, change: { avoid?: string[]; only?: string[]; allow?: string[] }): Settings {
  const old = prefOf(settings, slot);
  const next: MomentPref = {
    avoid: [...new Set([...old.avoid.filter((f) => !change.allow?.includes(f)), ...(change.avoid ?? [])])],
    allow: [...new Set([...old.allow.filter((f) => !change.avoid?.includes(f)), ...(change.allow ?? [])])],
    only: change.only ?? old.only,
  };
  return { ...settings, moments: { ...settings.moments, [slot]: next } };
}
/** Aliments ajoutés au catalogue que la personne n'a pas encore acceptés. */
export const newFoods = (items: Item[], foods: Record<string, Food>, settings: Settings) =>
  settings.extendedFoods ? [] : [...new Set(items.map((i) => i.food).filter((id) => foods[id]?.extra && !settings.acceptedFoods.includes(id)))];
