import { diffDays, type ISODate } from '../core/date';
import { blankExercise, EQUIPMENT, EXERCISE_BY_ID, EXERCISES, MUSCLE_LABEL, PATTERN, type Exercise } from '../data/exercises';
import { SESSIONS, type SlotDef } from '../data/sessions';
import type { Adjust, Day, Location, SavedSession, SessionCode, SessionItem, Settings, Workout } from '../types';

export interface Resolved { slot: number; exercise: Exercise; dose: string; sets: number; reps: string; rpe: string; main: boolean; options: Exercise[]; replaced: boolean; equivalents: string[] }
export interface Change { slot: number; kind: 'replaced' | 'removed' | 'flag' | 'reduced'; from: string; to?: string; reason: string }
export interface Adapted { list: Resolved[]; changes: Change[] }

export const isExamSession = (code: SessionCode) => /^E\d$/.test(code);
/** Une contrainte physique ou médicale écarte les sauts et le cardio soutenu, quoi que demande le coach. */
export const impactBlocked = (settings: Settings) =>
  !!settings.medicalNote.trim() || !!settings.profile?.constraints.some((c) => c !== 'alimentaire') || !!settings.profile?.medical.trim();
export const available = (ex: Exercise, settings: Settings) =>
  ex.equipment.every((q) => settings.equipment.includes(q)) && !settings.avoid.includes(ex.id) && !settings.refusedExercises.includes(ex.id)
  && !(ex.impact && impactBlocked(settings)) && !(ex.advanced && (impactBlocked(settings) || settings.profile?.level !== 'avance'));
/** Faisable à cet endroit : tout le matériel requis s'y trouve. */
export const fits = (ex: Exercise, location: Location) => ex.equipment.every((q) => EQUIPMENT.find((e) => e.id === q)?.place === location);
/** Même groupe musculaire principal, au même endroit : sert aux remplacements. */
export const alternatives = (ex: Exercise, location: Location, settings: Settings) =>
  EXERCISES.filter((x) => x.muscles[0] === ex.muscles[0] && !!x.mobility === !!ex.mobility && fits(x, location) && available(x, settings));
/** Même geste, même objectif et même format de travail, au même endroit. Un muscle en commun ne suffit pas. */
export const equivalents = (ex: Exercise, location: Location, settings: Settings) =>
  (PATTERN[ex.id] ? alternativesOf(ex, location, settings) : [])
    // un cardio remplacé en salle prend de préférence une machine plutôt que la marche
    .sort((a, b) => (PATTERN[ex.id] === 'cardio' ? b.equipment.length - a.equipment.length : 0));
const alternativesOf = (ex: Exercise, location: Location, settings: Settings) => EXERCISES.filter((x) => x.id !== ex.id
  && PATTERN[x.id] === PATTERN[ex.id] && !!x.mobility === !!ex.mobility && fits(x, location) && available(x, settings));
/** Lieu d'une séance un jour donné : celui choisi exprès pour elle, sinon celui enregistré avec elle. */
export function placeFor(code: SessionCode | null | undefined, record: Day | undefined, settings: Settings): Location {
  if (code && record?.place?.code === code) return record.place.location;
  return (code ? settings.sessions.find((s) => s.id === code)?.location : undefined) ?? record?.location ?? settings.defaultLocation;
}

const secondsOf = (reps: string) => {
  const n = Number(reps.match(/\d+(?=\D*$)/)?.[0]);
  return /min/.test(reps) ? n * 60 : /\ds|\d s/.test(reps) ? n : 45;
};
export const WARMUP_MIN = 8, COOLDOWN_MIN = 5;
/** Durée complète d'une séance : ce que la personne passe réellement à s'entraîner. */
export const totalMinutes = (list: Parameters<typeof summarize>[0]) => (list.length ? summarize(list).minutes + WARMUP_MIN + COOLDOWN_MIN : 0);
/** Résumé calculé sur ce qui est réellement affiché : effort, pauses, muscles. */
export function summarize(list: { exercise: Exercise; sets: number; reps: string }[]) {
  const effort = list.reduce((n, r) => n + r.sets * secondsOf(r.reps), 0);
  const pauses = list.reduce((n, r) => n + (r.sets - 1) * r.exercise.rest, 0) + Math.max(0, list.length - 1) * 60;
  const groups = new Map<string, number>();
  for (const r of list) {
    const label = PATTERN[r.exercise.id] === 'cardio' ? 'Cardio' : r.exercise.muscles[0] ? MUSCLE_LABEL[r.exercise.muscles[0]] : null;
    if (label) groups.set(label, (groups.get(label) ?? 0) + r.sets);
  }
  return {
    count: list.length, effortMin: Math.round(effort / 60), pauseMin: Math.round(pauses / 60),
    minutes: list.length ? Math.max(5, Math.ceil((effort + pauses) / 60)) : 0,
    dominant: [...groups].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([m]) => m).join(' · ') || 'Séance libre',
  };
}

export const savedSession = (code: SessionCode, settings: Settings) => settings.sessions.find((s) => s.id === code);
export const parseDose = (dose: string) => {
  const [sets, reps] = dose.split('×');
  return { sets: Number(sets) || 1, reps: reps ?? '' };
};
const ANCHOR = '2027-01-04';
export const rotationBlock = (date: ISODate) => Math.max(0, Math.floor(diffDays(date, ANCHOR) / 14));

/** Options d'une position, matériel disponible uniquement, avec repli sur les variantes plus faciles. */
export function slotOptions(def: SlotDef, location: Location, settings: Settings): Exercise[] {
  const ids = [...def[location]];
  for (let i = 0; i < ids.length; i++) {
    const easier = EXERCISE_BY_ID[ids[i]]?.easier;
    if (easier && !ids.includes(easier)) ids.push(easier);
  }
  return ids.map((id) => EXERCISE_BY_ID[id]).filter((x) => x && available(x, settings));
}

/**
 * Ce qu'on garde quand le temps manque : les mouvements principaux d'abord, tant que la durée réelle
 * (séries, repos, échauffement et retour au calme) tient dans le temps annoncé. Une limite donnée pour le jour
 * est stricte ; la durée habituelle du profil tolère 10 %.
 */
function fitTime(list: Resolved[], minutes: number, strict: boolean): Resolved[] {
  const byPriority = [...list].sort((a, b) => Number(b.main) - Number(a.main) || a.slot - b.slot);
  let count = byPriority.length;
  while (count > (strict ? 1 : 2) && totalMinutes(byPriority.slice(0, count)) > (strict ? minutes : minutes * 1.1)) count--;
  const kept = new Set(byPriority.slice(0, count).map((r) => r.slot));
  return list.filter((r) => kept.has(r.slot));
}

/** Une séance enregistrée : chaque exercice garde sa position. Rien n'est retiré ni remplacé sans le dire. */
function resolveSaved(items: SessionItem[], code: SessionCode, location: Location, settings: Settings, swaps: Record<string, string>, adjust?: Adjust): Adapted {
  const list: Resolved[] = [];
  const changes: Change[] = [];
  const used = new Set<string>();
  const here = location === 'home' ? 'à la maison' : 'à la salle';
  items.forEach((item, slot) => {
    const known = EXERCISE_BY_ID[item.exercise];
    const wanted = known ?? blankExercise(item.exercise);
    const why = settings.refusedExercises.includes(wanted.id) || settings.avoid.includes(wanted.id) ? 'tu l’as écarté'
      : (wanted.impact && impactBlocked(settings)) || (wanted.advanced && !available(wanted, { ...settings, equipment: wanted.equipment })) ? 'non adapté à tes contraintes ou à ton niveau'
        : !fits(wanted, location) ? `pas faisable ${here}` : '';
    // à sa place et permis : on le garde, même si le matériel n'est pas coché
    const own = !why ? wanted : null;
    const similar = equivalents(wanted, location, settings).filter((x) => !used.has(x.id));
    const same = known ? alternatives(wanted, location, settings).filter((x) => x.id !== wanted.id && !used.has(x.id) && !similar.includes(x)) : [];
    const options = [...(own && !used.has(own.id) ? [own] : []), ...similar, ...same];
    const planned = adjust?.exercises?.find((x) => x.slot === slot);
    const picked = options.find((x) => x.id === swaps[`${code}:${location}:${slot}`]) ?? options.find((x) => x.id === planned?.exercise);
    const chosen = picked ?? (own && !used.has(own.id) ? own : similar[0]);
    if (!chosen) {
      changes.push({ slot, kind: 'removed', from: wanted.name, reason: `${why || 'déjà présent'} : aucun équivalent` });
      return;
    }
    used.add(chosen.id);
    if (!known) changes.push({ slot, kind: 'flag', from: wanted.name, reason: 'fiche introuvable sur cet appareil, exercice conservé' });
    else if (chosen.id !== wanted.id) changes.push({ slot, kind: 'replaced', from: wanted.name, to: chosen.name, reason: picked ? 'ton choix pour ce jour' : why });
    else if (!available(wanted, settings)) changes.push({ slot, kind: 'flag', from: wanted.name, reason: 'matériel non coché dans ton inventaire' });
    // même format de travail pour un équivalent ; un autre geste prend sa propre dose
    const comparable = chosen.id === wanted.id || (PATTERN[chosen.id] === PATTERN[wanted.id] && !!chosen.timed === !!wanted.timed);
    const load = settings.loads[chosen.id] ?? (chosen.id === wanted.id ? item.load : undefined);
    const exercise = { ...chosen, rest: item.rest ?? chosen.rest, load: load || chosen.load };
    const asked = planned?.sets ?? item.sets;
    let sets = Math.min(8, Math.max(1, asked));
    if (settings.profile?.difficulty === 'douce') sets = Math.min(sets, 3);
    if ((adjust?.fatigue ?? 0) >= 4) sets = Math.min(sets, 2);
    if (sets < asked) changes.push({ slot, kind: 'reduced', from: chosen.name, reason: `${asked} → ${sets} séries (fatigue ou difficulté douce)` });
    const reps = planned?.reps ?? (comparable ? item.reps : parseDose(chosen.dose).reps);
    list.push({ slot, exercise, sets, reps, dose: `${sets}×${reps}`, main: slot < 2, options, equivalents: [wanted.id, ...similar.map((x) => x.id)],
      rpe: exercise.mobility ? 'Mobilité facile' : 'RPE 6–7 · 3–4 répétitions en réserve', replaced: chosen.id !== wanted.id });
  });
  return { list, changes };
}

export function adaptSession(code: SessionCode, location: Location, date: ISODate, settings: Settings, swaps: Record<string, string> = {}, given?: Adjust | null): Adapted {
  const saved = savedSession(code, settings);
  const adjust = !given || (given.code && given.code !== code) ? undefined : given; // prévue pour une autre séance
  const custom = saved ? resolveSaved(adjust?.items ?? saved.items, code, location, settings, swaps, adjust) : null;
  let out: Resolved[] = custom?.list ?? [];
  const changes: Change[] = custom?.changes ?? [];
  const used = new Set<string>(); // jamais deux fois le même exercice dans une séance
  if (!saved) (SESSIONS[code] ?? []).forEach((def, slot) => {
    const options = slotOptions(def, location, settings).filter((x) => !used.has(x.id));
    if (!options.length) { changes.push({ slot, kind: 'removed', from: EXERCISE_BY_ID[def[location][0]]?.name ?? 'Exercice', reason: 'matériel ou contrainte : aucun équivalent' }); return; }
    const listed = options.filter((x) => def[location].includes(x.id));
    let exercise = listed[0] ?? options[0];
    if (!def.main && !isExamSession(code) && listed.length > 1) exercise = listed[rotationBlock(date) % 2 === 0 ? 0 : 1];
    const key = `${code}:${location}:${slot}`;
    const planned = adjust?.exercises?.find((x) => x.slot === slot);
    const chosen = options.find((x) => x.id === swaps[key]) ?? options.find((x) => x.id === planned?.exercise)
      ?? options.find((x) => x.id === settings.preferred[key]) ?? listed.find((x) => settings.likedExercises.includes(x.id));
    if (chosen) exercise = chosen;
    used.add(exercise.id);
    const tableDose = location === 'home' ? def.homeDose : def.gymDose;
    const dose = exercise.id === def[location][0] && tableDose ? tableDose : exercise.dose;
    let { sets, reps } = parseDose(dose);
    if (settings.loads[exercise.id]) exercise = { ...exercise, load: settings.loads[exercise.id] };
    if (planned) { sets = Math.min(5, Math.max(1, planned.sets)); reps = planned.reps; }
    if (isExamSession(code) || settings.profile?.difficulty === 'douce') sets = Math.min(sets, 2);
    if ((adjust?.fatigue ?? 0) >= 4 || settings.profile?.level === 'debutant') sets = Math.min(sets, (adjust?.fatigue ?? 0) >= 4 ? 2 : 3);
    out.push({
      slot, exercise, sets, reps, dose: `${sets}×${reps}`, main: !!def.main, options,
      rpe: exercise.mobility ? 'Mobilité facile' : isExamSession(code) ? 'RPE 6 maximum' : 'RPE 6–7 · 3–4 répétitions en réserve',
      replaced: !def[location].length || !listed.some((x) => x.id === def[location][0]), equivalents: options.map((x) => x.id),
    });
  });
  // une séance adaptée liste tout ce qu'on garde : les autres positions sont retirées
  const kept = adjust?.exercises?.length ? out.filter((r) => adjust.exercises!.some((x) => x.slot === r.slot)) : out;
  // une séance composée librement garde sa longueur, sauf demande explicite pour ce jour
  const minutes = adjust?.minutes ?? (saved ? undefined : settings.profile?.minutes);
  const list = minutes ? fitTime(kept, minutes, !!adjust?.minutes) : kept;
  if (saved) {
    for (const r of out) if (!list.includes(r)) changes.push({ slot: r.slot, kind: 'removed', from: r.exercise.name, reason: kept.includes(r) ? `temps limité à ${minutes} min` : 'séance adaptée pour ce jour' });
  }
  return { list, changes };
}
export const resolveSession = (...args: Parameters<typeof adaptSession>): Resolved[] => adaptSession(...args).list;

/** Dernière performance de la variante exacte : jamais de comparaison entre mouvements différents. */
export function lastPerformance(exerciseId: string, workouts: Workout[], excludeId?: string) {
  const sorted = [...workouts].filter((w) => w.id !== excludeId && w.endedAt).sort((a, b) => b.startedAt - a.startedAt);
  for (const w of sorted) {
    const sets = w.exercises.filter((x) => x.exerciseId === exerciseId).flatMap((x) => x.sets.filter((s) => s.done));
    if (sets.length) return { date: w.date, location: w.location, sets, rpe: w.rpe, comment: w.comment };
  }
  return null;
}
export const describeSets = (sets: { reps: number | null; load: number | null }[]) =>
  sets.map((s) => `${s.reps ?? '—'}${s.load ? ` × ${String(s.load).replace('.', ',')} kg` : ''}`).join(' · ');

export function createWorkout(id: string, date: ISODate, code: SessionCode, location: Location, resolved: Resolved[], now: number): Workout {
  return {
    id, date, code, location, startedAt: now, pausedMs: 0, pausedAt: null, index: 0, restUntil: null,
    exercises: resolved.map((r) => ({ exerciseId: r.exercise.id, slot: r.slot, sets: Array.from({ length: r.sets }, () => ({ reps: null, load: null, done: false })) })),
  };
}
export const elapsedSec = (w: Workout, now: number) =>
  Math.max(0, Math.round(((w.endedAt ?? w.pausedAt ?? now) - w.startedAt - w.pausedMs) / 1000));
export const pause = (w: Workout, now: number): Workout => (w.pausedAt ? w : { ...w, pausedAt: now, restUntil: null });
export const resume = (w: Workout, now: number): Workout => (w.pausedAt ? { ...w, pausedMs: w.pausedMs + now - w.pausedAt, pausedAt: null } : w);
export function finish(w: Workout, now: number, rpe?: number, comment?: string): Workout {
  const done = resume(w, now);
  return { ...done, endedAt: now, restUntil: null, rpe, comment, durationSec: elapsedSec(done, now) };
}
