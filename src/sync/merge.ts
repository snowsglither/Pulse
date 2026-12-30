/**
 * Fusion des réglages modifiés sur deux appareils, à partir de la dernière version commune.
 * Ce qui ne peut pas être gardé des deux côtés est signalé, jamais écrasé en silence.
 */
import { same } from './engine';

type Obj = Record<string, unknown>;
const MAPS = ['pantry', 'pantryExpiry', 'tastes', 'loads', 'checked', 'overrides', 'preferred', 'foodOverrides', 'stepRanges', 'moments'];
const SETS = ['favorites', 'excludedFoods', 'excludedTerms', 'medicalTerms', 'medicalFoods', 'refusedRecipes', 'likedExercises', 'refusedExercises', 'avoid', 'chefSeen', 'equipment', 'reviewedMonths', 'acceptedFoods'];
const BY_ID = ['sessions', 'memory', 'recipes', 'library', 'myFoods', 'exceptions', 'products'];
/** Ces réglages n'ont de sens qu'ensemble : ils viennent du même appareil. */
const GOAL = ['daily', 'targets', 'goalPlan', 'goalHistory', 'cycles', 'profile'];
const LABEL: Record<string, string> = {
  pantry: 'frigo', pantryExpiry: 'dates limites du frigo', tastes: 'goûts', objectif: 'objectif', sessions: 'séances enregistrées', memory: 'mémoire du coach',
  overrides: 'calendrier', daily: 'objectif du jour', targets: 'répartition des repas', profile: 'profil', cycles: 'cycles', loads: 'charges', recipes: 'recettes', coachHistory: 'conversation du coach', chefHistory: 'conversation du Chef',
};

export function mergeSettings(base: Obj, local: Obj, remote: Obj, localNewer: boolean, name: (id: string) => string = (id) => id) {
  const data: Obj = {};
  const lost: string[] = [];
  const choices: Choice[] = [];
  const pick = (a: unknown, b: unknown) => (localNewer ? a : b);
  /** Trois versions d'une même valeur ; `conflict` seulement si les deux côtés l'ont changée différemment. */
  const three = (b: unknown, l: unknown, r: unknown) => (same(l, r) || same(r, b) ? { value: l, conflict: false } : same(l, b) ? { value: r, conflict: false } : { value: pick(l, r), conflict: true });

  // sans nouveau plan d'un côté ou de l'autre, chaque valeur se fusionne seule (les calories ne suivent pas l'eau)
  const newPlan = !same(local.goalPlan ?? null, base.goalPlan ?? null) || !same(remote.goalPlan ?? null, base.goalPlan ?? null);
  const goalBoth = newPlan && GOAL.some((k) => !same(local[k], base[k])) && GOAL.some((k) => !same(remote[k], base[k])) && GOAL.some((k) => !same(local[k], remote[k]));
  if (goalBoth) {
    lost.push(LABEL.objectif);
    const goalOf = (s: Obj) => Object.fromEntries(GOAL.map((k) => [k, s[k]]));
    choices.push({ id: 'goal', key: 'goal', here: goalOf(local), there: goalOf(remote) });
  }
  for (const key of new Set([...Object.keys(local), ...Object.keys(remote)])) {
    const b = base[key], l = local[key], r = remote[key];
    if (goalBoth && GOAL.includes(key)) {
      data[key] = pick(l, r);
      // l'eau n'est pas liée à l'objectif : la seule modification qui en a été faite est gardée
      if (key === 'daily') {
        const [bw, lw, rw] = [b, l, r].map((x) => (x as Obj | undefined)?.waterMl);
        const water = three(bw, lw, rw);
        data[key] = { ...(data[key] as Obj), waterMl: water.value };
        if (water.conflict) choices.push({ id: 'daily.waterMl', key: 'daily', field: 'waterMl', here: lw, there: rw });
      }
      continue;
    }
    const whole = three(b, l, r);
    if (!whole.conflict) { data[key] = whole.value; continue; }
    if (MAPS.includes(key) || (!newPlan && ['daily', 'targets', 'profile'].includes(key))) {
      const [bm, lm, rm] = [b, l, r].map((x) => (x ?? {}) as Obj);
      const out: Obj = {};
      for (const id of new Set([...Object.keys(lm), ...Object.keys(rm)])) {
        const one = three(bm[id], lm[id], rm[id]);
        if (one.value !== undefined) out[id] = one.value;
        if (one.conflict) {
          lost.push(`${LABEL[key] ?? key} : ${name(id)}`);
          if (key === 'daily' || key === 'pantry') choices.push({ id: `${key}.${id}`, key, field: id, here: lm[id], there: rm[id] });
        }
      }
      data[key] = out;
    } else if (SETS.includes(key)) {
      const [bs, ls, rs] = [b, l, r].map((x) => (x ?? []) as unknown[]);
      // ajouts des deux côtés, et retraits des deux côtés
      data[key] = [...new Set([...ls, ...rs])].filter((x) => (ls.includes(x) && rs.includes(x)) || !bs.includes(x));
    } else if (BY_ID.includes(key) || (!newPlan && key === 'cycles')) {
      const index = (x: unknown) => new Map(((x ?? []) as { id: string }[]).map((e) => [e.id, e]));
      const [bi, li, ri] = [b, l, r].map(index);
      data[key] = [...new Set([...li.keys(), ...ri.keys()])].flatMap((id) => {
        const one = three(bi.get(id), li.get(id), ri.get(id));
        if (one.conflict) lost.push(LABEL[key] ?? key);
        return one.value ? [one.value] : [];
      });
    } else {
      data[key] = whole.value;
      lost.push(LABEL[key] ?? key);
    }
  }
  return { data, lost: [...new Set(lost)], choices };
}

/** Deux valeurs différentes d'un même réglage : celle de cet appareil (here) et celle de l'autre (there). */
export interface Choice { id: string; key: 'daily' | 'pantry' | 'goal'; field?: string; here: unknown; there: unknown }
const DAILY: Record<string, [string, string]> = { kcal: ['Calories par jour', 'kcal'], proteinMin: ['Protéines minimum', 'g'], proteinMax: ['Protéines maximum', 'g'], carbs: ['Glucides', 'g'], fat: ['Lipides', 'g'], waterMl: ['Eau', 'ml'] };

export function describeChoice(choice: Choice, name: (id: string) => string = (id) => id) {
  const [label, unit] = choice.key === 'daily' ? DAILY[choice.field!] ?? [choice.field!, ''] : [choice.key === 'pantry' ? `Frigo : ${name(choice.field!)}` : 'Objectif', ''];
  const text = (v: unknown) => (v == null ? 'rien'
    : choice.key === 'goal' ? `${Math.round(Number((v as { daily?: { kcal?: number } }).daily?.kcal))} kcal par jour`
    : `${Math.round(Number(v))} ${unit}`.trim());
  return { label, here: text(choice.here), there: text(choice.there) };
}

/** Les réglages après avoir gardé une des deux valeurs. */
export function applyChoice(settings: Obj, choice: Choice, side: 'here' | 'there'): Obj {
  const value = choice[side];
  if (choice.key === 'goal') {
    const chosen = value as Obj;
    const water = (settings.daily as Obj | undefined)?.waterMl; // l'eau n'est pas liée à l'objectif
    return { ...settings, ...chosen, daily: { ...(chosen.daily as Obj), waterMl: water } };
  }
  const map = { ...(settings[choice.key] as Obj) };
  if (value === undefined) delete map[choice.field!]; else map[choice.field!] = value;
  return { ...settings, [choice.key]: map };
}
