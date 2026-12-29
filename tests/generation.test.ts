/** Séances longues, ajout et remplacement d'exercices : sans appel à l'IA, la proposition du modèle est simulée. */
import { describe, expect, it } from 'vitest';
import { defaultSettings } from '../src/data/defaults';
import { EXERCISES, type Exercise } from '../src/data/exercises';
import { foodTable } from '../src/data/foods';
import { planFor } from '../src/engine/calendar';
import { apply, askedMinutes, choices, describe as tell, proposalMinutes, review, validate, type Action, type World } from '../src/engine/coach';
import { advice, consenting } from '../supabase/functions/coach/library';
import { available, fits, resolveSession, totalMinutes } from '../src/engine/training';

const today = '2027-02-01';
const gym = EXERCISES.filter((e) => e.equipment.length);
function world(): World {
  const settings = { ...defaultSettings(), equipment: [...new Set(EXERCISES.flatMap((e) => e.equipment))] };
  return { settings, days: {}, workouts: [], foods: foodTable(), today };
}
const here = (w: World, muscle: string, n: number, skip: string[] = []) => EXERCISES
  .filter((e: Exercise) => e.muscles[0] === muscle && !e.mobility && fits(e, 'gym') && available(e, w.settings) && !skip.includes(e.id)).slice(0, n);
const line = (e: Exercise) => ({ exercise: e.id, sets: 3, reps: '8–12', rest: 90 });
const saved = (w: World) => {
  const items = [...here(w, 'pectoraux', 2), ...here(w, 'biceps', 1)].map(line);
  w.settings.sessions = [{ id: 's-t', name: 'Poussée', location: 'gym', items, createdAt: today, source: 'ia' }];
  w.settings.overrides = { [today]: 's-t' };
  return items;
};
const list = (w: World, after: ReturnType<typeof apply>) =>
  resolveSession(planFor(today, after.settings).code!, 'gym', today, after.settings, {}, after.days[today]?.adjust ?? w.days[today]?.adjust);
const act = <T extends Action['type']>(a: Action[], type: T) => a.find((x) => x.type === type) as Extract<Action, { type: T }>;

describe('séances longues', () => {
  it('une séance de 10 exercices est conservée, enregistrée et affichée sans troncature', () => {
    const w = world();
    expect(gym.length).toBeGreaterThan(10);
    const ten = EXERCISES.filter((e) => !e.mobility && fits(e, 'gym') && available(e, w.settings)).slice(0, 10);
    const actions = validate([{ type: 'create', name: 'Longue', location: 'gym', date: today, exercises: ten.map(line) }], w);
    const after = apply(actions, w);
    expect(after.settings.sessions[0].items).toHaveLength(10);
    expect(list(w, after)).toHaveLength(10);
  });
});

describe('compléter et remplacer', () => {
  it('ajoute deux exercices à un jour sans toucher aux autres ni au modèle', () => {
    const w = world();
    const before = saved(w);
    const two = here(w, 'dos', 2, before.map((i) => i.exercise));
    expect(two.length).toBe(2);
    const actions = validate([{ type: 'add', date: today, exercises: two.map(line) }], w);
    const ext = act(actions, 'extend');
    expect(ext.items.slice(0, 3)).toEqual(before);
    expect(ext.added).toEqual(two.map((e) => e.id));
    const after = apply(actions, w);
    expect(after.settings.sessions[0].items).toEqual(before);
    expect(list(w, after).map((r) => r.exercise.id)).toEqual([...before.map((i) => i.exercise), ...two.map((e) => e.id)]);
    expect(tell(ext, w)).toContain('3 autres exercices conservés (5 au total)');
  });
  it('avec un code sans date, l’ajout est durable ; un doublon est ignoré', () => {
    const w = world();
    const before = saved(w);
    const one = here(w, 'biceps', 1, before.map((i) => i.exercise));
    const actions = validate([{ type: 'add', code: 's-t', exercises: [...before.slice(0, 1), ...one.map(line)] }], w);
    expect(apply(actions, w).settings.sessions[0].items).toHaveLength(4);
  });
  it('remplace un seul exercice à sa place', () => {
    const w = world();
    const before = saved(w);
    const other = here(w, 'pectoraux', 1, before.map((i) => i.exercise))[0];
    const actions = validate([{ type: 'replace', date: today, from: before[1].exercise, exercises: [line(other)] }], w);
    const items = act(actions, 'extend').items;
    expect(items.map((i) => i.exercise)).toEqual([before[0].exercise, other.id, before[2].exercise]);
    expect([items[0], items[2]]).toEqual([before[0], before[2]]);
  });
  it('un « adjust » qui reprend tout et en ajoute devient un ajout', () => {
    const w = world();
    const before = saved(w);
    const one = here(w, 'biceps', 1, before.map((i) => i.exercise));
    const actions = validate([{ type: 'adjust', date: today, exercises: [...before, ...one.map(line)] }], w);
    expect(act(actions, 'extend').items).toHaveLength(4);
  });
  it('un modèle PULSE complété devient une séance à part, avec tous ses exercices', () => {
    const w = world();
    w.settings.overrides = { [today]: 'A' };
    const model = resolveSession('A', w.settings.defaultLocation, today, w.settings);
    const extra = EXERCISES.find((e) => !e.mobility && fits(e, w.settings.defaultLocation) && available(e, w.settings) && !model.some((r) => r.exercise.name === e.name))!;
    const create = act(validate([{ type: 'add', date: today, exercises: [line(extra)] }], w), 'create');
    expect(create.items).toHaveLength(model.length + 1);
  });
});

describe('contrôle avant proposition', () => {
  const propose = (w: World, ids: Exercise[]) => validate([{ type: 'create', name: 'T', location: 'gym', date: today, exercises: ids.map(line) }], w);
  it('signale un seul exercice par grand groupe, une séance trop courte et un nombre non respecté', () => {
    const w = world();
    const ids = [...here(w, 'pectoraux', 1), ...here(w, 'biceps', 1), ...here(w, 'abdos', 1)];
    const notes = review('Pectoraux, abdos et biceps, 75 min, 9 exercices', [], propose(w, ids), w, today).join(' | ');
    expect(notes).toContain('9 exercices demandés, 3 proposés.');
    expect(notes).toMatch(/seulement, échauffement compris, pour 75 min/);
    expect(notes).toContain('Séries par muscle : pectoraux 3');
  });
  it('compte le repos proposé, et ne prend pas un développé incliné pour un doublon', () => {
    const w = world();
    const four = [...here(w, 'pectoraux', 2), ...here(w, 'dos', 2)];
    const actions = validate([{ type: 'create', name: 'T', location: 'gym', date: today, exercises: four.map((e) => ({ ...line(e), rest: 180 })) }], w);
    expect(review('séance de 30 min', [], actions, w, today).join()).toContain('pour 30 min demandées');
    const press = EXERCISES.filter((e) => ['developpe-halteres', 'developpe-incline'].includes(e.id));
    expect(press).toHaveLength(2);
    expect(review('pectoraux', [], propose(w, press), w, today).join()).not.toContain('très proches');
  });
  it('signale un dépassement de durée et le muscle travaillé la veille', () => {
    const w = world();
    const ids = [...here(w, 'pectoraux', 3), ...here(w, 'biceps', 3)];
    w.workouts = [{ id: 'w', date: '2027-01-31', code: 'X', location: 'gym', startedAt: 1, endedAt: 2, pausedMs: 0, pausedAt: null, index: 0, restUntil: null,
      exercises: [{ exerciseId: ids[0].id, slot: 0, sets: [1, 2, 3].map(() => ({ reps: 8, load: null, done: true })) }] }];
    const actions = propose(w, ids);
    const notes = review('séance de 30 min', [], actions, w, today).join(' | ');
    expect(totalMinutes(ids.map((exercise) => ({ exercise, sets: 3, reps: '8–12' })))).toBeGreaterThan(33);
    expect(notes).toMatch(/pour 30 min demandées : retire/);
    expect(notes).toContain('moins de 48 h : pectoraux');
  });
});

describe('durée annoncée : un maximum', () => {
  it('lit les façons courantes de la dire', () => {
    expect(['30 minutes maximum', 'en 1h15', 'une heure', 'une demi-heure', '45 mn', 'repos 2 min', 'ce soir'].map(askedMinutes))
      .toEqual([30, 75, 60, 30, 45, undefined, undefined]);
  });
  it('33 minutes pour 30 demandées : un choix, et chaque option proposée tient', () => {
    const w = world();
    const four = [...here(w, 'pectoraux', 2), ...here(w, 'dos', 2)];
    const [action] = validate([{ type: 'create', name: 'T', location: 'gym', date: today, exercises: four.map(line) }], w);
    expect(proposalMinutes(action, w)).toBeGreaterThan(30);
    const options = choices(action, 30, w);
    expect(options.length).toBeGreaterThanOrEqual(3);
    for (const o of options.slice(0, -1)) {
      expect(o.minutes).toBeLessThanOrEqual(30);
      const after = apply([o.action], w);
      expect(totalMinutes(list(w, after))).toBeLessThanOrEqual(30);
    }
    expect((options[0].action as { items: unknown[] }).items).toHaveLength(4);
    expect(options.at(-1)!.label).toContain('au-delà des 30 min');
  });
  it('dix exercices en 30 minutes : tous gardés en raccourcissant, ou moins d’exercices', () => {
    const w = world();
    const ten = EXERCISES.filter((e) => !e.mobility && !e.timed && fits(e, 'gym') && available(e, w.settings)).slice(0, 10);
    const [action] = validate([{ type: 'create', name: 'T', location: 'gym', date: today, exercises: ten.map(line) }], w);
    const options = choices(action, 30, w);
    expect(options[0].label).toContain('Garder les 10 exercices');
    expect(options[0].minutes).toBeLessThanOrEqual(30);
  });
  it('une réduction à 1 série décidée par le modèle redevient un choix', () => {
    const w = world();
    const ten = EXERCISES.filter((e) => !e.mobility && !e.timed && fits(e, 'gym') && available(e, w.settings)).slice(0, 10);
    const [action] = validate([{ type: 'create', name: 'T', location: 'gym', date: today, exercises: ten.map((e) => ({ exercise: e.id, sets: 1, reps: '10', rest: 30 })) }], w);
    expect(proposalMinutes(action, w)).toBeLessThanOrEqual(30);
    const options = choices(action, 30, w);
    expect(options.length).toBeGreaterThanOrEqual(3);
    expect(options[0].label).toContain('1 série maximum');
    expect(options.at(-1)!.label).toContain('avec 2 séries minimum');
    expect(options.at(-1)!.minutes).toBeGreaterThan(30);
  });
  it('une limite trop courte le dit au lieu de couper', () => {
    const w = world();
    const [action] = validate([{ type: 'create', name: 'T', location: 'gym', date: today, exercises: here(w, 'pectoraux', 2).map(line) }], w);
    expect(choices(action, 10, w)).toHaveLength(1);
  });
});

describe('séance commune : ce qui part au modèle', () => {
  const rows = [
    { user_id: 'a', status: 'accepted', share: { niveau: 'avance', objectif: 'masse', ia: true } },
    { user_id: 'b', status: 'accepted', share: { niveau: 'debutant', objectif: 'seche', contraintes: 'MARQUEUR', ia: true, autre: 'x' } },
    { user_id: 'c', status: 'invited', share: { niveau: 'intermediaire' } },
  ];
  it('les deux niveaux quand les deux ont accepté', () => {
    expect(consenting(rows, new Set(['a', 'b', 'c'])).map((p) => p.niveau)).toEqual(['avance', 'debutant']);
  });
  it('rien de la personne sans accord en vigueur, même si elle l’avait donné à l’invitation', () => {
    const sent = JSON.stringify(consenting(rows, new Set(['a'])));
    expect(sent).not.toMatch(/MARQUEUR|debutant|seche/);
    expect(sent).not.toMatch(/user_id|"ia"/);
  });
});

describe('séance commune : une consigne par personne', () => {
  it('garde une phrase par participant, écarte le reste', () => {
    const raw = [{ personne: 2, consigne: 'b' }, { personne: 1, consigne: ' a ' }, { personne: 3, consigne: 'inconnue' }, { personne: 1, consigne: 'doublon' }, { personne: 0 }];
    expect(advice(raw, 2)).toEqual([{ personne: 1, consigne: 'a' }, { personne: 2, consigne: 'b' }]);
    expect(advice(JSON.stringify(raw), 1)).toEqual([{ personne: 1, consigne: 'a' }]);
    expect(advice('pas du JSON', 2)).toEqual([]);
  });
});
