/** Copie des séances du compte d'essai fictif (29/12/2026) qui ont révélé les bugs. Aucune donnée réelle. */
export const IDS = { A: 's-6cc5ac31-cbe4-4626-a9fb-1163c2f28e57', B: 's-7ba100a4-f108-4796-ba37-b35343480a52', C: 's-876026bd-59a6-4c02-b429-8be8da58f7e3', cardio: 's-2e21c946-da98-4b01-8967-bf446af4d5c3' };
export const REGLAGES = {
  planning: 'semaine', week: [IDS.A, null, IDS.B, null, IDS.C, null, null], defaultLocation: 'home', medicalAck: true,
  daily: { kcal: 2900, proteinMin: 130, proteinMax: 155, carbs: 415, fat: 75, waterMl: 2500 },
  targets: { breakfast: [750, 36], lunch: [1070, 52], dinner: [1070, 52] },
  equipment: ['tirage', 'poulie', 'presse-pecs', 'pec-deck', 'banc-halteres', 'convergente', 'presse-cuisses', 'leg-extension', 'mollets-machine', 'leg-curl', 'banc-hip', 'velo-salle', 'tapis-salle', 'barre-salle', 'rameur', 'elliptique', 'corde'],
  overrides: { '2026-12-29': 'A', '2026-12-30': IDS.cardio, '2027-01-04': IDS.A, '2027-01-06': IDS.B, '2027-01-08': IDS.C },
  sessions: [
    { id: 's-6cc5ac31-cbe4-4626-a9fb-1163c2f28e57', name: 'Full Body A', location: 'gym', createdAt: '2026-12-29', source: 'ia', items: [{ exercise: 'presse-cuisses', sets: 3, reps: '8-12', rest: 90 }, { exercise: 'tirage-vertical', sets: 3, reps: '8-12', rest: 90 }, { exercise: 'presse-pectoraux', sets: 3, reps: '8-12', rest: 90 }, { exercise: 'leg-curl', sets: 3, reps: '10-12', rest: 90 }, { exercise: 'elevations-halteres', sets: 3, reps: '12-15', rest: 60 }, { exercise: 'dead-bug', sets: 3, reps: '12', rest: 60 }] },
    { id: 's-7ba100a4-f108-4796-ba37-b35343480a52', name: 'Full Body B', location: 'gym', createdAt: '2026-12-29', source: 'ia', items: [{ exercise: 'roumain-salle', sets: 3, reps: '8-12', rest: 90 }, { exercise: 'developpe-incline', sets: 3, reps: '8-12', rest: 90 }, { exercise: 'rowing-poulie', sets: 3, reps: '8-12', rest: 90 }, { exercise: 'leg-extension', sets: 3, reps: '10-12', rest: 90 }, { exercise: 'face-pull', sets: 3, reps: '12-15', rest: 60 }, { exercise: 'gainage-lateral', sets: 3, reps: '30-45 s', rest: 60 }] },
    { id: 's-876026bd-59a6-4c02-b429-8be8da58f7e3', name: 'Full Body C', location: 'gym', createdAt: '2026-12-29', source: 'ia', items: [{ exercise: 'fentes-statiques', sets: 3, reps: '10-12', rest: 90 }, { exercise: 'tirage-neutre', sets: 3, reps: '8-12', rest: 90 }, { exercise: 'developpe-halteres', sets: 3, reps: '8-12', rest: 90 }, { exercise: 'hip-thrust', sets: 3, reps: '8-12', rest: 90 }, { exercise: 'extension-poulie', sets: 3, reps: '12-15', rest: 60 }, { exercise: 'curl-marteau', sets: 3, reps: '12-15', rest: 60 }] },
    { id: 's-2e21c946-da98-4b01-8967-bf446af4d5c3', name: 'Cardio Maison', location: 'home', createdAt: '2026-12-29', source: 'ia', items: [{ exercise: 'corde-a-sauter', sets: 5, reps: '3 min', rest: 60 }] },
  ],
};
/** Journées telles qu'enregistrées : un lieu écrit sans lien avec la séance. */
export const JOURS = [
  { date: '2026-12-29', location: 'gym' }, { date: '2026-12-30', location: 'gym', adjust: { minutes: 45, fatigue: 2 } },
  { date: '2027-01-04', location: 'gym' }, { date: '2027-01-06', location: 'gym' }, { date: '2027-01-08', location: 'gym' },
];
const workout = (id: string, location: string, startedAt: number, exerciseId: string) => ({
  id, date: '2026-12-29', code: 'A', name: 'Tirage', location, startedAt, endedAt: startedAt + 130, durationSec: 0, pausedMs: 0, pausedAt: null, index: 0, restUntil: null,
  exercises: [{ exerciseId, slot: 0, sets: [{ reps: 8, load: null, done: true }] }],
});
export const SEANCES_FAITES = [workout('w1', 'home', 1798557708739, 'oiseau'), workout('w2', 'gym', 1798557744802, 'presse-cuisses')];
