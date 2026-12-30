// Compréhension d'une phrase par le modèle : il classe et propose des ingrédients, l'application calcule tout.
export const UNDERSTAND_SYSTEM = `Tu lis la phrase d'une personne qui parle de nourriture, en français, souvent familière et avec des fautes. Tu la résumes avec l'outil « comprendre ».
genre : cook (veut un plat ou une idée), journal (a déjà mangé ou bu), half (n'a mangé que la moitié), forgot (a oublié de noter un aliment), remove (retirer un aliment noté), pref (préférence durable : « plus jamais », « tous les matins »), same (comme hier), sauce (changer seulement la sauce), stock (achats, frigo, plus de quelque chose à la maison), goal (objectif physique), replace (remplacer un ingrédient), ai (tout le reste).
jour : 0 aujourd'hui, 1 demain, 2 après-demain, -1 hier. moment : breakfast (matin, « déjeuner » en Belgique), lunch (midi, « dîner »), dinner (soir, « souper »), snack. N'invente pas un moment qui n'est pas dit.
options : une entrée par alternative (« soit A soit B » = deux entrées), avec les identifiants d'« aliments ». « des protéines » avec des flocons d'avoine veut dire whey. groupes : viande, poisson, legume, fruit quand le choix reste libre.
refus : aliments que la personne ne veut pas ou n'a plus. inconnus : aliments demandés absents d'« aliments ».
idee : seulement pour cook, quand la personne te laisse composer (surprise, « choisis », nouveauté) : un plat adapté au moment, 2 à 7 identifiants pris uniquement dans « aliments », et des étapes courtes. N'annonce jamais de quantités, de calories ni de macros.`;

const list = (items: unknown) => ({ type: 'array', items });
const text = { type: 'string' };
const object = (properties: Record<string, unknown>, required: string[] = []) => ({ type: 'object', required, properties });
export const UNDERSTAND_TOOL = {
  type: 'function',
  function: {
    name: 'comprendre',
    description: 'Résume la demande.',
    parameters: object({
      genre: { type: 'string', enum: ['cook', 'journal', 'half', 'forgot', 'remove', 'pref', 'same', 'sauce', 'stock', 'goal', 'replace', 'ai'] },
      jour: { type: 'number' }, moment: { type: 'string', enum: ['breakfast', 'lunch', 'dinner', 'snack'] },
      options: list(object({ aliments: list(text), groupes: list(text) })), refus: list(text), inconnus: list(text),
      minutes: { type: 'number' }, kcal: { type: 'number' }, gout: { type: 'string', enum: ['sucre', 'sale'] },
      surprise: { type: 'boolean' }, choisir: { type: 'boolean' },
      pref: object({ moment: text, jamais: list(text), seulement: list(text) }),
      idee: object({ nom: text, aliments: list(text), etapes: list(text) }),
    }, ['genre']),
  },
};
