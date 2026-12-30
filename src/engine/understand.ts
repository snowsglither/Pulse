/**
 * Comprend une demande alimentaire libre (familière, avec fautes) et choisit une recette, sans IA.
 * Les quantités et les valeurs viennent toujours du moteur nutritionnel.
 */
import { addDays, type ISODate } from '../core/date';
import { RECIPES } from '../data/recipes';
import type { Day, Food, Item, Recipe, RecipeSlot, Settings, Slot } from '../types';
import { baseQty, compose, cooking, familyOf, FOOD_NAMES, findFoods, shortName } from './chef';
import { fitPortions, recipeAllowed, recipeItems, type Rng } from './generator';
import { plain } from './journal';
import { momentAllows, newFoods, prefOf } from './moments';
import { allMeals, itemsTotals, mealTotals } from './nutrition';

/* ---------- Fautes et langage familier ---------- */
const KEYWORDS = 'matin midi soir dejeuner diner souper collation gouter demain apres hier envie veux voudrais choisis choisir surprends propose recette repas cuisine flemme rapide minutes trouve sucre sale sauce remplace calories reste plus jamais soit avec proteines viande poisson legumes mange manger pris boire oublie enleve retire supprime moitie meme quelque chose trucs seulement uniquement ajoute planning compter'.split(' ');
const COMMON = 'comme homme somme pomme donne bonne fait faire sans moins chose petit grand peux aussi tout bien rien voila alors apres avant entre leurs notre votre cette celui celle quand parce autre encore toujours juste sais fois mais pour dans chez mon mes ton tes des les une'.split(' ');
const VOCAB = [...new Set([...KEYWORDS, ...FOOD_NAMES.flatMap(([n]) => n.split(/[^a-z]+/))])].filter((w) => w.length >= 4);
/** Une lettre changée, ajoutée, oubliée ou deux lettres inversées. */
function close(a: string, b: string): boolean {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i)
    || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
}
export function normalize(sentence: string): string {
  const spoken = plain(sentence)
    .replace(/\bj ?veux\b/g, 'je veux').replace(/\bjai\b/g, 'j\'ai').replace(/\bg (mange|pris|bu|envie)\b/g, 'j\'ai $1')
    .replace(/\bp(e)?ti(t)? ?dej\b/g, 'petit dejeuner').replace(/\bapresmidi\b/g, 'apres midi').replace(/\bblue? ?band\b/g, 'beurre');
  return spoken.replace(/[a-z]{5,}/g, (word) => {
    const bare = word.replace(/s$/, '');
    if (VOCAB.includes(word) || VOCAB.includes(bare) || COMMON.includes(word) || COMMON.includes(bare)) return word;
    // d'abord une lettre doublée ou oubliée (« paates » → pâtes, pas patate)
    const single = (w: string) => w.replace(/s$/, '').replace(/(.)\1+/g, '$1');
    return VOCAB.find((v) => single(v) === single(word)) ?? VOCAB.find((v) => close(bare, v.replace(/s$/, ''))) ?? word;
  });
}

/* ---------- Demande ---------- */
export type Kind = 'cook' | 'journal' | 'half' | 'forgot' | 'remove' | 'pref' | 'same' | 'sauce' | 'stock' | 'goal' | 'replace' | 'ai';
export interface Option { foods: string[]; groups: string[][] }
export interface Ask {
  kind: Kind; text: string; date: ISODate; slot?: RecipeSlot; options: Option[]; refused: string[];
  maxMinutes?: number; taste?: 'sucre' | 'sale'; kcal?: number; surprise: boolean; choose: boolean; unknown: string[];
  pref?: { slot: RecipeSlot; avoid?: string[]; only?: string[] };
}
export const GROUPS: Record<string, string[]> = {
  viande: ['poulet', 'steak', 'hache', 'dinde', 'porc'], poisson: ['saumon', 'cabillaud', 'thon', 'sardine', 'crevettes'],
  legume: ['haricots', 'brocoli', 'carotte', 'courgette', 'poivron'], fruit: ['banane', 'pomme', 'fraises'],
};
const slotIn = (t: string): RecipeSlot | undefined => (/petit[- ]dejeuner|\bdejeuner\b|\bmatin/.test(t) ? 'breakfast' : /\bmidi\b|\bdiner\b/.test(t) ? 'lunch'
  : /\bsoir\b|\bsouper\b/.test(t) ? 'dinner' : /collation|gouter|en-?cas/.test(t) ? 'snack' : undefined);
const WHEY = /(avec |et )(des |de la |de |un peu de )?proteines?\b|proteine en poudre/;
function optionOf(segment: string, foods: Record<string, Food>): Option {
  const found = findFoods(segment, foods);
  if (WHEY.test(segment) && !found.includes('whey') && foods.whey) found.push('whey');
  return { foods: found, groups: Object.entries(GROUPS).filter(([name]) => new RegExp(`\\b${name}s?\\b`).test(segment)).map(([, ids]) => ids) };
}
const NOT_FOOD = 'quelque chose truc trucs repas plat recette manger dejeuner diner souper collation matin midi soir demain nouveau different bon bonne rapide sucre sale leger lourd maison viande poisson legume legumes fruit fruits proteine proteines sauce'.split(' ');

export function understand(sentence: string, foods: Record<string, Food>, today: ISODate): Ask {
  const t = normalize(sentence);
  const date = /apres[- ]demain/.test(t) ? addDays(today, 2) : /\bdemain\b/.test(t) ? addDays(today, 1) : today;
  // refus : « sans oignon », « pas de crème », « j'ai plus de poulet »
  const refusedParts = [...t.matchAll(/\b(sans|pas de|pas d'|plus de|plus d'|j'aime pas les|j'aime pas)\s+([a-z' ]+?)(?=$|[,.;!?]| et | mais | avec | pour )/g)];
  const refused = [...new Set(refusedParts.flatMap((m) => findFoods(m[2], foods)))];
  const slot = slotIn(t);
  const minutes = t.match(/(\d{1,3}) ?(min|minute)/);
  const kcal = t.match(/(\d{3,4}) ?(kcal|calories?)/);
  const ask: Ask = {
    kind: 'ai', text: t, date, slot, options: [], refused,
    maxMinutes: minutes ? Number(minutes[1]) : /flemme|rapide|vite|presse|avant d'aller/.test(t) ? 15 : undefined,
    taste: /\bsucree?s?\b/.test(t) ? 'sucre' : /\bsalee?s?\b/.test(t) ? 'sale' : undefined,
    kcal: kcal ? Number(kcal[1]) : undefined, surprise: /surprend|change|nouveau|different/.test(t), choose: /choisi|peu importe|comme tu veux|je sais pas|surprend|trouve/.test(t), unknown: [],
  };
  // options : « soit A soit B » ou « A ou B »
  let cooked = t;
  for (const m of refusedParts) cooked = cooked.replace(m[0], ' ');
  const parts = cooked.split(/\bsoit\b/).length > 2 ? cooked.split(/\bsoit\b/).slice(1) : cooked.split(/\bou bien\b|\bou\b/);
  const options = parts.map((p) => optionOf(p, foods)).filter((o) => o.foods.length || o.groups.length);
  ask.options = options.length ? options : [optionOf(cooked, foods)];

  const prefForbid = /ne (me |m')?(propose|mets|donne|met)s?\b.*\b(plus|jamais)\b|\bjamais\b.*\b(le matin|au dejeuner|le midi|au diner|le soir|au souper)/.test(t);
  const every = /tous les (matins|midis|soirs)|chaque (matin|midi|soir)/.exec(t);
  if (prefForbid && slot) {
    const after = t.slice(t.indexOf('jamais') >= 0 ? t.indexOf('jamais') : 0);
    const named = findFoods(after, foods).length ? findFoods(after, foods) : findFoods(t, foods);
    if (named.length) return { ...ask, kind: 'pref', pref: { slot, avoid: named } };
  }
  if (every && !/j'ai|mange/.test(t)) {
    const s: RecipeSlot = every[0].includes('matin') ? 'breakfast' : every[0].includes('midi') ? 'lunch' : 'dinner';
    const named = [...new Set(ask.options.flatMap((o) => o.foods))].filter((f) => f !== 'whey' || ask.options.every((o) => o.foods.includes('whey')));
    if (named.length) return { ...ask, kind: 'pref', slot: s, pref: { slot: s, only: named } };
  }
  const journalSlotDate = /\bhier\b/.test(t) && !/qu'hier|comme hier/.test(t) ? addDays(today, -1) : today;
  if (/\bmoitie\b/.test(t) && /mange|pris|\bbu\b/.test(t)) return { ...ask, kind: 'half', date: journalSlotDate };
  if (/oublie (de |d')?(compter|noter|ajouter|mettre)/.test(t)) return { ...ask, kind: 'forgot', date: journalSlotDate };
  if (/^(enleve|retire|supprime|efface)\b|je (ne )?l'ai pas (bu|mange|pris)|j'ai pas (bu|mange) (le|la|les|mon|ma) /.test(t)) return { ...ask, kind: 'remove', date: journalSlotDate };
  if (/remplace (juste |seulement |uniquement )?(la |ma )?sauce|change (juste |seulement )?(la )?sauce|autre sauce/.test(t)) return { ...ask, kind: 'sauce' };
  const swapMeal = /remplace (mon|le) (petit[- ])?(dejeuner|diner|souper|repas|collation)\b.*?\bpar\b(.*)/.exec(t);
  if (swapMeal) return { ...ask, kind: 'cook', options: [optionOf(swapMeal[4], foods)] };
  if (/\b(seche|prise de masse|lean bulk|recomposition|maintien|objectif)\b/.test(t)) return { ...ask, kind: 'goal' };
  if (/j'ai (deja )?(mange|bu|pris)\b|je viens de (manger|boire|prendre)/.test(t)) return { ...ask, kind: 'journal', date: journalSlotDate };
  if (/meme (repas|chose|plat|truc)?.*qu'? ?hier|comme hier/.test(t)) return { ...ask, kind: 'same' };
  if (/j'ai achete|perim|il (me )?reste (?!.*(kcal|calorie))|(n'ai|j'ai) plus (de |d')/.test(t)) return { ...ask, kind: 'stock' };
  if (/n'ai pas (de |d').*\bmais\b|^remplace|je n'ai pas de|je n'aime pas|pas de four|seulement un air ?fryer/.test(t)) return { ...ask, kind: 'replace' };
  const wants = /cuisine|recette|repas|\bplats?\b|envie|fais[- ]moi|prepare|propose|je veux|voudrais|choisi|surprend|flemme|trouve|quelque chose|un truc|calorie|kcal|\bsucre|\bsale|dejeuner|diner|souper|ce soir|ce midi|demain|j'ai (du|de la|des|un|une)\b|\bsoit\b/.test(t);
  if (!wants) return ask;
  // un aliment cité que le catalogue ne connaît pas : on le dit au lieu de l'ignorer
  const unknown = [...t.matchAll(/(?:envie (?:de |d')|avec (?:des |du |de la |un |une )|je veux (?:des |du |de la |un |une ))([a-z]{4,})/g)]
    .map((m) => m[1]).filter((w) => !NOT_FOOD.includes(w) && !NOT_FOOD.includes(w.replace(/s$/, '')) && !findFoods(w, foods).length);
  return { ...ask, kind: 'cook', unknown: [...new Set(unknown)] };
}

/* ---------- Choix d'une recette ---------- */
export interface World { settings: Settings; foods: Record<string, Food>; days: Record<ISODate, Day>; today: ISODate }
export interface Proposal { recipe: Recipe; slot: RecipeSlot; date: ISODate; why: string[]; newFoods: string[]; composed: boolean; option: number }
const SWEET = ['banane', 'pomme', 'fraises', 'whey'];
const SAVOURY = ['jambon_dinde', 'gouda', 'poulet', 'huile', 'huile_olive', 'mayo', 'thon', 'lardons', 'steak', 'hache', 'dinde', 'mozzarella', 'feta'];
export const isSweet = (items: Item[]) => items.some((i) => SWEET.includes(i.food)) && !items.some((i) => SAVOURY.includes(i.food));
const has = (items: Item[], id: string) => items.some((i) => i.food === id);
const matches = (items: Item[], o: Option) => o.foods.every((f) => has(items, f)) && o.groups.every((g) => g.some((f) => has(items, f)));

function targetFor(slot: RecipeSlot, ask: Ask, world: World): [number, number] {
  const base: [number, number] = slot === 'snack' ? [300, 22] : world.settings.targets[slot as Slot];
  if (!ask.kcal) return base;
  const day = world.days[ask.date];
  const eaten = day ? allMeals(day).filter((m) => m.status === 'eaten').reduce((n, m) => n + mealTotals(m, world.foods).p, 0) : 0;
  const protein = Math.max(15, Math.min(world.settings.daily.proteinMin - eaten, ask.kcal / 10));
  return [ask.kcal, Math.round(protein)];
}
/** Assemblage direct des aliments demandés, quand aucune recette ne les réunit. */
function assemble(option: Option, slot: RecipeSlot, foods: Record<string, Food>): Recipe | null {
  const ids = [...option.foods, ...option.groups.filter((g) => !g.some((f) => option.foods.includes(f))).map((g) => g.find((f) => foods[f]) ?? g[0])];
  if (!ids.length) return null;
  const items: Item[] = ids.map((id) => {
    const family = familyOf(foods[id]);
    return { food: id, qty: id === 'whey' ? 30 : id === 'lait' ? 250 : baseQty(foods[id], family), role: family === 'protein' ? 'protein' : family === 'carb' ? 'carb' : family === 'veg' ? 'veg' : family === 'fat' ? 'fat' : 'fixed' };
  });
  const main = ids.find((id) => familyOf(foods[id]) === 'protein') ?? ids[0];
  return {
    id: `chef-assiette-${[...ids].sort().join('-')}`, name: `Assiette ${ids.map((id) => shortName(foods[id])).join(', ')}`.slice(0, 80), slot, protein: foods[main].family ?? main,
    prep: 5, cook: Math.max(0, ...ids.map((id) => cooking(foods[id])[0])), items, sauce: 'none',
    steps: ['Pèse les ingrédients.', ...ids.map((id) => `${cooking(foods[id])[1]}.`), 'Réunis et assaisonne.'], economic: 'Utilise ce que tu as déjà.', quick: 'Prépare les féculents la veille.',
  };
}

export function propose(ask: Ask, world: World, skip: string[] = [], rng: Rng = Math.random): Proposal | null {
  const { settings: s, foods, days, today } = world;
  const hour = new Date().getHours();
  const slot: RecipeSlot = ask.slot ?? (hour < 10 ? 'breakfast' : hour < 14 ? 'lunch' : hour < 17 ? 'snack' : 'dinner');
  const target = targetFor(slot, ask, world);
  const open = { ...s, extendedFoods: true };
  const recent = (back: number) => { const d = days[addDays(ask.date, -back)]; return d ? allMeals(d).map((m) => m.recipeId) : []; };
  const meal = slot === 'snack' ? undefined : days[ask.date]?.meals[slot as Slot];

  const best = (option: Option, index: number) => {
    const asked = [...option.foods, ...option.groups.flat()];
    const usable = (r: Recipe) => {
      const items = recipeItems(r);
      return !skip.includes(r.id) && r.id !== meal?.recipeId && recipeAllowed(r, foods, open) && matches(items, option) && !ask.refused.some((f) => has(items, f))
        && momentAllows(items, slot, s, asked) && (!ask.taste || (ask.taste === 'sucre') === isSweet(items));
    };
    const slots: RecipeSlot[] = slot === 'lunch' || slot === 'dinner' ? ['lunch', 'dinner'] : [slot];
    let pool = RECIPES.filter((r) => slots.includes(r.slot) && usable(r));
    // demandé hors de son moment habituel (« des pâtes ce matin ») : l'explicite l'emporte
    if (!pool.length && asked.length) pool = RECIPES.filter(usable);
    if (slot === 'lunch' || slot === 'dinner') pool = [...pool, ...compose({ slot: slot as Slot, ingredients: option.foods }, open, foods).map((i) => i.recipe).filter((r) => usable(r) && !r.items.some((i) => newFoods([i], foods, s).length && !asked.includes(i.food)))];
    // pas de nouvel aliment spontané, sauf s'il ne reste rien d'autre
    const known = pool.filter((r) => !newFoods(recipeItems(r), foods, s).some((f) => !asked.includes(f)));
    if (known.length) pool = known;
    let timed = ask.maxMinutes ? pool.filter((r) => r.prep + r.cook <= ask.maxMinutes!) : pool;
    // pressé : un plat rapide d'un autre moment (des tartines le soir) vaut mieux qu'un plat trop long
    if (ask.maxMinutes && !timed.length) timed = RECIPES.filter((r) => r.prep + r.cook <= ask.maxMinutes! && usable(r) && !newFoods(recipeItems(r), foods, s).some((f) => !asked.includes(f)));
    const late = !!ask.maxMinutes && !timed.length && pool.length > 0;
    const fastest = late ? Math.min(...pool.map((r) => r.prep + r.cook)) : 0;
    pool = late ? pool.filter((r) => r.prep + r.cook <= fastest + 3) : timed;
    let composed = false;
    if (!pool.length) {
      const made = assemble(option, slot, foods);
      if (!made || skip.includes(made.id) || !recipeAllowed(made, foods, open) || ask.refused.some((f) => has(made.items, f))) return null;
      pool = [made];
      composed = true;
    }
    const scored = pool.map((r) => {
      const items = fitPortions(recipeItems(r), target, foods, s.potatoMax);
      const total = itemsTotals(items, foods);
      const score = -(recent(1).includes(r.id) ? 30 : 0) - ([2, 3, 4].some((n) => recent(n).includes(r.id)) ? 10 : 0) - (s.chefSeen.includes(r.id) ? 6 : 0)
        + (s.tastes[r.id] === 'redo' ? 6 : s.tastes[r.id] === 'like' ? 3 : s.tastes[r.id] === 'dislike' ? -15 : 0) + (s.favorites.includes(r.id) ? 2 : 0)
        - Math.abs(total.kcal - target[0]) / 40 - Math.max(0, target[1] - total.p) / 5 - (r.prep + r.cook) / (late || ask.maxMinutes ? 2 : 30)
        + rng() * (ask.surprise ? 12 : 3) - (r.id.startsWith('chef-') ? 2 : 0);
      return { r, items, total, score, late, composed: composed || r.id.startsWith('chef-'), index };
    }).sort((a, b) => b.score - a.score);
    return scored[0];
  };

  const results = ask.options.map(best).filter((x) => !!x);
  if (!results.length) return null;
  const win = results.sort((a, b) => b!.score - a!.score)[0]!;
  const why: string[] = [];
  const label = (o: Option) => [...o.foods.map((f) => foods[f] && shortName(foods[f]).replace(/ \(.*\)/, '')), ...(o.groups.length && !o.foods.length ? ['au choix'] : [])].filter(Boolean).join(' + ') || 'au choix';
  if (ask.options.length > 1) why.push(`Entre ${ask.options.map(label).join(' et ')}, j’ai choisi ${label(ask.options[win.index])} : ${Math.round(win.total.p)} g de protéines et pas déjà mangé récemment. « Autre proposition » montre l’autre.`);
  why.push(ask.kcal ? `Ajusté à tes ${ask.kcal} kcal (au plus près : ${Math.round(win.total.kcal)} kcal).` : `Portions calculées pour ton ${slot === 'breakfast' ? 'déjeuner' : slot === 'lunch' ? 'dîner' : slot === 'dinner' ? 'souper' : 'en-cas'} (${target[0]} kcal, ${target[1]} g de protéines visés).`);
  if (win.late) why.push(`Rien ne se prépare en ${ask.maxMinutes} minutes avec ces critères : voici le plus rapide (${win.r.prep + win.r.cook} min).`);
  if (recent(1).includes(win.r.id)) why.push('Tu l’as déjà eu hier : c’est la seule recette qui respecte ta demande.');
  if (prefOf(s, slot).only.length && !ask.options.some((o) => o.foods.length)) why.push('Suit ta préférence pour ce moment de la journée.');
  if (win.composed) why.push('Combinaison composée par PULSE à partir de tes aliments : goûte et ajuste.');
  return {
    recipe: { ...win.r, items: win.items, sauce: 'none', slot }, slot, date: ask.date < today ? today : ask.date, why,
    newFoods: newFoods(win.items, foods, s), composed: win.composed, option: win.index,
  };
}

/* ---------- Réponse du modèle : rien n'est repris sans contrôle ---------- */
export interface Idea { nom: string; aliments: string[]; etapes: string[] }
const KINDS: Kind[] = ['cook', 'journal', 'half', 'forgot', 'remove', 'pref', 'same', 'sauce', 'stock', 'goal', 'replace', 'ai'];
const MOMENTS: RecipeSlot[] = ['breakfast', 'lunch', 'dinner', 'snack'];

/** Fusionne ce que le modèle a compris avec la lecture locale. Faux ou illisible : la lecture locale seule. */
export function fromModel(raw: unknown, local: Ask, foods: Record<string, Food>, today: ISODate): { ask: Ask; idea?: Idea } | null {
  const x = (raw ?? {}) as Record<string, any>;
  if (!KINDS.includes(x.genre)) return null;
  const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((i): i is string => typeof i === 'string') : []);
  const known = (v: unknown) => [...new Set(list(v).map((i) => i.split(' ')[0]).filter((i) => foods[i]))];
  const moment = (v: unknown) => (MOMENTS.includes(v as RecipeSlot) ? (v as RecipeSlot) : undefined);
  const number = (v: unknown, min: number, max: number) => (typeof v === 'number' && v >= min && v <= max ? v : undefined);
  const day = number(x.jour, -1, 13);
  const options: Option[] = (Array.isArray(x.options) ? x.options : []).map((o: any) => ({ foods: known(o?.aliments), groups: list(o?.groupes).flatMap((g) => (GROUPS[g] ? [GROUPS[g]] : [])) }))
    .filter((o: Option) => o.foods.length || o.groups.length);
  const slot = moment(x.moment) ?? local.slot;
  const prefSlot = moment(x.pref?.moment) ?? slot;
  const never = known(x.pref?.jamais), only = known(x.pref?.seulement);
  // une préférence sans moment ou sans aliment reconnu ne peut pas être enregistrée
  const kind: Kind = x.genre === 'pref' && !(prefSlot && (never.length || only.length)) ? local.kind : x.genre;
  const ask: Ask = {
    ...local, kind, slot, date: day === undefined ? local.date : addDays(today, day),
    options: options.length ? options : local.options,
    // un refus repéré localement n'est jamais perdu
    refused: [...new Set([...local.refused, ...known(x.refus)])],
    maxMinutes: number(x.minutes, 1, 240) ?? local.maxMinutes, kcal: number(x.kcal, 100, 2500) ?? local.kcal,
    taste: x.gout === 'sucre' || x.gout === 'sale' ? x.gout : local.taste,
    surprise: x.surprise === true || local.surprise, choose: x.choisir === true || local.choose,
    unknown: list(x.inconnus).slice(0, 5),
    pref: kind === 'pref' && prefSlot ? { slot: prefSlot, ...(never.length ? { avoid: never } : { only }) } : local.pref,
  };
  const idea = x.idee && typeof x.idee.nom === 'string' && known(x.idee.aliments).length >= 2
    ? { nom: x.idee.nom.slice(0, 80), aliments: known(x.idee.aliments).slice(0, 7), etapes: list(x.idee.etapes).slice(0, 10) } : undefined;
  return { ask, idea };
}

/** La recette imaginée par le modèle : ingrédients contrôlés, quantités et valeurs calculées ici. */
export function fromIdea(idea: Idea, ask: Ask, world: World): Proposal | null {
  const { settings: s, foods, today } = world;
  const slot: RecipeSlot = ask.slot ?? 'dinner';
  const base = assemble({ foods: idea.aliments, groups: [] }, slot, foods);
  if (!base) return null;
  const recipe: Recipe = { ...base, id: `chef-gemma-${slot}-${[...idea.aliments].sort().join('-')}`, name: idea.nom, steps: idea.etapes.length ? idea.etapes : base.steps };
  const asked = ask.options.flatMap((o) => o.foods);
  if (!recipeAllowed(recipe, foods, { ...s, extendedFoods: true }) || !momentAllows(recipe.items, slot, s, asked) || ask.refused.some((f) => has(recipe.items, f))) return null;
  if (ask.options.some((o) => o.foods.length) && !ask.options.some((o) => matches(recipe.items, o))) return null;
  if (ask.maxMinutes && recipe.prep + recipe.cook > ask.maxMinutes) return null;
  const target = targetFor(slot, ask, world);
  const items = fitPortions(recipe.items, target, foods, s.potatoMax);
  return {
    recipe: { ...recipe, items }, slot, date: ask.date < today ? today : ask.date, composed: true, option: 0, newFoods: newFoods(items, foods, s),
    why: ['Recette imaginée par Gemma avec tes aliments ; quantités et valeurs calculées par PULSE.', `Visé : ${target[0]} kcal et ${target[1]} g de protéines.`],
  };
}
