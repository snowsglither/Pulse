import { diffDays, type ISODate } from '../core/date';
import { EXERCISE_BY_ID, type Exercise } from '../data/exercises';
import { SESSIONS, type SlotDef } from '../data/sessions';
import type { Adjust, Location, SessionCode, Settings, Workout } from '../types';

export interface Resolved { slot: number; exercise: Exercise; dose: string; sets: number; reps: string; rpe: string; main: boolean; options: Exercise[]; replaced: boolean }

export const isExamSession = (code: SessionCode) => code.startsWith('E');
export const available = (ex: Exercise, settings: Settings) =>
  ex.equipment.every((q) => settings.equipment.includes(q)) && !settings.avoid.includes(ex.id) && !settings.refusedExercises.includes(ex.id);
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

/** Ce qu'on garde quand le temps manque : environ 8 minutes par exercice, les mouvements principaux d'abord. */
function fitTime(list: Resolved[], minutes: number): Resolved[] {
  const count = Math.max(2, Math.floor(minutes / 8));
  if (list.length <= count) return list;
  const kept = new Set([...list].sort((a, b) => Number(b.main) - Number(a.main) || a.slot - b.slot).slice(0, count).map((r) => r.slot));
  return list.filter((r) => kept.has(r.slot));
}

export function resolveSession(code: SessionCode, location: Location, date: ISODate, settings: Settings, swaps: Record<string, string> = {}, adjust?: Adjust): Resolved[] {
  const out: Resolved[] = [];
  const used = new Set<string>(); // jamais deux fois le même exercice dans une séance
  SESSIONS[code].forEach((def, slot) => {
    const options = slotOptions(def, location, settings).filter((x) => !used.has(x.id));
    if (!options.length) return;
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
      replaced: !def[location].length || !listed.some((x) => x.id === def[location][0]),
    });
  });
  // une séance adaptée liste tout ce qu'on garde : les autres positions sont retirées
  const kept = adjust?.exercises?.length ? out.filter((r) => adjust.exercises!.some((x) => x.slot === r.slot)) : out;
  const minutes = adjust?.minutes ?? settings.profile?.minutes;
  return minutes ? fitTime(kept, minutes) : kept;
}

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
