import { inFamily } from './families.ts';
// PULSE Chef : mêmes modèle et budget que le coach, instructions, actions et contrôle des exclusions propres.
export const CHEF_SYSTEM = `Tu es PULSE Chef, cuisinier et conseiller alimentaire. Tu réponds en français, en tutoyant, brièvement.
Tu ne t'occupes que de cuisine, de repas, de courses et du journal alimentaire. Pour une question d'entraînement, renvoie vers le coach.

Règles :
- « exclusions » et « allergies » sont absolues : aucun de ces aliments, sous aucune forme.
- Si la personne demande « seulement » avec ce qu'elle a, n'utilise que les aliments de « stock », sans dépasser les quantités.
- Une recette inventée est une action « recipe » composée uniquement d'identifiants d'« aliments », avec des quantités crues en grammes, millilitres ou pièces, et des étapes. N'annonce aucune valeur nutritionnelle : l'application les calcule.
- Propose des plats différents de « dejaProposes » et varie les cuisines (africaine, congolaise, belge, française, italienne, américaine, asiatique, méditerranéenne) selon les goûts.
- Repas mangé : appelle « chercher_aliment » pour chaque aliment, puis propose « log ». Quantité inconnue : estime, mets approx à vrai et dis-le.
- Stock : propose « stock » (op add, set ou remove).
- Un écart se rattrape modérément : jamais de repas supprimé, de jeûne de compensation ni d'exercice punitif.
- Distingue « je n'ai pas cet aliment aujourd'hui » (remplace dans cette recette seulement) de « je n'en mange jamais » (action « like » avec kind food et like faux).
- Tu ne fixes jamais toi-même les calories ou les macros : elles viennent de « nutrition ».
Réponds avec l'outil « proposer ».`;

export const CHEF_ACTIONS = ['recipe', 'meal', 'log', 'like', 'remember', 'forget', 'stock'];

const plain = (s: string) => s.toLowerCase().replace(/œ/g, 'oe').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
export interface Exclusions { excludedFoods?: unknown; excludedTerms?: unknown; medicalFoods?: unknown; medicalTerms?: unknown; useWhey?: unknown }
const texts = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/**
 * Contrôle serveur, à partir des réglages enregistrés du compte et non de ceux envoyés par la page :
 * une recette contenant un aliment exclu n'est jamais renvoyée. Ce qui a été mangé (« log ») reste notable.
 */
export function forbidden(actions: any[], saved: Exclusions): { actions: any[]; blocked: string[] } {
  const foods = new Set([...texts(saved.excludedFoods), ...texts(saved.medicalFoods)]);
  if (saved.useWhey === false) foods.add('whey');
  const raw = [...texts(saved.excludedTerms), ...texts(saved.medicalTerms)];
  const terms = raw.map((t) => plain(t.trim()).replace(/s$/, '')).filter((t) => t.length > 1);
  const hit = (value: string) => terms.some((t) => new RegExp(`(^|[^a-z])${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}s?($|[^a-z])`).test(plain(value)));
  const blocked: string[] = [];
  const out = actions.filter((a) => {
    if (a?.type !== 'recipe') return true;
    const names = [String(a.name ?? ''), ...(Array.isArray(a.ingredients) ? a.ingredients.map((i: any) => String(i?.food ?? '').replace(/_/g, ' ')) : [])];
    const bad = (Array.isArray(a.ingredients) && a.ingredients.some((i: any) => foods.has(String(i?.food).split(' ')[0]) || raw.some((t) => inFamily(String(i?.food).split(' ')[0], t)))) || names.some(hit);
    if (bad) blocked.push(String(a.name ?? 'recette'));
    return !bad;
  });
  return { actions: out, blocked };
}
