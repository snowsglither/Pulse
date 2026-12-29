import { addDays, diffDays, weekday, type ISODate } from '../core/date';
import type { CalendarException, Cycle, SessionCode, Settings, Workout } from '../types';

export const SESSION_NAMES: Record<SessionCode, { short: string; title: string; dominant: string; minutes: number }> = {
  A: { short: 'Séance A', title: 'Tirage', dominant: 'Haut du corps · Tirage', minutes: 50 },
  B: { short: 'Séance B', title: 'Quadriceps', dominant: 'Jambes · Quadriceps', minutes: 50 },
  C: { short: 'Séance C', title: 'Poussée', dominant: 'Haut du corps · Poussée', minutes: 50 },
  D: { short: 'Séance D', title: 'Chaîne postérieure', dominant: 'Jambes · Chaîne postérieure', minutes: 50 },
  E1: { short: 'Express E1', title: 'Corps entier', dominant: 'Corps entier', minutes: 30 },
  E2: { short: 'Express E2', title: 'Corps entier', dominant: 'Corps entier', minutes: 30 },
  E3: { short: 'Express E3', title: 'Corps entier', dominant: 'Corps entier', minutes: 30 },
};
export const EXCEPTION_LABEL: Record<CalendarException['type'], string> = {
  exam: 'Examen', vacation: 'Vacances', work: 'Travail', busy: 'Journée chargée', rest: 'Repos',
  unavailable: 'Indisponibilité', recovery: 'Récupération', session: 'Séance adaptée',
};
export interface Plan {
  code: SessionCode | null; label: string; optional: boolean; chosen?: boolean;
  exception?: CalendarException; movedFrom?: ISODate; movedTo?: ISODate;
}
export function planFor(date: ISODate, settings: Settings): Plan {
  const exception = settings.exceptions.find((e) => e.date === date);
  const weekly = settings.planning === 'semaine' ? settings.week[weekday(date)] ?? null : null;
  let plan: Plan;
  if (exception) {
    // « session » : séance choisie ; « busy »/« work » gardent le planning sauf choix contraire.
    const keeps = (exception.type === 'busy' || exception.type === 'work') && exception.session === undefined;
    const code = keeps ? weekly : exception.session ?? null;
    plan = { code, label: exception.note || EXCEPTION_LABEL[exception.type], optional: !!exception.optional, exception };
  } else if (weekly) {
    plan = { code: weekly, label: SESSION_NAMES[weekly].dominant, optional: false };
  } else {
    plan = { code: null, label: settings.planning === 'libre' ? 'Aucune séance programmée' : 'Repos', optional: true };
  }
  const out = settings.moves.find((m) => m.from === date);
  if (out) plan = { ...plan, code: null, label: 'Séance déplacée', movedTo: out.to, optional: false };
  const incoming = settings.moves.find((m) => m.to === date);
  if (incoming) plan = { ...plan, code: incoming.code, label: SESSION_NAMES[incoming.code].dominant, movedFrom: incoming.from, optional: false };
  const chosen = settings.overrides[date];
  if (chosen !== undefined) plan = { exception: plan.exception, code: chosen, label: chosen ? SESSION_NAMES[chosen].dominant : 'Séance annulée', optional: false, chosen: true };
  return plan;
}
const without = <T,>(record: Record<string, T>, ...keys: string[]) => Object.fromEntries(Object.entries(record).filter(([k]) => !keys.includes(k)));

/** Ajoute ou remplace la séance d’un jour ; null l’annule. */
export function setSession(settings: Settings, date: ISODate, code: SessionCode | null): Settings {
  return { ...settings, moves: settings.moves.filter((m) => m.to !== date && m.from !== date), overrides: { ...settings.overrides, [date]: code } };
}
/** Revient à ce que le planning et les exceptions prévoient. */
export const resetSession = (settings: Settings, date: ISODate): Settings =>
  ({ ...settings, moves: settings.moves.filter((m) => m.to !== date && m.from !== date), overrides: without(settings.overrides, date) });

export function moveSession(settings: Settings, from: ISODate, to: ISODate): Settings {
  const code = planFor(from, settings).code;
  if (!code || from === to) return settings;
  // déplacer une séance déjà déplacée conserve sa date d'origine
  const previous = settings.moves.find((m) => m.to === from);
  const origin = previous?.from ?? from;
  const moves = settings.moves.filter((m) => m !== previous && m.from !== origin && m.to !== to);
  const next = { ...settings, moves, overrides: without(settings.overrides, from, origin, to) };
  if (origin === to) return planFor(to, next).code === code ? next : { ...next, overrides: { ...next.overrides, [to]: code } };
  return { ...next, moves: [...moves, { id: `${origin}>${to}`, from: origin, to, code }] };
}
const ROTATION: SessionCode[] = ['A', 'B', 'C', 'D'];
/** En mode libre : proposition (jamais imposée) après la dernière séance terminée. Rien pendant un examen ou un repos. */
export function suggestSession(date: ISODate, settings: Settings, workouts: Workout[]): SessionCode | null {
  const plan = planFor(date, settings);
  if (settings.planning !== 'libre' || plan.code || plan.chosen || plan.exception || plan.movedTo) return null;
  if (workouts.some((w) => w.date === date && w.endedAt)) return null;
  const last = workouts.filter((w) => w.endedAt && w.date <= date && ROTATION.includes(w.code)).sort((a, b) => b.startedAt - a.startedAt)[0];
  return ROTATION[last ? (ROTATION.indexOf(last.code) + 1) % ROTATION.length : 0];
}
export function adjacencyWarning(date: ISODate, settings: Settings): string | null {
  const code = planFor(date, settings).code;
  if (!code) return null;
  for (const n of [-1, 1]) {
    const other = planFor(addDays(date, n), settings).code;
    if (other && SESSION_NAMES[other].dominant === SESSION_NAMES[code].dominant) {
      return 'Deux séances de même dominante se suivent. Laisser un jour entre elles est préférable.';
    }
  }
  return null;
}
export const isExamPeriod = (settings: Settings) => (date: ISODate) =>
  settings.exceptions.some((e) => e.type === 'exam' && Math.abs(diffDays(e.date, date)) <= 2);

export function cycleFor(date: ISODate, settings: Settings): { cycle: Cycle; day: number } | null {
  const cycle = [...settings.cycles].reverse().find((c) => date >= c.start && date <= addDays(c.start, c.days - 1));
  return cycle ? { cycle, day: diffDays(date, cycle.start) + 1 } : null;
}
export const nextCycle = (date: ISODate, settings: Settings) =>
  settings.cycles.filter((c) => c.start > date).sort((a, b) => a.start.localeCompare(b.start))[0] ?? null;

export function stepTarget(date: ISODate, settings: Settings): number | null {
  const r = settings.stepRanges.find((x) => date >= x.from && date <= x.to);
  if (r) return r.steps;
  return settings.stepRanges.length && date < settings.stepRanges[0].from ? null : settings.stepsAfter;
}
/** Bilan de poids proposé : jamais de rappel quotidien. */
export function weighDue(date: ISODate, settings: Settings, weighed: ISODate[]): boolean {
  const { firstReview } = settings;
  if (firstReview && date < firstReview) return false;
  const last = weighed.filter((d) => d <= date).sort().at(-1);
  if (firstReview && (!last || last < firstReview)) return true;
  if (!last || settings.weighFrequency === 'off') return false;
  const every = settings.weighFrequency === 'monthly' ? 30 : settings.weighFrequency === 'biweekly' ? 14 : settings.weighEveryDays;
  return diffDays(date, last) >= every;
}
