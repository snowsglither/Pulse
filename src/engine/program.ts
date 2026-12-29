/** Programme de départ calculé à partir du questionnaire. Déterministe : fonctionne sans IA. */
import { EQUIPMENT } from '../data/exercises';
import { BASE_FOODS } from '../data/foods';
import { addDays, type ISODate } from '../core/date';
import type { Constraint, Profile, Settings } from '../types';
import { dailyOf, kindOfGoal, mealTargets, planGoal } from './goals';

const AVOID: Partial<Record<Constraint, string[]>> = {
  genoux: ['fentes-statiques', 'fentes-arriere', 'split-squat-assiste', 'leg-extension', 'goblet-squat'],
  epaules: ['dips', 'pompes-pieds', 'developpe-incline', 'elevations-halteres', 'traction-pronation', 'traction-supination'],
  dos: ['roumain', 'roumain-salle', 'rowing-bouteille', 'hip-thrust'],
  poignets: ['pompes', 'pompes-serrees', 'pompes-pieds', 'dips'],
  grossesse: ['dips', 'traction-pronation', 'traction-supination', 'dead-bug', 'dead-bug-jambes', 'roumain', 'roumain-salle'],
};
export const CONSTRAINT_LABEL: Record<Constraint, string> = {
  genoux: 'Genoux sensibles', epaules: 'Épaules sensibles', dos: 'Bas du dos sensible', poignets: 'Poignets sensibles',
  coeur: 'Cœur, tension ou vertiges pendant le sport', grossesse: 'Grossesse ou post-partum', alimentaire: 'Trouble du comportement alimentaire (actuel ou passé)',
};
/** Aliments écartés par une allergie ou un régime, d'après leurs étiquettes de catalogue. Les traces ne sont pas couvertes. */
const tagged = (...tags: string[]) => BASE_FOODS.filter((f) => f.tags?.some((t) => tags.includes(t))).map((f) => f.id);
export const ALLERGIES: Record<string, { label: string; foods: string[] }> = {
  gluten: { label: 'Gluten', foods: tagged('gluten') },
  lactose: { label: 'Lactose / lait', foods: tagged('lait') },
  oeufs: { label: 'Œufs', foods: tagged('oeuf') },
  poisson: { label: 'Poisson', foods: tagged('poisson') },
  crustaces: { label: 'Crustacés', foods: tagged('crustaces') },
  soja: { label: 'Soja', foods: tagged('soja') },
  arachide: { label: 'Arachide', foods: tagged('arachide') },
  coque: { label: 'Fruits à coque', foods: tagged('coque') },
};
const MEAT = tagged('viande', 'poisson', 'crustaces');
export const DIETS: Record<Profile['diet'], { label: string; foods: string[] }> = {
  tout: { label: 'Je mange de tout', foods: [] }, 'sans-porc': { label: 'Sans porc', foods: tagged('porc') },
  vegetarien: { label: 'Végétarien', foods: MEAT }, vegetalien: { label: 'Végétalien', foods: [...MEAT, ...tagged('oeuf', 'lait')] },
};
/** Pas de restriction calorique chez les mineurs, pendant une grossesse ou avec un antécédent de trouble alimentaire. */
export const needsAdvice = (p: Profile) => p.age < 18 || p.constraints.some((c) => c === 'coeur' || c === 'grossesse' || c === 'alimentaire');

/** Repères du questionnaire : le même moteur que « Mes objectifs », pour que tout concorde. */
export function nutritionTargets(p: Profile): Pick<Settings, 'daily' | 'targets'> {
  const plan = planGoal({ kind: kindOfGoal(p.goal), start: '2000-01-01', age: p.age, sex: p.sex, height: p.height, weight: p.weight, activity: p.activity, sessions: p.trainingDays.length, minutes: p.minutes, constraints: p.constraints });
  return { daily: dailyOf(plan), targets: mealTargets(plan.kcal, plan.protein) };
}

export interface Answers extends Profile { equipment: string[]; excluded: string[]; likedExercises: string[]; refusedExercises: string[]; }

export function buildProgram(a: Answers, today: ISODate): Partial<Settings> {
  const { equipment, excluded, likedExercises, refusedExercises, ...profile } = a;
  const known = new Set(EQUIPMENT.map((e) => e.id));
  const notes = profile.constraints.map((c) => CONSTRAINT_LABEL[c].toLowerCase());
  return {
    ...nutritionTargets(profile),
    profile,
    // le matériel d'un lieu non utilisé n'est pas retenu
    equipment: equipment.filter((id) => known.has(id) && (profile.place === 'both' || EQUIPMENT.find((e) => e.id === id)!.place === profile.place)),
    defaultLocation: profile.place === 'gym' ? 'gym' : 'home',
    likedExercises, refusedExercises,
    extendedFoods: true,
    excludedFoods: [...new Set([...profile.allergies.flatMap((x) => ALLERGIES[x]?.foods ?? []), ...DIETS[profile.diet].foods])],
    excludedTerms: excluded,
    avoid: [...new Set(profile.constraints.flatMap((c) => AVOID[c] ?? []))],
    // aucune semaine imposée : elle se construit avec le coach, ou à la main
    planning: 'libre', week: Array(7).fill(null),
    budgetWeek: profile.budgetWeek,
    medicalNote: needsAdvice(profile)
      ? 'Ton profil demande un avis médical avant de commencer. Arrête au moindre symptôme.'
      : notes.length ? `Contraintes signalées : ${notes.join(', ')}. Arrête si une douleur apparaît.` : '',
    cycles: [{ id: 'depart', name: 'Premier cycle', start: addDays(today, 0), days: 30, goal: profile.goal }],
  };
}
