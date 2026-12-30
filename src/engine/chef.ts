/** PULSE Chef sans IA : stock, recettes réalisables, plats composés, remplacements et mémoire culinaire. */
import type { ISODate } from '../core/date';
import { RECIPES, RECIPE_BY_ID } from '../data/recipes';
import type { Appliance, Food, Item, Price, Recipe, RecipeSlot, Role, Settings, Taste } from '../types';
import { fitPortions, foodExcluded, recipeAllowed, recipeItems, type Rng } from './generator';
import { momentAllows } from './moments';
import { plain, quantity, searchCiqual, itemFromRow, type CiqualRow } from './journal';
import { itemsTotals } from './nutrition';
import { isCurrent } from './shopping';

export type Family = 'protein' | 'carb' | 'veg' | 'fat' | 'fruit' | 'other';
const FAMILIES: Record<Exclude<Family, 'other'>, string[]> = {
  protein: ['poulet', 'dinde', 'hache', 'steak', 'lardons', 'jambon_dinde', 'thon', 'oeuf', 'tofu', 'tempeh', 'seitan', 'lentilles', 'pois_chiches', 'haricots_rouges', 'saumon', 'cabillaud', 'sardine', 'crevettes', 'porc'],
  carb: ['riz', 'pates', 'pain', 'bun', 'tortilla', 'pdt', 'avoine', 'quinoa', 'semoule', 'boulgour', 'sarrasin', 'polenta', 'patate_douce'],
  veg: ['haricots', 'brocoli', 'carotte', 'courgette', 'oignon', 'poivron'],
  fat: ['huile', 'huile_olive', 'gouda', 'creme', 'mozzarella', 'feta', 'mayo'],
  fruit: ['banane', 'pomme', 'fraises'],
};
export function familyOf(food: Food): Family {
  const known = (Object.keys(FAMILIES) as (keyof typeof FAMILIES)[]).find((k) => FAMILIES[k].includes(food.id));
  if (known) return known;
  if (!food.kcal) return 'other';
  if (food.p * 4 / food.kcal > 0.35 && food.p >= 8) return 'protein';
  if (food.kcal < 70 && food.p < 5) return 'veg';
  if (food.f * 9 / food.kcal > 0.6) return 'fat';
  return food.c * 4 / food.kcal > 0.5 ? 'carb' : 'other';
}

/* ---------- Stock ---------- */
export interface StockChange { op: 'add' | 'set' | 'remove'; food: string; qty?: number; expires?: ISODate }
export function applyStock(settings: Settings, changes: StockChange[]): Settings {
  const pantry = { ...settings.pantry };
  const expiry = { ...settings.pantryExpiry };
  for (const c of changes) {
    if (c.op === 'remove') { delete pantry[c.food]; delete expiry[c.food]; continue; }
    if (c.qty != null) pantry[c.food] = Math.max(0, c.op === 'add' ? (pantry[c.food] ?? 0) + c.qty : c.qty);
    if (c.expires) expiry[c.food] = c.expires;
    if (!pantry[c.food]) { delete pantry[c.food]; delete expiry[c.food]; }
  }
  return { ...settings, pantry, pantryExpiry: expiry };
}
/** Après confirmation d'un plat préparé. */
export const consume = (settings: Settings, items: Item[]) =>
  applyStock(settings, items.filter((i) => settings.pantry[i.food] != null).map((i) => ({ op: 'set' as const, food: i.food, qty: Math.max(0, settings.pantry[i.food] - i.qty) })));
export const missing = (items: Item[], pantry: Record<string, number>) =>
  items.map((i) => ({ food: i.food, qty: Math.max(0, i.qty - (pantry[i.food] ?? 0)) })).filter((x) => x.qty > 0);

/** Mots courants → aliment du catalogue (tel qu'acheté, donc cru). */
export const FOOD_NAMES: [string, string][] = [
  ['frite', 'pdt'], ['flocon', 'avoine'], ['porridge', 'avoine'], ['shaker', 'whey'], ['shake', 'whey'], ['omelette', 'oeuf'], ['pancake', 'avoine'],
  ['blanc de poulet', 'poulet'], ['poulet', 'poulet'], ['dinde', 'dinde'], ['jambon', 'jambon_dinde'], ['steak', 'steak'], ['hache', 'hache'], ['lardon', 'lardons'], ['thon', 'thon'], ['saumon', 'saumon'], ['cabillaud', 'cabillaud'], ['sardine', 'sardine'], ['crevette', 'crevettes'], ['porc', 'porc'],
  ['oeuf', 'oeuf'], ['tofu', 'tofu'], ['tempeh', 'tempeh'], ['seitan', 'seitan'], ['lentille', 'lentilles'], ['pois chiche', 'pois_chiches'], ['haricot rouge', 'haricots_rouges'], ['haricot', 'haricots'],
  ['lait', 'lait'], ['gouda', 'gouda'], ['fromage blanc', 'fromage_blanc'], ['fromage', 'gouda'], ['mozzarella', 'mozzarella'], ['feta', 'feta'], ['creme', 'creme'],
  ['riz', 'riz'], ['pates', 'pates'], ['spaghetti', 'pates'], ['pain a burger', 'bun'], ['pain', 'pain'], ['tortilla', 'tortilla'], ['wrap', 'tortilla'], ['pomme de terre', 'pdt'], ['patate douce', 'patate_douce'], ['patate', 'pdt'],
  ['avoine', 'avoine'], ['quinoa', 'quinoa'], ['semoule', 'semoule'], ['boulgour', 'boulgour'], ['sarrasin', 'sarrasin'], ['polenta', 'polenta'],
  ['brocoli', 'brocoli'], ['carotte', 'carotte'], ['courgette', 'courgette'], ['oignon', 'oignon'], ['poivron', 'poivron'], ['banane', 'banane'], ['pomme', 'pomme'], ['fraise', 'fraises'],
  ['huile d\'olive', 'huile_olive'], ['huile', 'huile'], ['mayonnaise', 'mayo'], ['mayo', 'mayo'], ['beurre de cacahuete', 'cacahuete'], ['noix', 'noix'], ['whey', 'whey'],
];
/** Aliments reconnus dans un texte, le nom le plus long d'abord (« pomme de terre » avant « pomme »). */
export function findFoods(text: string, foods: Record<string, Food>): string[] {
  let rest = ` ${plain(text)} `;
  const found: { id: string; at: number }[] = [];
  const own = Object.values(foods).filter((f) => f.id.startsWith('c:')).map((f) => [plain(f.name.split(',')[0]), f.id] as [string, string]);
  for (const [name, id] of [...FOOD_NAMES, ...own].sort((a, b) => b[0].length - a[0].length)) {
    const re = new RegExp(`([^a-z])${name.replace(/ /g, 's? ')}s?(?![a-z])`);
    const hit = re.exec(rest);
    if (!hit || !foods[id]) continue;
    found.push({ id, at: hit.index });
    rest = rest.slice(0, hit.index + 1) + '_'.repeat(hit[0].length - 1) + rest.slice(hit.index + hit[0].length);
  }
  return [...new Set(found.sort((a, b) => a.at - b.at).map((f) => f.id))];
}
/** Un aliment hors catalogue est repris de CIQUAL, avec ses valeurs, jamais inventées. */
export function foodFromCiqual(row: CiqualRow): Food {
  const v = itemFromRow(row);
  return { id: `c:${v.code}`, name: v.name, unit: 'g', aisle: 'Ajouts', family: null, kcal: v.kcal, p: v.p, c: v.c, f: v.f, fib: v.fib, source: 'ciqual', ciqual: v.code };
}

export interface StockReading { changes: StockChange[]; added: Food[]; unknown: string[] }
/** « J'ai acheté 1 kg de poulet », « il me reste six œufs », « je n'ai plus de riz », « … vont bientôt périmer ». */
export function parseStock(sentence: string, foods: Record<string, Food>, rows: CiqualRow[], today: ISODate, soon: ISODate): StockReading {
  const out: StockReading = { changes: [], added: [], unknown: [] };
  const text = plain(sentence);
  const gone = /(je n'?ai |il n'?y a )?plus (de |d')|j'ai fini|termine/.test(text) && !/en plus/.test(text);
  const urgent = /perim|a consommer vite|bientot/.test(text);
  const op = gone ? 'remove' : /il (me )?reste|j'en ai encore/.test(text) ? 'set' : 'add';
  const cleaned = text.replace(/\b(j'ai|je n'ai|il me reste|il reste|achete|encore|plus|qui|vont|va|bientot|perimer|dans mon frigo|au frigo|chez moi|mon frigo contient|ajoute)\b/g, ' ');
  for (const segment of cleaned.split(/,(?!\d)|;| et | puis /)) {
    if (!segment.replace(/\b(du|de la|de|des|d'|le|la|les|un|une|a)\b/g, '').trim()) continue;
    const q = quantity(segment);
    let id = findFoods(q.rest, foods)[0];
    if (!id) {
      const label = q.rest.replace(/\b(du|de la|de l'|des|de|d'|le|la|les)\b/g, ' ').trim();
      const row = searchCiqual(rows, label.replace(/s$/, ''), 8).sort((a, b) => Number(/crue?\b/.test(plain(b[1]))) - Number(/crue?\b/.test(plain(a[1]))))[0];
      if (!row) { if (label) out.unknown.push(label); continue; }
      const food = foodFromCiqual(row);
      out.added.push(food);
      id = food.id;
    }
    const food = foods[id] ?? out.added.at(-1)!;
    const amount = q.grams != null ? (food.unit === 'piece' ? Math.round(q.grams / (food.gramsPerUnit ?? 1)) : q.grams)
      : q.count != null ? (food.unit === 'piece' ? q.count : q.count * (food.gramsPerUnit ?? 100)) : undefined;
    out.changes.push({ op: op === 'remove' ? 'remove' : op, food: id, qty: amount, ...(urgent ? { expires: soon > today ? soon : today } : {}) });
  }
  return out;
}

/* ---------- Recettes ---------- */
export const RAW_LABEL = 'Viandes, poissons et féculents pesés crus ; conserves pesées égouttées.';
const COOK: Record<string, [number, string]> = {
  poulet: [10, 'Coupe le poulet en morceaux et saisis-le jusqu’à ce qu’il soit cuit à cœur, sans trace rosée'],
  dinde: [10, 'Coupe la dinde en lanières et cuis-la jusqu’à ce qu’elle soit blanche à cœur'],
  porc: [12, 'Fais dorer le porc puis laisse-le cuire à cœur à feu moyen'],
  hache: [8, 'Émiette le haché et cuis-le entièrement'], steak: [6, 'Saisis le steak selon ta cuisson préférée'],
  lardons: [6, 'Fais revenir les lardons sans matière grasse'], jambon_dinde: [2, 'Coupe le jambon et ajoute-le en fin de cuisson'],
  oeuf: [5, 'Cuis les œufs brouillés ou au plat jusqu’à ce que le blanc soit pris'], thon: [2, 'Égoutte le thon et ajoute-le à la fin'],
  sardine: [2, 'Égoutte les sardines et ajoute-les à la fin'], saumon: [10, 'Cuis le saumon jusqu’à ce qu’il se détache à la fourchette'],
  cabillaud: [10, 'Cuis le cabillaud à couvert jusqu’à ce qu’il devienne opaque'], crevettes: [5, 'Saisis les crevettes jusqu’à ce qu’elles soient roses'],
  tofu: [8, 'Éponge le tofu, coupe-le en dés et fais-le dorer'], tempeh: [8, 'Tranche le tempeh et fais-le dorer'], seitan: [8, 'Émince le seitan et fais-le revenir'],
  lentilles: [25, 'Cuis les lentilles dans de l’eau bouillante'], pois_chiches: [5, 'Rince les pois chiches et réchauffe-les'], haricots_rouges: [5, 'Rince les haricots rouges et réchauffe-les'],
  riz: [12, 'Cuis le riz dans de l’eau bouillante'], pates: [10, 'Cuis les pâtes dans de l’eau bouillante'], pdt: [20, 'Coupe les pommes de terre et cuis-les jusqu’à ce qu’elles soient tendres'],
  patate_douce: [20, 'Coupe la patate douce en dés et cuis-la jusqu’à ce qu’elle soit tendre'], quinoa: [15, 'Rince puis cuis le quinoa'], semoule: [5, 'Couvre la semoule d’eau bouillante et laisse gonfler'],
  boulgour: [12, 'Cuis le boulgour à l’eau'], sarrasin: [15, 'Cuis le sarrasin à l’eau'], polenta: [8, 'Verse la polenta dans l’eau bouillante en remuant'],
  avoine: [4, 'Cuis l’avoine avec un peu d’eau'], pain: [3, 'Toaste le pain'], bun: [3, 'Toaste le pain à burger'], tortilla: [1, 'Réchauffe la tortilla'],
};
export const cooking = (food: Food) => COOK[food.id] ?? [8, `Prépare l’ingrédient « ${food.name} » selon son emballage`];
const BASE_QTY: Record<string, number> = { oeuf: 3, riz: 80, pates: 80, pdt: 250, patate_douce: 250, pain: 80, bun: 90, tortilla: 75, quinoa: 75, semoule: 75, boulgour: 75, sarrasin: 75, polenta: 70, avoine: 60, lentilles: 80, pois_chiches: 150, haricots_rouges: 150 };
export const baseQty = (food: Food, family: Family) => BASE_QTY[food.id] ?? (family === 'protein' ? 150 : family === 'veg' ? 150 : family === 'fat' ? (food.kcal > 700 ? 10 : 30) : 100);
export const shortName = (food: Food) => food.name.split(',')[0].replace(/\s+(crue?s?|sèches? crues?|surgelés|en conserve égouttés|au naturel égoutté|à l’huile égouttées)$/i, '').replace(/^Blanc de |^Escalope de /, '').trim().toLowerCase();

interface Style { id: string; cuisine: string; appliance: Appliance; title: (names: string) => string; finish: string; needs?: (p: Food, c?: Food) => boolean }
const STYLES: Style[] = [
  { id: 'poelee', cuisine: 'française', appliance: 'plaques', title: (n) => `Poêlée ${n}`, finish: 'Réunis le tout dans la poêle 3 minutes, sale, poivre.' },
  { id: 'saute', cuisine: 'asiatique', appliance: 'plaques', title: (n) => `Sauté façon asiatique ${n}`, finish: 'Fais sauter à feu vif 3 minutes en remuant. Sauce soja ou gingembre si tu en as.' },
  { id: 'bol', cuisine: 'méditerranéenne', appliance: 'plaques', title: (n) => `Bol méditerranéen ${n}`, finish: 'Dispose dans un bol, ajoute herbes et citron si tu en as.' },
  { id: 'frit', cuisine: 'congolaise et ouest-africaine (inspiration)', appliance: 'plaques', title: (n) => `Poêlée relevée ${n}`, finish: 'Fais revenir ensemble avec du piment, de l’ail ou des épices si tu en as.' },
  { id: 'italien', cuisine: 'italienne', appliance: 'plaques', title: (n) => `Assiette à l’italienne ${n}`, finish: 'Mélange hors du feu avec un peu d’eau de cuisson et des herbes.', needs: (_p, c) => c?.id === 'pates' },
  { id: 'omelette', cuisine: 'française', appliance: 'plaques', title: (n) => `Omelette garnie ${n}`, finish: 'Verse les œufs battus sur la garniture et laisse prendre à feu doux.', needs: (p) => p.id === 'oeuf' },
  { id: 'tartine', cuisine: 'belge', appliance: 'plaques', title: (n) => `Tartine chaude ${n}`, finish: 'Garnis le pain toasté et sers aussitôt.', needs: (_p, c) => ['pain', 'bun', 'tortilla'].includes(c?.id ?? '') },
  { id: 'gratin', cuisine: 'belge', appliance: 'four', title: (n) => `Gratin ${n}`, finish: 'Rassemble dans un plat et passe 10 minutes au four à 200 °C.' },
  { id: 'airfryer', cuisine: 'américaine', appliance: 'airfryer', title: (n) => `Plateau airfryer ${n}`, finish: 'Termine 6 minutes à l’airfryer à 190 °C en secouant à mi-cuisson.' },
  { id: 'micro', cuisine: 'rapide', appliance: 'micro-ondes', title: (n) => `Bol express ${n}`, finish: 'Réunis et réchauffe 2 minutes au micro-ondes.' },
];

export interface Request {
  ingredients?: string[]; strict?: boolean; count?: number; slot?: Exclude<RecipeSlot, 'snack'>; maxMinutes?: number; rng?: Rng; surprise?: boolean;
}
export interface Idea { recipe: Recipe; cuisine: string; missing: { food: string; qty: number }[]; composed: boolean; uses: string[] }
const soonIds = (settings: Settings, today: ISODate) => Object.entries(settings.pantryExpiry).filter(([, d]) => d >= today && d <= plusDays(today, 3)).map(([id]) => id);
const plusDays = (d: ISODate, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

const score = (idea: Idea, settings: Settings, today: ISODate, request: Request) => {
  const taste = settings.tastes[idea.recipe.id];
  const soon = soonIds(settings, today);
  return idea.uses.filter((id) => soon.includes(id)).length * 6 + (request.ingredients ?? []).filter((id) => idea.uses.includes(id)).length * 4
    - idea.missing.length * 1.5 + (taste === 'redo' ? 5 : taste === 'like' ? 2 : taste === 'dislike' ? -8 : 0)
    - (settings.chefSeen.lastIndexOf(idea.recipe.id) >= 0 ? (request.surprise ? 20 : 3) : 0) + (request.rng ?? Math.random)() * (request.surprise ? 8 : 2);
};

/** Plats composés à partir d'une protéine, d'un féculent et de légumes disponibles : ils ne sont pas dans la bibliothèque. */
export function compose(request: Request, settings: Settings, foods: Record<string, Food>): Idea[] {
  const pantry = settings.pantry;
  const listed = [...new Set([...(request.ingredients ?? []), ...(request.ingredients?.length && !request.strict ? [] : Object.keys(pantry))])];
  const usable = (id: string) => foods[id] && !foodExcluded(id, foods, { ...settings, extendedFoods: true }) && (!request.strict || (pantry[id] ?? 0) > 0);
  const of = (family: Family) => listed.filter((id) => usable(id) && familyOf(foods[id]) === family);
  const proteins = of('protein');
  const carbs: (string | undefined)[] = of('carb');
  const vegs: (string | undefined)[] = of('veg');
  const oil = of('fat').find((id) => foods[id].kcal > 700) ?? (!request.strict && usable('huile') ? 'huile' : undefined);
  const appliances = new Set(settings.appliances);
  const target = settings.targets[request.slot ?? 'dinner'];
  const ideas: Idea[] = [];
  for (const p of proteins) {
    for (const c of carbs.length ? carbs : [undefined]) {
      for (const v of vegs.length ? vegs : [undefined]) {
        for (const style of STYLES) {
          if (!appliances.has(style.appliance) || (style.needs && !style.needs(foods[p], c ? foods[c] : undefined))) continue;
          const parts = [p, c, v].filter(Boolean) as string[];
          const base: Item[] = [
            { food: p, qty: baseQty(foods[p], 'protein'), role: 'protein' as Role },
            ...(c ? [{ food: c, qty: baseQty(foods[c], 'carb'), role: 'carb' as Role }] : []),
            ...(v ? [{ food: v, qty: baseQty(foods[v], 'veg'), role: 'veg' as Role }] : []),
            ...(oil ? [{ food: oil, qty: 10, role: 'fat' as Role }] : []),
          ];
          let items = fitPortions(base, target, foods, settings.potatoMax);
          // avec le stock seul : jamais plus que ce qui est là
          if (request.strict) items = items.map((i) => ({ ...i, qty: Math.min(i.qty, pantry[i.food]) }));
          const cookTime = Math.max(...parts.map((id) => cooking(foods[id])[0])) + (style.appliance === 'four' ? 10 : 0);
          if (request.maxMinutes && cookTime + 8 > request.maxMinutes) continue;
          const names = `: ${parts.map((id) => shortName(foods[id])).join(', ')}`;
          const recipe: Recipe = {
            id: `chef-${style.id}-${parts.join('-')}`, name: style.title(names).slice(0, 80),
            slot: request.slot ?? 'dinner', protein: foods[p].family ?? p, prep: 8, cook: cookTime, items, sauce: 'none',
            steps: [
              'Pèse et prépare tous les ingrédients.',
              ...(v ? [`Coupe l’ingrédient « ${foods[v].name} » et fais-le cuire ${oil ? 'avec l’huile' : 'avec un fond d’eau'} 6 à 8 minutes.`] : []),
              ...(c ? [`${cooking(foods[c])[1]}.`] : []), `${cooking(foods[p])[1]}.`, style.finish,
            ],
            economic: 'Remplace la protéine par des œufs ou des légumineuses.', quick: 'Utilise un féculent déjà cuit et des légumes surgelés.',
          };
          if (!recipeAllowed(recipe, foods, { ...settings, extendedFoods: true }) || !momentAllows(items, request.slot ?? 'dinner', settings, request.ingredients)) continue;
          ideas.push({ recipe, cuisine: style.cuisine, composed: true, missing: missing(items, pantry), uses: parts });
        }
      }
    }
  }
  return ideas;
}

/** Recettes de la bibliothèque qui conviennent, avec ce qui manque dans le stock. */
export function fromLibrary(request: Request, settings: Settings, foods: Record<string, Food>): Idea[] {
  return RECIPES.filter((r) => r.slot !== 'snack' && (!request.slot || r.slot === request.slot) && recipeAllowed(r, foods, settings)
    && momentAllows(recipeItems(r), r.slot, settings, request.ingredients))
    .map((recipe) => {
      const items = fitPortions(recipeItems(recipe), settings.targets[recipe.slot as 'lunch'], foods, settings.potatoMax);
      return { recipe: { ...recipe, items, sauce: 'none' as const }, cuisine: '', composed: false, missing: missing(items, settings.pantry), uses: items.map((i) => i.food) };
    })
    .filter((x) => (!request.strict || !x.missing.length)
      && (!request.maxMinutes || x.recipe.prep + x.recipe.cook <= request.maxMinutes)
      && (!request.ingredients?.length || request.ingredients.some((id) => x.uses.includes(id))));
}

/** Plusieurs propositions réellement différentes : ni la même base ni le même style deux fois quand c'est possible. */
export function suggest(request: Request, settings: Settings, foods: Record<string, Food>, today: ISODate): Idea[] {
  const count = request.count ?? 3;
  const ranked = [...compose(request, settings, foods), ...fromLibrary(request, settings, foods)]
    .map((idea) => ({ idea, s: score(idea, settings, today, request) })).sort((a, b) => b.s - a.s).map((x) => x.idea);
  const picked: Idea[] = [];
  const signature = (i: Idea) => [...i.uses].sort().join();
  const style = (i: Idea) => (i.composed ? i.recipe.id.split('-')[1] : i.recipe.id);
  // du plus exigeant au plus souple : autre base et autre style, puis au moins autre chose à manger
  for (const different of [
    (a: Idea, b: Idea) => signature(a) !== signature(b) && style(a) !== style(b),
    (a: Idea, b: Idea) => style(a) !== style(b),
    (a: Idea, b: Idea) => a.recipe.id !== b.recipe.id,
  ]) {
    for (const idea of ranked) {
      if (picked.length >= count) return picked;
      if (!picked.includes(idea) && picked.every((x) => different(x, idea))) picked.push(idea);
    }
  }
  return picked;
}

/* ---------- Remplacements ---------- */
export const alternatives = (food: string, foods: Record<string, Food>, settings: Settings) => {
  const family = familyOf(foods[food]);
  return Object.values(foods).filter((f) => f.id !== food && familyOf(f) === family && f.id !== 'whey' && !foodExcluded(f.id, foods, { ...settings, extendedFoods: true }))
    .sort((a, b) => Number((settings.pantry[b.id] ?? 0) > 0) - Number((settings.pantry[a.id] ?? 0) > 0) || a.name.localeCompare(b.name, 'fr'));
};
/** Protéine : mêmes protéines ; le reste : mêmes calories. Borné pour rester une portion plausible. */
export function convert(qty: number, from: Food, to: Food) {
  const grams = from.unit === 'piece' ? qty * (from.gramsPerUnit ?? 1) : qty;
  const key = familyOf(from) === 'protein' && familyOf(to) === 'protein' ? 'p' : 'kcal';
  const wanted = familyOf(to) === 'veg' ? grams : grams * from[key] / Math.max(1, to[key]);
  const value = Math.min(grams * 2.5, Math.max(grams * 0.4, wanted));
  return to.unit === 'piece' ? Math.max(1, Math.round(value / (to.gramsPerUnit ?? 1))) : Math.max(5, Math.round(value / 5) * 5);
}
/** Change un seul ingrédient : les autres quantités restent ; étapes et valeurs suivent. `to` nul : on s'en passe. */
export function substitute(recipe: Recipe, from: string, to: string | null, foods: Record<string, Food>): Recipe {
  const items = recipe.items.flatMap((i) => (i.food !== from ? [i] : to ? [{ ...i, food: to, qty: convert(i.qty, foods[from], foods[to]) }] : []));
  const note = to ? `Remplacement : ${foods[to].name} à la place de « ${foods[from].name} ». ${cooking(foods[to])[1]} (environ ${cooking(foods[to])[0]} min).`
    : `Sans « ${foods[from].name} » : saute l’étape qui le concerne.`;
  const word = new RegExp(shortName(foods[from]).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
  const rename = (s: string) => (to ? s.replace(word, shortName(foods[to])) : s);
  return {
    ...recipe, id: `chef-${recipe.id.replace(/^chef-/, '')}-${from}-${to ?? 'sans'}`.slice(0, 90), name: to ? rename(recipe.name) === recipe.name ? `${recipe.name} (${shortName(foods[to])})` : rename(recipe.name) : `${recipe.name} sans ${shortName(foods[from])}`,
    cook: to ? Math.max(recipe.cook, cooking(foods[to])[0]) : recipe.cook, items, steps: [note, ...recipe.steps.filter((s) => !s.startsWith('Remplacement :') && !s.startsWith('Sans «')).map(rename)],
  };
}
/** « Je n'ai plus d'œufs, adapte le deuxième plat » : quel plat proposé, quel aliment, et par quoi. */
export function readDish(sentence: string, foods: Record<string, Food>): { index: number; food: string; to?: string; gone: boolean } | null {
  const t = plain(sentence);
  const rank = t.match(/\b(premier|1er|deuxieme|second|2e|2eme|troisieme|3e|3eme)\s+(plat|recette|proposition|idee)/);
  const [food, to] = findFoods(sentence, foods);
  if (!rank || !food) return null;
  return { index: /^(premier|1er)/.test(rank[1]) ? 0 : /^(deuxieme|second|2)/.test(rank[1]) ? 1 : 2, food, to, gone: /n'ai plus|plus (de |d')/.test(t) };
}

/** Un seul plat change. Le remplaçant vient du stock s'il y en a un du même rôle, sinon l'aliment est retiré. */
export function adaptDish(recipe: Recipe, food: string, to: string | undefined, settings: Settings, foods: Record<string, Food>): Recipe | null {
  if (!recipe.items.some((i) => i.food === food)) return null;
  const free = (id: string) => foods[id] && id !== food && !recipe.items.some((i) => i.food === id) && !foodExcluded(id, foods, { ...settings, extendedFoods: true });
  const next = to && free(to) ? to : Object.keys(settings.pantry).find((id) => free(id) && familyOf(foods[id]) === familyOf(foods[food]));
  return substitute(recipe, food, next ?? null, foods);
}

/** Sans four, les consignes passent à l'airfryer ou à la poêle. */
export function adaptSteps(recipe: Recipe, appliances: Appliance[]): string[] {
  if (appliances.includes('four') || !recipe.steps.some((s) => /four/i.test(s))) return recipe.steps;
  const instead = appliances.includes('airfryer') ? recipe.airfryer ?? 'à l’airfryer à 190 °C, en surveillant : compte environ un quart de temps en moins' : 'à la poêle à couvert, à feu moyen';
  return [`Sans four : ${instead.replace(/\.$/, '')}.`, ...recipe.steps];
}

/** Coût des quantités utilisées, seulement avec des prix actuels ; sinon il est annoncé partiel. */
export function recipeCost(items: Item[], prices: Price[], date: ISODate) {
  let cost = 0, priced = 0;
  for (const i of items) {
    const unit = prices.filter((p) => p.food === i.food && p.packQty > 0 && p.price > 0 && isCurrent(p, date)).map((p) => p.price / p.packQty).sort((a, b) => a - b)[0];
    if (unit != null) { cost += unit * i.qty; priced++; }
  }
  return priced ? { cost, complete: priced === items.length } : null;
}
export const nutritionOf = (items: Item[], foods: Record<string, Food>) => itemsTotals(items, foods);

/* ---------- Mémoire culinaire ---------- */
export function taste(settings: Settings, recipe: Recipe, value: Taste | 'never'): Settings {
  const without = (list: string[]) => list.filter((x) => x !== recipe.id);
  const tastes = { ...settings.tastes };
  const known = RECIPE_BY_ID[recipe.id] ? settings.recipes : [...settings.recipes, recipe].slice(-60);
  if (value === 'never') {
    delete tastes[recipe.id];
    return { ...settings, tastes, favorites: without(settings.favorites), refusedRecipes: [...without(settings.refusedRecipes), recipe.id] };
  }
  tastes[recipe.id] = value;
  return {
    ...settings, tastes, recipes: known, refusedRecipes: without(settings.refusedRecipes),
    favorites: value === 'dislike' ? without(settings.favorites) : [...without(settings.favorites), recipe.id],
  };
}
export const remember = (settings: Settings, ids: string[]): Settings =>
  ({ ...settings, chefSeen: [...settings.chefSeen.filter((x) => !ids.includes(x)), ...ids].slice(-60) });

/* ---------- Comprendre une demande sans IA ---------- */
export type Intent = 'journal' | 'stock' | 'cook' | 'replace' | 'goal' | 'ai';
export function intent(sentence: string): Intent {
  const t = plain(sentence);
  if (/\b(seche|prise de masse|lean bulk|recomposition|maintien|objectif)\b/.test(t)) return 'goal';
  if (/j'ai (mange|bu|pris)|j'ai deja mange/.test(t)) return 'journal';
  if (/n'ai (pas|plus) (de |d').*\bmais\b/.test(t)) return 'replace';
  if (/remplace|je n'ai pas de|je n'aime pas|pas de four|seulement un air ?fryer/.test(t)) return 'replace';
  if (/j'ai achete|il (me )?reste|n'ai plus|perim/.test(t)) return 'stock';
  if (/cuisine|recette|repas|plat|envie|fais-moi|propose|je veux|j'ai (du|de la|des|un|une)/.test(t)) return 'cook';
  return 'ai';
}
export interface Replacement { from?: string; to?: string; never: boolean; appliances?: Appliance[] }
/** « Remplace le riz par des pâtes », « je n'ai pas de crème », « seulement un air fryer ». */
export function readReplacement(sentence: string, foods: Record<string, Food>): Replacement {
  const t = plain(sentence);
  if (/pas de four|seulement un air ?fryer/.test(t)) return { never: false, appliances: /air ?fryer/.test(t) ? ['airfryer'] : ['plaques', 'micro-ondes'] };
  const [from, to] = findFoods(sentence, foods);
  return { from, to, never: /je n'aime pas|je ne mange (jamais|pas)/.test(t) };
}

/** Contraintes d'une demande de recette. */
export function readRequest(sentence: string, foods: Record<string, Food>): Request {
  const t = plain(sentence);
  const count = t.match(/\b(deux|trois|quatre|[2-4])\b (plats|recettes|idees|repas|propositions)/)?.[1];
  return {
    ingredients: findFoods(sentence, foods),
    strict: /seulement|uniquement|que ce que j'ai|avec ce que j'ai|ce que j'ai chez moi|mon stock/.test(t),
    count: count ? ({ deux: 2, trois: 3, quatre: 4 }[count] ?? Number(count)) : undefined,
    maxMinutes: /rapide|vite|avant d'aller|presse/.test(t) ? 25 : undefined,
    slot: /petit dejeuner|dejeuner|matin/.test(t) ? 'breakfast' : /\bdiner\b|midi/.test(t) ? 'lunch' : /souper|soir/.test(t) ? 'dinner' : undefined,
    surprise: /change|surprend|nouveau|different/.test(t),
  };
}
