/**
 * Le coach ne fait que PROPOSER. Il compose avec les exercices, recettes et aliments connus de l'application :
 * les calories sont calculées ici (ou viennent d'une base consultée par le serveur), jamais du modèle,
 * et tout ce qui sort des règles de la personne est rejeté.
 */
import { recordMeal } from './journal';
import { unwrap } from '../../supabase/functions/coach/library';
import { monthsLater, addDays, diffDays, type ISODate } from '../core/date';
import { EQUIPMENT, EXERCISE_BY_ID, exerciseOf, EXERCISES, MUSCLE_LABEL, PATTERN, type Exercise } from '../data/exercises';
import { RECIPES, RECIPE_BY_ID, registerRecipes } from '../data/recipes';
import type { Day, Food, Goal, LoggedItem, Location, Meal, Recipe, SessionCode, SessionItem, Settings, Slot, Workout } from '../types';
import { SLOTS, SLOT_LABEL } from '../types';
import { moveSession, planFor, sessionInfo, setSession, TEMPLATES } from './calendar';
import { emptyDay, foodExcluded, makeMeal, recipeAllowed, uid } from './generator';
import { allMeals, itemsTotals, mealTotals, sum } from './nutrition';
import { available, equivalents, fits, impactBlocked, parseDose, placeFor, resolveSession, totalMinutes, type Resolved } from './training';
import { applyStock, type StockChange } from './chef';
import { askedDuration, applyPlan, comparePaces, complete, dailyOf, fr, frDate, GOAL_KINDS, kindOfGoal, knownInputs, mealTargets, planGoal } from './goals';

export const GOAL_LABEL: Record<Goal, string> = {
  seche: 'sèche', masse: 'prise de masse', recomposition: 'recomposition corporelle', maintien: 'maintien',
  force: 'force', endurance: 'endurance', mobilite: 'mobilité',
};

export type Action =
  | { type: 'create'; name: string; location: Location; items: SessionItem[]; date?: ISODate; weekday?: number }
  | { type: 'update'; code: string; name?: string; items?: SessionItem[]; added?: string[]; removed?: string[]; dropped?: string[] }
  // la séance d'un seul jour, complétée ou avec un exercice remplacé : le modèle enregistré ne change pas
  | { type: 'extend'; date: ISODate; code: string; items: SessionItem[]; added: string[]; removed: string[]; dropped?: string[] }
  | { type: 'delete'; code: string }
  | { type: 'session'; date: ISODate; code: SessionCode | null; location?: Location }
  | { type: 'move'; from: ISODate; to: ISODate }
  | { type: 'adjust'; date: ISODate; minutes?: number; fatigue?: number; exercises: { slot: number; exercise: string; sets: number; reps: string }[] }
  | { type: 'week'; week: (SessionCode | null)[] }
  | { type: 'meal'; date: ISODate; slot: Slot; recipe: string }
  | { type: 'recipe'; date: ISODate; recipe: Recipe }
  | { type: 'log'; date: ISODate; label: string; items: LoggedItem[]; slot?: Slot }
  | { type: 'equipment'; add: string[]; remove: string[] }
  | { type: 'goal'; goal: Goal; months?: number; weeks?: number; targetWeight?: number }
  | { type: 'stock'; changes: StockChange[] }
  | { type: 'like'; kind: 'exercise' | 'food' | 'recipe'; id: string; like: boolean }
  | { type: 'remember'; text: string }
  | { type: 'forget'; id: string };

export interface World { settings: Settings; days: Record<ISODate, Day>; workouts: Workout[]; foods: Record<string, Food>; today: ISODate }

const DATES = 14;
const WEEKDAYS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
const GOALS = Object.keys(GOAL_LABEL) as Goal[];
const isPlace = (l: unknown): l is Location => l === 'home' || l === 'gym';
const isRest = (c: unknown) => c === null || c === '' || c === 'aucune' || c === 'repos';
const isDate = (d: unknown, from: ISODate, to: ISODate): d is ISODate => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= from && d <= to;
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const isCode = (c: unknown, settings: Settings): c is SessionCode => typeof c === 'string' && (c in TEMPLATES || settings.sessions.some((s) => s.id === c));
const round1 = (v: number) => Math.round(v * 10) / 10;

export function dayPlace(world: World, date: ISODate): Location { return placeFor(planFor(date, world.settings).code, world.days[date], world.settings); }
function sessionOn(world: World, date: ISODate) {
  const code = planFor(date, world.settings).code;
  if (!code) return null;
  const location = dayPlace(world, date);
  return { code, location, list: resolveSession(code, location, date, world.settings, world.days[date]?.swaps, world.days[date]?.adjust) };
}
const catalogueFoods = (world: World) => Object.values(world.foods).filter((f) => !foodExcluded(f.id, world.foods, world.settings));

/** Résumé des tendances : performances, poids, apports. Aucune photo, aucun nom. */
function progression(world: World) {
  const { today } = world;
  const done = [...world.workouts].filter((w) => w.endedAt).sort((a, b) => b.startedAt - a.startedAt);
  const perf: Record<string, string[]> = {};
  for (const w of done.slice(0, 20)) {
    for (const x of w.exercises) {
      const sets = x.sets.filter((s) => s.done);
      if (!sets.length || (perf[x.exerciseId]?.length ?? 0) >= 4 || (!perf[x.exerciseId] && Object.keys(perf).length >= 15)) continue;
      (perf[x.exerciseId] ??= []).push(`${w.date} : ${sets.map((s) => `${s.reps ?? '?'}${s.load ? `×${s.load}kg` : ''}`).join(' ')}${w.rpe ? ` (RPE ${w.rpe})` : ''}`);
    }
  }
  const days = Object.values(world.days).filter((d) => d.date <= today).sort((a, b) => b.date.localeCompare(a.date));
  const eaten = days.filter((d) => diffDays(today, d.date) <= 14).map((d) => sum(allMeals(d).filter((m) => m.status === 'eaten').map((m) => mealTotals(m, world.foods)))).filter((t) => t.kcal > 0);
  return {
    seances: done.slice(0, 10).map((w) => ({ date: w.date, nom: w.name ?? sessionInfo(w.code, world.settings).short, lieu: w.location, difficulte: w.rpe, commentaire: w.comment?.slice(0, 120), seriesFaites: w.exercises.reduce((n, x) => n + x.sets.filter((s) => s.done).length, 0) })),
    performances: perf,
    poids: days.filter((d) => d.log.weight != null).slice(0, 8).map((d) => `${d.date} : ${d.log.weight} kg`),
    tourDeTaille: days.filter((d) => d.log.waist != null).slice(0, 4).map((d) => `${d.date} : ${d.log.waist} cm`),
    apportsMoyens: eaten.length ? { joursSuivis: eaten.length, kcal: Math.round(sum(eaten).kcal / eaten.length), proteines: Math.round(sum(eaten).p / eaten.length) } : null,
    formeRecente: days.filter((d) => diffDays(today, d.date) <= 7 && (d.log.energy || d.log.sleep || d.log.soreness)).map((d) => ({ date: d.date, energie: d.log.energy, sommeil: d.log.sleep, courbatures: d.log.soreness })),
  };
}

/** HIIT seulement pour un adulte non débutant, dont le questionnaire ne signale aucune contrainte. */
export const hiitAllowed = (s: Settings) => !impactBlocked(s) && !!s.profile && s.profile.age >= 18 && s.profile.level !== 'debutant';

/** Informations envoyées au modèle : le nécessaire, jamais le nom, l'e-mail ni les photos. */
export function buildContext(world: World, focus: ISODate) {
  const { settings, today } = world;
  const allowed = RECIPES.filter((r) => r.slot !== 'snack' && recipeAllowed(r, world.foods, settings));
  const code = sessionOn(world, focus)?.code;
  const options = (location: Location) => (code
    ? resolveSession(code, location, focus, settings).map((r) => ({ slot: r.slot, actuel: r.exercise.id, dose: r.dose, choix: r.options.map((o) => o.id) }))
    : []);
  const where = (equipment: string[]) => (!equipment.length ? 'partout' : EQUIPMENT.find((e) => e.id === equipment[0])?.place === 'gym' ? 'salle' : 'maison');
  const focusDay = world.days[focus];
  return {
    aujourdhui: today, jourConcerne: focus,
    // « samedi » → sa date : le modèle se trompe quand il doit la calculer
    prochainsJours: Object.fromEntries(Array.from({ length: 7 }, (_, i) => addDays(today, i + 1)).map((d) => [WEEKDAYS[(new Date(`${d}T12:00:00`).getDay() + 6) % 7], d])),
    creneaux: { breakfast: 'déjeuner, le matin', lunch: 'dîner, à midi', dinner: 'souper, le soir' },
    objectif: settings.profile?.goal ?? settings.cycles.at(-1)?.goal ?? 'maintien',
    objectifsPrecedents: settings.cycles.map((c) => `${c.start} : ${GOAL_LABEL[c.goal]}`),
    niveau: settings.profile?.level, minutesHabituelles: settings.profile?.minutes, budgetSemaine: settings.budgetWeek,
    questionnaire: settings.profile && {
      age: settings.profile.age, sexe: settings.profile.sex, lieux: settings.profile.place,
      joursDisponibles: settings.profile.trainingDays.map((d) => WEEKDAYS[d]), activite: settings.profile.activity,
      allergies: settings.profile.allergies, regime: settings.profile.diet, alimentsAimes: settings.profile.likedFoods,
      objectifPersonnel: settings.profile.customGoal, experience: settings.profile.experience, difficulte: settings.profile.difficulty,
      habitudes: settings.profile.habits, cuisineMinutes: settings.profile.cookMinutes, autreContrainte: settings.profile.medical,
    },
    contraintes: settings.profile?.constraints ?? [], noteSante: settings.medicalNote.slice(0, 400),
    memoire: settings.memory.map((m) => ({ id: m.id, texte: m.text })),
    retours: { exercicesAimes: settings.likedExercises, exercicesRefuses: settings.refusedExercises, repasFavoris: settings.favorites, repasRefuses: settings.refusedRecipes },
    materiel: {
      possede: EQUIPMENT.filter((e) => settings.equipment.includes(e.id)).map((e) => `${e.id} = ${e.name} (${e.place === 'home' ? 'maison' : 'salle'})`),
      nonDeclare: EQUIPMENT.filter((e) => !settings.equipment.includes(e.id)).map((e) => `${e.id} = ${e.name} (${e.place === 'home' ? 'maison' : 'salle'})`),
    },
    // ce qu'un achat rendrait faisable : sans cela, le modèle ne peut pas utiliser un matériel ajouté dans la même réponse
    debloques: Object.fromEntries(EQUIPMENT.filter((q) => !settings.equipment.includes(q.id)).map((q) => [q.id,
      EXERCISES.filter((e) => !available(e, settings) && available(e, { ...settings, equipment: [...settings.equipment, q.id] })).map((e) => e.id)] as const).filter(([, ids]) => ids.length)),
    // seuls les exercices réalisables avec le matériel et les contraintes actuelles
    exercices: EXERCISES.filter((e) => available(e, settings)).map((e) => `${e.id} | ${e.name} | ${e.muscles.map((m) => MUSCLE_LABEL[m]).join(', ')} | ${where(e.equipment)}${e.mobility ? ' | mobilité' : ''}`),
    seancesEnregistrees: settings.sessions.map((s) => ({ code: s.id, nom: s.name, lieu: s.location, exercices: s.items.map((i) => `${i.exercise} ${i.sets}×${i.reps}`) })),
    modeles: Object.fromEntries(Object.entries(TEMPLATES).map(([k, v]) => [k, v.title])),
    calendrier: Array.from({ length: DATES }, (_, i) => addDays(today, i)).map((date) => ({
      date, jour: WEEKDAYS[(new Date(`${date}T12:00:00`).getDay() + 6) % 7], seance: planFor(date, settings).code, info: planFor(date, settings).label, lieu: dayPlace(world, date),
      repas: Object.fromEntries(SLOTS.map((s) => [s, world.days[date]?.meals[s]?.recipeId ?? null])),
    })),
    seanceDuJour: code ? { code, maison: options('home'), salle: options('gym') } : null,
    journalDuJour: focusDay ? { pris: allMeals(focusDay).filter((m) => m.status === 'eaten').map((m) => `${m.name} (${Math.round(mealTotals(m, world.foods).kcal)} kcal)`) } : null,
    hiitAutorise: hiitAllowed(settings),
    // ce que le serveur applique aux fiches trouvées dans la bibliothèque
    profilSecurite: { contraintes: settings.profile?.constraints ?? [], medical: impactBlocked(settings), niveau: settings.profile?.level, equipement: settings.equipment, refuses: [...settings.avoid, ...settings.refusedExercises] },
    planNutritionnel: settings.goalPlan && { objectif: GOAL_KINDS[settings.goalPlan.kind].label, depuis: settings.goalPlan.start, fin: settings.goalPlan.end, kgParSemaine: settings.goalPlan.weeklyKg, priorites: settings.goalPlan.inputs.priorities },
    comparaisonDesDurees: settings.goalPlan && comparePaces({ ...settings.goalPlan.inputs, start: today }).map((x) => ({ mois: x.months, kcal: x.plan.kcal, kgParSemaine: x.plan.weeklyKg })),
    stock: Object.fromEntries(Object.entries(settings.pantry).filter(([id]) => world.foods[id])),
    nutrition: { kcal: settings.daily.kcal, proteines: [settings.daily.proteinMin, settings.daily.proteinMax], glucides: settings.daily.carbs, lipides: settings.daily.fat },
    recettes: Object.fromEntries(SLOTS.map((s) => [s, allowed.filter((r) => r.slot === s).map((r) => {
      const t = mealTotals(makeMeal(r, settings, world.foods), world.foods); // valeurs calculées pour les portions de ce profil
      return `${r.id} = ${r.name} (${Math.round(t.kcal)} kcal, ${Math.round(t.p)} g prot, ${r.prep + r.cook} min)`;
    })])),
    aliments: catalogueFoods(world).map((f) => `${f.id}${f.unit === 'g' ? '' : ` (${f.unit})`}`),
    progression: progression(world),
  };
}

/**
 * Remet en forme les écarts observés chez le modèle, sans rien deviner sur le fond : type oublié mais évident
 * d'après les champs, « 3×10 » au lieu de « 10 », nom d'exercice à la place de son identifiant.
 */
export function tidy(raw: unknown): any {
  const item = unwrap(raw);
  if (!item || typeof item !== 'object') return item;
  const has = (k: string) => Array.isArray(item[k]) && item[k].length > 0;
  const type = item.type ?? (Array.isArray(item.week) ? 'week' : has('add') || has('remove') ? 'equipment' : item.goal ? 'goal'
    : typeof item.recipe === 'string' ? 'meal' : item.from && item.to ? 'move' : item.name && has('exercises') ? 'create'
      : has('exercises') ? 'adjust' : 'code' in item ? 'session' : undefined);
  const exercises = Array.isArray(item.exercises) ? item.exercises.map((x: any) => ({
    ...x, exercise: EXERCISE_BY_ID[x?.exercise] ? x.exercise : EXERCISES.find((e) => e.name === x?.exercise)?.id ?? x?.exercise,
    reps: String(x?.reps ?? '').replace(/^\s*\d\s*[×x]\s*/, '').replace(/\s*(par|de chaque) (côté|jambe|bras)\s*$/i, ''),
  })) : item.exercises;
  return { ...item, type, exercises };
}

const REPS = /^[\d–\- ]{1,7}( s| min)?$/;
const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
/** Plafond de sécurité contre une réponse aberrante, bien au-delà d'une séance réelle. */
const MAX_ITEMS = 20;
/** Exercices réalisables avec le matériel et les contraintes, à cet endroit, sans doublon. */
function cleanItems(raw: unknown, location: Location, settings: Settings): SessionItem[] {
  const seen = new Set<string>();
  return (Array.isArray(raw) ? raw.slice(0, MAX_ITEMS) : []).flatMap((x: any) => {
    let ex = EXERCISE_BY_ID[x?.exercise];
    // exercice de l'autre lieu (haltères de la maison dans une séance en salle) : même geste, au bon endroit
    if (ex && available(ex, settings) && !fits(ex, location)) ex = equivalents(ex, location, settings).find((other) => !seen.has(other.id)) ?? ex;
    // ni deux fois la même fiche, ni le même exercice sous un autre identifiant
    const twin = ex && plain(ex.name);
    if (!ex || seen.has(ex.id) || seen.has(twin!) || !available(ex, settings) || !fits(ex, location)) return [];
    seen.add(ex.id).add(twin!);
    const dose = parseDose(ex.dose);
    const sets = Math.round(Number(x.sets)) || dose.sets;
    // le format doit correspondre à l'exercice : une durée pour un effort chronométré, jamais de minutes pour des répétitions
    const reps = REPS.test(x.reps) && (ex.timed ? /[sn]$/.test(String(x.reps)) : !/min/.test(String(x.reps))) ? String(x.reps) : dose.reps;
    const seconds = Number(x.rest) > 0 && Number(x.rest) < 10 ? Number(x.rest) * 60 : Number(x.rest); // « 2 » veut dire 2 minutes
    const rest = seconds >= 0 && seconds <= 300 && x.rest != null ? Math.round(seconds) : undefined;
    return [{ exercise: ex.id, sets: Math.min(8, Math.max(1, sets)), reps, rest, load: text(x.load, 30) || undefined }];
  });
}

const asItem = (r: Resolved): SessionItem => ({ exercise: r.exercise.id, sets: r.sets, reps: r.reps, rest: r.exercise.rest });

/**
 * « Ajoute deux exercices », « remplace celui-ci » : le modèle ne donne que les nouveaux, l'application garde le reste
 * à l'identique. Avec une date, le changement vaut pour ce jour ; avec un code seul, pour la séance enregistrée.
 */
function amend(a: any, out: Action[], world: World, settings: Settings, focus: ISODate): void {
  const { today } = world;
  const wantedDate = isDate(a.date, today, addDays(today, 370)) ? a.date : undefined;
  const durable = !wantedDate && settings.sessions.find((s) => s.id === a.code);
  const date = wantedDate ?? focus;
  const code = durable ? durable.id : planFor(date, settings).code;
  // ajout à une séance proposée dans la même réponse : on complète cette proposition
  const created = out.find((x): x is Extract<Action, { type: 'create' }> => x.type === 'create' && (!wantedDate || x.date === wantedDate));
  const earlier = out.find((x) => (x.type === 'extend' && x.date === date) || (x.type === 'update' && x.code === code && x.items)) as Extract<Action, { type: 'extend' | 'update' }> | undefined;
  const saved = settings.sessions.find((s) => s.id === code);
  if (!created && !code) return;
  const location = created?.location ?? (durable || undefined)?.location ?? dayPlace(world, date);
  const day = world.days[date];
  const shown = !created && !durable ? resolveSession(code!, location, date, settings, day?.swaps, day?.adjust) : [];
  const adjust = day?.adjust?.code === code ? day?.adjust : undefined;
  // la liste de départ : ce qui est enregistré ; un modèle PULSE ou un jour déjà réduit : ce qui est affiché
  const base = created?.items ?? earlier?.items ?? (durable ? durable.items : saved && !adjust?.exercises?.length ? adjust?.items ?? saved.items : shown.map(asItem));
  const items = [...base];
  const names = new Set([...items.map((i) => i.exercise), ...shown.map((r) => r.exercise.id)].map((id) => plain(exerciseOf(id).name)));
  const fresh = cleanItems(a.exercises, location, settings).filter((i) => !names.has(plain(exerciseOf(i.exercise).name)));
  const added: string[] = [], removed: string[] = [];
  if (a.type === 'replace') {
    let at = items.findIndex((i) => i.exercise === a.from || exerciseOf(i.exercise).name === a.from);
    // l'exercice affiché peut être un équivalent de celui enregistré pour l'autre lieu
    if (at < 0) at = shown.find((r) => r.exercise.id === a.from || r.exercise.name === a.from)?.slot ?? -1;
    const next = fresh[0];
    if (at < 0 || !next || !items[at]) return;
    removed.push(items[at].exercise);
    items[at] = { ...next, sets: Math.round(Number(a.exercises?.[0]?.sets)) ? next.sets : items[at].sets };
    added.push(next.exercise);
  } else {
    for (const next of fresh.slice(0, MAX_ITEMS - items.length)) { items.push(next); added.push(next.exercise); }
    if (!added.length) return;
  }
  if (created) { created.items = items; return; }
  if (earlier) { earlier.items = items; earlier.added = [...(earlier.added ?? []), ...added]; earlier.removed = [...(earlier.removed ?? []), ...removed]; return; }
  if (durable) out.push({ type: 'update', code: durable.id, items, added, removed });
  else if (saved) out.push({ type: 'extend', date, code: saved.id, items, added, removed });
  // un modèle PULSE ne se modifie pas : la version complétée devient une séance à part pour ce jour
  else out.push({ type: 'create', name: `${sessionInfo(code!, settings).short} (ajustée)`, location, items, date });
}

/** Rejette toute proposition hors catalogue, hors dates, ou contraire aux règles de la personne. */
const fmtG = (v: number) => Math.round(v);
/** La durée dite par la personne prime sur celle que le modèle a transmise ou convertie. */
export function withDuration(actions: Action[], sentence: string): Action[] {
  const asked = askedDuration(sentence);
  return asked ? actions.map((a) => (a.type === 'goal' ? { ...a, months: undefined, weeks: undefined, ...asked } : a)) : actions;
}
const SPORT: Action['type'][] = ['create', 'update', 'delete', 'session', 'move', 'adjust', 'extend', 'week'];
/** Avec un changement d'objectif, le programme sportif n'est qu'une option tant que la personne n'en parle pas. */
export const optionalWithGoal = (action: Action, all: Action[], sentence: string) =>
  SPORT.includes(action.type) && all.some((a) => a.type === 'goal') && !/séance|programme|entra[iî]n|muscu|exercice|sport/i.test(sentence);

/** Le modèle recopie parfois l’unité avec l’identifiant : « oeuf (piece) ». */
const foodId = (value: unknown) => String(value ?? '').split(' ')[0];

export function validate(raw: unknown, world: World, focus: ISODate = world.today): Action[] {
  if (!Array.isArray(raw)) return [];
  const { settings, today } = world;
  const out: Action[] = [];
  const future = (d: unknown): d is ISODate => isDate(d, today, addDays(today, 370));
  const equipmentAfter = new Set(settings.equipment);
  let now = settings;
  for (const item of (raw.slice(0, 60) as any[]).map(tidy)) {
    // le modèle oublie parfois la date du jour concerné, ou met les exercices dans « session »
    const a = item && ['session', 'adjust', 'meal', 'log', 'recipe'].includes(item.type) && !item.date ? { ...item, date: focus } : item;
    if (a?.type === 'session' && Array.isArray(a.exercises) && a.exercises.length) a.type = 'adjust';
    // « adjust » qui reprend toute la séance avec des exercices en plus : c'est un ajout
    if (a?.type === 'adjust' && future(a.date) && Array.isArray(a.exercises)) {
      const current = sessionOn({ ...world, settings: now }, a.date)?.list.map((r) => r.exercise.id) ?? [];
      const asked = a.exercises.map((x: any) => x?.exercise);
      if (current.length && asked.length > current.length && current.every((id) => asked.includes(id))) {
        a.type = 'add';
        a.exercises = a.exercises.filter((x: any) => !current.includes(x?.exercise));
      }
    }
    if (a?.type === 'add' || a?.type === 'replace') { amend(a, out, world, now, focus); continue; }
    if (a?.type === 'equipment') {
      const known = (list: unknown) => (Array.isArray(list) ? list.filter((id): id is string => EQUIPMENT.some((e) => e.id === id)) : []);
      const add = known(a.add).filter((id) => !equipmentAfter.has(id)), remove = known(a.remove).filter((id) => equipmentAfter.has(id));
      if (!add.length && !remove.length) continue;
      add.forEach((id) => equipmentAfter.add(id));
      remove.forEach((id) => equipmentAfter.delete(id));
      now = { ...now, equipment: [...equipmentAfter] }; // les séances de la même réponse peuvent s'en servir
      out.push({ type: 'equipment', add, remove });
    } else if (a?.type === 'create') {
      const location = isPlace(a.location) ? a.location : settings.defaultLocation;
      const items = cleanItems(a.exercises, location, now);
      const name = text(a.name, 40);
      const weekday = a.weekday != null && Number.isInteger(Number(a.weekday)) && Number(a.weekday) >= 0 && Number(a.weekday) <= 6 ? Number(a.weekday) : undefined;
      if (name && items.length) out.push({ type: 'create', name, location, items, date: future(a.date) ? a.date : undefined, weekday });
    } else if (a?.type === 'update' || a?.type === 'delete') {
      const saved = settings.sessions.find((s) => s.id === a.code);
      if (!saved) continue;
      if (a.type === 'delete') { out.push({ type: 'delete', code: saved.id }); continue; }
      const items = cleanItems(a.exercises, saved.location, now);
      const name = text(a.name, 40);
      if (items.length || name) out.push({ type: 'update', code: saved.id, name: name || undefined, items: items.length ? items : undefined });
    } else if (a?.type === 'session' && future(a.date) && (isCode(a.code ?? a.name, settings) || isRest(a.code ?? a.name))) {
      const code = a.code ?? a.name; // « aucune » arrive parfois dans « name »
      out.push({ type: 'session', date: a.date, code: isCode(code, settings) ? code : null, location: isPlace(a.location) ? a.location : undefined });
    } else if (a?.type === 'move' && future(a.from) && future(a.to) && a.from !== a.to && planFor(a.from, settings).code) {
      out.push({ type: 'move', from: a.from, to: a.to });
      if (isPlace(a.location)) out.push({ type: 'session', date: a.to, code: planFor(a.from, settings).code, location: a.location });
    } else if (a?.type === 'adjust' && future(a.date)) {
      const code = isCode(a.code, settings) ? a.code : planFor(a.date, settings).code;
      if (!code) continue;
      const location = isPlace(a.location) ? a.location : dayPlace(world, a.date);
      // changer de séance ou de lieu est une proposition à part, affichée comme telle
      if (code !== planFor(a.date, settings).code || location !== dayPlace(world, a.date)) out.push({ type: 'session', date: a.date, code, location });
      const full = resolveSession(code, location, a.date, now);
      const taken = new Set<string>();
      const exercises = (Array.isArray(a.exercises) ? a.exercises : []).flatMap((x: any) => {
        const slot = full.find((r) => r.slot === x?.slot && r.options.some((o) => o.id === x.exercise)) ?? full.find((r) => r.options.some((o) => o.id === x?.exercise));
        const sets = Math.round(Number(x?.sets));
        const reps = String(x?.reps ?? '');
        if (!slot || taken.has(x.exercise) || !(sets >= 1 && sets <= 8) || !REPS.test(reps)) return [];
        taken.add(x.exercise);
        return [{ slot: slot.slot, exercise: x.exercise as string, sets, reps }];
      });
      const minutes = Number(a.minutes) >= 10 && Number(a.minutes) <= 180 ? Math.round(a.minutes) : undefined;
      // avec une liste d'exercices, pas de coupe automatique en plus : un dépassement est montré et se choisit
      if (exercises.length || minutes) out.push({ type: 'adjust', date: a.date, minutes: exercises.length ? undefined : minutes, exercises });
    } else if (a?.type === 'week' && Array.isArray(a.week) && a.week.length === 7 && a.week.every((c: unknown) => isRest(c) || isCode(c, settings))
      // jamais plus de séances que la personne n'a de jours disponibles
      && !(settings.profile && a.week.filter((c: unknown) => !isRest(c)).length > settings.profile.trainingDays.length)) {
      out.push({ type: 'week', week: a.week.map((c: string) => (isCode(c, settings) ? c : null)) });
    } else if (a?.type === 'meal' && future(a.date) && SLOTS.includes(a.slot)) {
      const recipe = RECIPE_BY_ID[a.recipe];
      const current = world.days[a.date]?.meals[a.slot as Slot];
      if (recipe && recipe.slot === a.slot && recipeAllowed(recipe, world.foods, settings) && !(current && (current.locked || current.status !== 'planned'))) {
        out.push({ type: 'meal', date: a.date, slot: a.slot, recipe: recipe.id });
      }
    } else if (a?.type === 'recipe' && future(a.date) && SLOTS.includes(a.slot)) {
      const current = world.days[a.date]?.meals[a.slot as Slot];
      const list = Array.isArray(a.ingredients) ? a.ingredients.slice(0, 10) : [];
      const items = list.flatMap((x: any) => {
        const food = world.foods[foodId(x?.food)];
        const qty = Number(x?.qty);
        return food && !foodExcluded(food.id, world.foods, settings) && qty > 0 && qty <= (food.unit === 'piece' ? 8 : 600) ? [{ food: food.id, qty: Math.round(qty), role: 'fixed' as const }] : [];
      });
      const name = text(a.name, 60);
      const steps = (Array.isArray(a.steps) ? a.steps : []).map((s: unknown) => text(s, 200)).filter(Boolean).slice(0, 6);
      // un seul ingrédient refusé et la recette entière est écartée
      if (!name || !items.length || items.length !== list.length || (current && (current.locked || current.status !== 'planned'))) continue;
      const recipe: Recipe = { id: `r-${uid()}`, name, slot: a.slot, protein: world.foods[items[0].food].family ?? 'autre', prep: 10, cook: 15, items, sauce: 'none', steps, economic: '', quick: '' };
      if (recipeAllowed(recipe, world.foods, settings)) out.push({ type: 'recipe', date: a.date, recipe });
    } else if (a?.type === 'log' && isDate(a.date, addDays(today, -30), today) && Array.isArray(a.items)) {
      // les valeurs pour 100 g ont été jointes par le serveur depuis une base : sans elles, rien n'est enregistré
      const items: LoggedItem[] = a.items.slice(0, 15).flatMap((x: any) => {
        const grams = Number(x?.grams);
        if (!(grams > 0 && grams <= 3000) || !(Number(x.kcal) >= 0 && Number(x.kcal) <= 900) || !text(x.name, 80) || !text(x.source, 40)) return [];
        return [{ name: text(x.name, 80), grams: Math.round(grams), kcal: Number(x.kcal), p: Number(x.p) || 0, c: Number(x.c) || 0, f: Number(x.f) || 0, fib: x.fib == null ? null : Number(x.fib), source: text(x.source, 40), approx: x.approx !== false }];
      });
      if (items.length) out.push({ type: 'log', date: a.date, label: text(a.label, 60) || items.map((i) => i.name).join(', ').slice(0, 60), items, slot: SLOTS.includes(a.slot) ? a.slot : undefined });
    } else if (a?.type === 'goal' && GOALS.includes(a.goal)) {
      const months = Number(a.months) >= 1 && Number(a.months) <= 24 ? Math.round(Number(a.months)) : undefined;
      const weeks = !months && Number(a.weeks) >= 2 && Number(a.weeks) <= 104 ? Math.round(Number(a.weeks)) : undefined;
      const targetWeight = Number(a.targetWeight) >= 35 && Number(a.targetWeight) <= 300 ? Number(a.targetWeight) : undefined;
      // le même objectif n'est repris que si la durée ou le poids cible changent
      if (a.goal !== (settings.profile?.goal ?? settings.cycles.at(-1)?.goal) || months || weeks || targetWeight) out.push({ type: 'goal', goal: a.goal, months, weeks, targetWeight });
    } else if (a?.type === 'stock' && Array.isArray(a.stock)) {
      const changes = a.stock.flatMap((x: any): StockChange[] => {
        const op = ['add', 'set', 'remove'].includes(x?.op) ? x.op as StockChange['op'] : null;
        const qty = Number(x?.qty);
        if (!op || !Object.hasOwn(world.foods, foodId(x.food)) || (op !== 'remove' && !(qty > 0 && qty <= 20000))) return [];
        return [{ op, food: foodId(x.food), qty: op === 'remove' ? undefined : qty }];
      });
      if (changes.length) out.push({ type: 'stock', changes });
    } else if (a?.type === 'like' && typeof a.like === 'boolean'
      && ((a.kind === 'exercise' && EXERCISE_BY_ID[a.id]) || (a.kind === 'food' && world.foods[foodId(a.id)]) || (a.kind === 'recipe' && RECIPE_BY_ID[a.id]))) {
      out.push({ type: 'like', kind: a.kind, id: a.id, like: a.like });
    } else if (a?.type === 'like' && typeof a.like === 'boolean' && text(a.name, 60)) {
      // hors catalogue (« burpees ») : on le retient en clair plutôt que de le perdre
      const note = `${a.like ? 'Aime' : 'N’aime pas'} : ${text(a.name, 60)}`;
      if (!settings.memory.some((m) => m.text === note)) out.push({ type: 'remember', text: note });
    } else if (a?.type === 'remember' && text(a.text, 200) && !settings.memory.some((m) => m.text === text(a.text, 200))) {
      out.push({ type: 'remember', text: text(a.text, 200) });
    } else if (a?.type === 'forget' && settings.memory.some((m) => m.id === a.id)) {
      out.push({ type: 'forget', id: a.id });
    }
  }
  return out;
}

const ASKED: [RegExp, string, (e: Exercise) => boolean][] = [
  [/jambes?/, 'jambes', (e) => ['quadriceps', 'ischios', 'fessiers', 'mollets'].includes(e.muscles[0]) && PATTERN[e.id] !== 'cardio'],
  [/\bbras\b/, 'bras', (e) => ['biceps', 'triceps'].includes(e.muscles[0])],
  [/\bpecs?\b|pectoraux/, 'pectoraux', (e) => e.muscles[0] === 'pectoraux'],
  [/\bdos\b/, 'dos', (e) => e.muscles[0] === 'dos' && PATTERN[e.id] !== 'cardio'],
  [/\bbiceps\b/, 'biceps', (e) => e.muscles.includes('biceps')],
  [/\btriceps\b/, 'triceps', (e) => e.muscles.includes('triceps')],
  [/epaules?/, 'épaules', (e) => e.muscles.some((m) => m === 'epaules' || m === 'arriere-epaules')],
  [/\babdos?\b|abdominaux|gainage/, 'abdominaux', (e) => e.muscles.some((m) => m === 'abdos' || m === 'obliques')],
  [/cardio/, 'cardio', (e) => PATTERN[e.id] === 'cardio' || !!e.impact],
];
/** Mouvements qui demandent le plus : à placer avant l'isolation et le gainage. */
const COMPOUND = new Set(['squat', 'fente', 'charniere', 'poussee', 'pousseeV', 'tirageV', 'tirageH', 'developpe']);
// à plat, incliné ou décliné : des angles complémentaires, pas un doublon
const angle = (e: Exercise) => plain(e.name).match(/inclin|declin/)?.[0] ?? '';
const count = (n: number, word: string) => `${n} ${word}${n > 1 ? 's' : ''}`;
/**
 * Vérifie une proposition de séance face à la demande, avant que la personne l'accepte. Ne coûte aucun appel.
 * Signale, sans rien corriger en silence : couverture, doublons, ordre, volume, durée et récupération.
 */
export function review(message: string, raw: unknown, actions: Action[], world?: World, focus?: ISODate): string[] {
  const sessions = actions.flatMap((a) => {
    const items = a.type === 'create' || a.type === 'update' || a.type === 'extend' ? a.items ?? [] : a.type === 'adjust' ? a.exercises : [];
    return items.length ? [{ items, added: a.type === 'extend' || a.type === 'update' ? a.added : undefined, date: 'date' in a ? a.date : undefined }] : [];
  });
  if (!sessions.length) return [];
  const notes: string[] = [];
  const found = sessions.flatMap((s) => s.items).map((i) => exerciseOf(i.exercise));
  const asked = plain(message).replace(/\b(pas|sans|sauf|evite[rz]?)( de| d| les| le| la)? [a-z]+/g, ' ');
  const groups = ASKED.filter(([word]) => word.test(asked));
  const missing = groups.filter(([, , works]) => !found.some(works)).map(([, label]) => label);
  if (missing.length) notes.push(`Demandé mais absent de la proposition : ${missing.join(', ')}.`);
  const wanted = (Array.isArray(raw) ? raw.map(tidy) : []).flatMap((a: any) => (['create', 'update', 'adjust', 'add', 'replace'].includes(a?.type) && Array.isArray(a.exercises) ? a.exercises : []));
  // ce que le modèle voulait et qui n'est pas dans la proposition : remplacé par un équivalent ou écarté, dans les deux cas on le dit
  const kept = new Set(sessions.flatMap((s) => s.items).map((i) => i.exercise));
  const lost = [...new Set(wanted.map((x: any) => String(x.exercise)).filter((id) => !kept.has(id)))].map((id) => exerciseOf(id).name);
  if (lost.length) notes.push(`Proposé par le modèle mais remplacé ou écarté (matériel, lieu, contrainte ou doublon) : ${lost.join(', ')}.`);
  const minutes = askedMinutes(message);
  const number = Number(asked.match(/(\d{1,2}) (autres? |nouveaux? )?exercices?/)?.[1]);
  const adding = /\b(ajoute|ajouter|rajoute|encore|complete)\b/.test(asked);
  for (const { items, added, date } of sessions) {
    // avec le repos proposé, pas celui de la fiche : c'est lui qui sera appliqué
    const list = items.map((i) => { const e = exerciseOf(i.exercise); const rest = (i as SessionItem).rest; return { exercise: rest == null ? e : { ...e, rest }, sets: i.sets, reps: i.reps }; });
    const got = adding && added ? added.length : items.length;
    if (number && sessions.length === 1 && got !== number) notes.push(`${count(number, 'exercice')} demandés, ${got} proposés.`);
    const length = totalMinutes(list);
    if (minutes && length > minutes) notes.push(`Séance d’environ ${length} min, échauffement compris, pour ${minutes} min demandées : retire un exercice ou des séries.`);
    else if (minutes && length < minutes * 0.75) notes.push(`Séance d’environ ${length} min seulement, échauffement compris, pour ${minutes} min demandées.`);
    if (items.length < 2) continue;
    // une séance longue mérite mieux qu'un seul exercice pour un grand groupe demandé
    if (length >= 40) {
      const thin = groups.filter(([, label, works]) => label !== 'cardio' && list.filter((x) => works(x.exercise)).length === 1).map(([, label]) => label);
      if (thin.length) notes.push(`Un seul exercice pour : ${thin.join(', ')}.`);
    }
    const close = list.flatMap((x, i) => list.slice(i + 1).filter((y) => PATTERN[x.exercise.id] && PATTERN[x.exercise.id] === PATTERN[y.exercise.id]
      && x.exercise.muscles[0] === y.exercise.muscles[0] && x.exercise.equipment[0] === y.exercise.equipment[0] && angle(x.exercise) === angle(y.exercise)).map((y) => `${x.exercise.name} / ${y.exercise.name}`));
    if (close.length) notes.push(`Mouvements très proches : ${close.join(' ; ')}.`);
    const firstCore = list.findIndex((x) => x.exercise.muscles[0] === 'abdos' || x.exercise.muscles[0] === 'obliques');
    if (firstCore >= 0 && list.slice(firstCore + 1).some((x) => COMPOUND.has(PATTERN[x.exercise.id] ?? ''))) notes.push('Ordre à revoir : du gainage précède un grand mouvement.');
    const volume = new Map<string, number>();
    for (const x of list) {
      const label = PATTERN[x.exercise.id] === 'cardio' || !x.exercise.muscles[0] ? null : MUSCLE_LABEL[x.exercise.muscles[0]];
      if (label) volume.set(label, (volume.get(label) ?? 0) + x.sets);
    }
    if (volume.size > 1) notes.push(`Séries par muscle : ${[...volume].map(([m, n]) => `${m.toLowerCase()} ${n}`).join(' · ')}.`);
    const heavy = [...volume].filter(([, n]) => n > 12).map(([m]) => m.toLowerCase());
    if (heavy.length) notes.push(`Volume élevé pour une seule séance : ${heavy.join(', ')}.`);
    // récupération : ce qui a été réellement fait la veille ou le jour même
    const when = date ?? focus;
    if (world && when) {
      const recent = new Set(world.workouts.filter((w) => w.endedAt && diffDays(when, w.date) >= 0 && diffDays(when, w.date) <= 1)
        .flatMap((w) => w.exercises.filter((x) => x.sets.filter((s) => s.done).length >= 3).map((x) => exerciseOf(x.exerciseId).muscles[0])));
      const again = [...new Set(list.map((x) => x.exercise.muscles[0]).filter((m) => m && recent.has(m)))].map((m) => MUSCLE_LABEL[m].toLowerCase());
      if (again.length) notes.push(`Déjà travaillé depuis moins de 48 h : ${again.join(', ')}.`);
    }
  }
  return notes;
}

/** Durée annoncée dans la demande, en minutes. C'est un maximum. */
export function askedMinutes(message: string): number | undefined {
  const t = plain(message);
  const hours = t.match(/\b([123]) ?h(?:eures?)? ?(\d{2})?\b/);
  const minutes = hours ? Number(hours[1]) * 60 + Number(hours[2] ?? 0)
    : /demi heure/.test(t) ? 30 : /\bune heure et quart\b/.test(t) ? 75 : /\bune heure et demie\b/.test(t) ? 90 : /\bune heure\b/.test(t) ? 60
      : Number(t.match(/\b(\d{2,3}) ?(?:min|mn)/)?.[1]);
  return minutes >= 10 && minutes <= 240 ? minutes : undefined;
}
const sessionItems = (a: Action): SessionItem[] | undefined => (a.type === 'create' || a.type === 'update' || a.type === 'extend' ? a.items : a.type === 'adjust' ? a.exercises : undefined);
const itemsMinutes = (items: SessionItem[]) => totalMinutes(items.map((i) => { const e = exerciseOf(i.exercise); return { exercise: i.rest == null ? e : { ...e, rest: i.rest }, sets: i.sets, reps: i.reps }; }));
/** Durée complète de la séance telle que l'application l'afficherait après acceptation. */
export function proposalMinutes(action: Action, world: World): number | undefined {
  if (action.type === 'adjust') {
    const after = apply([action], world);
    const code = planFor(action.date, after.settings).code;
    return code ? totalMinutes(resolveSession(code, dayPlace(world, action.date), action.date, after.settings, {}, after.days[action.date]?.adjust)) : undefined;
  }
  const items = sessionItems(action);
  return items?.length ? itemsMinutes(items) : undefined;
}
export interface Choice { label: string; action: Action; minutes: number }
/** Quand une séance dépasse la limite : les façons d'y tenir, puis la garder telle quelle. Rien n'est coupé sans choix. */
export function choices(action: Action, limit: number, world: World): Choice[] {
  const proposed = sessionItems(action);
  if (!proposed?.length) return [];
  // le modèle réduit parfois tout seul à 1 série pour rentrer dans le temps : ce n'est pas à lui d'en décider.
  // On repart d'un dosage normal (2 séries), et la version à 1 série devient l'un des choix.
  const items = proposed.map((i) => (/ min$/.test(i.reps) ? i : { ...i, sets: Math.max(i.sets, 2) }));
  const withItems = (next: SessionItem[], dropped: string[] = []): Action => (action.type === 'adjust'
    ? { ...action, exercises: next.map((n) => ({ ...(n as typeof action.exercises[number]) })) }
    : { ...(action as Extract<Action, { type: 'create' | 'update' | 'extend' }>), items: next, ...(dropped.length ? { dropped } : {}) }) as Action;
  const full = withItems(items);
  const length = proposalMinutes(full, world);
  if (!length || length <= limit) return [];
  const out: Choice[] = [];
  // 1. tout garder, avec moins de séries, des repos plus courts et des durées réduites (au plus loin : 1 série, 30 s)
  const rests = action.type !== 'adjust';
  for (const [sets, rest] of [[3, 60], [2, 60], [2, 45], [1, 45], [1, 30]]) {
    let next = items.map((i) => ({ ...i, sets: Math.min(i.sets, sets), ...(rests ? { rest: Math.min(i.rest ?? exerciseOf(i.exercise).rest, rest) } : {}) }));
    while (itemsMinutes(next) > limit) {
      const longest = next.filter((i) => / min$/.test(i.reps) && parseInt(i.reps, 10) > 5).sort((a, b) => parseInt(b.reps, 10) - parseInt(a.reps, 10))[0];
      if (!longest) break;
      next = next.map((i) => (i === longest ? { ...i, reps: `${parseInt(i.reps, 10) - 1} min` } : i));
    }
    const candidate = withItems(next);
    const minutes = proposalMinutes(candidate, world)!;
    if (minutes <= limit) {
      out.push({ label: `Garder les ${items.length} exercices : ${sets} série${sets > 1 ? 's' : ''} maximum${rests ? `, repos ${rest} s maximum` : ''} (${minutes} min)`, action: candidate, minutes });
      break;
    }
  }
  // 2. mêmes séries et repos, moins d'exercices : les derniers partent
  for (let n = items.length - 1; n >= 1; n--) {
    const gone = items.slice(n).map((i) => exerciseOf(i.exercise).name);
    const candidate = withItems(items.slice(0, n), gone);
    const minutes = proposalMinutes(candidate, world)!;
    if (minutes <= limit) {
      out.push({ label: `Retirer ${gone.join(', ')} : ${n} exercice${n > 1 ? 's' : ''} sans changer les séries (${minutes} min)`, action: candidate, minutes });
      break;
    }
  }
  out.push({ label: `Garder la séance entière${items.some((i, n) => i.sets !== proposed[n].sets) ? ' avec 2 séries minimum' : ''} : ${length} min, au-delà des ${limit} min demandées`, action: full, minutes: length });
  return out;
}

/** Totaux d'un repas décrit, à partir des valeurs pour 100 g et des quantités. */
export function logMeal(label: string, items: LoggedItem[], id = uid()): Meal {
  const total = (k: 'kcal' | 'p' | 'c' | 'f') => round1(items.reduce((n, i) => n + (i[k] * i.grams) / 100, 0));
  return {
    uid: id, recipeId: null, name: label, items: [], sauce: 'none', locked: false, status: 'eaten',
    manual: {
      quantity: items.map((i) => `${i.name} ${i.grams} g`).join(', '), kcal: Math.round(total('kcal')), p: total('p'), c: total('c'), f: total('f'),
      fib: items.every((i) => i.fib != null) ? round1(items.reduce((n, i) => n + (i.fib! * i.grams) / 100, 0)) : null,
      estimated: items.some((i) => i.approx), items,
    },
  };
}

/** Calcul complet quand les données physiques sont connues (questionnaire ou « Mes objectifs »). */
export function goalPlanFor(goal: Goal, settings: Settings, today: ISODate, change: { months?: number; weeks?: number; targetWeight?: number } = {}) {
  const inputs = { ...knownInputs(settings, today), kind: kindOfGoal(goal) };
  inputs.end = change.months ? monthsLater(today, change.months) : change.weeks ? addDays(today, change.weeks * 7) : undefined;
  inputs.targetWeight = change.targetWeight;
  inputs.pace = undefined;
  return complete(inputs) ? planGoal(inputs) : null;
}
/** Nouveaux repères : moteur d'objectifs, ou à défaut un écart simple appliqué aux repères actuels. */
export function goalTargets(goal: Goal, settings: Settings, today: ISODate): Pick<Settings, 'daily' | 'targets'> {
  const plan = goalPlanFor(goal, settings, today);
  if (plan) return { daily: dailyOf(plan), targets: mealTargets(plan.kcal, plan.protein) };
  const offset: Partial<Record<Goal, number>> = { seche: -400, recomposition: -150, masse: 300 };
  const previous = settings.cycles.at(-1)?.goal ?? 'maintien';
  const delta = (offset[goal] ?? 0) - (offset[previous] ?? 0);
  const kcal = Math.max(1500, settings.daily.kcal + delta);
  const scale = kcal / settings.daily.kcal;
  const meal = ([k, p]: [number, number]): [number, number] => [Math.round(k * scale / 10) * 10, p];
  return {
    daily: { ...settings.daily, kcal, carbs: Math.max(100, Math.round((settings.daily.carbs + (kcal - settings.daily.kcal) / 4) / 5) * 5) },
    targets: { breakfast: meal(settings.targets.breakfast), lunch: meal(settings.targets.lunch), dinner: [kcal - meal(settings.targets.breakfast)[0] - meal(settings.targets.lunch)[0], settings.targets.dinner[1]] },
  };
}

export function describe(action: Action, world: World): string {
  const { settings } = world;
  const day = (d: ISODate) => new Date(`${d}T12:00:00`).toLocaleDateString('fr-BE', { weekday: 'long', day: 'numeric', month: 'long' });
  const place = (l?: Location) => (l ? ` (${l === 'home' ? 'Maison' : 'Salle'})` : '');
  const list = (items: SessionItem[]) => items.map((i) => `${exerciseOf(i.exercise).name} ${i.sets}×${i.reps}`).join(', ');
  const name = (code: string) => sessionInfo(code, settings).short;
  const gear = (ids: string[]) => ids.map((id) => EQUIPMENT.find((e) => e.id === id)!.name).join(', ');
  const changes = (added: string[] = [], removed: string[] = [], total = 0) => {
    const names = (ids: string[]) => ids.map((id) => exerciseOf(id).name).join(', ');
    const kept = total - added.length;
    return `${removed.length ? `${names(removed)} remplacé par ${names(added)}` : `ajout de ${names(added)}`} ; ${kept} autre${kept > 1 ? 's' : ''} exercice${kept > 1 ? 's' : ''} conservé${kept > 1 ? 's' : ''} (${total} au total)`;
  };
  const dropped = (action.type === 'update' || action.type === 'extend') && action.dropped?.length ? ` ; retiré pour tenir dans le temps : ${action.dropped.join(', ')}` : '';
  switch (action.type) {
    case 'create': return `Nouvelle séance « ${action.name} »${place(action.location)}${action.date ? `, ${day(action.date)}` : ''}${action.weekday != null ? `, chaque ${WEEKDAYS[action.weekday]}` : ''} : ${list(action.items)}`;
    case 'update': return `Modifier « ${name(action.code)} »${action.name ? `, renommée « ${action.name} »` : ''}${action.added?.length ? ` : ${changes(action.added, action.removed, action.items!.length)}` : ''}${dropped}${action.items ? ` : ${list(action.items)}` : ''}`;
    case 'extend': return `${day(action.date)}, « ${name(action.code)} » pour ce jour : ${changes(action.added, action.removed, action.items.length)}${dropped} : ${list(action.items)}`;
    case 'delete': return `Supprimer la séance « ${name(action.code)} »`;
    case 'session': return action.code ? `${day(action.date)} : ${name(action.code)}${place(action.location)}` : `${day(action.date)} : pas de séance`;
    case 'move': return `Déplacer la séance du ${day(action.from)} au ${day(action.to)}`;
    case 'adjust': return `${day(action.date)} : séance adaptée${action.minutes ? ` à ${action.minutes} min` : ''}${action.exercises.length ? ` — ${action.exercises.map((x) => `${exerciseOf(x.exercise).name} ${x.sets}×${x.reps}`).join(', ')}` : ''}`;
    case 'week': return `Semaine type : ${action.week.map((c, i) => (c ? `${WEEKDAYS[i].slice(0, 3)} ${name(c)}` : '')).filter(Boolean).join(', ') || 'aucune séance fixe'}`;
    case 'meal': return `${day(action.date)}, ${SLOT_LABEL[action.slot].toLowerCase()} : ${RECIPE_BY_ID[action.recipe].name}`;
    case 'recipe': {
      const t = itemsTotals(action.recipe.items, world.foods);
      return `${day(action.date)}, ${SLOT_LABEL[action.recipe.slot].toLowerCase()} : nouveau plat « ${action.recipe.name} » (${action.recipe.items.map((i) => `${world.foods[i.food].name} ${i.qty}`).join(', ')}) — ${Math.round(t.kcal)} kcal, ${Math.round(t.p)} g de protéines`;
    }
    case 'log': {
      const m = logMeal(action.label, action.items).manual!;
      const replaced = action.slot ? world.days[action.date]?.meals[action.slot] : undefined;
      return `${!replaced ? 'Noter' : replaced.status === 'eaten' ? `Ce créneau a déjà un repas consommé (« ${replaced.name} »), celui-ci s’ajoute : noter` : `À la place de « ${replaced.name} » : noter`} « ${action.label} » : ${action.items.map((i) => `${i.name} ${i.grams} g [${i.source}]`).join(', ')} — ${m.kcal} kcal, ${Math.round(m.p)} g prot, ${Math.round(m.c!)} g gluc, ${Math.round(m.f!)} g lip${m.estimated ? ' (estimation)' : ''}`;
    }
    case 'equipment': return [action.add.length && `Matériel ajouté : ${gear(action.add)}`, action.remove.length && `Matériel retiré : ${gear(action.remove)}`].filter(Boolean).join(' · ');
    case 'goal': {
      // les chiffres annoncés sont ceux qui seront appliqués, durée et poids cible compris
      const plan = goalPlanFor(action.goal, settings, world.today, action);
      const next = plan ? dailyOf(plan) : goalTargets(action.goal, settings, world.today).daily;
      const asked = plan?.inputs.end;
      const detail = plan ? [asked && `date demandée : ${frDate(asked)}`, plan.end && plan.end !== asked && `date estimée : ${frDate(plan.end)}`, plan.weeklyKg && `${fr(plan.weeklyKg)} kg par semaine`, ...plan.notes].filter(Boolean).map((x) => String(x).replace(/\.$/, '')).join(' · ') || 'Sans date de fin' : 'Pour tenir compte de ta durée et de ton poids actuel, passe par « Mes objectifs »';
      return `Objectif : ${GOAL_LABEL[action.goal]} — ${settings.daily.kcal} → ${next.kcal} kcal, protéines ${fmtG(next.proteinMin)}–${fmtG(next.proteinMax)} g, glucides ${fmtG(next.carbs)} g, lipides ${fmtG(next.fat)} g. L’historique est conservé. ${detail}.`;
    }
    case 'stock': return `Frigo : ${action.changes.map((c) => `${c.op === 'remove' ? 'retirer' : c.op === 'set' ? 'il reste' : 'ajouter'} ${world.foods[c.food].name}${c.qty ? ` ${c.qty}` : ''}`).join(', ')}`;
    case 'like': {
      const label = action.kind === 'exercise' ? EXERCISE_BY_ID[action.id].name : action.kind === 'food' ? world.foods[action.id].name : RECIPE_BY_ID[action.id].name;
      return `${action.like ? 'Noter comme apprécié' : 'Ne plus proposer'} : ${label}`;
    }
    case 'remember': return `Retenir : ${action.text}`;
    case 'forget': return `Oublier : ${settings.memory.find((m) => m.id === action.id)?.text ?? ''}`;
  }
}

const toggle = (list: string[], id: string, on: boolean) => (on ? [...new Set([...list, id])] : list.filter((x) => x !== id));

/** Applique des propositions acceptées ; renvoie les réglages et les seules journées modifiées. */
export function apply(actions: Action[], world: World): { settings: Settings; days: Record<ISODate, Day> } {
  let settings = world.settings;
  const days: Record<ISODate, Day> = {};
  const day = (d: ISODate) => days[d] ?? world.days[d] ?? emptyDay(d);
  const setMeal = (date: ISODate, slot: Slot, meal: Meal) => { days[date] = { ...day(date), meals: { ...day(date).meals, [slot]: meal } }; };
  for (const a of actions) {
    if (a.type === 'create' || a.type === 'update' || a.type === 'adjust' || a.type === 'extend') {
      // les fiches de la bibliothèque utilisées sont conservées avec le profil : disponibles hors connexion et sur chaque appareil
      const ids = (a.type === 'adjust' ? a.exercises : a.items ?? []).map((x) => x.exercise);
      const adopted = ids.filter((id) => EXERCISE_BY_ID[id]?.source && !settings.library.some((x) => x.id === id)).map((id) => EXERCISE_BY_ID[id]);
      if (adopted.length) settings = { ...settings, library: [...settings.library, ...adopted] };
    }
    if (a.type === 'equipment') settings = { ...settings, equipment: [...settings.equipment.filter((id) => !a.remove.includes(id)), ...a.add] };
    else if (a.type === 'create') {
      const id = `s-${uid()}`;
      settings = { ...settings, sessions: [...settings.sessions, { id, name: a.name, location: a.location, items: a.items, createdAt: world.today, source: 'ia' }] };
      if (a.weekday != null) {
        const week = settings.planning === 'semaine' ? [...settings.week] : Array(7).fill(null);
        week[a.weekday] = id;
        settings = { ...settings, planning: 'semaine', week };
      }
      if (a.date) {
        settings = setSession(settings, a.date, id);
        days[a.date] = { ...day(a.date), place: { code: id, location: a.location }, swaps: {}, adjust: null };
      }
    } else if (a.type === 'extend') {
      days[a.date] = { ...day(a.date), adjust: { code: a.code, items: a.items, fatigue: day(a.date).adjust?.fatigue }, swaps: {} };
    } else if (a.type === 'update') {
      settings = { ...settings, sessions: settings.sessions.map((s) => (s.id === a.code ? { ...s, name: a.name ?? s.name, items: a.items ?? s.items } : s)) };
    } else if (a.type === 'delete') {
      settings = {
        ...settings, sessions: settings.sessions.filter((s) => s.id !== a.code), week: settings.week.map((c) => (c === a.code ? null : c)),
        overrides: Object.fromEntries(Object.entries(settings.overrides).filter(([, c]) => c !== a.code)), moves: settings.moves.filter((m) => m.code !== a.code),
      };
    } else if (a.type === 'week') settings = { ...settings, planning: 'semaine', week: a.week };
    else if (a.type === 'move') settings = moveSession(settings, a.from, a.to);
    else if (a.type === 'session') {
      settings = setSession(settings, a.date, a.code);
      if (a.location) days[a.date] = { ...day(a.date), ...(a.code ? { place: { code: a.code, location: a.location } } : { location: a.location }) };
    } else if (a.type === 'adjust') {
      const code = planFor(a.date, settings).code ?? undefined;
      const items = day(a.date).adjust?.code === code ? day(a.date).adjust?.items : undefined;
      days[a.date] = { ...day(a.date), adjust: { code, items, minutes: a.minutes, fatigue: a.fatigue, exercises: a.exercises }, swaps: {} };
    } else if (a.type === 'meal') setMeal(a.date, a.slot, makeMeal(RECIPE_BY_ID[a.recipe], settings, world.foods));
    else if (a.type === 'recipe') {
      settings = { ...settings, recipes: [...settings.recipes, a.recipe].slice(-60) };
      registerRecipes(settings.recipes);
      // quantités proposées, sans mise à l'échelle : ce sont celles qui ont été validées
      setMeal(a.date, a.recipe.slot as Slot, { uid: uid(), recipeId: a.recipe.id, name: a.recipe.name, sauce: 'none', locked: true, status: 'planned', items: a.recipe.items });
    } else if (a.type === 'log') days[a.date] = recordMeal(day(a.date), logMeal(a.label, a.items), a.slot ?? null);
    else if (a.type === 'stock') settings = applyStock(settings, a.changes);
    else if (a.type === 'goal') {
      const plan = goalPlanFor(a.goal, settings, world.today, a);
      settings = plan ? applyPlan(settings, plan, world.today) : {
        ...settings, ...goalTargets(a.goal, settings, world.today), profile: settings.profile && { ...settings.profile, goal: a.goal },
        cycles: [...settings.cycles.filter((c) => c.start !== world.today), { id: `objectif-${world.today}`, name: GOAL_LABEL[a.goal], start: world.today, days: 90, goal: a.goal }],
      };
    } else if (a.type === 'like') {
      if (a.kind === 'exercise') settings = { ...settings, likedExercises: toggle(settings.likedExercises, a.id, a.like), refusedExercises: toggle(settings.refusedExercises, a.id, !a.like) };
      else if (a.kind === 'recipe') settings = { ...settings, favorites: toggle(settings.favorites, a.id, a.like), refusedRecipes: toggle(settings.refusedRecipes, a.id, !a.like) };
      else settings = { ...settings, excludedFoods: toggle(settings.excludedFoods, a.id, !a.like) };
    } else if (a.type === 'remember') settings = { ...settings, memory: [...settings.memory, { id: `m-${uid()}`, text: a.text, date: world.today }].slice(-60) };
    else settings = { ...settings, memory: settings.memory.filter((m) => m.id !== a.id) };
  }
  return { settings, days };
}
