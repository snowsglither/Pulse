/**
 * Longueur et cohérence des séances avec le vrai modèle. PAYANT : ignoré sans PULSE_EVAL_EMAIL / PULSE_EVAL_PASSWORD.
 * Profils fictifs. Seul ce qui serait enregistré après validation compte. Rapport : coach-generation.json.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { defaultSettings } from '../src/data/defaults';
import { exerciseOf, EXERCISES, PATTERN, registerExercises, type Exercise } from '../src/data/exercises';
import { foodTable } from '../src/data/foods';
import { apply, buildContext, review, validate, type Action, type World } from '../src/engine/coach';
import { buildProgram, type Answers } from '../src/engine/program';
import { available, fits, resolveSession, totalMinutes } from '../src/engine/training';
import type { SessionItem } from '../src/types';
import { PROFILS } from './profils';

const { PULSE_EVAL_EMAIL: email, PULSE_EVAL_PASSWORD: password, PULSE_EVAL_ONLY: only } = process.env;
const SERVER = 'https://klkptrgpmdgitleteuml.supabase.co';
const KEY = 'sb_publishable_mzDukzSVutFwf2xa0Ywqcw_bhT6-TAd';
const today = '2027-02-01';
const report: any[] = [];
let token = '';

const world = (answers: Answers): World => ({ settings: { ...defaultSettings(), ...buildProgram(answers, today) }, days: {}, workouts: [], foods: foodTable(), today });
/** Une séance déjà acceptée aujourd'hui, pour les demandes de complément et de remplacement. */
function withSession(w: World): SessionItem[] {
  const list = EXERCISES.filter((e) => !e.mobility && fits(e, 'gym') && available(e, w.settings));
  const pick = (m: string) => list.find((e) => e.muscles[0] === m && PATTERN[e.id] !== 'cardio')!;
  const items = ['pectoraux', 'dos', 'quadriceps', 'triceps', 'abdos'].map((m) => ({ exercise: pick(m).id, sets: 3, reps: '8–12', rest: 90 }));
  w.settings.sessions = [{ id: 's-eval', name: 'Haut et jambes', location: 'gym', items, createdAt: today, source: 'ia' }];
  w.settings.overrides = { [today]: 's-eval' };
  return items;
}
interface Result { actions: Action[]; items: SessionItem[]; list: Exercise[]; minutes: number; rejected: number }
const muscles = (list: Exercise[], ...names: string[]) => list.filter((e) => names.includes(e.muscles[0])).length;

function scenario(name: string, answers: Answers, message: (w: World) => string, check: (r: Result, w: World) => void, prepare?: (w: World) => void) {
  it.skipIf(!!only && !new RegExp(only, 'i').test(name))(name, async () => {
    const w = world(answers);
    prepare?.(w);
    const text = message(w);
    const start = Date.now();
    const r = await fetch(`${SERVER}/functions/v1/coach`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, apikey: KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ task: 'chat', message: text, context: buildContext(w, today) }),
    });
    const body = await r.json();
    const entry: any = { name, message: text, ms: Date.now() - start, usage: body.usage, error: body.error, text: body.text, raw: body.actions, ok: false };
    report.push(entry);
    try {
      expect(body.error).toBeUndefined();
      registerExercises(body.library ?? []);
      const actions = validate(body.actions, w);
      const after = apply(actions, w);
      const made = actions.find((a) => a.type === 'create' || a.type === 'extend' || (a.type === 'update' && !!a.items)) as any;
      expect(made, 'une séance est proposée').toBeDefined();
      const code = made.type === 'create' ? after.settings.sessions.at(-1)!.id : made.code;
      const location = made.location ?? after.settings.sessions.find((s) => s.id === code)!.location;
      // ce que l'application affichera réellement
      const shown = resolveSession(code, location, today, after.settings, {}, after.days[today]?.adjust);
      const list = shown.map((x) => x.exercise);
      const minutes = totalMinutes(shown);
      Object.assign(entry, { count: list.length, proposed: made.items.length, minutes, list: shown.map((x) => `${x.exercise.name} ${x.dose} [${x.exercise.muscles[0]}]`), notes: review(text, body.actions, actions, w, today) });
      expect(list.length, 'rien n’est tronqué à l’affichage').toBe(made.items.length);
      expect(new Set(list.map((e) => e.name)).size, 'doublon').toBe(list.length);
      for (const e of list) expect(available(e, after.settings) && fits(e, location), `${e.name} : matériel ou lieu`).toBe(true);
      check({ actions, items: made.items, list, minutes, rejected: (body.actions ?? []).length - actions.length }, w);
      entry.ok = true;
    } catch (e) { entry.failure = (e as Error).message.slice(0, 300); throw e; }
  }, 240000);
}

describe.skipIf(!(email && password))('séances du coach', () => {
  beforeAll(async () => {
    const r = await fetch(`${SERVER}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
    token = (await r.json()).access_token;
    expect(token).toBeTruthy();
  });
  afterAll(() => {
    let previous: any[] = [];
    try { previous = JSON.parse(readFileSync('coach-generation.json', 'utf8')); } catch { /* premier passage */ }
    writeFileSync('coach-generation.json', JSON.stringify([...previous, ...report], null, 1));
  });

  scenario('1 pectoraux abdos biceps 75 min', PROFILS.experimente, () => 'Fais-moi une séance pectoraux + abdominaux + biceps de 75 minutes à la salle.', ({ list, minutes }) => {
    expect(list.length).toBeGreaterThanOrEqual(7);
    expect(muscles(list, 'pectoraux')).toBeGreaterThanOrEqual(3);
    expect(muscles(list, 'biceps')).toBeGreaterThanOrEqual(2);
    expect(muscles(list, 'abdos', 'obliques')).toBeGreaterThanOrEqual(2);
    expect(minutes).toBeGreaterThanOrEqual(56);
    expect(minutes).toBeLessThanOrEqual(86);
  });
  scenario('2 jambes bras pectoraux 60 min', PROFILS.muscle, () => 'Séance jambes + bras + pectoraux de 60 minutes à la salle.', ({ list, minutes }) => {
    expect(list.length).toBeGreaterThanOrEqual(6);
    expect(muscles(list, 'quadriceps', 'ischios', 'fessiers', 'mollets')).toBeGreaterThanOrEqual(2);
    expect(muscles(list, 'biceps')).toBeGreaterThanOrEqual(1);
    expect(muscles(list, 'triceps')).toBeGreaterThanOrEqual(1);
    expect(muscles(list, 'pectoraux')).toBeGreaterThanOrEqual(2);
    expect(minutes).toBeGreaterThanOrEqual(45);
    expect(minutes).toBeLessThanOrEqual(69);
  });
  scenario('3 full body de 8', PROFILS.experimente, () => 'Fais-moi un Full Body de 8 exercices à la salle.', ({ list }) => {
    expect(list.length).toBe(8);
    expect(muscles(list, 'quadriceps', 'ischios', 'fessiers', 'mollets')).toBeGreaterThanOrEqual(2);
    expect(muscles(list, 'pectoraux')).toBeGreaterThanOrEqual(1);
    expect(muscles(list, 'dos')).toBeGreaterThanOrEqual(1);
  });
  scenario('4 dix exercices en salle', PROFILS.experimente, () => 'Je veux une séance de 10 exercices avec le matériel de la salle.', ({ list }) => {
    expect(list.length).toBe(10);
    expect(list.filter((e) => e.equipment.length).length).toBeGreaterThanOrEqual(6);
  });
  scenario('5 trente minutes à la maison', PROFILS.etudiant, () => 'Une séance de 30 minutes à la maison, s’il te plaît.', ({ list, minutes }) => {
    expect(list.length).toBeGreaterThanOrEqual(3);
    expect(minutes).toBeLessThanOrEqual(36);
  });
  scenario('6 ajouter deux exercices', PROFILS.experimente, () => 'Ajoute-moi encore deux exercices de biceps à ma séance d’aujourd’hui.', ({ actions, items }, w) => {
    const before = w.settings.sessions[0].items;
    expect(actions[0].type).toBe('extend');
    expect(items.slice(0, before.length), 'les exercices existants ne changent pas').toEqual(before);
    expect(items.length).toBe(before.length + 2);
    for (const i of items.slice(before.length)) expect(exerciseOf(i.exercise).muscles).toContain('biceps');
  }, (w) => { withSession(w); });
  scenario('7 remplacer un exercice', PROFILS.experimente, (w) => `Remplace « ${exerciseOf(w.settings.sessions[0].items[0].exercise).name} » dans ma séance d’aujourd’hui, je ne l’aime pas.`, ({ items }, w) => {
    const before = w.settings.sessions[0].items;
    expect(items.length).toBe(before.length);
    expect(items.slice(1), 'les autres ne changent pas').toEqual(before.slice(1));
    expect(items[0].exercise).not.toBe(before[0].exercise);
    expect(exerciseOf(items[0].exercise).muscles[0]).toBe(exerciseOf(before[0].exercise).muscles[0]);
  }, (w) => { withSession(w); });
});
