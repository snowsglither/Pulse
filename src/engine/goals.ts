/**
 * Moteur d'objectifs : calculs déterministes, sans IA. Toutes les valeurs sont des estimations.
 * Sources et limites : docs/OBJECTIFS.md.
 */
import { monthsLater, addDays, diffDays, type ISODate } from '../core/date';
import type { Activity, Constraint, Day, Goal, GoalInputs, GoalKind, GoalPlan, Settings, Sex } from '../types';

const round = (v: number, step = 1) => Math.round(v / step) * step;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
/** Énergie approximative d'un kilo de masse perdue ou gagnée (règle de Wishnofsky). */
export const KCAL_PER_KG = 7700;

type Direction = 'cut' | 'gain' | 'hold';
interface Kind {
  label: string; goal: Goal; direction: Direction;
  /** Rythme en % du poids par semaine : bas et haut de la plage. */
  pace: [number, number]; protein: number;
  /** Écart d'énergie fixe (fraction de la dépense) pour les objectifs sans rythme de poids. */
  offset?: number; training: string;
}
export const GOAL_KINDS: Record<GoalKind, Kind> = {
  'seche-progressive': { label: 'Sèche progressive', goal: 'seche', direction: 'cut', pace: [0.25, 0.5], protein: 2.0, training: 'Garde les charges et les mouvements de force (2 à 4 séances), ajoute de la marche ; pas de cardio punitif.' },
  'seche-moderee': { label: 'Sèche modérée', goal: 'seche', direction: 'cut', pace: [0.5, 0.75], protein: 2.0, training: 'Maintiens la force en priorité ; réduis un peu le volume si la récupération baisse.' },
  'seche-agressive': { label: 'Sèche agressive', goal: 'seche', direction: 'cut', pace: [0.75, 1], protein: 2.2, training: 'Volume réduit d’environ un tiers, charges conservées ; aucune séance ajoutée pour compenser.' },
  'masse-progressive': { label: 'Prise de masse progressive', goal: 'masse', direction: 'gain', pace: [0.25, 0.4], protein: 1.8, training: 'Volume progressif : 10 à 20 séries par muscle et par semaine, surcharge graduelle.' },
  'lean-bulk': { label: 'Lean bulk', goal: 'masse', direction: 'gain', pace: [0.1, 0.25], protein: 1.8, training: 'Surcharge progressive, volume modéré à élevé, cardio léger conservé.' },
  recomposition: { label: 'Recomposition corporelle', goal: 'recomposition', direction: 'hold', pace: [0, 0], offset: -0.05, protein: 2.0, training: 'Musculation 3 à 4 fois par semaine avec surcharge progressive.' },
  maintien: { label: 'Maintien', goal: 'maintien', direction: 'hold', pace: [0, 0], offset: 0, protein: 1.6, training: 'Deux séances de renforcement minimum et de l’activité régulière.' },
  force: { label: 'Développement de la force', goal: 'force', direction: 'hold', pace: [0, 0], offset: 0.05, protein: 1.8, training: 'Charges plus lourdes et séries courtes sur les mouvements principaux, sans test maximal automatique.' },
  endurance: { label: 'Endurance', goal: 'endurance', direction: 'hold', pace: [0, 0], offset: 0, protein: 1.6, training: 'Surtout du cardio facile, une à deux séances un peu plus soutenues, renforcement conservé.' },
  performance: { label: 'Performance sportive', goal: 'endurance', direction: 'hold', pace: [0, 0], offset: 0.05, protein: 1.8, training: 'Planifie le travail spécifique d’abord, le renforcement ensuite, avec des semaines plus légères.' },
  personnalise: { label: 'Objectif personnalisé', goal: 'maintien', direction: 'hold', pace: [0, 0], offset: 0, protein: 1.6, training: 'Décris ta priorité au coach : il adapte les séances à partir de ce repère de maintien.' },
};
/** Objectifs secondaires qui ne contredisent pas le principal. */
export function compatibleSecondary(primary: GoalKind): GoalKind[] {
  const direction = GOAL_KINDS[primary].direction;
  const base: GoalKind[] = direction === 'cut' ? ['maintien', 'force', 'endurance'] : direction === 'gain' ? ['force', 'endurance'] : ['force', 'endurance', 'performance', 'maintien'];
  return base.filter((k) => k !== primary && !(direction === 'cut' && k === 'maintien'));
}

export interface Body { age: number; sex: Sex; height: number; weight: number }
export const bmi = (weight: number, height: number) => weight / (height / 100) ** 2;

/** Mifflin-St Jeor (1990) ; moyenne des deux formules si le sexe n'est pas précisé. */
export const basalMetabolism = (b: Body) => 10 * b.weight + 6.25 * b.height - 5 * b.age + (b.sex === 'homme' ? 5 : b.sex === 'femme' ? -161 : -78);

const ACTIVITY_FACTOR: Record<Activity, number> = { faible: 1.35, moyenne: 1.5, elevee: 1.65 };
/** Les pas, quand ils sont connus, précisent l'activité quotidienne. */
export const dailyFactor = (activity: Activity, steps?: number) =>
  (!steps ? ACTIVITY_FACTOR[activity] : steps < 5000 ? 1.35 : steps < 7500 ? 1.45 : steps < 10000 ? 1.55 : 1.65);
/** Dépense nette d'une séance : (MET − 1) × poids × heures ; 5 MET pour du renforcement soutenu (Compendium 2011). */
const trainingPerDay = (weight: number, sessions: number, minutes: number) => (5 - 1) * weight * (minutes / 60) * sessions / 7;

export function expenditure(i: GoalInputs) {
  const bmr = basalMetabolism(i);
  const training = i.trainingIncluded ? 0 : trainingPerDay(i.weight, clamp(i.sessions, 0, 7), clamp(i.minutes, 0, 150));
  return { bmr, training, tdee: bmr * dailyFactor(i.activity, i.steps) + training };
}

/** Raisons qui interdisent un déficit, quel que soit l'objectif demandé. */
function noDeficit(i: GoalInputs): string | null {
  if (i.age < 18) return 'avant 18 ans, PULSE ne calcule pas de restriction';
  if (i.constraints.includes('grossesse')) return 'pendant une grossesse ou après un accouchement, la restriction demande un suivi médical';
  if (i.constraints.includes('alimentaire')) return 'avec un trouble alimentaire actuel ou passé, une restriction demande un suivi spécialisé';
  if (bmi(i.weight, i.height) < 18.5) return 'ton poids est déjà sous le repère bas (IMC 18,5)';
  return null;
}
/** La sèche agressive n'est accordée que si tous les critères sont réunis. */
function aggressiveRefusal(i: GoalInputs, weeks: number | null): string[] {
  const reasons: string[] = [];
  const constraint = (c: Constraint) => i.constraints.includes(c);
  if (bmi(i.weight, i.height) < 25) reasons.push('IMC inférieur à 25 : la perte rapide coûterait surtout du muscle');
  if (i.age > 60) reasons.push('après 60 ans, un avis médical est préférable');
  if (constraint('coeur')) reasons.push('un symptôme cardiaque ou des vertiges ont été signalés');
  if (weeks == null || weeks > 13.2) reasons.push('elle se limite à trois mois avec une date de fin');
  return reasons;
}

export interface Computation extends Omit<GoalPlan, 'inputs' | 'start'> {
  inputs: GoalInputs; start: ISODate;
}

export function planGoal(inputs: GoalInputs): Computation {
  const i = { ...inputs };
  const notes: string[] = [];
  let kind = i.kind;
  let meta = GOAL_KINDS[kind];
  let adjusted = false;
  const weeks = i.end && i.end > i.start ? Math.max(1, diffDays(i.end, i.start) / 7) : null;

  const forbidden = meta.direction === 'cut' ? noDeficit(i) : null;
  if (forbidden) {
    notes.push(`Pas de déficit calorique : ${forbidden}. PULSE propose le maintien.`);
    kind = 'maintien'; meta = GOAL_KINDS.maintien; adjusted = true;
  } else if (kind === 'seche-agressive') {
    const reasons = aggressiveRefusal(i, weeks);
    if (reasons.length) {
      notes.push(`Sèche agressive refusée : ${reasons.join(' ; ')}. PULSE propose une sèche modérée.`);
      kind = 'seche-moderee'; meta = GOAL_KINDS[kind]; adjusted = true;
    } else notes.push('Sèche agressive : limite-la à trois mois, avec une pause au maintien ensuite. Arrête en cas de malaise, de vertiges ou de baisse de force marquée, et demande un avis médical.');
  }
  if (i.constraints.includes('coeur')) notes.push('Des symptômes à l’effort ont été signalés : demande un avis médical avant d’augmenter l’intensité.');

  const { bmr, tdee, training } = expenditure(i);
  // poids de référence : évite de gonfler les protéines quand le poids est élevé
  const reference = Math.min(i.weight, 25 * (i.height / 100) ** 2);

  let target = i.targetWeight;
  if (target != null && bmi(target, i.height) < 18.5) {
    notes.push(`Poids cible refusé : ${target} kg correspond à un IMC sous 18,5.`);
    target = round(18.5 * (i.height / 100) ** 2 + 0.5, 0.5);
    adjusted = true;
  }
  if (target != null && ((meta.direction === 'cut' && target >= i.weight) || (meta.direction === 'gain' && target <= i.weight))) {
    notes.push('Le poids cible ne va pas dans le sens de l’objectif : il est ignoré.');
    target = undefined;
  }
  if (meta.direction === 'hold') target = undefined;

  // rythme : la durée compte même sans poids cible (plus long = plus doux)
  const [low, high] = meta.pace;
  let pace = 0;
  if (meta.direction !== 'hold') {
    const length = weeks ?? 26;
    const byDuration = high - (high - low) * clamp((length - 12) / 14, 0, 1);
    pace = i.pace != null ? clamp(i.pace, low, high) : byDuration;
    if (i.pace != null && Math.abs(i.pace - pace) > 1e-9) { notes.push(`Rythme ramené à ${fr(pace)} % par semaine : la plage retenue pour cet objectif est ${fr(low)} à ${fr(high)} %.`); adjusted = true; }
    if (target != null && weeks != null && i.pace != null) {
      // date et rythme saisis : le rythme l'emporte, et la personne le sait avant de valider
      const needed = Math.abs(i.weight - target) / weeks / i.weight * 100;
      if (Math.abs(needed - pace) > 0.03) {
        notes.push(`Ta date et ton rythme se contredisent : la date demande ${fr(needed)} % par semaine, tu as choisi ${fr(i.pace)} %. PULSE retient le rythme (${fr(pace)} %) et recalcule la date. Pour garder la date, efface le rythme.`);
        adjusted = true;
      }
    } else if (target != null && weeks != null) {
      const needed = Math.abs(i.weight - target) / weeks / i.weight * 100;
      if (needed > high + 1e-9) {
        pace = high;
        // la date atteignable est annoncée une seule fois, d'après les calories retenues
        notes.push(`Date irréaliste : il faudrait ${fr(needed)} % par semaine. PULSE garde ${fr(high)} %.`);
        adjusted = true;
      } else pace = clamp(needed, Math.min(low, needed), high);
    }
  }

  let delta = meta.direction === 'hold' ? tdee * (meta.offset ?? 0) : (i.weight * pace / 100) * KCAL_PER_KG / 7 * (meta.direction === 'cut' ? -1 : 1);
  if (meta.direction === 'hold' && meta.offset! < 0 && noDeficit(i)) delta = 0;
  const floor = Math.max(bmr * 1.1, i.sex === 'homme' ? 1600 : 1400);
  const maxDeficit = tdee * (kind === 'seche-agressive' ? 0.3 : 0.25);
  const bounded = clamp(delta, -maxDeficit, tdee * 0.15);
  let kcal = round(Math.max(tdee + bounded, floor), 50);
  if (meta.direction === 'cut' && kcal - tdee > delta + 75) {
    notes.push('Déficit limité : PULSE ne descend pas sous un plancher d’énergie ni au-delà d’un quart de ta dépense. La progression sera plus lente.');
    adjusted = true;
  }
  if (meta.direction === 'cut' && kcal > tdee) kcal = round(tdee, 50);

  // aucun arrondi ici : 4 × protéines + 4 × glucides + 9 × lipides redonne exactement les calories
  const protein = reference * meta.protein;
  const fat = Math.max(45, reference * 0.8, kcal * 0.22 / 9);
  const carbs = Math.max(100, (kcal - protein * 4 - fat * 9) / 4);
  kcal = Math.max(kcal, round(protein * 4 + carbs * 4 + fat * 9));
  const fibre = round(Math.max(25, kcal / 1000 * 14));
  const waterMl = round(i.weight * 30 + (i.sessions * i.minutes / 7) * 8, 250);

  // rythme réellement permis par l'énergie retenue
  const weeklyKg = meta.direction === 'hold' ? 0 : round((kcal - tdee) * 7 / KCAL_PER_KG, 0.05);
  let endEstimate: ISODate | null = i.end ?? null;
  let expectedWeight: number | null = null;
  if (meta.direction !== 'hold' && Math.abs(weeklyKg) >= 0.05) {
    if (target != null) {
      const exact = Math.abs((kcal - tdee) * 7 / KCAL_PER_KG);
      const estimate = addDays(i.start, Math.ceil(Math.abs(i.weight - target) / exact - 0.5) * 7);
      // un écart d'arrondi ne déplace pas la date demandée
      const close = weeks != null && i.end && Math.abs(diffDays(estimate, i.end)) <= Math.max(10, weeks * 0.7);
      endEstimate = close ? i.end! : estimate;
      if (!close && i.end) {
        notes.push(estimate > i.end ? `La date demandée (${frDate(i.end)}) n’est pas tenue : avec ces calories, ${fr(target)} kg sont attendus vers le ${frDate(estimate)}.`
          : `${fr(target)} kg seraient atteints avant la date demandée, vers le ${frDate(estimate)}.`);
        adjusted ||= estimate > i.end;
      }
    }
    const span = endEstimate ? diffDays(endEstimate, i.start) / 7 : 12;
    expectedWeight = round(i.weight + weeklyKg * span, 0.5);
    if (target != null) expectedWeight = target;
  }
  if (meta.direction === 'cut' && (weeks ?? 26) > 16) notes.push('Au-delà de 16 semaines, prévois une à deux semaines au maintien de temps en temps.');

  return {
    inputs: i, start: i.start, kind, requested: inputs.kind, adjusted, notes,
    bmr: round(bmr, 10), tdee: round(tdee, 10), training: round(training, 10),
    kcal, protein, proteinMin: protein - 10, proteinMax: protein + 15, carbs, fat, fibre, waterMl,
    pace: round(pace, 0.05), weeklyKg, end: endEstimate, targetWeight: target ?? null, expectedWeight,
    direction: meta.direction,
  };
}

const WORDS: Record<string, number> = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, onze: 11, douze: 12, dix_huit: 18 };
/** Durée telle que la personne la dit : « six mois », « 3 mois », « un an », « 12 semaines ». Rien n'est converti. */
export function askedDuration(sentence: string): { months: number } | { weeks: number } | null {
  const t = sentence.toLowerCase().replace(/dix[- ]huit/g, 'dix_huit');
  const m = t.match(/(?:^|[^a-zà-ÿ_0-9])(\d{1,3}|un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix_huit|dix|onze|douze)\s*(mois|semaines?|ans?|années?)(?![a-zà-ÿ])/);
  if (!m) return null;
  const n = WORDS[m[1]] ?? Number(m[1]);
  // « j'ai 30 ans » est un âge, pas une durée d'objectif
  if (!n || (m[2].startsWith('an') && n > 2)) return null;
  return m[2].startsWith('mois') ? { months: n } : m[2].startsWith('semaine') ? { weeks: n } : { months: n * 12 };
}

/** Compare plusieurs durées, en mois calendaires, à partir des mêmes données. */
export const comparePaces = (inputs: GoalInputs, months: (number | null)[] = [3, 6, null]) =>
  months.map((m) => ({ months: m, plan: planGoal({ ...inputs, end: m ? monthsLater(inputs.start, m) : undefined, pace: undefined }) }));

/** Répartition par repas : les trois repas font exactement l'objectif du jour. */
export function mealTargets(kcal: number, protein: number): Settings['targets'] {
  const meal = (share: number): [number, number] => [round(kcal * share, 10), round(protein * share)];
  return { breakfast: meal(0.26), lunch: meal(0.37), dinner: [kcal - meal(0.26)[0] - meal(0.37)[0], meal(0.37)[1]] };
}
export const dailyOf = (p: Computation): Settings['daily'] =>
  ({ kcal: p.kcal, proteinMin: p.proteinMin, proteinMax: p.proteinMax, carbs: p.carbs, fat: p.fat, waterMl: p.waterMl, fibre: p.fibre });

/**
 * Applique un plan validé. Seuls les objectifs et le futur changent : les repas consommés, les séances terminées
 * et les anciens objectifs restent tels quels.
 */
export function applyPlan(settings: Settings, plan: Computation, today: ISODate): Settings {
  const meta = GOAL_KINDS[plan.kind];
  const previous = settings.goalPlan;
  const history = previous && previous.start < today
    ? [...settings.goalHistory, { ...previous, until: today }].slice(-40)
    : previous ? settings.goalHistory
      // premier plan : on garde la trace des repères utilisés jusqu'ici
      : [...settings.goalHistory, { kind: null, start: null, until: today, kcal: settings.daily.kcal, proteinMin: settings.daily.proteinMin, carbs: settings.daily.carbs, fat: settings.daily.fat }];
  const days = plan.end ? Math.max(1, diffDays(plan.end, today)) : 90;
  return {
    ...settings,
    daily: dailyOf(plan),
    targets: mealTargets(plan.kcal, plan.protein),
    goalPlan: plan,
    goalHistory: history,
    profile: settings.profile && { ...settings.profile, goal: meta.goal, weight: plan.inputs.weight, activity: plan.inputs.activity, age: plan.inputs.age, height: plan.inputs.height, sex: plan.inputs.sex },
    cycles: [...settings.cycles.filter((c) => c.start !== today), { id: `objectif-${today}`, name: meta.label, start: today, days, goal: meta.goal }],
  };
}

const LEGACY: Record<Goal, GoalKind> = { seche: 'seche-progressive', maintien: 'maintien', masse: 'masse-progressive', recomposition: 'recomposition', force: 'force', endurance: 'endurance', mobilite: 'maintien' };
export const kindOfGoal = (goal: Goal) => LEGACY[goal];

/** Données connues pour préremplir le formulaire. `null` : il manque des informations à confirmer. */
export function knownInputs(settings: Settings, today: ISODate, days: Record<ISODate, Day> = {}): Partial<GoalInputs> & { weightDate?: ISODate } {
  const last = Object.values(days).filter((d) => d.log.weight && d.date <= today).sort((a, b) => b.date.localeCompare(a.date))[0];
  const saved = settings.goalPlan?.inputs;
  const p = settings.profile;
  const base: Partial<GoalInputs> = saved ?? (p ? { age: p.age, sex: p.sex, height: p.height, weight: p.weight, activity: p.activity, sessions: p.trainingDays.length, minutes: p.minutes, constraints: p.constraints } : {});
  return { ...base, ...(last ? { weight: last.log.weight!, weightDate: last.date } : {}), start: today };
}
export const complete = (i: Partial<GoalInputs>): i is GoalInputs =>
  !!(i.age && i.sex && i.height && i.weight && i.activity && i.kind && i.start) && i.sessions != null && i.minutes != null && !!i.constraints;

export interface Review {
  status: 'données insuffisantes' | 'dans la trajectoire' | 'ajustement proposé' | 'attendre';
  message: string; trend: number | null; expected: number; kcalChange: number;
}
/** Pente du poids en kg par semaine (régression linéaire) : une pesée isolée ne décide rien. */
export function weightTrend(days: Record<ISODate, Day>, from: ISODate, to: ISODate) {
  const points = Object.values(days).filter((d) => d.date >= from && d.date <= to && d.log.weight).map((d) => [diffDays(d.date, from), d.log.weight!] as const);
  if (points.length < 4) return null;
  const span = Math.max(...points.map((p) => p[0])) - Math.min(...points.map((p) => p[0]));
  if (span < 13) return null;
  const mean = (k: 0 | 1) => points.reduce((s, p) => s + p[k], 0) / points.length;
  const x = mean(0), y = mean(1);
  const slope = points.reduce((s, p) => s + (p[0] - x) * (p[1] - y), 0) / points.reduce((s, p) => s + (p[0] - x) ** 2, 0);
  return slope * 7;
}

/** Compare la tendance réelle à la prévision. Aucune modification sans validation. */
export function reviewProgress(plan: GoalPlan, days: Record<ISODate, Day>, today: ISODate): Review {
  const from = [addDays(today, -28), plan.start].sort()[1];
  const expected = plan.weeklyKg;
  const trend = weightTrend(days, from, today);
  const recent = Object.values(days).filter((d) => d.date >= from && d.date < today);
  const elapsed = Math.max(1, diffDays(today, from));
  const logged = recent.filter((d) => Object.values(d.meals).some((m) => m.status === 'eaten') || d.extras.some((m) => m.status === 'eaten')).length;
  const none = { trend, expected, kcalChange: 0 };
  if (trend == null) return { ...none, status: 'données insuffisantes', message: 'Il faut au moins 4 pesées réparties sur 2 semaines depuis le début de l’objectif.' };
  const gap = trend - expected;
  const tolerance = Math.max(0.15, Math.abs(expected) * 0.4);
  if (Math.abs(gap) <= tolerance) return { ...none, status: 'dans la trajectoire', message: 'Ta tendance correspond à la prévision : rien à changer.' };
  if (logged / elapsed < 0.6) return { ...none, status: 'attendre', message: `Le journal ne couvre que ${logged} jour(s) sur ${elapsed} : impossible de savoir si l’écart vient des apports. Note tes repas avant d’ajuster.` };
  const average = (key: 'sleep' | 'hunger' | 'energy') => {
    const values = recent.map((d) => d.log[key]).filter((v): v is number => v != null);
    return values.length >= 4 ? values.reduce((a, b) => a + b, 0) / values.length : null;
  };
  const sleep = average('sleep'), hunger = average('hunger'), energy = average('energy');
  // eau et pesées : un écart d'une à deux semaines n'est pas une stagnation
  if (elapsed < 21) return { ...none, status: 'attendre', message: 'Moins de 3 semaines de recul : les variations d’eau dominent encore.' };
  const change = gap > 0 ? -125 : 125;
  if (change < 0 && ((sleep != null && sleep < 6) || (hunger != null && hunger >= 4) || (energy != null && energy <= 2))) {
    return { ...none, status: 'attendre', message: 'Sommeil court, faim forte ou énergie basse : améliore la récupération avant de réduire davantage.' };
  }
  return { ...none, status: 'ajustement proposé', kcalChange: change, message: `Tendance ${fr(trend)} kg par semaine pour ${fr(expected)} prévus : un ajustement de ${change > 0 ? '+' : ''}${change} kcal est proposé.` };
}

/** Ajustement validé après analyse, dans les mêmes limites de sécurité. */
export function adjustPlan(plan: GoalPlan, change: number): GoalPlan {
  const floor = Math.max(plan.bmr * 1.1, plan.inputs.sex === 'homme' ? 1600 : 1400);
  const kcal = round(clamp(plan.kcal + change, Math.min(floor, plan.kcal), plan.tdee * 1.2), 25);
  return { ...plan, kcal, carbs: Math.max(100, plan.carbs + (kcal - plan.kcal) / 4) };
}

export const fr = (v: number) => v.toLocaleString('fr-BE', { maximumFractionDigits: 2 });
export const frDate = (d: ISODate) => new Date(`${d}T12:00:00`).toLocaleDateString('fr-BE', { day: 'numeric', month: 'long', year: 'numeric' });
