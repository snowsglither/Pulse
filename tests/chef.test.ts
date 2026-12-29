import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { defaultSettings } from '../src/data/defaults';
import { foodTable } from '../src/data/foods';
import { RECIPES, RECIPE_BY_ID } from '../src/data/recipes';
import { adaptSteps, applyStock, consume, fromLibrary, adaptDish, intent, readDish, parseStock, readReplacement, readRequest, remember, substitute, suggest, taste } from '../src/engine/chef';
import { emptyDay, makeMeal, recipeAllowed } from '../src/engine/generator';
import { adaptRest, estimate, journalMeal, parseMeal, recordMeal, undoMeal, type CiqualRow } from '../src/engine/journal';
import { dayTotals, itemsTotals, setStatus } from '../src/engine/nutrition';
import { needs, shoppingLines } from '../src/engine/shopping';
import type { Day, Settings } from '../src/types';

const rows: CiqualRow[] = JSON.parse(readFileSync('public/ciqual.json', 'utf8'));
const foods = foodTable();
const TODAY = '2027-02-01';
const rng = () => 0.5;
const settings = (patch: Partial<Settings> = {}): Settings => ({ ...defaultSettings(), extendedFoods: true, ...patch });
const stocked = settings({ pantry: { poulet: 600, riz: 500, oeuf: 6, brocoli: 400, carotte: 300, huile: 200 } });

describe('recettes', () => {
  const request = { ingredients: ['poulet', 'riz', 'oeuf'], count: 3, rng };
  const ideas = suggest(request, stocked, foods, TODAY);
  it('1 et 2. trois plats différents avec les mêmes ingrédients, absents de la bibliothèque', () => {
    expect(ideas).toHaveLength(3);
    expect(new Set(ideas.map((i) => i.recipe.name)).size).toBe(3);
    expect(ideas.some((i) => i.composed && !RECIPE_BY_ID[i.recipe.id])).toBe(true);
    for (const i of ideas) {
      expect(i.recipe.steps.length).toBeGreaterThan(2);
      expect(itemsTotals(i.recipe.items, foods).kcal).toBeGreaterThan(200);
    }
  });
  it('« seulement ce que j’ai » est respecté, quantités comprises', () => {
    const strict = suggest({ strict: true, count: 3, rng }, stocked, foods, TODAY);
    expect(strict.length).toBeGreaterThan(0);
    for (const i of strict) for (const item of i.recipe.items) expect(item.qty).toBeLessThanOrEqual(stocked.pantry[item.food]);
    expect(suggest({ strict: true, rng }, settings(), foods, TODAY)).toEqual([]);
  });
  it('8. allergies et exclusions', () => {
    const s = settings({ pantry: stocked.pantry, excludedFoods: ['oeuf'], excludedTerms: ['poulet'] });
    const list = suggest({ ingredients: ['poulet', 'riz', 'oeuf'], count: 4, rng }, s, foods, TODAY);
    for (const i of list) expect(i.recipe.items.map((x) => x.food)).not.toContain('oeuf');
    for (const i of list) expect(i.recipe.items.map((x) => x.food)).not.toContain('poulet');
    for (const i of fromLibrary({}, s, foods)) expect(recipeAllowed(i.recipe, foods, s)).toBe(true);
  });
  it('sans four, aucun plat composé au four et les consignes changent', () => {
    const s = settings({ pantry: stocked.pantry, appliances: ['airfryer'] });
    for (const i of suggest({ strict: true, count: 4, rng }, s, foods, TODAY).filter((x) => x.composed)) expect(i.recipe.id).toContain('airfryer');
    const oven = RECIPES.find((r) => r.steps.some((t) => /four/i.test(t)))!;
    if (oven) expect(adaptSteps(oven, ['airfryer'])[0]).toContain('Sans four');
  });
  it('la mémoire évite la répétition et respecte « ne plus proposer »', () => {
    const first = ideas[0].recipe;
    const never = taste(stocked, first, 'never');
    expect(suggest(request, never, foods, TODAY).map((i) => i.recipe.id)).not.toContain(first.id);
    const seen = remember(stocked, ideas.map((i) => i.recipe.id));
    const next = suggest({ ...request, surprise: true }, seen, foods, TODAY);
    expect(next.map((i) => i.recipe.id).filter((id) => ideas.some((i) => i.recipe.id === id))).toEqual([]);
    expect(taste(stocked, first, 'like').favorites).toContain(first.id);
  });
  it('3. remplacer un aliment sans refaire la recette, valeurs recalculées', () => {
    const base = ideas.find((i) => i.recipe.items.some((x) => x.food === 'poulet'))!.recipe;
    const swapped = substitute(base, 'poulet', 'dinde', foods);
    expect(swapped.items.map((i) => i.food)).not.toContain('poulet');
    expect(swapped.items.filter((i) => i.food !== 'dinde')).toEqual(base.items.filter((i) => i.food !== 'poulet'));
    expect(Math.abs(itemsTotals(swapped.items, foods).p - itemsTotals(base.items, foods).p)).toBeLessThan(8);
    expect(swapped.steps[0]).toContain('Remplacement');
    expect(substitute(base, 'poulet', null, foods).items).toHaveLength(base.items.length - 1);
  });
});

describe('frigo et courses', () => {
  const read = (text: string, s = settings()) => parseStock(text, foods, rows, TODAY, '2027-02-03');
  it('comprend acheter, rester, finir et périmer', () => {
    expect(read('J’ai acheté 1 kg de poulet').changes).toEqual([{ op: 'add', food: 'poulet', qty: 1000 }]);
    expect(read('Il me reste six œufs').changes).toEqual([{ op: 'set', food: 'oeuf', qty: 6 }]);
    expect(read('Je n’ai plus de riz').changes).toEqual([{ op: 'remove', food: 'riz', qty: undefined }]);
    const tomatoes = read('J’ai des tomates qui vont bientôt périmer');
    expect(tomatoes.added[0].source).toBe('ciqual');
    expect(tomatoes.changes[0].expires).toBe('2027-02-03');
  });
  it('9. le stock et la liste de courses suivent', () => {
    let s = applyStock(settings(), read('J’ai acheté 1 kg de poulet').changes);
    const meal = makeMeal(RECIPES.find((r) => r.items.some((i) => i.food === 'poulet'))!, s, foods);
    const days: Record<string, Day> = { [TODAY]: { ...emptyDay(TODAY), meals: { dinner: meal } } };
    const line = shoppingLines(needs(days, TODAY, TODAY), foods, s.pantry, 'aldi', [], TODAY).find((l) => l.food.id === 'poulet')!;
    expect(line.toBuy).toBe(0);
    const used = meal.items.find((i) => i.food === 'poulet')!.qty;
    s = consume(s, meal.items);
    expect(s.pantry.poulet).toBe(1000 - used);
  });
});

describe('journal sans IA', () => {
  it('4 et 5. repas imprévu, quantités inconnues : estimation annoncée', () => {
    const p = parseMeal('Finalement, j’ai mangé un kebab avec des frites', rows);
    expect(p.items.map((i) => i.code)).toEqual(['25428', '4030']);
    expect(p.items.every((i) => i.approx)).toBe(true);
    const e = estimate(p.items);
    expect(e.low).toBeLessThan(e.kcal);
    expect(e.high).toBeGreaterThan(e.kcal);
    expect(e.ask.length).toBeGreaterThan(0);
  });
  it('lit les nombres et les unités', () => {
    const toast = parseMeal('J’ai mangé quatre tartines avec des œufs', rows);
    expect(toast.items.map((i) => i.grams)).toEqual([140, 100]);
    expect(parseMeal('J’ai bu un Coca de 33 cl', rows).items[0]).toMatchObject({ code: '18018', grams: 330, approx: false });
    const rice = parseMeal('J’ai mangé du riz avec du poulet mais je ne connais pas les quantités', rows);
    expect(rice.items.map((i) => i.code)).toEqual(['9104', '36018']);
    expect(parseMeal('200 g de riz et 150 g de poulet', rows).items.map((i) => i.grams)).toEqual([200, 150]);
  });
  it('une marque ou un menu est signalé, rien n’est inventé', () => {
    const p = parseMeal('J’ai pris un menu chez McDonald’s', rows);
    expect(p.items.length).toBe(3);
    expect(p.notes.length).toBe(2);
    const u = parseMeal('J’ai mangé du zorglub', rows);
    expect(u.items).toEqual([]);
    expect(u.unknown).toEqual(['zorglub']);
  });
  const planned = (): Day => ({ ...emptyDay(TODAY), meals: { lunch: makeMeal(RECIPES.find((r) => r.slot === 'lunch')!, settings(), foods) } });
  it('12. remplacer le repas prévu ne le compte jamais deux fois', () => {
    const meal = journalMeal('Kebab frites', parseMeal('un kebab et des frites', rows).items);
    const day = recordMeal(planned(), meal, 'lunch');
    expect(dayTotals(day, foods).planned.kcal).toBe(meal.manual!.kcal);
    expect(dayTotals(day, foods).eaten.kcal).toBe(meal.manual!.kcal);
    expect(undoMeal(day, meal.uid)).toEqual(planned().meals.lunch ? { ...day, meals: { lunch: day.meals.lunch!.replaced } } : day);
    // un créneau déjà consommé n'est pas écrasé
    const eaten = { ...planned(), meals: { lunch: setStatus(planned().meals.lunch!, 'eaten', foods) } };
    expect(recordMeal(eaten, meal, 'lunch').extras).toHaveLength(1);
  });
  it('6. corriger une quantité recalcule et garde le repas remplacé', () => {
    const items = parseMeal('un kebab', rows).items;
    const day = recordMeal(planned(), journalMeal('Kebab', items), 'lunch');
    const fixed = journalMeal('Kebab', items.map((i) => ({ ...i, grams: 200, approx: false })));
    expect(fixed.manual!.kcal).toBeLessThan(day.meals.lunch!.manual!.kcal);
    expect(fixed.manual!.estimated).toBe(false);
  });
  it('après un gros écart, ajustement modéré sans supprimer de repas ni de protéines', () => {
    const s = settings();
    const day: Day = { ...emptyDay(TODAY), meals: { dinner: makeMeal(RECIPES.find((r) => r.slot === 'dinner')!, s, foods) } };
    const big = journalMeal('Gros repas', parseMeal('2 pizzas', rows).items);
    const { day: next, change } = adaptRest(recordMeal(day, big, 'lunch'), s.daily.kcal, foods);
    expect(change).toBeLessThan(0);
    expect(next.meals.dinner).toBeDefined();
    const protein = (d: Day) => d.meals.dinner!.items.filter((i) => i.role === 'protein');
    expect(protein(next)).toEqual(protein(day));
    expect(itemsTotals(next.meals.dinner!.items, foods).kcal).toBeGreaterThan(itemsTotals(day.meals.dinner!.items, foods).kcal * 0.8);
  });
});

describe('comprendre une demande', () => {
  it('oriente sans appel IA', () => {
    expect(intent('J’ai mangé 200 g de riz')).toBe('journal');
    expect(intent('Il me reste six œufs')).toBe('stock');
    expect(intent('J’ai du poulet, du riz et des œufs.')).toBe('cook');
    expect(intent('Remplace le riz par des pâtes')).toBe('replace');
    expect(intent('Je veux commencer une sèche progressive')).toBe('goal');
    expect(intent('Comment bien conserver du basilic ?')).toBe('ai');
  });
  it('comprend un remplacement sans IA', () => {
    expect(readReplacement('Remplace le riz par des pâtes', foods)).toMatchObject({ from: 'riz', to: 'pates', never: false });
    expect(intent('Je n’ai plus de poulet, mais j’ai de la dinde')).toBe('replace');
    expect(readReplacement('Je n’ai plus de poulet, mais j’ai de la dinde', foods)).toMatchObject({ from: 'poulet', to: 'dinde' });
    expect(readReplacement('Je n’aime pas les oignons', foods)).toMatchObject({ from: 'oignon', never: true });
    expect(readReplacement('Je n’ai pas de four, seulement un air fryer', foods).appliances).toEqual(['airfryer']);
  });
  it('adapte seulement le plat désigné', () => {
    expect(readDish('Finalement, je n’ai plus d’œufs. Adapte le deuxième plat.', foods)).toMatchObject({ index: 1, food: 'oeuf', gone: true });
    expect(readDish('Je n’ai plus d’œufs', foods)).toBeNull();
    const recipe = { id: 'chef-x', name: 'Poêlée : poulet, riz, oeuf', slot: 'dinner' as const, protein: 'poulet', prep: 5, cook: 10, sauce: 'none' as const, steps: ['Cuire.'], economic: '', quick: '', items: [{ food: 'poulet', qty: 150, role: 'fixed' as const }, { food: 'riz', qty: 60, role: 'fixed' as const }, { food: 'oeuf', qty: 2, role: 'fixed' as const }] };
    const mine = settings({ pantry: { poulet: 500, riz: 500, oeuf: 6 } });
    expect(adaptDish(recipe, 'oeuf', undefined, mine, foods)!.items.map((i) => i.food)).toEqual(['poulet', 'riz']);
    expect(adaptDish(recipe, 'dinde', undefined, mine, foods)).toBeNull();
  });
  it('lit les contraintes', () => {
    const r = readRequest('Propose-moi trois plats différents pour ce soir avec seulement ce que j’ai', foods);
    expect(r).toMatchObject({ count: 3, slot: 'dinner', strict: true });
    expect(readRequest('un repas rapide avant d’aller travailler', foods).maxMinutes).toBe(25);
    expect(readRequest('des pommes de terre et du poulet', foods).ingredients).toEqual(['pdt', 'poulet']);
  });
});
