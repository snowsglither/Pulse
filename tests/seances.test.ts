import { describe, expect, it } from 'vitest';
import { defaultSettings } from '../src/data/defaults';
import { EXERCISES, PATTERN } from '../src/data/exercises';
import { foodTable } from '../src/data/foods';
import { sessionInfo } from '../src/engine/calendar';
import { review, validate } from '../src/engine/coach';
import { nutritionTargets } from '../src/engine/program';
import { adaptSession, placeFor, summarize } from '../src/engine/training';
import { mergeDay } from '../src/sync/engine';
import type { Day, Settings } from '../src/types';
import { IDS, REGLAGES } from './seances-essai';

const settings = () => ({ ...defaultSettings(), ...REGLAGES, sessions: REGLAGES.sessions }) as unknown as Settings;
const day = (extra: Partial<Day>): Day => ({ date: '2027-01-08', meals: {}, extras: [], water: 0, log: {}, ...extra });
const world = () => ({ settings: settings(), days: {}, workouts: [], foods: foodTable(), today: '2026-12-29' });

describe('séances personnalisées', () => {
  it('chaque exercice fourni a un geste déclaré', () => {
    expect(EXERCISES.filter((e) => !e.source && !PATTERN[e.id]).map((e) => e.id)).toEqual([]);
  });
  it('lieu : celui de la séance, sauf choix fait pour elle ce jour-là', () => {
    const s = settings();
    expect(placeFor(IDS.cardio, day({ location: 'gym' }), s)).toBe('home');
    expect(placeFor(IDS.C, undefined, s)).toBe('gym');
    expect(placeFor(IDS.C, day({ place: { code: IDS.C, location: 'home' } }), s)).toBe('home');
    expect(placeFor(IDS.C, day({ place: { code: IDS.A, location: 'home' } }), s)).toBe('gym');
  });
  it('un muscle commun ne suffit pas : le reste est retiré et annoncé', () => {
    const { list, changes } = adaptSession(IDS.C, 'home', '2027-01-08', settings());
    expect(list.map((r) => r.exercise.id)).toEqual(['fentes-statiques', 'pompes', 'pont-fessier']);
    expect(changes.filter((c) => c.kind === 'removed').map((c) => c.from)).toEqual(['Tirage prise neutre', 'Extension triceps à la poulie', 'Curl marteau']);
    expect(list.length + changes.filter((c) => c.kind === 'removed').length).toBe(6);
  });
  it('au lieu enregistré, un matériel décoché ne retire rien', () => {
    const s = { ...settings(), equipment: [] };
    const { list, changes } = adaptSession(IDS.cardio, 'home', '2026-12-30', s);
    expect(list.map((r) => r.exercise.id)).toEqual(['corde-a-sauter']);
    expect(changes).toMatchObject([{ kind: 'flag' }]);
  });
  it('une adaptation prévue pour une autre séance est ignorée', () => {
    const { list } = adaptSession(IDS.C, 'gym', '2027-01-08', settings(), {}, { code: IDS.A, exercises: [{ slot: 0, exercise: 'presse-cuisses', sets: 1, reps: '1' }] });
    expect(list).toHaveLength(6);
  });
  it('résumé : effort et pauses d’après les séries réelles', () => {
    const { list } = adaptSession(IDS.cardio, 'home', '2026-12-30', settings());
    expect(summarize(list)).toMatchObject({ count: 1, effortMin: 15, pauseMin: 4, minutes: 20, dominant: 'Cardio' });
    expect(sessionInfo(IDS.cardio, settings())).toMatchObject({ minutes: 20, dominant: 'Cardio' });
  });
  it('proposition du coach : muscles manquants, exercices écartés et durée signalés', () => {
    const raw = [{ type: 'create', name: 'Jambes, bras, pecs', location: 'gym', exercises: [{ exercise: 'presse-cuisses', sets: 8, reps: '10' }, { exercise: 'corde-a-sauter', sets: 2, reps: '60 s' }, { exercise: 'leg-curl', sets: 8, reps: '10' }] }];
    const notes = review('Une séance jambes + bras + pecs, j’ai 20 minutes', raw, validate(raw, world()));
    expect(notes.join(' ')).toMatch(/absent de la proposition : bras, pectoraux/);
    expect(notes.join(' ')).toMatch(/remplacé ou écarté[^.]*Corde à sauter/);
    expect(notes.join(' ')).toMatch(/pour 20 min demandées/);
  });
  it('format de travail : une corde se compte en durée, une presse en répétitions', () => {
    const [made] = validate([{ type: 'create', name: 'Mix', location: 'home', exercises: [{ exercise: 'corde-a-sauter', sets: 3, reps: '12' }] }], world()) as any[];
    expect(made.items[0].reps).toMatch(/s$|min$/);
  });
  it('les trois repas font exactement l’objectif du jour', () => {
    for (let weight = 50; weight <= 110; weight += 3) {
      const { daily, targets } = nutritionTargets({ age: 30, sex: 'nc', height: 178, weight, goal: 'masse', activity: 'moyenne', trainingDays: [0, 2, 4], constraints: [] } as any);
      expect(targets.breakfast[0] + targets.lunch[0] + targets.dinner[0]).toBe(daily.kcal);
    }
  });
  it('un retour à l’original se propage, même si l’autre appareil avait aussi modifié la journée', () => {
    const before = day({ place: { code: IDS.cardio, location: 'gym' } });
    const reverted = JSON.parse(JSON.stringify(day({ place: null }))); // tel que le serveur le renvoie
    expect(mergeDay(before, reverted, 1, 2).place).toBeNull();
  });
});
