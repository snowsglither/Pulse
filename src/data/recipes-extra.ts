/** Recettes utilisant les aliments ajoutés : proposées seulement si le profil accepte ces aliments. */
import type { Item, Recipe, RecipeSlot, Role, SauceId } from '../types';

const ROLE: Record<string, Role> = { p: 'protein', c: 'carb', f: 'fat', v: 'veg', x: 'fixed' };
const items = (spec: string): Item[] => spec.split(' ').map((part) => {
  const [r, food, qty] = part.split(':');
  return { food, qty: Number(qty), role: ROLE[r] };
});
function r(slot: RecipeSlot, id: string, name: string, protein: string, prep: number, cook: number, spec: string,
  steps: string[], economic: string, quick: string, sauce: SauceId = 'none'): Recipe {
  return { id, name, slot, protein, prep, cook, items: items(spec), sauce, steps, economic, quick };
}

export const EXTRA_RECIPES: Recipe[] = [
  // ——— Déjeuners ———
  r('breakfast', 'xb-porridge-soja', 'Porridge soja, banane et cacahuète', 'soja', 3, 5, 'p:boisson_soja:300 c:avoine:60 x:banane:100 f:cacahuete:20',
    ['Cuire les flocons dans la boisson au soja 4 min en remuant.', 'Ajouter la banane en rondelles et le beurre de cacahuète.'], 'Flocons en grand paquet.', 'Au micro-ondes : 2 min.'),
  r('breakfast', 'xb-bol-soja-noix', 'Bol de dessert au soja, pomme et noix', 'soja', 5, 0, 'p:dessert_soja:300 x:pomme:150 x:banane:80 f:noix:25',
    ['Couper les fruits.', 'Les mélanger au dessert au soja et parsemer de noix.'], 'Fruits de saison.', 'Aucune cuisson.'),
  r('breakfast', 'xb-tofu-brouille', 'Tofu brouillé et pommes de terre', 'tofu', 8, 15, 'p:tofu:180 c:pdt:220 v:poivron:80 f:huile:8',
    ['Dorer les pommes de terre en dés 12 min dans l’huile.', 'Ajouter le poivron, puis le tofu émietté, 4 min.'], 'Pommes de terre cuites la veille.', 'Dés précuits 3 min au micro-ondes.'),
  r('breakfast', 'xb-riz-lait-soja', 'Riz au lait de soja et pomme', 'soja', 5, 20, 'p:boisson_soja:350 c:riz:60 x:pomme:150 f:noix:15',
    ['Cuire le riz à feu doux dans la boisson au soja 18 min.', 'Ajouter la pomme en dés et les noix.'], 'Riz déjà cuit : 5 min.', 'Préparer la veille.'),
  r('breakfast', 'xb-pois-chiches-pdt', 'Poêlée de pois chiches et pommes de terre', 'pois_chiches', 8, 15, 'p:pois_chiches:180 c:pdt:220 v:oignon:60 f:huile_olive:10',
    ['Dorer les pommes de terre et l’oignon 12 min.', 'Ajouter les pois chiches égouttés, 4 min.'], 'Pois chiches premier prix.', 'Pommes de terre précuites.'),
  r('breakfast', 'xb-patate-haricots', 'Patate douce et haricots rouges', 'haricots_rouges', 8, 18, 'p:haricots_rouges:180 c:patate_douce:220 v:poivron:80 f:huile_olive:10',
    ['Cuire la patate douce en dés 15 min à la poêle couverte.', 'Ajouter poivron et haricots, 4 min.'], 'Haricots en grande boîte.', 'Patate douce au micro-ondes 6 min.'),
  r('breakfast', 'xb-quinoa-pomme', 'Quinoa à la boisson soja, pomme et noix', 'soja', 3, 15, 'p:boisson_soja:300 c:quinoa:60 x:pomme:150 f:noix:20',
    ['Rincer le quinoa et le cuire 15 min dans la boisson au soja.', 'Servir avec la pomme et les noix.'], 'Quinoa cuit la veille.', 'Servir froid.'),
  r('breakfast', 'xb-polenta-banane', 'Polenta crémeuse à la banane', 'soja', 2, 6, 'p:boisson_soja:350 c:polenta:55 x:banane:100 f:cacahuete:15',
    ['Porter la boisson au soja à frémissement.', 'Verser la polenta et remuer 5 min.', 'Ajouter la banane.'], 'Polenta précuite.', '8 minutes.'),
  r('breakfast', 'xb-fromage-blanc-avoine', 'Fromage blanc, avoine et fraises', 'laitier', 5, 0, 'p:fromage_blanc:250 c:avoine:50 x:fraises:120 f:noix:15',
    ['Mélanger le fromage blanc et les flocons.', 'Ajouter les fraises et les noix.'], 'Fraises surgelées.', 'Préparer la veille.'),
  r('breakfast', 'xb-fromage-blanc-pomme', 'Fromage blanc, pomme et banane', 'laitier', 5, 0, 'p:fromage_blanc:300 x:pomme:150 x:banane:100 f:noix:20',
    ['Couper les fruits.', 'Mélanger le tout.'], 'Grands pots.', 'Aucune cuisson.'),
  r('breakfast', 'xb-oeufs-poivron', 'Œufs au poivron et pommes de terre', 'oeufs', 8, 18, 'p:oeuf:3 c:pdt:200 v:poivron:100 v:oignon:50 f:huile_olive:8',
    ['Dorer les pommes de terre 12 min.', 'Ajouter oignon et poivron, 3 min.', 'Casser les œufs par-dessus, couvrir 4 min.'], 'Poivrons surgelés en lanières.', 'Pommes de terre précuites.'),
  r('breakfast', 'xb-porridge-lait', 'Porridge au lait et banane', 'laitier', 2, 5, 'p:lait:300 c:avoine:60 p:fromage_blanc:100 x:banane:100 f:noix:10',
    ['Cuire les flocons dans le lait 4 min.', 'Ajouter fromage blanc, banane et noix.'], 'Flocons en grand paquet.', 'Micro-ondes 2 min.'),

  // ——— Dîners ———
  r('lunch', 'xl-curry-pois-chiches', 'Curry de pois chiches et riz', 'pois_chiches', 10, 20, 'p:pois_chiches:220 c:riz:90 v:courgette:150 v:oignon:60 f:huile:10',
    ['Cuire le riz.', 'Faire revenir l’oignon, ajouter curry et pois chiches.', 'Ajouter la courgette et un fond d’eau, 8 min.'], 'Courgettes de saison.', 'Riz cuit d’avance.'),
  r('lunch', 'xl-salade-quinoa', 'Salade de quinoa et haricots rouges', 'haricots_rouges', 12, 15, 'p:haricots_rouges:200 c:quinoa:80 v:poivron:120 v:carotte:80 f:huile_olive:12',
    ['Cuire le quinoa et le refroidir.', 'Ajouter haricots, poivron et carotte râpée.', 'Assaisonner à l’huile.'], 'Se garde deux jours au frais.', 'Quinoa cuit d’avance.'),
  r('lunch', 'xl-tofu-saute', 'Tofu sauté, riz et brocoli', 'tofu', 10, 18, 'p:tofu:220 c:riz:90 v:brocoli:180 f:huile:10',
    ['Cuire le riz.', 'Dorer le tofu en dés 8 min.', 'Cuire le brocoli 6 min et mélanger.'], 'Brocoli surgelé.', 'Brocoli au micro-ondes.'),
  r('lunch', 'xl-lentilles-pdt', 'Lentilles, carottes et pommes de terre', 'lentilles', 10, 25, 'p:lentilles:90 c:pdt:220 v:carotte:120 v:oignon:60 f:huile_olive:12',
    ['Cuire les lentilles 25 min avec oignon et carotte.', 'Cuire les pommes de terre à part et réunir.'], 'Cuisiner pour deux jours.', 'Lentilles en conserve.'),
  r('lunch', 'xl-chili-haricots', 'Chili aux haricots rouges', 'haricots_rouges', 10, 20, 'p:haricots_rouges:250 c:riz:85 v:poivron:120 v:oignon:60 f:huile:10',
    ['Cuire le riz.', 'Faire revenir oignon et poivron.', 'Ajouter haricots, épices et un fond d’eau, 10 min.'], 'Se congèle.', 'Riz express.'),
  r('lunch', 'xl-boulgour-pois-chiches', 'Boulgour, pois chiches et courgette', 'pois_chiches', 8, 15, 'p:pois_chiches:220 c:boulgour:80 v:courgette:180 f:huile_olive:12',
    ['Cuire le boulgour.', 'Poêler la courgette 6 min.', 'Ajouter les pois chiches et mélanger.'], 'Courgettes de saison.', 'Boulgour : 10 min.'),
  r('lunch', 'xl-pois-patate', 'Pois chiches et patate douce rôtis', 'pois_chiches', 8, 30, 'p:pois_chiches:220 c:patate_douce:280 v:carotte:100 f:huile_olive:12',
    ['Couper patate douce et carotte.', 'Rôtir 25 min à 200 °C avec les pois chiches et l’huile.'], 'Tout sur une plaque.', 'Couper petit : 18 min.'),
  r('lunch', 'xl-saumon-riz', 'Saumon, riz et courgette', 'saumon', 8, 18, 'p:saumon:170 c:riz:95 v:courgette:180 f:huile_olive:5',
    ['Cuire le riz.', 'Cuire le saumon 4 min par face.', 'Poêler la courgette.'], 'Saumon surgelé.', 'Papillote au four 12 min.'),
  r('lunch', 'xl-cabillaud-pdt', 'Cabillaud, pommes de terre et carottes', 'cabillaud', 10, 25, 'p:cabillaud:220 c:pdt:300 v:carotte:150 f:huile_olive:12',
    ['Cuire pommes de terre et carottes à l’eau 20 min.', 'Cuire le cabillaud 4 min par face, à cœur.', 'Arroser d’huile.'], 'Cabillaud surgelé.', 'Légumes au micro-ondes.'),
  r('lunch', 'xl-porc-polenta', 'Porc, polenta et poivron', 'porc', 10, 15, 'p:porc:200 c:polenta:80 v:poivron:180 f:huile_olive:10',
    ['Saisir le porc en tranches, à cœur.', 'Poêler le poivron.', 'Préparer la polenta à l’eau.'], 'Poivrons surgelés.', 'Polenta précuite.'),
  r('lunch', 'xl-sarrasin-poulet', 'Sarrasin au poulet et courgette', 'poulet', 10, 18, 'p:poulet:180 c:sarrasin:85 v:courgette:150 v:oignon:50 f:huile:10',
    ['Cuire le sarrasin 15 min.', 'Saisir le poulet, l’oignon et la courgette.', 'Mélanger.'], 'Préparer deux portions.', 'Poulet en lanières.'),
  r('lunch', 'xl-semoule-poulet', 'Semoule au poulet et légumes', 'poulet', 10, 15, 'p:poulet:180 c:semoule:85 v:carotte:100 v:courgette:120 f:huile_olive:10',
    ['Saisir le poulet.', 'Ajouter les légumes avec un fond d’eau, 10 min.', 'Gonfler la semoule 5 min.'], 'Légumes surgelés.', 'Semoule : 5 min.'),

  // ——— Soupers ———
  r('dinner', 'xd-dahl', 'Dahl de lentilles et riz', 'lentilles', 10, 25, 'p:lentilles:90 c:riz:75 v:carotte:120 v:oignon:60 f:huile:12',
    ['Cuire les lentilles 25 min avec oignon et curry.', 'Ajouter la carotte en dés à mi-cuisson.', 'Servir sur le riz.'], 'Se congèle.', 'Riz express.'),
  r('dinner', 'xd-tempeh-sarrasin', 'Tempeh, sarrasin et courgette', 'tempeh', 10, 18, 'p:tempeh:180 c:sarrasin:75 v:courgette:180 f:huile:8',
    ['Cuire le sarrasin.', 'Dorer le tempeh en tranches 8 min.', 'Poêler la courgette.'], 'Congeler le tempeh.', 'Sarrasin cuit d’avance.'),
  r('dinner', 'xd-seitan-boulgour', 'Seitan, boulgour et poivron', 'seitan', 8, 15, 'p:seitan:200 c:boulgour:80 v:poivron:150 f:huile_olive:10',
    ['Cuire le boulgour.', 'Saisir le seitan et le poivron 8 min.', 'Réunir.'], 'Poivrons surgelés.', 'Une poêle et une casserole.'),
  r('dinner', 'xd-patate-haricots', 'Patate douce farcie aux haricots rouges', 'haricots_rouges', 8, 35, 'p:haricots_rouges:220 c:patate_douce:300 v:oignon:50 f:huile_olive:12',
    ['Rôtir la patate douce 30 min à 200 °C.', 'Réchauffer haricots et oignon avec des épices.', 'Garnir.'], 'Cuire plusieurs patates douces.', 'Micro-ondes : 8 min.'),
  r('dinner', 'xd-tofu-quinoa', 'Tofu, quinoa et légumes', 'tofu', 10, 18, 'p:tofu:220 c:quinoa:75 v:carotte:100 v:brocoli:150 f:huile:10',
    ['Cuire le quinoa.', 'Dorer le tofu.', 'Cuire les légumes à la vapeur.'], 'Légumes surgelés.', 'Quinoa cuit d’avance.'),
  r('dinner', 'xd-riz-pois-chiches', 'Riz aux pois chiches et poivron', 'pois_chiches', 8, 18, 'p:pois_chiches:230 c:riz:85 v:poivron:150 v:carotte:80 f:huile_olive:12',
    ['Cuire le riz.', 'Faire revenir le poivron et la carotte.', 'Ajouter les pois chiches.'], 'Poivrons surgelés.', 'Riz express.'),
  r('dinner', 'xd-lentilles-patate', 'Lentilles et patate douce', 'lentilles', 10, 25, 'p:lentilles:85 c:patate_douce:250 v:oignon:50 f:huile_olive:12',
    ['Cuire les lentilles 25 min.', 'Poêler la patate douce en dés.', 'Réunir.'], 'Cuisiner pour deux jours.', 'Lentilles en conserve.'),
  r('dinner', 'xd-saumon-patate', 'Saumon, patate douce et brocoli', 'saumon', 10, 25, 'p:saumon:170 c:patate_douce:280 v:brocoli:150',
    ['Rôtir la patate douce 25 min.', 'Ajouter le saumon les 12 dernières minutes.', 'Cuire le brocoli.'], 'Saumon surgelé.', 'Tout sur une plaque.'),
  r('dinner', 'xd-cabillaud-riz', 'Cabillaud, riz et poivron', 'cabillaud', 8, 18, 'p:cabillaud:220 c:riz:90 v:poivron:150 v:oignon:50 f:huile_olive:12',
    ['Cuire le riz.', 'Faire revenir poivron et oignon.', 'Poser le cabillaud dessus, couvrir 8 min.'], 'Cabillaud surgelé.', 'Riz express.'),
  r('dinner', 'xd-porc-patate', 'Porc, patate douce et carottes', 'porc', 10, 25, 'p:porc:210 c:patate_douce:280 v:carotte:150 f:huile_olive:10',
    ['Rôtir patate douce et carottes 25 min.', 'Saisir le porc, à cœur.'], 'Filet en promotion, à congeler.', 'Couper en dés.'),
  r('dinner', 'xd-crevettes-riz', 'Riz aux crevettes et courgette', 'crevettes', 8, 15, 'p:crevettes:220 c:riz:95 v:courgette:180 f:huile_olive:12',
    ['Cuire le riz.', 'Poêler la courgette.', 'Ajouter les crevettes et cuire 3 à 4 min, à cœur.'], 'Crevettes surgelées.', 'Riz express.'),
  r('dinner', 'xd-omelette-feta', 'Omelette à la feta et pommes de terre', 'oeufs', 8, 20, 'p:oeuf:3 f:feta:40 c:pdt:250 v:courgette:100 f:huile_olive:5',
    ['Dorer les pommes de terre.', 'Ajouter la courgette.', 'Verser les œufs, émietter la feta.'], 'Feta en bloc.', 'Pommes de terre précuites.'),
  r('dinner', 'xd-pates-mozzarella', 'Pâtes à la mozzarella et courgette', 'laitier', 8, 12, 'p:mozzarella:100 c:pates:100 v:courgette:200 p:fromage_blanc:80 f:huile_olive:5',
    ['Cuire les pâtes.', 'Poêler la courgette.', 'Mélanger hors du feu avec les fromages.'], 'Courgettes de saison.', 'Courgette râpée.'),
  r('dinner', 'xd-sardines-quinoa', 'Quinoa aux sardines et poivron', 'sardine', 10, 15, 'p:sardine:150 c:quinoa:80 v:poivron:150',
    ['Cuire le quinoa.', 'Ajouter le poivron en dés et les sardines.'], 'Sardines en conserve.', 'Quinoa cuit d’avance.'),
];
