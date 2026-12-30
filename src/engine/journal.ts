/**
 * Journal alimentaire sans IA : lit une phrase, propose des aliments et des portions, calcule avec CIQUAL.
 * Rien n'est inventé : un aliment inconnu reste inconnu, une portion supposée est marquée comme estimation.
 */
import type { Day, Food, LoggedItem, Meal, Slot } from '../types';
import { logMeal } from './coach';
import { mealTotals } from './nutrition';
import { uid } from './generator';

export type CiqualRow = [string, string, number, number, number | null, number | null, number | null];

export const plain = (s: string) => s.toLowerCase().replace(/œ/g, 'oe').replace(/[’`]/g, '\'').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const words = (s: string) => plain(s).split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !['de', 'du', 'des', 'la', 'le', 'au', 'aux', 'en', 'et'].includes(w));
const stem = (w: string) => w.replace(/(s|x)$/, '');

export function searchCiqual(rows: CiqualRow[], query: string, limit = 5): CiqualRow[] {
  const wanted = words(query).map(stem);
  if (!wanted.length) return [];
  return rows.map((row) => {
    const name = words(row[1]).map(stem);
    const hits = wanted.filter((w) => name.some((n) => n === w)).length;
    return { row, score: hits === wanted.length ? hits * 100 + (name[0] === wanted[0] ? 40 : 0) - name.length : 0 };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, limit).map((x) => x.row);
}

/** Portions usuelles : `piece` pour un nombre, `serving` sans quantité. Code CIQUAL de l'aliment tel que mangé. */
interface Reference { keys: string[]; code: string; piece: number; serving: number; liquid?: boolean }
const R = (keys: string, code: string, piece: number, serving = piece, liquid = false): Reference => ({ keys: keys.split('|'), code, piece, serving, liquid });
export const REFERENCES: Reference[] = [
  R('riz', '9104', 180), R('pates|spaghetti|macaroni|penne', '9811', 200), R('frites|frite', '4030', 150), R('pomme de terre|patate', '4003', 90, 250),
  R('puree', '4040', 200), R('semoule|couscous cuit', '25029', 300), R('couscous poulet', '25138', 350), R('banane plantain|plantain', '53101', 150), R('manioc', '54034', 200),
  R('poulet', '36018', 120), R('dinde', '36306', 120), R('steak hache|hache', '6251', 100, 125), R('saumon', '26038', 120), R('jambon', '28910', 40, 80),
  R('nuggets|nugget', '36027', 20, 120), R('oeuf dur', '22010', 50, 100), R('oeuf brouille', '22502', 60, 120), R('omelette', '22500', 120), R('oeuf', '22010', 50, 100),
  R('tartine|tranche de pain|pain de mie|pain', '7200', 35, 70), R('baguette', '7001', 120), R('pain complet', '7110', 35, 70), R('croissant', '7615', 60),
  R('kebab|durum', '25428', 350), R('cheeseburger', '25644', 140), R('burger|hamburger', '25413', 200), R('pizza', '25516', 350), R('wrap poulet|wrap', '25647', 220),
  R('sandwich au poulet|sandwich poulet|sandwich', '25663', 220), R('lasagne', '25081', 350), R('sushi|maki', '25456', 30, 240), R('moussaka', '25123', 300), R('soupe', '25969', 300, 300, true),
  R('coca|cola|soda', '18018', 330, 330, true), R('limonade', '18010', 330, 330, true), R('boisson energisante|red bull', '18352', 250, 250, true), R('jus d\'orange|jus', '2070', 200, 200, true),
  R('biere', '5010', 250, 250, true), R('lait', '19041', 200, 200, true), R('cafe', '18071', 60, 60, true), R('the', '18020', 250, 250, true), R('eau', '18066', 250, 250, true),
  R('fromage blanc', '19646', 150), R('fromage|gouda', '12736', 30), R('beurre', '16400', 10), R('mayonnaise|mayo', '11054', 15),
  R('sauce andalouse|andalouse', '11243', 20), R('sauce samourai|samourai', '11246', 20), R('pate a tartiner|nutella|choco', '31032', 15, 30), R('chocolat', '31004', 20, 40), R('chips', '4004', 30), R('beurre de cacahuete|beurre de cacahouete', '15202', 15), R('noix', '15005', 5, 30), R('confiture', '30990', 15, 20), R('miel', '31008', 10, 15), R('muesli|cereales', '32004', 50),
  R('banane', '13005', 120), R('pomme', '13039', 150), R('compote', '13038', 100), R('salade|laitue', '20031', 80), R('tomate', '20276', 120), R('tiramisu', '19698', 120),
];

const NUMBERS: Record<string, number> = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, douze: 12, demi: 0.5 };
const MEASURES: [RegExp, number][] = [
  [/cuilleres? a soupe|c\.? ?a ?s\b/, 15], [/cuilleres? a cafe|c\.? ?a ?c\b/, 5], [/canettes?/, 330], [/verres?/, 200], [/bols?/, 300],
  [/assiettes?/, 0], [/portions?/, 0], [/poignees?/, 30], [/tranches? (de |d')?/, 0], [/paquets?/, 0], [/doses?( de| d')?/, 30], [/shakers?( de| d')?/, 0],
];
const has = (text: string, key: string) => new RegExp(`(^|[^a-z])${key.replace(/ /g, 's? ')}s?($|[^a-z])`).test(text);

export interface Draft {
  text: string; name: string; grams: number; approx: boolean; source: string;
  kcal: number; p: number; c: number; f: number; fib: number | null;
  choices: { code: string; name: string }[]; code: string; unit: 'g' | 'ml';
}
export interface Parsed { items: Draft[]; unknown: string[]; notes: string[] }

export const itemFromRow = (row: CiqualRow) => ({ code: row[0], name: row[1], kcal: row[2], p: row[3], c: row[4] ?? 0, f: row[5] ?? 0, fib: row[6], source: 'CIQUAL 2025' });

/** Quantité explicite dans un morceau de phrase. */
export function quantity(segment: string): { grams?: number; count?: number; rest: string; measure?: string } {
  let text = ` ${segment} `;
  const weight = text.match(/(\d+(?:[.,]\d+)?)\s*(kilos?|kg|grammes?|g|cl|ml|litres?|l)(?![a-z])/);
  if (weight) {
    const value = Number(weight[1].replace(',', '.'));
    const unit = weight[2];
    const factor = /^k/.test(unit) ? 1000 : unit === 'cl' ? 10 : /^(l|litre)/.test(unit) ? 1000 : 1;
    return { grams: value * factor, rest: text.replace(weight[0], ' ') };
  }
  let count: number | undefined;
  const number = text.match(/(?:^|\s)(\d+(?:[.,]\d+)?|un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|douze|demi)(?=[\s-])/);
  if (number) { count = NUMBERS[number[1]] ?? Number(number[1].replace(',', '.')); text = text.replace(number[0], ' '); }
  const measure = MEASURES.find(([re]) => re.test(text));
  if (measure) {
    const word = measure[0].exec(text)![0].trim();
    // « une tranche de pain » : la tranche garde le nom de l'aliment à côté
    text = text.replace(measure[0], ' ');
    if (measure[1]) return { grams: measure[1] * (count ?? 1), rest: text, measure: word };
    return { count: count ?? 1, rest: /shaker/.test(word) && !text.replace(/\b(de|d'|du|au|a la|proteines?)\b|\s/g, '') ? ' whey ' : text, measure: word };
  }
  return { count, rest: text };
}

const FILLER = /\b(ajoute|ajouter|rajoute|les ajouter|seulement|a midi|midi|matin|soir|demain|autre chose|quelque chose|finalement|aujourd'hui|ce matin|ce midi|ce soir|hier|j'ai|je viens de|mange|manger|bu|boire|pris|prendre|du|de la|de l'|des|d'|de|le|la|les|avec|aussi|petit|petite|grand|grande|maison|chez moi|au petit dejeuner|au diner|au souper|en plus|environ|quelques)\b/g;

/** Aliment personnel ou produit enregistré, reconnu par son nom avant la table générale. */
export interface Own { keys: string[]; name: string; kcal: number; p: number; c: number; f: number; fib: number | null; portion: number; unit: 'g' | 'ml'; source: string }

export function parseMeal(sentence: string, rows: CiqualRow[], own: Own[] = []): Parsed {
  const byCode = new Map(rows.map((r) => [r[0], r]));
  const out: Parsed = { items: [], unknown: [], notes: [] };
  let text = plain(sentence).replace(/mais je ne connais pas.*$/, '').replace(/je ne (sais|connais) pas.*$/, '');
  const brand = text.match(/mc ?do(nald'?s?)?|quick\b|burger king|kfc|carrefour|colruyt|delhaize|subway|domino'?s/);
  if (brand) {
    text = text.replace(new RegExp(`(chez |de chez |du )?${brand[0]}`), ' ');
    out.notes.push('Marque détectée : les valeurs officielles de l’enseigne ne sont pas intégrées. L’estimation utilise des aliments génériques ; corrige-la avec les chiffres affichés par l’enseigne si tu les as.');
  }
  if (/\bmenu\b/.test(text)) {
    text = text.replace(/\b(un |le )?(grand )?menu\b/, ' 1 burger, 1 portion de frites, 1 canette de soda,');
    out.notes.push('« Menu » interprété comme burger, frites et boisson : retire ou corrige ce qui ne correspond pas.');
  }
  for (const segment of text.split(/,(?!\d)|;|\+| et | avec | puis /)) {
    if (!segment.replace(FILLER, ' ').replace(/[-.!?']/g, ' ').trim()) continue;
    const q = quantity(segment);
    const mine = own.map((o) => ({ o, key: o.keys.filter((k) => has(q.rest, k)).sort((a, b) => b.length - a.length)[0] }))
      .filter((x) => x.key).sort((a, b) => b.key!.length - a.key!.length)[0]?.o;
    if (mine) {
      const vessel = /bol|assiette|verre/.test(q.measure ?? '') && mine.unit === 'g';
      const grams = Math.round(Math.min(3000, Math.max(1, vessel ? (q.count ?? (q.grams ?? 300) / 300) * mine.portion : q.grams ?? (q.count ?? 1) * mine.portion)));
      const { keys: _keys, portion: _portion, ...values } = mine;
      out.items.push({ ...values, code: '', text: mine.name, grams, approx: q.grams == null || !!q.measure, choices: [] });
      continue;
    }
    const reference = [...REFERENCES].map((r) => ({ r, key: r.keys.filter((k) => has(q.rest, k)).sort((a, b) => b.length - a.length)[0] }))
      .filter((x) => x.key).sort((a, b) => b.key!.length - a.key!.length)[0]?.r;
    const label = q.rest.replace(FILLER, ' ').replace(/[-.!?]/g, ' ').replace(/\s+/g, ' ').trim();
    const found = searchCiqual(rows, label, 5);
    // la table de référence décrit l'aliment tel qu'on le mange (riz cuit, poulet grillé)
    const raw = /\bcru(e|s|es)?\b/.test(segment);
    const row = reference && !raw ? byCode.get(reference.code) ?? found[0] : found[0] ?? (reference ? byCode.get(reference.code) : undefined);
    if (!row) { if (label) out.unknown.push(label); continue; }
    const piece = reference?.piece ?? 100;
    const grams = Math.round(Math.min(3000, Math.max(1, q.grams ?? (q.count != null ? q.count * piece : reference?.serving ?? 100))));
    const choices = [row, ...found.filter((r) => r[0] !== row[0])].map((r) => ({ code: r[0], name: r[1] }));
    // un verre, un bol, une poignée : jamais présentés comme une mesure exacte
    if (/paquet/.test(q.measure ?? '')) out.notes.push(`Poids du paquet de « ${label} » inconnu : indique les grammes si tu les connais.`);
    out.items.push({ ...itemFromRow(row), text: label, grams, approx: q.grams == null || !!q.measure, choices, unit: reference?.liquid ? 'ml' : 'g' });
  }
  return out;
}

export const loggedItems = (drafts: Draft[]): LoggedItem[] =>
  drafts.map((d) => ({ name: d.name, grams: d.grams, kcal: d.kcal, p: d.p, c: d.c, f: d.f, fib: d.fib, source: d.source, approx: d.approx }));

/** Total et fourchette : les portions supposées sont prises à ± 30 %. */
export function estimate(drafts: Draft[]) {
  const kcal = drafts.reduce((s, d) => s + d.kcal * d.grams / 100, 0);
  const doubt = drafts.filter((d) => d.approx).reduce((s, d) => s + d.kcal * d.grams / 100 * 0.3, 0);
  return {
    kcal: Math.round(kcal), p: Math.round(drafts.reduce((s, d) => s + d.p * d.grams / 100, 0)),
    low: Math.round((kcal - doubt) / 10) * 10, high: Math.round((kcal + doubt) / 10) * 10,
    /** Seules les quantités supposées qui pèsent lourd méritent une question. */
    ask: drafts.filter((d) => d.approx && d.kcal * d.grams / 100 >= 250).map((d) => d.name),
  };
}

/**
 * Enregistre un repas mangé. Avec un créneau encore prévu, il REMPLACE ce repas : jamais compté deux fois.
 * Un créneau déjà consommé n'est pas écrasé : le repas s'ajoute à côté.
 */
export function recordMeal(day: Day, meal: Meal, slot: Slot | null): Day {
  const planned = slot ? day.meals[slot] : undefined;
  if (!slot || planned?.status === 'eaten') return { ...day, extras: [...day.extras, meal] };
  return { ...day, meals: { ...day.meals, [slot]: planned ? { ...meal, replaced: planned.replaced ?? planned } : meal } };
}
/** Annule un enregistrement et rend le repas qui était prévu. */
export function undoMeal(day: Day, id: string): Day {
  const slot = (Object.keys(day.meals) as Slot[]).find((s) => day.meals[s]!.uid === id);
  if (!slot) return { ...day, extras: day.extras.filter((m) => m.uid !== id) };
  const meals = { ...day.meals };
  if (meals[slot]!.replaced) meals[slot] = meals[slot]!.replaced; else delete meals[slot];
  return { ...day, meals };
}
export const journalMeal = (label: string, drafts: Draft[]): Meal => logMeal(label, loggedItems(drafts), uid());

/**
 * Ajuste modérément les repas encore prévus après un imprévu : féculents et matières grasses seulement,
 * entre −20 % et +15 %, jamais de repas supprimé ni de protéines réduites.
 */
export function adaptRest(day: Day, kcalTarget: number, foods: Record<string, Food>): { day: Day; change: number } {
  const meals = Object.entries(day.meals) as [Slot, Meal][];
  const eaten = [...meals.map((m) => m[1]), ...day.extras].filter((m) => m.status === 'eaten').reduce((s, m) => s + mealTotals(m, foods).kcal, 0);
  const open = meals.filter(([, m]) => m.status === 'planned' && !m.locked);
  const planned = open.reduce((s, [, m]) => s + mealTotals(m, foods).kcal, 0);
  if (!planned || Math.abs(kcalTarget - eaten - planned) < 150) return { day, change: 0 };
  const factor = Math.min(1.15, Math.max(0.8, (kcalTarget - eaten) / planned));
  const next = { ...day.meals };
  for (const [slot, m] of open) {
    next[slot] = { ...m, items: m.items.map((i) => (i.role === 'carb' || i.role === 'fat') && foods[i.food]?.unit !== 'piece' ? { ...i, qty: Math.max(5, Math.round(i.qty * factor / 5) * 5) } : i) };
  }
  const after = open.reduce((s, [slot]) => s + mealTotals(next[slot]!, foods).kcal, 0);
  return { day: { ...day, meals: next }, change: Math.round(after - planned) };
}
