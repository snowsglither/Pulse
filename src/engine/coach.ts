/**
 * Le coach ne fait que PROPOSER. Il choisit parmi les séances, exercices et recettes de l'application :
 * les valeurs nutritionnelles restent calculées ici, et tout ce qui n'est pas dans le catalogue est rejeté.
 */
import { addDays, type ISODate } from '../core/date';
import { EXERCISE_BY_ID, EXERCISES } from '../data/exercises';
import { RECIPES, RECIPE_BY_ID } from '../data/recipes';
import type { Day, Food, Location, SessionCode, Settings, Slot, Workout } from '../types';
import { SLOTS, SLOT_LABEL } from '../types';
import { moveSession, planFor, SESSION_NAMES, setSession } from './calendar';
import { emptyDay, makeMeal, recipeAllowed } from './generator';
import { available, resolveSession } from './training';

export type Action =
  | { type: 'session'; date: ISODate; code: SessionCode | null; location?: Location }
  | { type: 'move'; from: ISODate; to: ISODate }
  | { type: 'adjust'; date: ISODate; minutes?: number; fatigue?: number; exercises: { slot: number; exercise: string; sets: number; reps: string }[] }
  | { type: 'meal'; date: ISODate; slot: Slot; recipe: string }
  | { type: 'week'; week: (SessionCode | null)[] };

export interface World { settings: Settings; days: Record<ISODate, Day>; workouts: Workout[]; foods: Record<string, Food>; today: ISODate }

const DATES = 14;
const isCode = (c: unknown): c is SessionCode => typeof c === 'string' && c in SESSION_NAMES;
const isDate = (d: unknown, today: ISODate): d is ISODate => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= today && d <= addDays(today, 60);

export function dayPlace(world: World, date: ISODate): Location { return world.days[date]?.location ?? world.settings.defaultLocation; }
function sessionOn(world: World, date: ISODate) {
  const code = planFor(date, world.settings).code;
  if (!code) return null;
  const location = dayPlace(world, date);
  return { code, location, list: resolveSession(code, location, date, world.settings, world.days[date]?.swaps, world.days[date]?.adjust) };
}

/** Informations envoyées au modèle : le strict nécessaire, jamais le nom, l'e-mail, le poids relevé ni les photos. */
export function buildContext(world: World, focus: ISODate, full = false) {
  const { settings, today } = world;
  const allowed = RECIPES.filter((r) => r.slot !== 'snack' && recipeAllowed(r, world.foods, settings));
  const code = sessionOn(world, focus)?.code;
  const options = (location: Location) => (code
    ? resolveSession(code, location, focus, settings).map((r) => ({ slot: r.slot, choix: r.options.map((o) => `${o.id} = ${o.name}`), dose: r.dose }))
    : []);
  return {
    aujourdhui: today, jourConcerne: focus,
    objectif: settings.profile?.goal ?? settings.cycles.at(-1)?.goal ?? 'maintien',
    niveau: settings.profile?.level, minutesHabituelles: settings.profile?.minutes, budgetSemaine: settings.budgetWeek,
    contraintes: settings.profile?.constraints ?? [], noteSante: settings.medicalNote.slice(0, 400),
    profil: settings.profile && { objectifPersonnel: settings.profile.customGoal, experience: settings.profile.experience, difficulte: settings.profile.difficulty, habitudes: settings.profile.habits, cuisineMinutes: settings.profile.cookMinutes, autreContrainte: settings.profile.medical },
    retours: {
      exercicesAimes: settings.likedExercises, exercicesRefuses: settings.refusedExercises, repasFavoris: settings.favorites, repasRefuses: settings.refusedRecipes,
      // respect du programme et forme des 14 derniers jours
      journees: Array.from({ length: 14 }, (_, i) => addDays(today, -i - 1)).flatMap((d) => {
        const past = world.days[d];
        if (!past) return [];
        const meals = Object.values(past.meals);
        return [{ date: d, repasPrisSurPrevus: `${meals.filter((m) => m.status === 'eaten').length}/${meals.length}`, energie: past.log.energy, sommeil: past.log.sleep, courbatures: past.log.soreness, fatigue: past.adjust?.fatigue }];
      }),
    },
    // bibliothèque d'exercices réalisables, envoyée seulement pour construire un programme
    bibliotheque: full ? EXERCISES.filter((e) => available(e, settings)).map((e) => ({ id: e.id, nom: e.name, muscles: e.muscles, materiel: e.equipment, plusFacile: e.easier, dose: e.dose })) : undefined,
    nutrition: { kcal: settings.daily.kcal, proteines: [settings.daily.proteinMin, settings.daily.proteinMax] },
    seances: Object.fromEntries(Object.entries(SESSION_NAMES).map(([k, v]) => [k, v.title])),
    calendrier: Array.from({ length: DATES }, (_, i) => addDays(today, i)).map((date) => ({
      date, seance: planFor(date, settings).code, info: planFor(date, settings).label, lieu: dayPlace(world, date),
      repas: Object.fromEntries(SLOTS.map((s) => [s, world.days[date]?.meals[s]?.recipeId ?? null])),
    })),
    seanceDuJour: code ? { code, maison: options('home'), salle: options('gym') } : null,
    recettes: Object.fromEntries(SLOTS.map((s) => [s, allowed.filter((r) => r.slot === s).map((r) => `${r.id} = ${r.name}`)])),
    historique: [...world.workouts].filter((w) => w.endedAt).sort((a, b) => b.startedAt - a.startedAt).slice(0, 6)
      .map((w) => ({ date: w.date, code: w.code, lieu: w.location, difficulte: w.rpe, seriesFaites: w.exercises.reduce((n, x) => n + x.sets.filter((s) => s.done).length, 0) })),
  };
}

/** Rejette toute proposition hors catalogue, dans le passé, ou contraire aux exclusions. */
export function validate(raw: unknown, world: World): Action[] {
  if (!Array.isArray(raw)) return [];
  const out: Action[] = [];
  for (const a of raw.slice(0, 20) as any[]) {
    if (a?.type === 'session' && isDate(a.date, world.today) && (isCode(a.code) || a.code === 'aucune')) {
      out.push({ type: 'session', date: a.date, code: isCode(a.code) ? a.code : null, location: a.location === 'home' || a.location === 'gym' ? a.location : undefined });
    } else if (a?.type === 'move' && isDate(a.from, world.today) && isDate(a.to, world.today) && a.from !== a.to && planFor(a.from, world.settings).code) {
      out.push({ type: 'move', from: a.from, to: a.to });
    } else if (a?.type === 'adjust' && isDate(a.date, world.today) && Array.isArray(a.exercises)) {
      const session = sessionOn(world, a.date);
      if (!session) continue;
      const full = resolveSession(session.code, session.location, a.date, world.settings);
      const exercises = a.exercises.flatMap((x: any) => {
        const item = full.find((r) => r.slot === x?.slot);
        const sets = Math.round(Number(x?.sets));
        const reps = String(x?.reps ?? '');
        if (!item || !item.options.some((o) => o.id === x.exercise) || !(sets >= 1 && sets <= 5) || !/^[\d–\- ]{1,7}( s| min)?$/.test(reps)) return [];
        return [{ slot: item.slot, exercise: x.exercise as string, sets, reps }];
      });
      const minutes = Number(a.minutes) >= 10 && Number(a.minutes) <= 180 ? Math.round(a.minutes) : undefined;
      if (exercises.length || minutes) out.push({ type: 'adjust', date: a.date, minutes, exercises });
    } else if (a?.type === 'meal' && isDate(a.date, world.today) && SLOTS.includes(a.slot)) {
      const recipe = RECIPE_BY_ID[a.recipe];
      const current = world.days[a.date]?.meals[a.slot as Slot];
      if (recipe && recipe.slot === a.slot && recipeAllowed(recipe, world.foods, world.settings) && !(current && (current.locked || current.status !== 'planned'))) {
        out.push({ type: 'meal', date: a.date, slot: a.slot, recipe: recipe.id });
      }
    } else if (a?.type === 'week' && Array.isArray(a.week) && a.week.length === 7 && a.week.every((c: unknown) => c === 'aucune' || isCode(c))) {
      out.push({ type: 'week', week: a.week.map((c: string) => (isCode(c) ? c : null)) });
    }
  }
  return out;
}

export function describe(action: Action): string {
  const day = (d: ISODate) => new Date(`${d}T12:00:00`).toLocaleDateString('fr-BE', { weekday: 'long', day: 'numeric', month: 'long' });
  const place = (l?: Location) => (l ? ` (${l === 'home' ? 'Maison' : 'Salle'})` : '');
  switch (action.type) {
    case 'session': return action.code ? `${day(action.date)} : séance ${SESSION_NAMES[action.code].short}${place(action.location)}` : `${day(action.date)} : pas de séance`;
    case 'move': return `Déplacer la séance du ${day(action.from)} au ${day(action.to)}`;
    case 'adjust': return `${day(action.date)} : séance adaptée${action.minutes ? ` à ${action.minutes} min` : ''}${action.exercises.length ? ` — ${action.exercises.map((x) => `${EXERCISE_BY_ID[x.exercise].name} ${x.sets}×${x.reps}`).join(', ')}` : ''}`;
    case 'meal': return `${day(action.date)}, ${SLOT_LABEL[action.slot].toLowerCase()} : ${RECIPE_BY_ID[action.recipe].name}`;
    case 'week': return `Semaine type : ${action.week.map((c, i) => (c ? `${['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim'][i]} ${c}` : '')).filter(Boolean).join(', ')}`;
  }
}

/** Applique des propositions acceptées ; renvoie les réglages et les seules journées modifiées. */
export function apply(actions: Action[], world: World): { settings: Settings; days: Record<ISODate, Day> } {
  let settings = world.settings;
  const days: Record<ISODate, Day> = {};
  const day = (d: ISODate) => days[d] ?? world.days[d] ?? emptyDay(d);
  for (const a of actions) {
    if (a.type === 'week') settings = { ...settings, planning: 'semaine', week: a.week };
    else if (a.type === 'move') settings = moveSession(settings, a.from, a.to);
    else if (a.type === 'session') {
      settings = setSession(settings, a.date, a.code);
      if (a.location) days[a.date] = { ...day(a.date), location: a.location };
    } else if (a.type === 'adjust') {
      days[a.date] = { ...day(a.date), adjust: { minutes: a.minutes, fatigue: a.fatigue, exercises: a.exercises }, swaps: {} };
    } else {
      const meal = makeMeal(RECIPE_BY_ID[a.recipe], settings, world.foods);
      days[a.date] = { ...day(a.date), meals: { ...day(a.date).meals, [a.slot]: meal } };
    }
  }
  return { settings, days };
}
