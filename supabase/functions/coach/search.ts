// Recherche d'aliments : le modèle n'a pas accès à Internet, c'est la fonction qui consulte les bases.
// Seuls les mots recherchés sortent ; rien qui identifie la personne.
import { allowed, gearFor, libraryId, localize, searchLibrary, toExercise, type LibraryEntry, type Place } from './library.ts';

export interface Found { ref: string; name: string; kcal: number; p: number; c: number; f: number; fib: number | null; source: string }
type Row = [string, string, number, number, number | null, number | null, number | null];

const CIQUAL_URL = 'https://snowsglither.github.io/Pulse/ciqual.json';
let table: Promise<Row[]> | null = null;
const ciqual = () => (table ??= fetch(CIQUAL_URL, { signal: AbortSignal.timeout(10000) })
  .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
  .catch((e) => { table = null; throw e; }));

const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const words = (s: string) => plain(s).split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !['de', 'du', 'des', 'la', 'le', 'au', 'aux', 'en', 'et'].includes(w));
const stem = (w: string) => w.replace(/(s|x)$/, '');

export function searchRows(rows: Row[], query: string): Found[] {
  const wanted = words(query).map(stem);
  if (!wanted.length) return [];
  return rows.map((row) => {
    const name = words(row[1]).map(stem);
    const hits = wanted.filter((w) => name.some((n) => n.startsWith(w))).length;
    // le plus de mots trouvés, puis le premier mot en tête du nom, puis le nom le plus court
    return { row, score: hits * 100 + (name[0]?.startsWith(wanted[0]) ? 30 : 0) - name.length };
  }).filter((x) => x.score > 50).sort((a, b) => b.score - a.score).slice(0, 6)
    .map(({ row: [code, name, kcal, p, c, f, fib] }) => ({ ref: `c:${code}`, name, kcal, p, c: c ?? 0, f: f ?? 0, fib, source: 'CIQUAL 2025' }));
}

async function openFoodFacts(query: string): Promise<Found[]> {
  const url = `https://search.openfoodfacts.org/search?q=${encodeURIComponent(query)}&page_size=8&fields=code,product_name,brands,nutriments`;
  const r = await fetch(url, { headers: { 'User-Agent': 'PULSE-app/1.0' }, signal: AbortSignal.timeout(8000) });
  if (!r.ok) return [];
  const { hits = [] } = await r.json();
  const num = (v: unknown) => (typeof v === 'number' && v >= 0 ? Math.round(v * 10) / 10 : null);
  return hits.flatMap((h: any) => {
    const n = h.nutriments ?? {};
    const kcal = num(n['energy-kcal_100g']), p = num(n.proteins_100g);
    if (!h.product_name || kcal === null || p === null || kcal > 900) return [];
    const brand = [h.brands].flat().filter(Boolean)[0];
    return [{ ref: `o:${h.code}`, name: `${h.product_name}${brand ? ` (${String(brand).replace(/^\w\w:/, '')})` : ''}`.slice(0, 80), kcal, p, c: num(n.carbohydrates_100g) ?? 0, f: num(n.fat_100g) ?? 0, fib: num(n.fiber_100g), source: 'Open Food Facts' }];
  }).slice(0, 5);
}

/** `marque` seulement pour un produit d'enseigne ou de fabricant : la base générique suffit sinon. */
export async function search(query: string, brand: boolean, found: Map<string, Found>): Promise<string> {
  const results = await Promise.allSettled([ciqual().then((rows) => searchRows(rows, query)), brand ? openFoodFacts(query) : Promise.resolve([])]);
  const list = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
  for (const item of list) found.set(item.ref, item);
  if (!list.length) return `Aucun résultat pour « ${query} ». Essaie un nom plus simple et générique.`;
  return list.map((x) => `${x.ref} | ${x.name} | pour 100 g : ${x.kcal} kcal, ${x.p} g prot, ${x.c} g gluc, ${x.f} g lip | ${x.source}`).join('\n');
}

/** Remplace chaque référence choisie par les valeurs de la base. Ce qui n'a pas été trouvé est écarté, jamais complété. */
export function resolveLogs(actions: any[], found: Map<string, Found>): { actions: any[]; missing: string[] } {
  const missing: string[] = [];
  const out = actions.map((a) => {
    if (a?.type !== 'log') return a;
    const items = (Array.isArray(a.items) ? a.items : []).flatMap((x: any) => {
      const hit = found.get(String(x?.ref));
      if (!hit) { missing.push(String(x?.name ?? x?.ref ?? 'aliment')); return []; }
      const { ref: _, ...values } = hit;
      return [{ ...values, grams: Number(x.grams), approx: x.approx !== false }];
    });
    return { ...a, items };
  });
  return { actions: out, missing };
}

const SITE = 'https://snowsglither.github.io/Pulse/';
let entries: Promise<LibraryEntry[]> | null = null;
const file = (path: string) => fetch(SITE + path, { signal: AbortSignal.timeout(10000) }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))));
const library = () => (entries ??= Promise.all([file('library.json'), file('i18n/exercices.fr.json').catch(() => ({}))])
  .then(([list, fr]) => localize(list, fr))
  .catch((e) => { entries = null; throw e; }));

export interface Safety { contraintes?: unknown; medical?: unknown; niveau?: unknown; equipement?: unknown; refuses?: unknown }
const texts = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/** Fiches réalisables à cet endroit avec le matériel et les contraintes de la personne. */
export function pickExercises(list: LibraryEntry[], query: string, place: Place, safety: Safety, found: Map<string, unknown>): string {
  const person = { constraints: texts(safety.contraintes), medical: safety.medical === true, level: String(safety.niveau ?? '') };
  const owned = texts(safety.equipement);
  const refused = texts(safety.refuses);
  const ok = list.filter((e) => allowed(e, person) && gearFor(e, place)?.every((g) => owned.includes(g)) && !refused.includes(libraryId(e, place)));
  const hits = searchLibrary(ok, query, 10);
  for (const e of hits) found.set(libraryId(e, place), toExercise(e, place));
  if (!hits.length) return `Aucun exercice pour « ${query} » avec ce matériel et ces contraintes (${place}). Essaie le nom anglais, un muscle, ou propose autre chose.`;
  return hits.map((e) => `${libraryId(e, place)} | ${e.n} | ${e.m.join(', ')} | ${e.cat}${e.img.length ? ' | illustré' : ''}`).join('\n');
}
export const searchExercises = async (query: string, place: Place, safety: Safety, found: Map<string, unknown>) =>
  pickExercises(await library(), query, place, safety, found);

/** Littérature scientifique (Europe PMC, accès libre et sans clé) : titres et liens, pas de conclusions inventées. */
export async function searchStudies(query: string, sources: Map<string, string>): Promise<string> {
  const url = `https://www.ebi.ac.uk/europepmc/webservices/rest/search?format=json&pageSize=5&resultType=lite&query=${encodeURIComponent(`${query} AND (PUB_TYPE:"meta-analysis" OR PUB_TYPE:"systematic review")`)}`;
  const r = await fetch(url, { headers: { 'User-Agent': 'PULSE-app/1.0' }, signal: AbortSignal.timeout(8000) });
  const list: any[] = r.ok ? (await r.json()).resultList?.result ?? [] : [];
  return list.filter((x) => x.doi).map((x) => {
    sources.set(`https://doi.org/${x.doi}`, String(x.title).slice(0, 140));
    return `${x.title} (${x.journalTitle ?? ''} ${x.pubYear}) https://doi.org/${x.doi}`;
  }).join('\n') || 'Aucune synthèse trouvée : dis que tu n’as pas de source.';
}
