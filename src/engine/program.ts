/** Programme de départ calculé à partir du questionnaire. Déterministe : fonctionne sans IA. */
import { EQUIPMENT } from '../data/exercises';
import { BASE_FOODS } from '../data/foods';
import { addDays, type ISODate } from '../core/date';
import type { Constraint, Profile, SessionCode, Settings } from '../types';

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
const round = (v: number, step: number) => Math.round(v / step) * step;

/** Pas de restriction calorique chez les mineurs, pendant une grossesse ou avec un antécédent de trouble alimentaire. */
export const needsAdvice = (p: Profile) => p.age < 18 || p.constraints.some((c) => c === 'coeur' || c === 'grossesse' || c === 'alimentaire');

export function nutritionTargets(p: Profile): Pick<Settings, 'daily' | 'targets'> {
  // Mifflin-St Jeor ; moyenne des deux formules si le sexe n'est pas précisé
  const bmr = 10 * p.weight + 6.25 * p.height - 5 * p.age + (p.sex === 'homme' ? 5 : p.sex === 'femme' ? -161 : -78);
  const factor = { faible: 1.35, moyenne: 1.5, elevee: 1.65 }[p.activity] + Math.min(p.trainingDays.length, 5) * 0.025;
  const maintenance = bmr * factor;
  const careful = p.age < 18 || p.constraints.includes('grossesse') || p.constraints.includes('alimentaire');
  const wanted = careful ? maintenance : p.goal === 'seche' ? maintenance * 0.85 : p.goal === 'recomposition' ? maintenance * 0.93 : p.goal === 'masse' ? maintenance * 1.08 : maintenance;
  const kcal = round(Math.max(wanted, bmr * 1.1, p.sex === 'homme' ? 1600 : 1400), 50);
  const protein = round(Math.min(p.weight, p.height - 100) * (['seche', 'masse', 'recomposition', 'force'].includes(p.goal) ? 1.8 : 1.5), 5);
  const fat = round(Math.max(45, p.weight * 0.9), 5);
  const carbs = round(Math.max(100, (kcal - protein * 4 - fat * 9) / 4), 5);
  const meal = (share: number): [number, number] => [round(kcal * share, 10), round(protein * share, 1)];
  return {
    daily: { kcal, proteinMin: protein - 10, proteinMax: protein + 15, carbs, fat, waterMl: round(p.weight * 30, 250) },
    targets: { breakfast: meal(0.26), lunch: meal(0.37), dinner: meal(0.37) },
  };
}

/** Jours choisis (0 = lundi) → séances A à D en alternance. */
export function weekPlan(days: number[]): (SessionCode | null)[] {
  const codes: SessionCode[] = ['A', 'B', 'C', 'D'];
  let n = 0;
  return Array.from({ length: 7 }, (_, i) => (days.includes(i) ? codes[n++ % 4] : null));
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
    planning: 'semaine', week: weekPlan(profile.trainingDays),
    budgetWeek: profile.budgetWeek,
    medicalNote: needsAdvice(profile)
      ? 'Ton profil demande un avis médical avant de commencer. Arrête au moindre symptôme.'
      : notes.length ? `Contraintes signalées : ${notes.join(', ')}. Arrête si une douleur apparaît.` : '',
    cycles: [{ id: 'depart', name: 'Premier cycle', start: addDays(today, 0), days: 30, goal: profile.goal }],
  };
}
