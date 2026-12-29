import { describe, expect, it } from 'vitest';
import { addDays } from '../src/core/date';
import { defaultSettings } from '../src/data/defaults';
import { foodTable } from '../src/data/foods';
import { adjustPlan, applyPlan, basalMetabolism, comparePaces, dailyOf, mealTargets, planGoal, reviewProgress, weightTrend } from '../src/engine/goals';
import { emptyDay, generate, makeMeal } from '../src/engine/generator';
import { dayTotals, setStatus } from '../src/engine/nutrition';
import { apply, describe as describeAction } from '../src/engine/coach';
import { RECIPES } from '../src/data/recipes';
import type { Day, GoalInputs, Settings } from '../src/types';

const START = '2027-02-01';
/** Profil entièrement fictif. */
const me: GoalInputs = { kind: 'seche-moderee', start: START, age: 30, sex: 'homme', height: 180, weight: 90, activity: 'moyenne', sessions: 3, minutes: 60, constraints: [] };
const weeks = (n: number) => addDays(START, n * 7);

describe('formules', () => {
  it('Mifflin-St Jeor', () => {
    expect(basalMetabolism({ age: 30, sex: 'homme', height: 180, weight: 90 })).toBe(10 * 90 + 6.25 * 180 - 150 + 5);
    expect(basalMetabolism({ age: 30, sex: 'femme', height: 180, weight: 90 })).toBe(10 * 90 + 6.25 * 180 - 150 - 161);
  });
  it('les repas font exactement l’objectif du jour', () => {
    const t = mealTargets(2350, 160);
    expect(t.breakfast[0] + t.lunch[0] + t.dinner[0]).toBe(2350);
  });
});

describe('durée et rythme', () => {
  it('1. trois mois et six mois ne donnent pas le même programme', () => {
    const short = planGoal({ ...me, end: weeks(13) });
    const long = planGoal({ ...me, end: weeks(26) });
    expect(short.pace).toBeGreaterThan(long.pace);
    expect(short.kcal).toBeLessThan(long.kcal);
    expect(long.expectedWeight!).toBeLessThan(me.weight);
  });
  it('4. changer la durée ne change pas l’objectif', () => {
    const a = planGoal({ ...me, end: weeks(13) }), b = planGoal({ ...me, end: weeks(20) });
    expect(a.kind).toBe(b.kind);
    expect(a.kcal).not.toBe(b.kcal);
  });
  it('5. l’activité quotidienne et les pas comptent', () => {
    expect(planGoal({ ...me, activity: 'elevee' }).kcal).toBeGreaterThan(planGoal({ ...me, activity: 'faible' }).kcal);
    expect(planGoal({ ...me, steps: 12000 }).tdee).toBeGreaterThan(planGoal({ ...me, steps: 3000 }).tdee);
    expect(planGoal({ ...me, sessions: 5 }).tdee).toBeGreaterThan(planGoal({ ...me, sessions: 0 }).tdee);
  });
  it('compare plusieurs rythmes', () => {
    const list = comparePaces(me);
    expect(list.map((x) => x.weeks)).toEqual([12, 26, null]);
    expect(list[0].plan.kcal).toBeLessThan(list[1].plan.kcal);
  });
});

describe('sécurité', () => {
  it('8. une date irréaliste est refusée, avec une autre date', () => {
    const plan = planGoal({ ...me, targetWeight: 70, end: weeks(6) });
    expect(plan.adjusted).toBe(true);
    expect(plan.notes.join(' ')).toContain('Date irréaliste');
    expect(plan.end! > weeks(6)).toBe(true);
    expect(plan.kcal).toBeGreaterThanOrEqual(plan.tdee * 0.75 - 50);
    expect(plan.kcal).toBeGreaterThanOrEqual(1600);
  });
  it('la sèche agressive n’est accordée que sous conditions', () => {
    expect(planGoal({ ...me, kind: 'seche-agressive', weight: 75, end: weeks(8) }).kind).toBe('seche-moderee');
    expect(planGoal({ ...me, kind: 'seche-agressive', end: weeks(26) }).kind).toBe('seche-moderee');
    expect(planGoal({ ...me, kind: 'seche-agressive', constraints: ['coeur'], end: weeks(8) }).kind).toBe('seche-moderee');
    expect(planGoal({ ...me, kind: 'seche-agressive', end: weeks(8) }).kind).toBe('seche-agressive');
  });
  it('aucun déficit pour un mineur, une grossesse, un trouble alimentaire ou un poids bas', () => {
    for (const patch of [{ age: 16 }, { constraints: ['grossesse' as const] }, { constraints: ['alimentaire' as const] }, { weight: 55 }]) {
      const plan = planGoal({ ...me, ...patch });
      expect(plan.kind).toBe('maintien');
      expect(plan.kcal).toBeGreaterThanOrEqual(plan.tdee - 25);
    }
  });
  it('un poids cible sous IMC 18,5 est refusé', () => {
    const plan = planGoal({ ...me, targetWeight: 50 });
    expect(plan.targetWeight!).toBeGreaterThanOrEqual(60);
  });
});

describe('changement d’objectif', () => {
  const foods = foodTable();
  const eatenDay = (date: string, settings: Settings): Day => {
    const meal = setStatus(makeMeal(RECIPES.find((r) => r.slot === 'lunch')!, settings, foods), 'eaten', foods);
    return { ...emptyDay(date), meals: { lunch: meal } };
  };
  it('2, 3 et 6. sèche → masse → maintien, l’historique reste', () => {
    let s = defaultSettings();
    const past = eatenDay('2027-01-10', s);
    const before = JSON.stringify(past);
    s = applyPlan(s, planGoal(me), START);
    const cut = s.daily.kcal;
    s = applyPlan(s, planGoal({ ...me, kind: 'masse-progressive', start: weeks(10) }), weeks(10));
    expect(s.daily.kcal).toBeGreaterThan(cut);
    const bulk = s.daily.kcal;
    s = applyPlan(s, planGoal({ ...me, kind: 'maintien', start: weeks(20) }), weeks(20));
    expect(s.daily.kcal).toBeLessThan(bulk);
    expect(s.goalHistory.map((h) => h.kind)).toEqual([null, 'seche-moderee', 'masse-progressive']);
    expect(s.cycles.map((c) => c.goal)).toEqual(['seche', 'masse', 'maintien']);
    const after = generate(['2027-01-10'], { '2027-01-10': past }, { settings: s, foods }, () => true).days['2027-01-10'];
    expect(JSON.stringify(after.meals.lunch)).toBe(JSON.stringify(past.meals.lunch));
    expect(JSON.stringify(past)).toBe(before);
  });
  it('10. les menus sont générés avec les mêmes objectifs que ceux affichés', () => {
    const plan = planGoal({ ...me, end: weeks(26) });
    const s = applyPlan(defaultSettings(), plan, START);
    expect(s.daily).toEqual(dailyOf(plan));
    expect(s.targets.breakfast[0] + s.targets.lunch[0] + s.targets.dinner[0]).toBe(s.daily.kcal);
    const days = Array.from({ length: 14 }, (_, i) => addDays(START, i));
    const built = generate(days, {}, { settings: s, foods, rng: () => 0.5 }).days;
    const average = days.reduce((n, d) => n + dayTotals(built[d], foods).planned.kcal, 0) / days.length;
    expect(Math.abs(average - s.daily.kcal) / s.daily.kcal).toBeLessThan(0.1);
  });
});

describe('ajustement selon les résultats', () => {
  const plan = planGoal(me);
  const logged = (weights: number[], extra: Partial<Day['log']> = {}, eaten = true) => {
    const days: Record<string, Day> = {};
    for (let i = 0; i < 28; i++) {
      const d = emptyDay(addDays(START, i));
      d.log = { ...extra, ...(i % 4 === 0 ? { weight: weights[Math.floor(i / 4)] } : {}) };
      if (eaten) d.extras = [{ uid: `${i}`, recipeId: null, name: 'x', items: [], sauce: 'none', locked: false, status: 'eaten', manual: { quantity: '', kcal: 500, p: 30, c: null, f: null, estimated: true } }];
      days[d.date] = d;
    }
    return days;
  };
  const flat = [90, 90.1, 89.9, 90, 90.1, 89.9, 90];
  it('une pesée isolée ne décide rien', () => {
    expect(weightTrend({ [START]: { ...emptyDay(START), log: { weight: 88 } } }, START, weeks(4))).toBeNull();
    expect(reviewProgress(plan, {}, weeks(4)).status).toBe('données insuffisantes');
  });
  it('stagnation avec un journal complet : ajustement modéré proposé', () => {
    const r = reviewProgress(plan, logged(flat), weeks(4));
    expect(r.status).toBe('ajustement proposé');
    expect(r.kcalChange).toBe(-125);
    expect(adjustPlan(plan, r.kcalChange).kcal).toBeLessThan(plan.kcal);
  });
  it('pas de réduction si le journal est vide ou la récupération mauvaise', () => {
    expect(reviewProgress(plan, logged(flat, {}, false), weeks(4)).status).toBe('attendre');
    expect(reviewProgress(plan, logged(flat, { sleep: 5 }), weeks(4)).status).toBe('attendre');
  });
  it('tendance conforme : rien à changer', () => {
    const good = flat.map((_, i) => 90 + plan.weeklyKg * (i * 4) / 7);
    expect(reviewProgress(plan, logged(good), weeks(4)).status).toBe('dans la trajectoire');
  });
});

describe('objectif proposé par le chat', () => {
  it('annonce les mêmes calories que celles appliquées, durée comprise', () => {
    const base = { kind: 'maintien' as const, start: '2026-11-01', age: 30, sex: 'homme' as const, height: 175, weight: 90, activity: 'faible' as const, sessions: 3, minutes: 45, constraints: [], trainingIncluded: false };
    const settings = applyPlan(defaultSettings(), planGoal(base), '2026-11-01');
    const world = { settings, days: {}, workouts: [], foods: foodTable(), today: '2027-02-01' };
    for (const weeks of [12, 26]) {
      const action = { type: 'goal' as const, goal: 'seche' as const, weeks };
      expect(describeAction(action, world)).toContain(`→ ${apply([action], world).settings.daily.kcal} kcal`);
    }
  });
});
