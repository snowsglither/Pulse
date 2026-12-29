/** Profils inventés pour évaluer le programme calculé et le coach. */
import { EQUIPMENT } from '../src/data/exercises';
import type { Answers } from '../src/engine/program';

const HOME = EQUIPMENT.filter((e) => e.place === 'home').map((e) => e.id);
const GYM = EQUIPMENT.filter((e) => e.place === 'gym').map((e) => e.id);
const base: Answers = {
  age: 30, sex: 'nc', height: 172, weight: 72, goal: 'maintien', level: 'intermediaire', experience: '', trainingDays: [0, 2, 4], minutes: 45,
  activity: 'moyenne', budgetWeek: null, constraints: [], medical: '', equipment: [...HOME, ...GYM], excluded: [], customGoal: '', place: 'both',
  difficulty: 'normale', likedFoods: [], allergies: [], diet: 'tout', cookMinutes: 30, habits: '', likedExercises: [], refusedExercises: [],
};
export const PROFILS = {
  debutant: { ...base, level: 'debutant', equipment: [], place: 'home', difficulty: 'douce' },
  experimente: { ...base, level: 'avance', place: 'gym', trainingDays: [0, 1, 3, 4], minutes: 75, difficulty: 'soutenue' },
  perte: { ...base, goal: 'seche', weight: 90, height: 175, activity: 'faible' },
  muscle: { ...base, goal: 'masse', weight: 64, age: 22, likedExercises: ['pompes'] },
  etudiant: { ...base, age: 20, minutes: 30, budgetWeek: 30, cookMinutes: 15, place: 'home', equipment: ['chaise', 'bouteilles'], trainingDays: [1, 5] },
  exclusions: { ...base, allergies: ['lactose'], excluded: ['thon'], constraints: ['genoux'], refusedExercises: ['dips'] },
} satisfies Record<string, Answers>;
