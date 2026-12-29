// Bibliothèque d'exercices : règles communes à l'application et au serveur. Aucune dépendance.
export interface LibraryEntry {
  id: string; n: string; en: string; alt: string[]; lang: 'fr' | 'en'; m: string[]; m2: string[]; g: string[];
  cat: 'force' | 'cardio' | 'mobilite'; imp: boolean; adv: boolean; desc: string;
  img: { f: string; by: string; lic: string }[]; src: string; by: string; lic: string; url: string;
  /** nom et consignes traduits automatiquement */
  auto?: boolean;
}
/** Traductions exportées de la base : identifiant → [nom, consignes]. */
export type Translations = Record<string, [string, string]>;
/** Applique une langue ; le nom d'origine reste un nom alternatif, donc trouvable. */
export function localize(entries: LibraryEntry[], translations: Translations): LibraryEntry[] {
  return entries.map((e) => {
    const t = e.lang === 'en' ? translations[e.id] : undefined;
    return t ? { ...e, n: t[0], alt: [...new Set([...e.alt, e.n, e.en])], desc: t[1] || e.desc, lang: 'fr', auto: true } : e;
  });
}
export type Place = 'home' | 'gym';

const ACTIONS = ['create', 'update', 'delete', 'session', 'move', 'adjust', 'add', 'replace', 'week', 'meal', 'recipe', 'log', 'equipment', 'goal', 'like', 'remember', 'forget', 'stock'];
/** Le modèle emballe parfois une action sous son nom ({ create: {…} }) au lieu de la nommer dans « action ». */
export function unwrap(item: any): any {
  if (!item || typeof item !== 'object') return item;
  let out = { ...item };
  for (const name of ACTIONS) {
    const inner = out[name];
    if (inner && typeof inner === 'object' && !Array.isArray(inner)) {
      delete out[name];
      out = { ...out, ...inner, type: out.action ?? out.type ?? name };
    }
  }
  if (typeof out.meal === 'string') { const { meal, ...rest } = out; out = { ...rest, recipe: meal, type: rest.type ?? rest.action ?? 'meal' }; }
  const { action, ...rest } = out;
  const type = action ?? rest.type ?? (Array.isArray(rest.items) ? 'log' : Array.isArray(rest.ingredients) ? 'recipe' : undefined);
  return type ? { ...rest, type } : rest;
}

/** Matériel générique de la bibliothèque → inventaire PULSE de chaque lieu. Absent : indisponible à cet endroit. */
const GEAR: Record<string, Partial<Record<Place, string>>> = {
  halteres: { home: 'halteres', gym: 'banc-halteres' }, kettlebell: { home: 'kettlebell', gym: 'kettlebell-salle' },
  barre: { home: 'barre-musculation', gym: 'barre-salle' }, traction: { home: 'barre', gym: 'traction-salle' },
  banc: { home: 'banc', gym: 'banc-halteres' }, cable: { gym: 'poulie' }, elastique: { home: 'elastiques' },
  accessoire: { home: 'accessoires', gym: 'accessoires-salle' }, machine: { gym: 'machines-salle' },
};

/** Zones écartées par précaution quand une contrainte est déclarée : ces fiches n'ont pas de contre-indications vérifiées. */
const ZONES: Record<string, string[]> = {
  genoux: ['quadriceps'], epaules: ['epaules', 'arriere-epaules'], dos: ['lombaires', 'ischios'], poignets: ['pectoraux', 'triceps'],
};

export interface Person { constraints: string[]; medical: boolean; level?: string }

export function allowed(entry: LibraryEntry, person: Person): boolean {
  if (person.constraints.includes('grossesse') || person.constraints.includes('coeur')) return false;
  if ((entry.imp || entry.adv) && (person.medical || person.constraints.some((c) => c !== 'alimentaire'))) return false;
  if (entry.adv && person.level !== 'avance') return false;
  return !person.constraints.some((c) => entry.m.some((m) => ZONES[c]?.includes(m)));
}

/**
 * Matériel que le nom annonce et que la source ne renseigne pas. Dans l'ordre : la première règle qui correspond l'emporte.
 * Liste vide : matériel que PULSE ne sait pas inventorier, donc exercice écarté.
 */
const NAMED: [RegExp, Partial<Record<Place, string>>][] = [
  [/bicycle crunch|air bike crunch/, { home: '', gym: '' }],
  [/battle|rope climb|trx|suspension|suspended|\brings?\b|\bball\b|sled|swim|sandbag|\byoke\b|\btire\b/, {}],
  [/jump ?rope|skipping|rope jump/, { home: 'corde', gym: 'accessoires-salle' }],
  [/treadmill/, { home: 'tapis', gym: 'tapis-salle' }], [/elliptic/, { gym: 'elliptique' }], [/rowing machine/, { gym: 'rameur' }],
  [/\bbike\b|cycling/, { home: 'velo', gym: 'velo-salle' }],
  [/machine|smith|hammerstrength|leg press|hack|captain|roman chair|stair ?master/, { gym: 'machines-salle' }],
  [/\bcable\b|pulldown/, { gym: 'poulie' }],
  [/pull[ -]?ups?\b|chin[ -]?ups?\b|parallel|(?<!floor |chair |bench )\bdips\b/, { home: 'barre', gym: 'traction-salle' }],
  [/barbell|t-bar|trap bar/, { home: 'barre-musculation', gym: 'barre-salle' }],
  [/dumbbell|weighted|\bplates?\b/, { home: 'halteres', gym: 'banc-halteres' }],
  [/\bbands?\b|banded/, { home: 'elastiques' }],
  [/\bbench\b/, { home: 'banc', gym: 'banc-halteres' }],
  [/\bbox\b|roller|foam|ab wheel|slider|flexbar/, { home: 'accessoires', gym: 'accessoires-salle' }],
];

/** Identifiants d'équipement requis à cet endroit, ou null si le mouvement n'y est pas réalisable. */
export function gearFor(entry: LibraryEntry, place: Place): string[] | null {
  if (!entry.g.length) {
    // « en » et les noms alternatifs gardent le nom d'origine après traduction
    const name = `${entry.en} ${entry.alt.join(' ')}`.toLowerCase();
    const rule = NAMED.find(([pattern]) => pattern.test(name));
    if (!rule) return [];
    const needed = rule[1][place];
    return needed === undefined ? null : needed ? [needed] : [];
  }
  const ids = entry.g.map((g) => GEAR[g]?.[place]);
  return ids.every(Boolean) ? [...new Set(ids as string[])] : null;
}
export const libraryId = (entry: LibraryEntry, place: Place) => `lib-${entry.id}${place === 'gym' && (entry.g.length || gearFor(entry, 'gym')?.length) ? '-g' : ''}`;

export function toExercise(entry: LibraryEntry, place: Place) {
  const mobility = entry.cat === 'mobilite';
  const timed = entry.cat === 'cardio';
  return {
    id: libraryId(entry, place), name: entry.n, equipment: gearFor(entry, place) ?? ['indisponible'], muscles: entry.m,
    dose: mobility ? '2×30 s' : timed ? '1×10 min' : '3×10', load: 'Selon ton ressenti', rest: mobility ? 15 : timed ? 30 : 60,
    goal: mobility ? 'Mobilité' : timed ? 'Cardio' : 'Renforcement',
    cues: entry.desc || 'La source ne donne pas de consignes : demande-les au coach ou choisis un autre exercice.',
    errors: 'Non renseignées par la source.', easier: libraryId(entry, place), mobility: mobility || undefined, timed: timed || undefined,
    impact: entry.imp || undefined, advanced: entry.adv || undefined,
    source: { text: `${entry.src} · ${entry.by} · ${entry.lic}${entry.auto ? ' · traduction automatique non relue' : ''}`, url: entry.url, english: entry.lang === 'en', images: entry.img },
  };
}

const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const words = (s: string) => plain(s).split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !['de', 'du', 'des', 'la', 'le', 'au', 'aux', 'en', 'et', 'avec', 'the', 'with'].includes(w)).map((w) => w.replace(/s$/, ''));

/** Recherche par nom, alias, matériel ou muscle ; les fiches en français et illustrées d'abord. */
export function searchLibrary(entries: LibraryEntry[], query: string, limit = 12): LibraryEntry[] {
  const wanted = words(query);
  if (!wanted.length) return [];
  return entries.map((entry) => {
    const name = words(`${entry.n} ${entry.en} ${entry.alt.join(' ')}`);
    const tags = words(`${entry.m.join(' ')} ${entry.g.join(' ')} ${entry.cat}`);
    const hits = wanted.reduce((n, w) => n + (name.some((x) => x.startsWith(w)) ? 3 : tags.some((x) => x.startsWith(w)) ? 1 : 0), 0);
    return { entry, score: hits * 100 + (entry.lang === 'fr' ? 20 : 0) + (entry.img.length ? 15 : 0) - name.length };
  }).filter((x) => x.score > 50).sort((a, b) => b.score - a.score).slice(0, limit).map((x) => x.entry);
}

export interface ParticipantRow { user_id: string; status: string; share: Record<string, unknown> | null }
const SHARED = ['niveau', 'objectif', 'fatigue', 'contraintes'];
/**
 * Ce qui part au modèle pour une séance commune : seulement les personnes présentes dont l'accord est
 * en vigueur MAINTENANT (pas celui recopié à l'invitation), et seulement les champs prévus. Ni nom ni identifiant.
 */
export function consenting(rows: ParticipantRow[], consented: Set<string>): Record<string, unknown>[] {
  return rows.filter((r) => r.status === 'accepted' && consented.has(r.user_id))
    .map((r, i) => ({ personne: i + 1, ...Object.fromEntries(SHARED.filter((k) => r.share?.[k] != null).map((k) => [k, r.share![k]])) }));
}

/** Consignes rendues par le modèle pour une séance commune : une par personne transmise, texte court. */
export function advice(raw: unknown, people: number): { personne: number; consigne: string }[] {
  let list: unknown = raw;
  if (typeof list === 'string') { try { list = JSON.parse(list); } catch { return []; } }
  if (!Array.isArray(list)) return [];
  const seen = new Map<number, string>();
  for (const x of list as { personne?: unknown; consigne?: unknown }[]) {
    const n = Number(x?.personne), text = String(x?.consigne ?? '').trim().slice(0, 220);
    if (Number.isInteger(n) && n >= 1 && n <= people && text && !seen.has(n)) seen.set(n, text);
  }
  return [...seen].sort((a, b) => a[0] - b[0]).map(([personne, consigne]) => ({ personne, consigne }));
}
