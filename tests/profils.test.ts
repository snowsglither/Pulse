/** Évaluation du programme calculé sur des profils entièrement fictifs. */
import { describe, expect, it } from 'vitest';
import { range } from '../src/core/date';
import { defaultSettings } from '../src/data/defaults';
import { EXERCISE_BY_ID } from '../src/data/exercises';
import { foodTable } from '../src/data/foods';
import { apply, validate } from '../src/engine/coach';
import { generate } from '../src/engine/generator';
import { buildProgram } from '../src/engine/program';
import { resolveSession, totalMinutes } from '../src/engine/training';
import { mySession, planFrom } from '../src/sync/together';
import { PROFILS } from './profils';

const foods = foodTable();
const today = '2027-02-01';
const settingsFor = (id: keyof typeof PROFILS) => ({ ...defaultSettings(), ...buildProgram(PROFILS[id], today) });

describe('profils fictifs', () => {
  for (const id of Object.keys(PROFILS) as (keyof typeof PROFILS)[]) {
    it(`${id} : matériel, contraintes, exclusions et repères cohérents`, () => {
      const s = settingsFor(id);
      expect(s.daily.kcal).toBeGreaterThanOrEqual(1400);
      expect(s.daily.kcal).toBeLessThanOrEqual(4000);
      // aucune semaine imposée : elle se construit avec le coach
      expect(s.planning).toBe('libre');
      expect(s.week.filter(Boolean)).toHaveLength(0);
      for (const code of ['A', 'B', 'C', 'D'] as const) for (const place of ['home', 'gym'] as const) {
        const list = resolveSession(code, place, today, s);
        // le nombre suit la durée réelle, échauffement compris, avec 10 % de marge
        if (list.length > 2) expect(totalMinutes(list)).toBeLessThanOrEqual(PROFILS[id].minutes * 1.1);
        for (const r of list) {
          expect(r.exercise.equipment.every((q) => s.equipment.includes(q))).toBe(true);
          expect([...s.avoid, ...s.refusedExercises]).not.toContain(r.exercise.id);
        }
      }
      const menus = generate(range(today, '2027-02-21'), {}, { settings: s, foods });
      const eaten = Object.values(menus.days).flatMap((d) => Object.values(d.meals).flatMap((m) => m.items.map((i) => i.food)));
      for (const banned of s.excludedFoods) expect(eaten).not.toContain(banned);
      expect(new Set(Object.values(menus.days).map((d) => d.meals.dinner?.recipeId)).size).toBeGreaterThanOrEqual(5);
    });
  }
  const REGIMES: [string, Partial<typeof PROFILS.perte>][] = [
    ['sans lactose', { allergies: ['lactose'] }], ['sans gluten', { allergies: ['gluten'] }], ['sans œufs', { allergies: ['oeufs'] }],
    ['sans poisson', { allergies: ['poisson'] }], ['sans porc', { diet: 'sans-porc' }], ['sans soja ni fruits à coque', { allergies: ['soja', 'coque', 'arachide'] }],
    ['végétarien', { diet: 'vegetarien' }], ['végétalien', { diet: 'vegetalien' }], ['végétalien sans gluten', { diet: 'vegetalien', allergies: ['gluten'] }],
    ['sans lactose ni gluten', { allergies: ['lactose', 'gluten'] }],
  ];
  for (const [label, patch] of REGIMES) {
    it(`${label} : huit semaines sans repas vide, variées et sans aliment écarté`, () => {
      const settings = { ...defaultSettings(), ...buildProgram({ ...PROFILS.perte, ...patch }, today) };
      const menus = generate(range(today, '2027-03-28'), {}, { settings, foods });
      expect(menus.problems).toEqual([]);
      const meals = Object.values(menus.days).map((d) => d.meals);
      for (const slot of ['breakfast', 'lunch', 'dinner'] as const) {
        expect(new Set(meals.map((m) => m[slot]?.recipeId)).size).toBeGreaterThanOrEqual(5);
        for (const m of meals) for (const item of m[slot]!.items) expect(settings.excludedFoods).not.toContain(item.food);
      }
    });
  }
  it('un profil existant ne reçoit aucun nouvel aliment sans l’avoir accepté', () => {
    const menus = generate(range(today, '2027-02-28'), {}, { settings: defaultSettings(), foods });
    for (const d of Object.values(menus.days)) for (const m of Object.values(d.meals)) for (const i of m.items) expect(foods[i.food].extra).toBeFalsy();
  });
  it('perte de graisse et prise de muscle donnent des apports différents', () => {
    const lose = buildProgram(PROFILS.perte, today).daily!, gain = buildProgram({ ...PROFILS.perte, goal: 'masse' }, today).daily!;
    expect(gain.kcal).toBeGreaterThan(lose.kcal + 250);
  });
  it('deux personnes partagent les exercices mais gardent leurs alternatives', () => {
    const host = settingsFor('experimente'), guest = settingsFor('debutant');
    const shared = { id: 's', host: 'h', code: 'A' as const, location: 'gym' as const, date: today, time: '', minutes: 45, status: 'open' as const, plan: planFrom('A', 'gym', today, host, 45) };
    const mine = mySession(shared, guest);
    expect(mine.length).toBeGreaterThan(0);
    for (const r of mine) expect(r.exercise.equipment.every((q) => guest.equipment.includes(q))).toBe(true);
    expect(mine.every((r) => r.sets <= 3)).toBe(true);
  });
  it('une proposition hors règles est rejetée', () => {
    const settings = settingsFor('exclusions');
    const world = { settings, days: {}, workouts: [], foods, today };
    expect(validate([
      { type: 'meal', date: today, slot: 'lunch', recipe: 'inconnue' },
      { type: 'session', date: '2020-01-01', code: 'A' },
      { type: 'session', date: today, code: 'HIIT' },
      { type: 'adjust', date: today, exercises: [{ slot: 0, exercise: 'burpees', sets: 20, reps: 'max' }] },
    ], world)).toEqual([]);
    const ok = validate([{ type: 'session', date: today, code: 'B', location: 'home' }], world);
    expect(apply(ok, world).settings.overrides[today]).toBe('B');
    expect(Object.keys(EXERCISE_BY_ID)).not.toContain('burpees');
  });
});
