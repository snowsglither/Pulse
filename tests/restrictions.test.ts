import { describe, expect, it } from 'vitest';
import { addDays, type ISODate } from '../src/core/date';
import { defaultSettings } from '../src/data/defaults';
import { foodTable } from '../src/data/foods';
import { RECIPE_BY_ID } from '../src/data/recipes';
import { emptyDay, foodExcluded, isMedical, makeMeal } from '../src/engine/generator';
import { fixMenus, menuIssues } from '../src/engine/menus';
import { fromIdea, fromModel, understand } from '../src/engine/understand';
import { forbidden } from '../supabase/functions/coach/chef';

const foods = foodTable();
const today = '2026-12-30' as ISODate;
const settings = { ...defaultSettings(), extendedFoods: true };

describe('familles et restrictions médicales', () => {
  it('exclure les fruits écarte la banane, la pomme et les fraises, pas la pomme de terre', () => {
    for (const s of [{ ...settings, excludedTerms: ['fruits'] }, { ...settings, medicalTerms: ['fruits'] }]) {
      for (const f of ['banane', 'pomme', 'fraises']) expect(foodExcluded(f, foods, s)).toBe(true);
      expect(foodExcluded('pdt', foods, s)).toBe(false);
    }
  });
  it('distingue médical et goût', () => {
    const s = { ...settings, medicalTerms: ['fruits'], excludedTerms: ['thon'] };
    expect(isMedical('banane', foods, s)).toBe(true);
    expect(isMedical('thon', foods, s)).toBe(false);
  });
  it('le serveur applique aussi les familles et les restrictions médicales', () => {
    const recipe = { type: 'recipe', name: 'Bol', ingredients: [{ food: 'banane', qty: 1 }] };
    expect(forbidden([recipe], { medicalTerms: ['fruits'] }).actions).toEqual([]);
    expect(forbidden([recipe], {}).actions).toHaveLength(1);
  });
});

describe('menus déjà enregistrés', () => {
  const meal = (id: string) => makeMeal(RECIPE_BY_ID[id], settings, foods);
  const s = { ...settings, medicalTerms: ['fruits'] };
  const day = (date: string, id: string, extra: object = {}) => ({ ...emptyDay(date), meals: { breakfast: { ...meal(id), ...extra } } });
  const days = {
    [addDays(today, -1)]: day(addDays(today, -1), 's-shake-banane'),
    [today]: day(today, 's-shake-banane', { status: 'eaten' }),
    [addDays(today, 1)]: day(addDays(today, 1), 's-shake-banane'),
    [addDays(today, 2)]: day(addDays(today, 2), 's-shake-banane', { locked: true }),
  };
  it('ne touche ni au passé, ni au consommé, ni au verrouillé', () => {
    expect(menuIssues(days, s, foods, today).map((i) => i.date)).toEqual([addDays(today, 1), addDays(today, 2)]);
    const result = fixMenus(days, { settings: s, foods, rng: () => 0.5 }, today);
    expect(result.changed).toEqual([addDays(today, 1)]);
    for (const d of [addDays(today, -1), today, addDays(today, 2)]) expect(result.days[d]).toBe(days[d]);
    expect(result.days[addDays(today, 1)].meals.breakfast!.items.some((i) => i.food === 'banane')).toBe(false);
  });
});

describe('réponse du modèle', () => {
  const local = understand('choisis pour moi demain matin', foods, today);
  it('illisible : rien n’est repris', () => {
    for (const raw of [null, {}, { genre: 'effacer' }]) expect(fromModel(raw, local, foods, today)).toBeNull();
  });
  it('ignore les aliments inconnus et garde les refus lus sur l’appareil', () => {
    const withRefusal = understand('un repas sans oignon', foods, today);
    const read = fromModel({ genre: 'cook', jour: 1, moment: 'dinner', options: [{ aliments: ['oeuf', 'licorne'] }], refus: [] }, withRefusal, foods, today)!;
    expect(read.ask).toMatchObject({ date: addDays(today, 1), slot: 'dinner' });
    expect(read.ask.options[0].foods).toEqual(['oeuf']);
    expect(read.ask.refused).toContain('oignon');
  });
  it('calcule lui-même la recette imaginée et refuse un aliment interdit', () => {
    const read = fromModel({ genre: 'cook', moment: 'breakfast', idee: { nom: 'Bol du matin', aliments: ['avoine', 'lait', 'banane'], etapes: ['Mélange.'] } }, local, foods, today)!;
    const world = { settings, foods, days: {}, today };
    expect(fromIdea(read.idea!, read.ask, world)!.recipe.items.every((i) => i.qty > 0)).toBe(true);
    expect(fromIdea(read.idea!, read.ask, { ...world, settings: { ...settings, medicalTerms: ['fruits'] } })).toBeNull();
  });
});
