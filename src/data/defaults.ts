import type { Settings } from '../types';
import { EQUIPMENT } from './exercises';

/** Valeurs neutres. Un programme personnel s’importe depuis un fichier de profil, jamais depuis le code. */
export function defaultSettings(): Settings {
  return {
    theme: 'dark',
    targets: { breakfast: [450, 30], lunch: [700, 45], dinner: [700, 45] },
    daily: { kcal: 2000, proteinMin: 110, proteinMax: 140, carbs: 220, fat: 70, waterMl: 2000 },
    excludedTerms: [], excludedFoods: [], medicalTerms: [], medicalFoods: [], useWhey: false, potatoMax: 400, favorites: [], foodOverrides: {},
    equipment: EQUIPMENT.filter((e) => !e.optIn).map((e) => e.id), defaultLocation: 'home',
    exceptions: [], moves: [], planning: 'libre', week: ['A', 'B', null, 'C', null, 'D', null], overrides: {},
    loads: {}, medicalNote: '', cycles: [], stepRanges: [], stepsAfter: null,
    weighFrequency: 'monthly', weighEveryDays: 30, firstReview: null,
    customPrices: [], pantry: {},
    goalPlan: null, goalHistory: [], tastes: {}, chefSeen: [], chefHistory: [], appliances: ['plaques', 'four', 'micro-ondes'], pantryExpiry: {}, myFoods: [], moments: {}, acceptedFoods: [], products: [], checked: {}, shoppingExtras: [], budgetWeek: null, budgetMonth: null,
    analysis: '', reviewedMonths: [], medicalAck: false, lastExport: null, profile: null, avoid: [], preferred: {}, coachHistory: [], likedExercises: [], refusedExercises: [], refusedRecipes: [], extendedFoods: false, sessions: [], memory: [], recipes: [], library: [],
  };
}
