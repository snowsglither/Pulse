import { describe, expect, it } from 'vitest';
import { understand, propose, isSweet, normalize } from '../src/engine/understand';
import { foodTable } from '../src/data/foods';
import { defaultSettings } from '../src/data/defaults';
import { RECIPES } from '../src/data/recipes';
import { emptyDay, generate, recipeItems } from '../src/engine/generator';
import { itemsTotals } from '../src/engine/nutrition';
import { withPref } from '../src/engine/moments';
import { addDays, range, type ISODate } from '../src/core/date';

const foods = foodTable();
const today = '2026-12-30' as ISODate;
const settings = { ...defaultSettings(), useWhey: true, potatoMax: 300 };
const world = { settings, foods, days: {} as Record<string, ReturnType<typeof emptyDay>>, today };
const ask = (text: string) => understand(text, foods, today);
const get = (text: string, slot?: 'breakfast' | 'lunch' | 'dinner') => { const a = ask(text); return propose({ ...a, slot: a.slot ?? slot }, world, [], () => 0.5)!; };
const ids = (p: { recipe: { items: { food: string }[] } }) => p.recipe.items.map((i) => i.food);

describe('demandes en langage naturel', () => {
  const EXAMPLE = 'Demain matin je veux soit des flocons d’avoine avec des protéines soit des œufs avec je sais pas moi choisis.';
  it('comprend l’exemple : demain, déjeuner, deux options, choix délégué', () => {
    const a = ask(EXAMPLE);
    expect(a).toMatchObject({ kind: 'cook', date: '2026-12-31', slot: 'breakfast', choose: true });
    expect(a.options.map((o) => o.foods)).toEqual([['avoine', 'whey'], ['oeuf']]);
    const first = get(EXAMPLE);
    expect(first.slot).toBe('breakfast');
    expect(ids(first).includes('avoine') && ids(first).includes('oeuf') && !ids(first).includes('whey')).toBe(false);
    const other = propose(a, world, [first.recipe.id], () => 0.5)!;
    expect(other.recipe.id).not.toBe(first.recipe.id);
    for (const p of [first, other]) expect(ids(p).some((f) => ['pdt', 'riz', 'pates', 'poulet'].includes(f))).toBe(false);
  });
  it('pâtes ce soir, œufs, frites et viande', () => {
    expect(ids(get('J’ai envie de pâtes ce soir.'))).toContain('pates');
    expect(ids(get('Fais-moi un truc avec des œufs.', 'lunch'))).toContain('oeuf');
    const frites = get('Je veux des frites avec une viande, choisis laquelle.', 'dinner');
    expect(ids(frites)).toContain('pdt');
    expect(ids(frites).some((f) => ['poulet', 'steak', 'hache', 'dinde', 'porc'].includes(f))).toBe(true);
  });
  it('flemme, choisis, surprends', () => {
    const fast = get('J’ai la flemme, trouve quelque chose en 5 minutes.', 'breakfast');
    expect(fast.recipe.prep + fast.recipe.cook).toBeLessThanOrEqual(5);
    for (const t of ['Choisis pour moi.', 'Surprends-moi.']) { expect(ask(t).kind).toBe('cook'); expect(get(t, 'dinner')).toBeTruthy(); }
  });
  it('plus de poulet, sauce, hier', () => {
    expect(ask('J’ai plus de poulet.')).toMatchObject({ kind: 'stock', refused: ['poulet'] });
    expect(ask('Remplace juste la sauce.').kind).toBe('sauce');
    expect(ask('Je veux le même repas qu’hier exceptionnellement.').kind).toBe('same');
  });
  it('600 calories, sucré, salé', () => {
    const a = ask('Il me reste 600 calories.');
    expect(a).toMatchObject({ kind: 'cook', kcal: 600 });
    expect(Math.abs(itemsTotals(get('Il me reste 600 calories.', 'dinner').recipe.items, foods).kcal - 600)).toBeLessThan(120);
    expect(isSweet(get('Je veux un déjeuner sucré.').recipe.items)).toBe(true);
    expect(isSweet(get('Je veux quelque chose de salé.', 'lunch').recipe.items)).toBe(false);
  });
  it('tolère les fautes et le langage familier', () => {
    expect(ask('jveux des floccons d’avoinne demin matin').options[0].foods).toEqual(['avoine']);
    expect(ask('g envie de paates ce soir').options[0].foods).toEqual(['pates']);
    expect(normalize('comme une bonne pomme')).toBe('comme une bonne pomme');
  });
  it('préférences par moment et journal', () => {
    expect(ask('Ne me propose plus jamais de pommes de terre le matin.')).toMatchObject({ kind: 'pref', pref: { slot: 'breakfast', avoid: ['pdt'] } });
    expect(ask('J’aime les pommes de terre le soir, mais jamais le matin.')).toMatchObject({ kind: 'pref', pref: { avoid: ['pdt'] } });
    expect(ask('Tous les matins je veux soit des œufs, soit des flocons d’avoine avec de la whey, varie les préparations.')).toMatchObject({ kind: 'pref', pref: { slot: 'breakfast', only: ['oeuf', 'avoine'] } });
    for (const t of ['J’ai mangé 4 œufs ce matin, ajoute-les.', 'Finalement j’ai pris un durum à midi.']) expect(ask(t).kind).toBe('journal');
    expect(ask('J’ai mangé seulement la moitié du plat.').kind).toBe('half');
    expect(ask('J’ai oublié de compter la mayonnaise.').kind).toBe('forgot');
    expect(ask('Enlève le shaker, je ne l’ai pas bu.').kind).toBe('remove');
    expect(ask('Remplace mon déjeuner de demain par des flocons d’avoine.')).toMatchObject({ kind: 'cook', date: '2026-12-31', slot: 'breakfast' });
  });
});

describe('moment de la journée', () => {
  it('aucun menu généré ne met de féculent lourd le matin, et aucun repas n’est vide', () => {
    for (const extra of [{}, { extendedFoods: true }]) {
      const dates = range(today, addDays(today, 55));
      const { days, problems } = generate(dates, {}, { settings: { ...settings, ...extra }, foods });
      expect(problems).toEqual([]);
      for (const d of dates) expect(days[d].meals.breakfast!.items.some((i) => ['pdt', 'patate_douce', 'riz', 'pates', 'poulet'].includes(i.food))).toBe(false);
    }
  });
  it('respecte « seulement » et « jamais » choisis', () => {
    const s = withPref(settings, 'breakfast', { only: ['oeuf'] });
    const { days } = generate(range(today, addDays(today, 13)), {}, { settings: s, foods });
    for (const d of Object.values(days)) expect(d.meals.breakfast!.items.map((i) => i.food)).toContain('oeuf');
    expect(RECIPES.filter((r) => r.slot === 'breakfast').length).toBeGreaterThan(20);
    expect(recipeItems(RECIPES[0]).length).toBeGreaterThan(0);
  });
});
