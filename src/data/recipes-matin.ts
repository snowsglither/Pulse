/** Recettes typiques du matin (et de collation). Celles qui utilisent un aliment ajouté ne sortent que s'il est accepté ou demandé. */
import type { Item, Recipe, RecipeSlot, Role } from '../types';

const ROLE: Record<string, Role> = { p: 'protein', c: 'carb', f: 'fat', v: 'veg', x: 'fixed' };
const items = (spec: string): Item[] => spec.split(' ').map((part) => {
  const [r, food, qty] = part.split(':');
  return { food, qty: Number(qty), role: ROLE[r] };
});
function r(slot: RecipeSlot, id: string, name: string, protein: string, prep: number, cook: number, spec: string, steps: string[], economic: string, quick: string): Recipe {
  return { id, name, slot, protein, prep, cook, items: items(spec), sauce: 'none', steps, economic, quick };
}

export const MORNING_RECIPES: Recipe[] = [
  r('breakfast', 'm-porridge-whey', 'Porridge à la whey et banane', 'whey', 3, 4, 'c:avoine:60 p:whey:30 x:lait:250 x:banane:100',
    ['Cuire les flocons dans le lait 3 à 4 min en remuant.', 'Hors du feu, attendre 1 min puis mélanger la whey pour éviter les grumeaux.', 'Ajouter la banane en rondelles.'], 'Flocons en grand paquet.', 'Micro-ondes 2 min, whey ajoutée ensuite.'),
  r('breakfast', 'm-overnight', 'Flocons de la veille, fromage blanc et fraises', 'laitier', 5, 0, 'c:avoine:50 p:fromage_blanc:150 p:whey:20 x:lait:100 x:fraises:100',
    ['Mélanger flocons, fromage blanc, lait et whey.', 'Laisser au frais toute la nuit.', 'Ajouter les fraises au moment de manger.'], 'Fraises surgelées.', 'Préparé la veille : rien à faire le matin.'),
  r('breakfast', 'm-pancakes', 'Pancakes protéinés à la banane', 'oeufs', 5, 8, 'c:avoine:50 p:oeuf:2 p:whey:20 x:banane:100',
    ['Mixer ou écraser la banane avec les œufs, les flocons et la whey.', 'Verser de petites louches dans une poêle antiadhésive chaude.', 'Cuire 2 min par face.'], 'Banane bien mûre.', 'Pâte préparée la veille.'),
  r('breakfast', 'm-porridge-nature', 'Porridge à la whey', 'whey', 2, 4, 'c:avoine:60 p:whey:30 x:lait:300',
    ['Cuire les flocons dans le lait 3 à 4 min en remuant.', 'Hors du feu, attendre 1 min puis mélanger la whey.'], 'Flocons en grand paquet.', 'Micro-ondes 2 min, whey ajoutée ensuite.'),
  r('breakfast', 'm-pancakes-nature', 'Pancakes protéinés', 'oeufs', 5, 8, 'c:avoine:50 p:oeuf:2 p:whey:20 x:lait:100',
    ['Mixer les flocons, les œufs, la whey et le lait.', 'Cuire de petites louches 2 min par face dans une poêle antiadhésive.'], 'Flocons mixés à la place de la farine.', 'Pâte préparée la veille.'),
  r('breakfast', 'm-pain-perdu', 'Pain perdu et lait', 'oeufs', 5, 6, 'c:pain:80 p:oeuf:2 x:lait:200',
    ['Battre les œufs avec la moitié du lait.', 'Tremper les tranches de pain.', 'Dorer 3 min par face dans une poêle antiadhésive.', 'Servir avec le reste du lait.'], 'Pain de la veille.', 'Une seule poêle.'),
  r('breakfast', 'm-sandwich-oeufs', 'Sandwich aux œufs et gouda', 'oeufs', 5, 8, 'c:pain:90 p:oeuf:2 f:gouda:25',
    ['Cuire les œufs durs 9 min ou les brouiller 3 min.', 'Garnir le pain avec les œufs et le gouda.'], 'Gouda en bloc.', 'Œufs cuits la veille : 3 min.'),
  r('breakfast', 'm-brouilles-tartines', 'Œufs brouillés sur tartines', 'oeufs', 4, 5, 'p:oeuf:3 c:pain:70',
    ['Battre les œufs.', 'Cuire à feu doux en remuant jusqu’à ce qu’ils soient pris.', 'Servir sur le pain grillé.'], 'Œufs en grande boîte.', 'Micro-ondes, par tranches de 30 secondes.'),
  r('breakfast', 'm-bol-soja-fraises', 'Bol de soja, fraises, banane et noix', 'soja', 5, 0, 'p:dessert_soja:300 x:fraises:150 x:banane:100 f:noix:20',
    ['Couper les fruits.', 'Les ajouter au dessert au soja et parsemer de noix.'], 'Fraises surgelées.', 'Aucune cuisson.'),
  r('breakfast', 'm-shake-soja', 'Shake soja, banane et cacahuète', 'soja', 4, 0, 'p:boisson_soja:400 x:banane:120 f:cacahuete:20',
    ['Mixer tous les ingrédients.'], 'Banane congelée.', '4 minutes.'),
  r('snack', 's-shake-banane', 'Shaker whey, lait et banane', 'whey', 3, 0, 'p:whey:30 x:lait:250 x:banane:100',
    ['Mixer ou secouer la whey avec le lait, manger la banane à côté.'], 'Facultatif.', '3 minutes.'),
];
