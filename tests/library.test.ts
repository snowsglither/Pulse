import { readFileSync, existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { allowed, gearFor, searchLibrary, toExercise, type LibraryEntry } from '../supabase/functions/coach/library';
import { pickExercises } from '../supabase/functions/coach/search';
import { EXERCISE_BY_ID, registerExercises, type Exercise } from '../src/data/exercises';
import { defaultSettings } from '../src/data/defaults';
import { foodTable } from '../src/data/foods';
import { apply, hiitAllowed, validate } from '../src/engine/coach';
import { resolveSession } from '../src/engine/training';

const list: LibraryEntry[] = JSON.parse(readFileSync('public/library.json', 'utf8'));
const healthy = { constraints: [], medical: false, level: 'intermediaire' };

describe('bibliothèque d’exercices', () => {
  it('fiches uniques, attribuées, et images présentes avec auteur et licence', () => {
    expect(list.length).toBeGreaterThan(1500);
    expect(new Set(list.map((e) => e.id)).size).toBe(list.length);
    for (const e of list) {
      expect(e.lic && e.url && e.n && e.m.length, e.id).toBeTruthy();
      for (const i of e.img) { expect(i.by && i.lic, e.id).toBeTruthy(); expect(existsSync(`public/img/lib/${i.f}`), i.f).toBe(true); }
    }
  });
  it('recherche en français et en anglais', () => {
    expect(searchLibrary(list, 'kettlebell swing').length).toBeGreaterThan(0);
    expect(searchLibrary(list, 'développé couché').length).toBeGreaterThan(0);
    expect(searchLibrary(list, 'qqqq')).toEqual([]);
  });
  it('contraintes : ni sauts ni charges lourdes, zones sensibles écartées', () => {
    const jumps = list.filter((e) => e.imp);
    expect(jumps.length).toBeGreaterThan(20);
    expect(jumps.filter((e) => allowed(e, { ...healthy, medical: true }))).toEqual([]);
    expect(list.filter((e) => allowed(e, { ...healthy, constraints: ['genoux'] }) && e.m.includes('quadriceps'))).toEqual([]);
    expect(list.filter((e) => allowed(e, { ...healthy, constraints: ['grossesse'] }))).toEqual([]);
    expect(list.filter((e) => allowed(e, healthy) && e.adv)).toEqual([]);
  });
  it('matériel absent : la fiche n’est pas proposée', () => {
    const found = new Map();
    pickExercises(list, 'kettlebell', 'home', { equipement: [] }, found);
    for (const x of found.values()) expect((x as Exercise).equipment).toEqual([]);
    const gym = list.find((e) => e.g.includes('cable'))!;
    expect(gearFor(gym, 'home')).toBeNull();
    expect(gearFor(gym, 'gym')).toEqual(['poulie']);
  });
  it('une fiche proposée par le coach entre dans une séance et reste dans le profil', () => {
    const settings = { ...defaultSettings(), equipment: ['kettlebell'] };
    const found = new Map<string, Exercise>();
    pickExercises(list, 'kettlebell swing', 'home', { equipement: settings.equipment, niveau: 'intermediaire' }, found);
    const [first] = found.values();
    expect(first).toBeDefined();
    const world = { settings, days: {}, workouts: [], foods: foodTable(), today: '2027-02-01' };
    const raw = [{ type: 'create', name: 'Kettlebell', location: 'home', date: '2027-02-01', exercises: [{ exercise: first.id, sets: 3, reps: '12' }] }];
    expect(validate(raw, world)).toEqual([]); // inconnue tant qu'elle n'est pas fournie par le serveur
    registerExercises([first]);
    const after = apply(validate(raw, world), world).settings;
    expect(after.library.map((e) => e.id)).toEqual([first.id]);
    expect(resolveSession(after.sessions[0].id, 'home', '2027-02-01', after)[0].exercise.name).toBe(EXERCISE_BY_ID[first.id].name);
  });
  it('HIIT : jamais avec une note médicale ni sans questionnaire', () => {
    expect(hiitAllowed(defaultSettings())).toBe(false);
    expect(hiitAllowed({ ...defaultSettings(), medicalNote: 'malaise' })).toBe(false);
    expect(toExercise(list[0], 'home').source.url).toContain('http');
  });
});

it('matériel annoncé par le nom quand la source ne le donne pas', () => {
  const entry = (en: string) => ({ id: 'x', n: en, en, alt: [], g: [] }) as unknown as Parameters<typeof gearFor>[0];
  expect(gearFor(entry('Battle Ropes'), 'home')).toBeNull();
  expect(gearFor(entry('TRX Rows'), 'gym')).toBeNull();
  expect(gearFor(entry('Stationary bike cardio'), 'home')).toEqual(['velo']);
  expect(gearFor(entry('Leg Curls Machine'), 'home')).toBeNull();
  expect(gearFor(entry('Single-leg hamstring curl'), 'home')).toEqual([]);
  expect(gearFor(entry('Archer Pull Up'), 'home')).toEqual(['barre']);
  expect(gearFor(entry('Bicycle Crunches'), 'home')).toEqual([]);
});
