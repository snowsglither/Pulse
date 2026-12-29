# Moteur d'objectifs

Code : `src/engine/goals.ts`. Calculs déterministes, identiques hors connexion. Ce sont des **estimations**, pas un avis médical.

## Formules

| Élément | Règle | Nature |
|---|---|---|
| Métabolisme de base | 10×kg + 6,25×cm − 5×âge, puis +5 (homme), −161 (femme), −78 (non précisé) | Mifflin-St Jeor 1990 ; la valeur « non précisé » est une moyenne propre à PULSE |
| Activité quotidienne | ×1,35 assis, ×1,5 debout, ×1,65 physique ; avec les pas : <5000 1,35 ; <7500 1,45 ; <10000 1,55 ; au-delà 1,65 | Choix PULSE, inspiré des paliers de pas de Tudor-Locke 2004 |
| Entraînement | (5 − 1) MET × kg × heures, moyenne sur la semaine | Compendium of Physical Activities 2011 (renforcement : 3,5 à 6 MET) |
| Écart d'énergie | rythme visé × poids × 7700 kcal/kg ÷ 7 | Règle de Wishnofsky 1958, approximative (Hall 2008) |
| Protéines | 1,6 à 2,2 g/kg selon l'objectif, sur un poids plafonné à l'IMC 25 | Morton 2018 ; position ISSN (Jäger 2017) ; Helms 2014 |
| Lipides | maximum de 45 g, 0,8 g/kg et 22 % de l'énergie | repères EFSA 2010 (20 à 35 %) |
| Glucides | le reste, au minimum 100 g | — |
| Fibres | 14 g pour 1000 kcal, au minimum 25 g | Dietary Guidelines for Americans ; EFSA 2010 |
| Eau | 30 ml/kg + 8 ml par minute d'entraînement moyenne par jour | repère pratique, non issu d'une étude |

## Rythmes (en % du poids par semaine)

Sèche progressive 0,25 à 0,5 ; modérée 0,5 à 0,75 ; agressive 0,75 à 1 (Helms 2014 : 0,5 à 1 %).
Prise de masse progressive 0,25 à 0,4 ; lean bulk 0,1 à 0,25 (Iraki 2019).

Sans poids cible, la durée choisit le rythme : haut de la plage jusqu'à 12 semaines, bas de la plage à partir de 26.
Au-delà de 16 semaines de sèche, des périodes au maintien sont suggérées (Byrne 2018).

## Protections

- Pas de déficit : moins de 18 ans, grossesse ou post-partum, trouble alimentaire, IMC sous 18,5.
- Sèche agressive seulement si IMC ≥ 25, âge ≤ 60, aucun symptôme cardiaque signalé, durée ≤ 12 semaines avec une date de fin.
- Déficit limité à 25 % de la dépense (30 % pour l'agressive), surplus à 15 % ; jamais sous 1,1 × métabolisme de base ni 1400/1600 kcal.
- Poids cible sous IMC 18,5 refusé ; date irréaliste remplacée par une date atteignable.

## Ajustement

Tendance du poids par régression sur 28 jours (au moins 4 pesées sur 2 semaines). Aucune réduction si le journal couvre moins de 60 % des jours, avant 3 semaines, ou si sommeil, faim ou énergie sont mauvais. Sinon ±125 kcal, à valider.

## Limites

- L'erreur d'une équation de métabolisme peut dépasser 10 % chez une personne donnée.
- La composition du poids perdu ou pris n'est pas modélisée.
- Les performances musculaires et les mensurations ne déclenchent pas d'ajustement automatique ; seul le poids, filtré par le journal et la récupération, le fait.
- Les références n'ont pas été relues par un professionnel de santé, et leur texte intégral n'a pas été revérifié pour ce document.
