/**
 * Fusion des réglages modifiés sur deux appareils, à partir de la dernière version commune.
 * Ce qui ne peut pas être gardé des deux côtés est signalé, jamais écrasé en silence.
 */
import { same } from './engine';

type Obj = Record<string, unknown>;
const MAPS = ['pantry', 'pantryExpiry', 'tastes', 'loads', 'checked', 'overrides', 'preferred', 'foodOverrides', 'stepRanges'];
const SETS = ['favorites', 'excludedFoods', 'excludedTerms', 'refusedRecipes', 'likedExercises', 'refusedExercises', 'avoid', 'chefSeen', 'equipment', 'reviewedMonths'];
const BY_ID = ['sessions', 'memory', 'recipes', 'library', 'myFoods', 'exceptions'];
/** Ces réglages n'ont de sens qu'ensemble : ils viennent du même appareil. */
const GOAL = ['daily', 'targets', 'goalPlan', 'goalHistory', 'cycles', 'profile'];
const LABEL: Record<string, string> = {
  pantry: 'frigo', pantryExpiry: 'dates limites du frigo', tastes: 'goûts', objectif: 'objectif', sessions: 'séances enregistrées', memory: 'mémoire du coach',
  overrides: 'calendrier', loads: 'charges', recipes: 'recettes', coachHistory: 'conversation du coach', chefHistory: 'conversation du Chef',
};

export function mergeSettings(base: Obj, local: Obj, remote: Obj, localNewer: boolean, name: (id: string) => string = (id) => id) {
  const data: Obj = {};
  const lost: string[] = [];
  const pick = (a: unknown, b: unknown) => (localNewer ? a : b);
  /** Trois versions d'une même valeur ; `conflict` seulement si les deux côtés l'ont changée différemment. */
  const three = (b: unknown, l: unknown, r: unknown) => (same(l, r) || same(r, b) ? { value: l, conflict: false } : same(l, b) ? { value: r, conflict: false } : { value: pick(l, r), conflict: true });

  const goalBoth = GOAL.some((k) => !same(local[k], base[k])) && GOAL.some((k) => !same(remote[k], base[k])) && GOAL.some((k) => !same(local[k], remote[k]));
  if (goalBoth) lost.push(LABEL.objectif);
  for (const key of new Set([...Object.keys(local), ...Object.keys(remote)])) {
    const b = base[key], l = local[key], r = remote[key];
    if (goalBoth && GOAL.includes(key)) { data[key] = pick(l, r); continue; }
    const whole = three(b, l, r);
    if (!whole.conflict) { data[key] = whole.value; continue; }
    if (MAPS.includes(key)) {
      const [bm, lm, rm] = [b, l, r].map((x) => (x ?? {}) as Obj);
      const out: Obj = {};
      for (const id of new Set([...Object.keys(lm), ...Object.keys(rm)])) {
        const one = three(bm[id], lm[id], rm[id]);
        if (one.value !== undefined) out[id] = one.value;
        if (one.conflict) lost.push(`${LABEL[key] ?? key} : ${name(id)}`);
      }
      data[key] = out;
    } else if (SETS.includes(key)) {
      const [bs, ls, rs] = [b, l, r].map((x) => (x ?? []) as unknown[]);
      // ajouts des deux côtés, et retraits des deux côtés
      data[key] = [...new Set([...ls, ...rs])].filter((x) => (ls.includes(x) && rs.includes(x)) || !bs.includes(x));
    } else if (BY_ID.includes(key)) {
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
  return { data, lost: [...new Set(lost)] };
}
