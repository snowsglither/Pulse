/** Familles d'aliments : exclure un nom de famille écarte aussi les aliments dont le nom ne le contient pas. Partagé avec l'application. */
export const FOOD_FAMILIES: Record<string, string[]> = {
  fruit: ['banane', 'pomme', 'fraises'],
  viande: ['poulet', 'dinde', 'hache', 'steak', 'lardons', 'jambon_dinde', 'porc'],
  poisson: ['saumon', 'cabillaud', 'thon', 'sardine'],
  legume: ['haricots', 'brocoli', 'carotte', 'courgette', 'oignon', 'poivron'],
  'produit laitier': ['lait', 'gouda', 'creme', 'fromage_blanc', 'mozzarella', 'feta', 'whey'],
};
const plain = (s: string) => s.toLowerCase().replace(/œ/g, 'oe').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
const singular = (term: string) => plain(term).replace(/^(les?|aucune?|pas de|sans) /, '').split(' ').map((w) => w.replace(/s$/, '')).join(' ');
export function inFamily(foodId: string, term: string): boolean {
  const family = singular(term);
  // les aliments ajoutés depuis CIQUAL : les codes 13xxx sont les fruits
  return !!FOOD_FAMILIES[family]?.includes(foodId) || (family === 'fruit' && foodId.startsWith('c:13'));
}
