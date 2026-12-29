import { describe, expect, it } from 'vitest';
import { addDays, brussels, diffDays, endOfMonth, range, weekday } from '../src/core/date';
import { defaultSettings } from '../src/data/defaults';
import { readProfile } from '../src/engine/backup';
import { PROFIL_FICTIF } from './profil-fictif';
import { EXERCISE_BY_ID, EXERCISES } from '../src/data/exercises';
import { foodTable } from '../src/data/foods';
import { POSES } from '../src/data/poses';
import { RECIPE_BY_ID, RECIPES } from '../src/data/recipes';
import { SESSIONS } from '../src/data/sessions';
import { apply, tidy, validate } from '../src/engine/coach';
import { adjacencyWarning, cycleFor, moveSession, planFor, resetSession, sessionInfo, setSession, stepTarget, suggestSession, weighDue } from '../src/engine/calendar';
import { emptyDay, foodExcluded, generate, makeMeal, recipeAllowed, type Context } from '../src/engine/generator';
import { allMeals, dayTotals, mealTotals, proteinState, setStatus } from '../src/engine/nutrition';
import { basket, compareStores, needs, shoppingLines } from '../src/engine/shopping';
import { createWorkout, finish, fits, lastPerformance, pause, resolveSession, resume, elapsedSec } from '../src/engine/training';
import type { Price, SessionCode, Settings } from '../src/types';

const seeded = (seed = 1) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const settings = { ...defaultSettings(), ...(PROFIL_FICTIF.settings as unknown as Partial<Settings>) };
const foods = foodTable();
const ctx = (s: Settings = settings): Context => ({ settings: s, foods: foodTable(s.foodOverrides), rng: seeded(7) });
const month = range('2027-01-01', '2027-01-31');
const january = () => generate(month, {}, ctx()).days;

describe('catalogue', () => {
  it('au moins 6 déjeuners, 10 dîners, 10 soupers, 4 collations, identifiants uniques', () => {
    const count = (s: string) => RECIPES.filter((r) => r.slot === s).length;
    expect(count('breakfast')).toBeGreaterThanOrEqual(6);
    expect(count('lunch')).toBeGreaterThanOrEqual(10);
    expect(count('dinner')).toBeGreaterThanOrEqual(10);
    expect(count('snack')).toBeGreaterThanOrEqual(4);
    expect(new Set(RECIPES.map((r) => r.id)).size).toBe(RECIPES.length);
  });
  it('chaque ingrédient existe et aucune recette ne contient un aliment exclu', () => {
    for (const r of RECIPES) {
      for (const i of r.items) expect(foods[i.food], `${r.id} ${i.food}`).toBeDefined();
      // catalogue d'origine seulement : les ajouts sont vérifiés par les tests de régimes
      if (!r.id.startsWith('x') && !r.items.some((i) => i.food === 'whey')) expect(recipeAllowed(r, foods, settings), r.id).toBe(true);
    }
  });
  it('une séance adaptée ne garde que les exercices listés', () => {
    const full = resolveSession('B', 'gym', '2027-01-04', settings);
    const kept = full.slice(0, 2).map((r) => ({ slot: r.slot, exercise: r.exercise.id, sets: 2, reps: '10' }));
    expect(resolveSession('B', 'gym', '2027-01-04', settings, {}, { exercises: kept }).map((r) => r.slot)).toEqual(kept.map((k) => k.slot));
  });
  it('aucune séance ne répète un exercice, même sans matériel', () => {
    for (const equipment of [[], ['chaise'], settings.equipment]) {
      for (const code of Object.keys(SESSIONS) as SessionCode[]) {
        for (const place of ['home', 'gym'] as const) {
          const ids = resolveSession(code, place, '2027-01-04', { ...settings, equipment }).map((r) => r.exercise.id);
          expect(new Set(ids).size, `${code} ${place} ${equipment.length}`).toBe(ids.length);
        }
      }
    }
  });
  it('chaque exercice de séance existe, avec schéma et variante plus facile', () => {
    for (const x of EXERCISES) {
      expect(POSES[x.id], x.id).toBeDefined();
      expect(EXERCISE_BY_ID[x.easier], x.id).toBeDefined();
    }
    for (const slots of Object.values(SESSIONS)) for (const s of slots) for (const id of [...s.home, ...s.gym]) expect(EXERCISE_BY_ID[id], id).toBeDefined();
  });
});

describe('menus', () => {
  it('365 jours : jamais une recette de la veille, thon 2 fois par semaine au plus, la limite de pommes de terre respectée', () => {
    const dates = range('2027-01-01', '2027-12-31');
    const { days, problems } = generate(dates, {}, ctx());
    expect(problems).toEqual([]);
    let previous = new Set<string>();
    const tunaByWeek: Record<string, number> = {};
    for (const date of dates) {
      const meals = allMeals(days[date]);
      expect(meals).toHaveLength(3);
      const ids = meals.map((m) => m.recipeId!);
      for (const id of ids) expect(previous.has(id), `${date} ${id}`).toBe(false);
      previous = new Set(ids);
      for (const m of meals) {
        expect(m.items.filter((i) => i.food === 'pdt').reduce((s, i) => s + i.qty, 0)).toBeLessThanOrEqual(settings.potatoMax);
        if (m.items.some((i) => i.food === 'thon')) {
          const week = addDays(date, -weekday(date));
          tunaByWeek[week] = (tunaByWeek[week] ?? 0) + 1;
        }
      }
    }
    for (const n of Object.values(tunaByWeek)) expect(n).toBeLessThanOrEqual(2);
  });
  it('proches des cibles : protéines et calories du jour', () => {
    const days = january();
    const totals = month.map((d) => dayTotals(days[d], foods).planned);
    const avg = (k: 'p' | 'kcal') => totals.reduce((s, t) => s + t[k], 0) / totals.length;
    expect(avg('kcal')).toBeGreaterThan(2100);
    expect(avg('kcal')).toBeLessThan(2400);
    expect(avg('p')).toBeGreaterThanOrEqual(145);
    expect(avg('p')).toBeLessThanOrEqual(170);
  });
  it('relancer la génération ne change rien', () => {
    const days = january();
    const again = generate(month, days, { settings, foods });
    expect(again.changed).toEqual([]);
    expect(again.days).toEqual(days);
  });
  it('régénérer préserve les repas verrouillés, consommés et sautés', () => {
    const days = january();
    const d = '2027-01-10';
    days[d].meals.breakfast = { ...days[d].meals.breakfast!, locked: true };
    days[d].meals.lunch = setStatus(days[d].meals.lunch!, 'eaten', foods);
    const before = structuredClone(days[d]);
    const next = generate([d], days, ctx(), () => true).days[d];
    expect(next.meals.breakfast).toEqual(before.meals.breakfast);
    expect(next.meals.lunch).toEqual(before.meals.lunch);
    expect(next.meals.dinner!.recipeId).not.toBe(before.meals.dinner!.recipeId);
  });
  it('un aliment ajouté aux exclusions disparaît des menus suivants', () => {
    const s = { ...settings, excludedFoods: ['poulet'] };
    const days = generate(month, {}, ctx(s)).days;
    expect(month.flatMap((d) => allMeals(days[d])).some((m) => m.items.some((i) => i.food === 'poulet'))).toBe(false);
  });
  it('les exclusions passent avant tout, avec une explication', () => {
    const s = { ...settings, excludedFoods: ['poulet', 'dinde', 'jambon_dinde', 'oeuf', 'hache', 'steak', 'thon'] };
    const r = generate(month.slice(0, 5), {}, ctx(s));
    expect(r.problems.length).toBeGreaterThan(0);
    for (const d of month.slice(0, 5)) for (const m of allMeals(r.days[d])) expect(m.items.some((i) => s.excludedFoods.includes(i.food))).toBe(false);
  });
  it('les exclusions textuelles reconnaissent singulier et mots entiers', () => {
    expect(foodExcluded('oeuf', foods, { ...settings, excludedTerms: ['œufs'] })).toBe(true);
    expect(foodExcluded('pdt', foods, { ...settings, excludedTerms: ['pomme de terre'] })).toBe(false);
    expect(foodExcluded('pdt', foods, { ...settings, excludedTerms: ['pommes de terre'] })).toBe(true);
    expect(foodExcluded('riz', foods, { ...settings, excludedTerms: ['ri'] })).toBe(false);
  });
});

describe('suivi', () => {
  it('cocher puis décocher : totaux corrects', () => {
    const day = january()['2027-01-04'];
    const lunch = day.meals.lunch!;
    day.meals.lunch = setStatus(lunch, 'eaten', foods);
    expect(dayTotals(day, foods).eaten.kcal).toBeCloseTo(mealTotals(lunch, foods).kcal);
    day.meals.lunch = setStatus(day.meals.lunch, 'planned', foods);
    expect(dayTotals(day, foods).eaten.kcal).toBe(0);
  });
  it('mayonnaise modifiée : calories recalculées', () => {
    const meal = makeMeal(RECIPE_BY_ID['d-steak-frites'], settings, foods);
    const before = mealTotals(meal, foods).kcal;
    const after = mealTotals({ ...meal, items: meal.items.map((i) => (i.food === 'mayo' ? { ...i, qty: i.qty + 10 } : i)) }, foods).kcal;
    expect(after - before).toBeCloseTo(69.2);
  });
  it('un repas consommé garde ses valeurs si l’aliment change ensuite', () => {
    const meal = setStatus(makeMeal(RECIPE_BY_ID['l-poulet-riz'], settings, foods), 'eaten', foods);
    const other = foodTable({ poulet: { kcal: 999 } });
    expect(mealTotals(meal, other).kcal).toBe(meal.snapshot!.totals.kcal);
  });
  it('substitution : macros et courses suivent', () => {
    const days = { '2027-01-04': { ...emptyDay('2027-01-04'), meals: { lunch: makeMeal(RECIPE_BY_ID['l-poulet-riz'], settings, foods) } } };
    const meal = days['2027-01-04'].meals.lunch!;
    days['2027-01-04'].meals.lunch = { ...meal, items: meal.items.map((i) => (i.food === 'poulet' ? { ...i, food: 'dinde' } : i)) };
    const need = needs(days, '2027-01-04', '2027-01-04');
    expect(need.poulet).toBeUndefined();
    expect(need.dinde).toBeGreaterThan(0);
  });
  it('seuils des protéines', () => {
    expect([149, 150, 165, 166].map((g) => proteinState(g, 150, 165))).toEqual(['en cours', 'atteint', 'atteint', 'dépassé']);
  });
});

describe('courses', () => {
  const price = (store: Price['store'], over: Partial<Price> = {}): Price => ({ id: store, food: 'poulet', store, product: 'Poulet', packQty: 500, price: 5, checkedAt: '2027-01-01', origin: 'manuel', ...over });
  it('590 g avec des paquets de 500 g : 2 paquets, 410 g de reste, coûts exacts', () => {
    const [line] = shoppingLines({ poulet: 590 }, foods, {}, 'aldi', [price('aldi')], '2027-01-04');
    expect(line).toMatchObject({ packs: 2, bought: 1000, rest: 410, cost: 10 });
    expect(line.usedCost).toBeCloseTo(5.9);
  });
  it('le stock à la maison est déduit', () => {
    const [line] = shoppingLines({ poulet: 590 }, foods, { poulet: 100 }, 'aldi', [price('aldi')], '2027-01-04');
    expect(line).toMatchObject({ toBuy: 490, packs: 1 });
  });
  it('un prix périmé ou une promotion finie n’est pas compté', () => {
    for (const p of [price('aldi', { checkedAt: '2026-10-01' }), price('aldi', { validTo: '2027-01-02' }), price('aldi', { checkedAt: null })]) {
      const [line] = shoppingLines({ poulet: 590 }, foods, {}, 'aldi', [p], '2027-01-04');
      expect(line.cost).toBeNull();
      expect(basket([line]).complete).toBe(false);
    }
  });
  it('pas de magasin le moins cher sans données complètes', () => {
    const need = { poulet: 590 };
    expect(compareStores(need, foods, {}, [price('aldi')], '2027-01-04').cheapest).toBeNull();
    const all = [price('aldi', { price: 4 }), price('lidl'), price('colruyt', { price: 6 })];
    expect(compareStores(need, foods, {}, all, '2027-01-04').cheapest).toBe('aldi');
  });
});

describe('calendrier', () => {
  it('mode libre : rien n’est imposé, une séance est seulement proposée', () => {
    for (const d of range('2027-02-01', '2027-02-07')) expect(planFor(d, settings).code).toBeNull();
    expect(suggestSession('2027-02-01', settings, [])).toBeNull(); // rien tant qu'aucune séance n'est enregistrée
    const saved = (id: string) => ({ id, name: id, location: 'home' as const, items: [{ exercise: 'pompes', sets: 3, reps: '10' }], createdAt: '2027-01-01', source: 'manuel' as const });
    const mine = { ...settings, sessions: [saved('s-1'), saved('s-2')] };
    expect(suggestSession('2027-02-01', mine, [])).toBe('s-1');
    const done = finish(createWorkout('w', '2027-02-01', 's-1', 'home', [], 500), 1000);
    expect(suggestSession('2027-02-02', mine, [done])).toBe('s-2');
  });
  it('examens : aucune séance automatique, mais une séance ajoutée à la main reste possible', () => {
    const weekly = { ...settings, planning: 'semaine' as const };
    expect(planFor('2027-01-04', weekly).code).toBe('A');
    expect(planFor('2027-01-05', weekly).code).toBeNull();
    expect(suggestSession('2027-01-05', settings, [])).toBeNull();
    expect(planFor('2027-01-05', setSession(settings, '2027-01-05', 'E1')).code).toBe('E1');
  });
  it('ajouter, remplacer, annuler puis revenir au planning', () => {
    const weekly = { ...settings, planning: 'semaine' as const };
    expect(planFor('2027-02-03', setSession(weekly, '2027-02-03', 'C')).code).toBe('C');
    expect(planFor('2027-02-01', setSession(weekly, '2027-02-01', 'D')).code).toBe('D');
    const cancelled = setSession(weekly, '2027-02-01', null);
    expect(planFor('2027-02-01', cancelled)).toMatchObject({ code: null, label: 'Séance annulée' });
    expect(planFor('2027-02-01', resetSession(cancelled, '2027-02-01')).code).toBe('A');
    const free = setSession(settings, '2027-02-03', 'B');
    expect(planFor('2027-02-08', moveSession(moveSession(free, '2027-02-03', '2027-02-08'), '2027-02-08', '2027-02-03')).code).toBeNull();
    expect(planFor('2027-02-03', moveSession(moveSession(free, '2027-02-03', '2027-02-08'), '2027-02-08', '2027-02-03')).code).toBe('B');
  });
  it('profil : valeurs par défaut neutres, import limité aux réglages prévus', () => {
    expect(defaultSettings()).toMatchObject({ excludedTerms: [], exceptions: [], medicalNote: '', firstReview: null });
    const profile = readProfile(JSON.stringify({ ...PROFIL_FICTIF, settings: { ...PROFIL_FICTIF.settings, favorites: ['x'] } }))!;
    expect(profile.excludedTerms).toEqual(['crevettes']);
    expect(profile.favorites).toBeUndefined();
    expect(() => readProfile(JSON.stringify({ type: 'pulse-profile', settings: { daily: 'x' } }))).toThrow();
    expect(readProfile('{"app":"pulse"}')).toBeNull();
    expect(resolveSession('A', 'home', '2027-01-04', { ...settings, ...profile }).find((x) => x.exercise.id === 'rowing-haltere')!.exercise.load).toBe('7 kg');
  });
  it('continue après janvier, sur les années suivantes et les années bissextiles', () => {
    expect(planFor('2027-02-01', { ...settings, planning: 'semaine' }).code).toBe('A');
    expect(planFor('2029-01-12', settings).code).toBeNull();
    expect(endOfMonth('2028-02-10')).toBe('2028-02-29');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2027-12-31', 1)).toBe('2028-01-01');
    const r = generate(range('2027-12-30', '2028-01-02'), {}, ctx());
    expect(Object.keys(r.days)).toHaveLength(4);
  });
  it('heure belge et changement d’heure', () => {
    expect(brussels(new Date('2027-01-04T23:30:00Z')).date).toBe('2027-01-05');
    expect(brussels(new Date('2027-03-28T00:59:00Z')).time).toBe('01:59');
    expect(brussels(new Date('2027-03-28T01:00:00Z')).time).toBe('03:00');
    expect(diffDays('2027-03-29', '2027-03-28')).toBe(1);
    expect(range('2027-10-30', '2027-11-01')).toHaveLength(3);
  });
  it('déplacement conservé, avertissement de dominante, pas de rattrapage', () => {
    const weekly = { ...settings, planning: 'semaine' as const };
    const moved = moveSession(weekly, '2027-01-04', '2027-01-08');
    expect(planFor('2027-01-04', moved).code).toBeNull();
    expect(planFor('2027-01-08', moved).code).toBe('A');
    expect(JSON.parse(JSON.stringify(moved)).moves).toEqual(moved.moves);
    expect(moveSession(moved, '2027-01-08', '2027-01-04').moves).toEqual([]);
    const twice = { ...settings, moves: [{ id: 'x', from: '2027-02-04', to: '2027-02-02', code: 'A' as SessionCode }], overrides: { '2027-02-01': 'A' as SessionCode } };
    expect(adjacencyWarning('2027-02-02', twice)).toContain('même dominante');
  });
  it('objectifs de pas et cycle du profil', () => {
    expect(stepTarget('2027-01-04', settings)).toBe(2000);
    expect(stepTarget('2027-01-05', settings)).toBeNull();
    expect(stepTarget('2027-02-25', settings)).toBeNull();
    expect(cycleFor('2027-01-04', settings)!.day).toBe(4);
    expect(cycleFor('2027-01-31', settings)).toBeNull();
  });
  it('pesée : jamais avant le premier bilan, puis selon la fréquence', () => {
    expect(weighDue('2027-01-20', settings, [])).toBe(false);
    expect(weighDue('2027-01-25', settings, [])).toBe(true);
    expect(weighDue('2027-02-10', settings, ['2027-01-25'])).toBe(false);
    expect(weighDue('2027-03-05', settings, ['2027-01-25'])).toBe(true);
    expect(weighDue('2027-03-05', { ...settings, weighFrequency: 'off' }, ['2027-01-25'])).toBe(false);
    expect(weighDue('2027-03-05', defaultSettings(), [])).toBe(false);
  });
});

describe('entraînement', () => {
  it('Maison vers Salle : même dominante, exercices différents', () => {
    const home = resolveSession('A', 'home', '2027-01-04', settings);
    const gym = resolveSession('A', 'gym', '2027-01-04', settings);
    expect(sessionInfo('A', settings).dominant).toContain('Tirage');
    expect(home[0].exercise.id).toBe('traction-pronation');
    expect(gym[0].exercise.id).toBe('tirage-vertical');
  });
  it('machine indisponible : remplacée dans le même mouvement', () => {
    const s = { ...settings, equipment: settings.equipment.filter((e) => e !== 'tirage') };
    expect(resolveSession('A', 'gym', '2027-01-04', s)[0].exercise.id).not.toBe('tirage-vertical');
  });
  it('examens : 2 séries et RPE 6 maximum', () => {
    for (const x of resolveSession('E1', 'home', '2027-01-11', settings)) {
      expect(x.sets).toBeLessThanOrEqual(2);
      if (!x.exercise.mobility) expect(x.rpe).toContain('6 maximum');
    }
  });
  it('principal stable 4 semaines, secondaires alternés toutes les 2 semaines', () => {
    const ids = (d: string) => resolveSession('A', 'home', d, settings).map((x) => x.exercise.id);
    expect(ids('2027-01-04')[0]).toBe(ids('2027-01-25')[0]);
    expect(ids('2027-01-04')[1]).toBe(ids('2027-01-11')[1]);
    expect(ids('2027-01-04')[1]).not.toBe(ids('2027-01-18')[1]);
  });
  it('reprise après interruption, durée réelle, historique par variante exacte', () => {
    let w = createWorkout('w1', '2027-01-04', 'A', 'home', resolveSession('A', 'home', '2027-01-04', settings), 0);
    w.exercises[0].sets[0] = { reps: 7, load: null, done: true };
    w = pause(w, 60_000);
    w = JSON.parse(JSON.stringify(w));
    expect(elapsedSec(w, 999_000)).toBe(60);
    w = resume(w, 1_000_000);
    const done = finish(w, 1_060_000, 6);
    expect(done.durationSec).toBe(120);
    expect(lastPerformance('traction-pronation', [done])!.sets[0].reps).toBe(7);
    expect(lastPerformance('tirage-vertical', [done])).toBeNull();
  });
});


describe('mise en forme des propositions du coach', () => {
  it('retrouve le type évident, les répétitions et l’identifiant d’un exercice', () => {
    expect(tidy({ date: '2027-01-04', slot: 'dinner', recipe: 'd-riz-thon' }).type).toBe('meal');
    expect(tidy({ week: [] }).type).toBe('week');
    expect(tidy({ exercises: [{ exercise: 'Dead bug', reps: '3×8' }] })).toMatchObject({ type: 'adjust', exercises: [{ exercise: 'dead-bug', reps: '8' }] });
    expect(tidy({ date: '2027-01-04' }).type).toBeUndefined();
  });
});

describe('séances libres et actions du coach', () => {
  const base = { ...defaultSettings(), sessions: [] };
  const w = (patch = {}) => ({ settings: { ...base, ...patch }, days: {}, workouts: [], foods: foodTable(), today: '2027-02-01' });
  const act = (world: ReturnType<typeof w>, raw: unknown[]) => apply(validate(raw, world), world);

  it('exercice de l’autre lieu remplacé au bon endroit ; « aucune » accepté dans le nom', () => {
    const world = w();
    world.settings = { ...world.settings, equipment: ['halteres', 'chaise', 'banc-halteres', 'tirage', 'poulie', 'presse-pecs'] };
    const [made] = validate([{ type: 'create', name: 'Salle', location: 'gym', exercises: [{ exercise: 'rowing-haltere', sets: 3, reps: '10' }] }], world) as any[];
    expect(made.items).toHaveLength(1);
    expect(made.items[0].exercise).not.toBe('rowing-haltere');
    expect(validate([{ type: 'session', date: world.today, name: 'aucune' }], world)).toEqual([{ type: 'session', date: world.today, code: null, location: undefined }]);
  });
  const create = { type: 'create', name: 'Jambes, bras, pecs', location: 'gym', date: '2027-02-01', exercises: ['presse-cuisses', 'curl-marteau', 'developpe-halteres', 'extension-poulie'].map((exercise) => ({ exercise, sets: 3, reps: '10' })) };

  it('une séance composée librement est enregistrée, prévue et jouable', () => {
    const after = act(w(), [create]);
    const id = after.settings.sessions[0].id;
    expect(planFor('2027-02-01', after.settings).code).toBe(id);
    expect(resolveSession(id, 'gym', '2027-02-01', after.settings).map((r) => r.exercise.id)).toEqual(create.exercises.map((e) => e.exercise));
    expect(sessionInfo(id, after.settings).title).toBe('Jambes, bras, pecs');
  });
  it('salle vers maison : chaque exercice est remplacé par un équivalent faisable à la maison', () => {
    const after = act(w(), [create]);
    const home = resolveSession(after.settings.sessions[0].id, 'home', '2027-02-01', after.settings);
    expect(home.length).toBeGreaterThanOrEqual(3);
    for (const r of home) expect(fits(r.exercise, 'home'), r.exercise.id).toBe(true);
  });
  it('la corde à sauter n’entre dans une séance qu’une fois déclarée, et jamais avec une contrainte', () => {
    const rope = { type: 'create', name: 'Cardio', location: 'home', exercises: [{ exercise: 'corde-a-sauter', sets: 5, reps: '60 s' }, { exercise: 'marche', sets: 1, reps: '10 min' }] };
    expect(act(w(), [rope]).settings.sessions[0].items.map((i) => i.exercise)).toEqual(['marche']);
    const added = act(w(), [{ type: 'equipment', add: ['corde'] }, rope]);
    expect(added.settings.equipment).toContain('corde');
    expect(added.settings.sessions[0].items.map((i) => i.exercise)).toEqual(['corde-a-sauter', 'marche']);
    expect(act(w({ medicalNote: 'malaise' }), [{ type: 'equipment', add: ['corde'] }, rope]).settings.sessions[0].items.map((i) => i.exercise)).toEqual(['marche']);
  });
  it('repas décrit : totaux calculés à partir des valeurs pour 100 g, rien sans valeurs', () => {
    const item = { name: 'Riz cuit', grams: 200, kcal: 150, p: 3, c: 33, f: 0.5, fib: 1, source: 'CIQUAL', approx: true };
    const after = act(w(), [{ type: 'log', label: 'Midi', items: [item] }]);
    expect(dayTotals(after.days['2027-02-01'], foodTable()).eaten.kcal).toBe(300);
    expect(validate([{ type: 'log', label: 'Midi', items: [{ name: 'Burger', grams: 200 }] }], w())).toEqual([]);
  });
  it('changement d’objectif : repères recalculés, historique conservé', () => {
    const before = w({ cycles: [{ id: 'a', name: 'Sèche', start: '2027-01-01', days: 30, goal: 'seche' as const }] });
    const after = act(before, [{ type: 'goal', goal: 'masse' }]);
    expect(after.settings.daily.kcal).toBe(before.settings.daily.kcal + 700);
    expect(after.settings.cycles.map((c) => c.goal)).toEqual(['seche', 'masse']);
  });
  it('mémoire : retenir, puis oublier', () => {
    const after = act(w(), [{ type: 'remember', text: 'N’aime pas courir' }]);
    const world = { ...w(), settings: after.settings };
    expect(act(world, [{ type: 'forget', id: after.settings.memory[0].id }]).settings.memory).toEqual([]);
  });
});
