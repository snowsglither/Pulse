/** Profil inventé pour les tests. Il ne décrit aucune personne réelle. */
export const PROFIL_FICTIF = {
  type: 'pulse-profile', version: 1,
  settings: {
    targets: { breakfast: [550, 40], lunch: [800, 55], dinner: [900, 60] },
    daily: { kcal: 2250, proteinMin: 145, proteinMax: 170, carbs: 240, fat: 75, waterMl: 2500 },
    excludedTerms: ['crevettes'], potatoMax: 350,
    exceptions: ['05', '06'].map((d) => ({ id: `x-${d}`, date: `2027-01-${d}`, type: 'exam', session: null, note: '' })),
    cycles: [{ id: 'test', name: 'Cycle de test', start: '2027-01-01', days: 20, goal: 'maintien' }],
    stepRanges: [{ from: '2027-01-01', to: '2027-01-04', steps: 2000 }, { from: '2027-01-05', to: '2027-01-06', steps: null }],
    loads: { 'rowing-haltere': '7 kg' }, medicalNote: 'Consigne fictive.', firstReview: '2027-01-25',
  },
};
