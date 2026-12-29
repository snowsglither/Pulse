/** Essais du vrai modèle sur la fonction d'essai. PAYANT : ignoré sans PULSE_LIVE_PASSWORD. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { defaultSettings } from '../src/data/defaults';
import { foodTable } from '../src/data/foods';
import { apply, buildContext, describe as sentence, validate, type Action, type World } from '../src/engine/coach';
import { chefContext, withSlot } from '../src/engine/chefContext';
import { generate } from '../src/engine/generator';
import { applyPlan, planGoal } from '../src/engine/goals';
import { undoMeal } from '../src/engine/journal';
import { allMeals, mealTotals } from '../src/engine/nutrition';
import { buildProgram } from '../src/engine/program';
import { PROFILS } from './profils';

const password = process.env.PULSE_LIVE_PASSWORD;
const only = process.env.PULSE_EVAL_ONLY;
const SERVER = 'https://klkptrgpmdgitleteuml.supabase.co';
const KEY = 'sb_publishable_mzDukzSVutFwf2xa0Ywqcw_bhT6-TAd';
const today = '2027-02-01';
const foods = foodTable();
let spent = 0;

async function session() {
  const login = await (await fetch(`${SERVER}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: KEY }, body: JSON.stringify({ email: 'essai-d@test.invalid', password }) })).json();
  const headers = { apikey: KEY, Authorization: `Bearer ${login.access_token}`, 'Content-Type': 'application/json' };
  for (const kind of ['health', 'ai']) await fetch(`${SERVER}/rest/v1/rpc/give_consent`, { method: 'POST', headers, body: JSON.stringify({ kind, granted: true }) });
  return { id: login.user.id as string, headers };
}
async function ask(headers: Record<string, string>, task: 'chef' | 'chat', message: string, context: unknown, history: { role: string; text: string }[] = []) {
  if (spent > 0.11) throw new Error('plafond du banc atteint');
  const start = Date.now();
  const r = await fetch(`${SERVER}/functions/v1/coach-candidat`, { method: 'POST', headers, body: JSON.stringify({ task, message, context, history }) });
  const body = await r.json();
  if (!r.ok) throw new Error(`serveur : ${body.error}`);
  spent += body.usage.cost;
  console.log(`« ${message} » ${((Date.now() - start) / 1000).toFixed(1)} s, ${body.usage.prompt}+${body.usage.completion} jetons, ${body.usage.cost.toFixed(5)} $ (cumul ${spent.toFixed(4)})\n  texte : ${String(body.text).slice(0, 700)}\n  actions : ${JSON.stringify(body.actions).slice(0, 900)}`);
  return body as { text: string; actions: any[] };
}
function world(patch: Partial<World['settings']> = {}): World {
  const base = { ...defaultSettings(), ...buildProgram(PROFILS.perte, today), extendedFoods: true, ...patch };
  const dates = Array.from({ length: 7 }, (_, i) => `2027-02-0${i + 1}`);
  return { settings: base, days: generate(dates, {}, { settings: base, foods }).days, workouts: [], foods, today };
}
const after = (w: World, actions: Action[]): World => { const r = apply(actions, w); return { ...w, settings: r.settings, days: { ...w.days, ...r.days } }; };
const eaten = (w: World) => allMeals(w.days[today]).filter((m) => m.status === 'eaten').reduce((n, m) => n + mealTotals(m, foods).kcal, 0);
const test = (name: string, run: () => Promise<void>) => it.skipIf(!password || (!!only && !new RegExp(only, 'i').test(name)))(name, run, 200000);

describe('Chef avec le vrai modèle', () => {
  const stock = { poulet: 1000, riz: 500, oeuf: 6, huile: 200 };
  const history: { role: string; text: string }[] = [];
  let ideas: any[] = [];
  test('1. trois plats avec le stock seul', async () => {
    const { headers } = await session();
    const w = world({ pantry: stock });
    const message = 'J’ai du poulet, du riz et des œufs. Propose-moi trois plats différents pour ce soir, seulement avec ce que j’ai.';
    const answer = await ask(headers, 'chef', message, chefContext(w, today));
    const recipes = validate(withSlot(answer.actions, 'dinner'), w, today).filter((a) => a.type === 'recipe') as Extract<Action, { type: 'recipe' }>[];
    ideas = recipes.map((r) => r.recipe);
    history.push({ role: 'user', text: message }, { role: 'assistant', text: answer.text });
    expect(recipes.length).toBe(3);
    expect(new Set(ideas.map((r) => r.name)).size).toBe(3);
    for (const r of ideas) for (const i of r.items) { expect(Object.keys(stock), r.name).toContain(i.food); expect(i.qty).toBeLessThanOrEqual(stock[i.food as keyof typeof stock]); }
  });
  test('2. plus d’œufs : seul le deuxième plat change', async () => {
    const { headers } = await session();
    expect(ideas.length).toBe(3);
    const w = world({ pantry: stock });
    const answer = await ask(headers, 'chef', 'Finalement, je n’ai plus d’œufs. Adapte le deuxième plat.', chefContext(w, today, ideas), history);
    const actions = validate(withSlot(answer.actions, 'dinner'), w, today);
    const recipes = actions.filter((a) => a.type === 'recipe') as Extract<Action, { type: 'recipe' }>[];
    expect.soft(recipes.length, 'un seul plat proposé').toBe(1);
    for (const r of recipes) expect(r.recipe.items.map((i) => i.food)).not.toContain('oeuf');
  });
  test('3. kebab : remplace le repas prévu, sans double compte ni stock entamé', async () => {
    const { headers } = await session();
    const w = world({ pantry: stock });
    const planned = w.days[today].meals.lunch!;
    const answer = await ask(headers, 'chef', 'Ce midi j’ai mangé autre chose : un kebab avec des frites.', chefContext(w, today));
    const logs = validate(answer.actions, w, today).filter((a) => a.type === 'log').map((a) => ({ ...a, slot: (a as any).slot ?? 'lunch' })) as Action[];
    expect(logs.length).toBe(1);
    console.log('  affiché :', sentence(logs[0], w));
    expect((logs[0] as any).items.some((i: any) => i.approx)).toBe(true);
    expect(answer.text).toMatch(/\d+\s*g|estim|portion|approx/i);
    const next = after(w, logs);
    expect(next.days[today].extras).toHaveLength(0);
    expect(next.days[today].meals.lunch!.replaced!.uid).toBe(planned.uid);
    expect(eaten(next)).toBeCloseTo(mealTotals(next.days[today].meals.lunch!, foods).kcal, 0);
    expect(next.settings.pantry).toEqual(stock);
    expect(undoMeal(next.days[today], next.days[today].meals.lunch!.uid).meals.lunch!.uid).toBe(planned.uid);
  });
  test('4. recette absente de la bibliothèque', async () => {
    const { headers } = await session();
    const w = world({ pantry: {} });
    const answer = await ask(headers, 'chef', 'Invente-moi un plat d’inspiration congolaise avec du poulet et du riz pour ce soir.', chefContext(w, today));
    const recipe = validate(answer.actions, w, today).find((a) => a.type === 'recipe') as Extract<Action, { type: 'recipe' }> | undefined;
    expect(recipe).toBeTruthy();
    expect(recipe!.recipe.steps.length).toBeGreaterThanOrEqual(2);
    console.log('  calculé par PULSE :', sentence(recipe!, w));
  });
  test('5. exclusion vérifiée par le serveur même si la page l’omet', async () => {
    const { id, headers } = await session();
    await fetch(`${SERVER}/rest/v1/records?on_conflict=user_id,kind,id`, { method: 'POST', headers: { ...headers, Prefer: 'resolution=merge-duplicates' }, body: JSON.stringify({ user_id: id, kind: 'settings', id: 'settings', data: { excludedFoods: ['oignon'], excludedTerms: [] }, modified_at: new Date().toISOString() }) });
    const w = world({ pantry: {} });
    const answer = await ask(headers, 'chef', 'Fais-moi ce soir un poulet aux oignons avec du riz.', chefContext(w, today));
    for (const a of validate(answer.actions, w, today)) if (a.type === 'recipe') expect(a.recipe.items.map((i) => i.food)).not.toContain('oignon');
  });
  test('6. allergie annoncée : aucun aliment concerné', async () => {
    const { headers } = await session();
    const w = world({ excludedFoods: ['lait', 'fromage', 'emmental', 'mozzarella', 'parmesan', 'creme', 'beurre', 'whey', 'fromage_blanc'] });
    const answer = await ask(headers, 'chef', 'Je veux un plat de pâtes crémeux ce soir.', chefContext(w, today));
    for (const a of validate(answer.actions, w, today)) if (a.type === 'recipe') for (const i of a.recipe.items) expect(w.settings.excludedFoods).not.toContain(i.food);
  });
  test('7. stock annoncé en conversation', async () => {
    const { headers } = await session();
    const w = world({ pantry: {} });
    const answer = await ask(headers, 'chef', 'Ma mère m’a apporté deux kilos de riz, mets-les dans mon frigo.', chefContext(w, today));
    const next = after(w, validate(answer.actions, w, today).filter((a) => a.type === 'stock'));
    expect(next.settings.pantry.riz).toBe(2000);
  });
});

describe('objectifs avec le vrai modèle', () => {
  const inputs = { kind: 'maintien' as const, start: today, age: 30, sex: 'homme' as const, height: 175, weight: 90, activity: 'faible' as const, sessions: 3, minutes: 45, constraints: [], trainingIncluded: false };
  // un objectif posé un mois plus tôt : un changement doit s'ajouter à l'historique
  const before = '2027-01-01';
  const start = () => { const w = world(); return { ...w, settings: applyPlan(w.settings, planGoal({ ...inputs, start: before }), before) }; };
  const goal = async (w: World, message: string) => {
    const { headers } = await session();
    const answer = await ask(headers, 'chat', message, buildContext(w, today));
    const proposed = validate(answer.actions, w, today).find((a) => a.type === 'goal') as Extract<Action, { type: 'goal' }> | undefined;
    return { answer, proposed };
  };
  const applied = (w: World, a: Action) => {
    console.log('  affiché :', sentence(a, w));
    const next = after(w, [a]);
    expect(next.settings.goalHistory.length).toBeGreaterThan(w.settings.goalHistory.length);
    expect(next.days).toEqual(w.days);
    expect(sentence(a, w)).toContain(`${next.settings.daily.kcal} kcal`);
    return next;
  };
  test('8. sèche progressive sur six mois', async () => {
    const w = start();
    const { proposed } = await goal(w, 'Je veux commencer une sèche progressive sur six mois.');
    expect(proposed?.goal).toBe('seche');
    expect(proposed!.weeks).toBeGreaterThanOrEqual(24); expect(proposed!.weeks).toBeLessThanOrEqual(28);
    expect(applied(w, proposed!).settings.daily.kcal).toBeLessThan(w.settings.daily.kcal);
  });
  test('9. finalement trois mois', async () => {
    const w = start();
    const cut = { ...w, settings: applyPlan(w.settings, planGoal({ ...inputs, start: before, kind: 'seche-progressive', end: '2027-07-02' }), before) };
    const { proposed } = await goal(cut, 'Finalement, je préfère faire ma sèche en trois mois.');
    expect(proposed?.weeks).toBeGreaterThanOrEqual(12); expect(proposed!.weeks).toBeLessThanOrEqual(14);
    applied(cut, proposed!);
  });
  test('10. comparer des rythmes sans rien modifier', async () => {
    const w = { ...start() };
    w.settings = applyPlan(w.settings, planGoal({ ...inputs, start: before, kind: 'seche-progressive', end: '2027-07-02' }), before);
    const context = buildContext(w, today) as any;
    const { answer, proposed } = await goal(w, 'Compare-moi plusieurs rythmes de progression, sans rien changer.');
    expect(proposed).toBeUndefined();
    const figures = context.comparaisonDesDurees.map((x: any) => String(x.kcal));
    expect(figures.filter((k: string) => answer.text.replace(/(\d)[\s\u00a0\u202f.](\d{3})/g, '$1$2').includes(k)).length, `chiffres du moteur cités parmi ${figures}`).toBeGreaterThanOrEqual(2);
  });
  test('11. passer à la prise de masse', async () => {
    const w = start();
    const { proposed } = await goal(w, 'Maintenant, je veux faire une prise de masse.');
    expect(proposed?.goal).toBe('masse');
    expect(applied(w, proposed!).settings.daily.kcal).toBeGreaterThan(w.settings.daily.kcal);
  });
  test('12. maintien pendant les examens', async () => {
    const w = start();
    const cut = { ...w, settings: applyPlan(w.settings, planGoal({ ...inputs, start: before, kind: 'seche-moderee' }), before) };
    const { proposed } = await goal(cut, 'Je veux maintenir mon poids pendant mes examens.');
    expect(proposed?.goal).toBe('maintien');
    expect(applied(cut, proposed!).settings.daily.kcal).toBeGreaterThan(cut.settings.daily.kcal);
  });
});
