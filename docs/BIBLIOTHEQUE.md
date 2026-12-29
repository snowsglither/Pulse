# Bibliothèque de connaissances du coach

## Sources, licences et coûts

| Source | Usage | Licence | Coût |
|---|---|---|---|
| wger.de | exercices (noms français quand ils existent) et illustrations | CC BY-SA 3.0 / 4.0, CC BY 4.0, CC0, indiquée par fiche | gratuit |
| free-exercise-db | exercices (textes anglais) | Unlicense ; images non reprises, origine incertaine | gratuit |
| CIQUAL 2025 (ANSES) | valeurs des aliments génériques | CC BY 4.0 | gratuit |
| Open Food Facts | produits de marque | ODbL | gratuit |
| Europe PMC | titres et liens de synthèses scientifiques | accès libre | gratuit |

Non retenus : ExerciseDB (droits sur les images non établis), images issues de moteurs de recherche.
USDA FoodData Central n'est pas branché (clé d'accès à demander).

## Architecture

- `public/library.json` (1 815 fiches) et `public/img/lib/` : fichiers du site, disponibles hors connexion.
  Une fiche utilisée est recopiée dans le profil, donc synchronisée avec lui.
- Table Supabase `knowledge` : fiches de méthodes et de nutrition, avec sources, niveau de preuve, précautions,
  date et statut (`source` : rédigée par IA d'après les références, non relue ; `verifie` : relue ; `propose` : écartée du coach).
  L'administrateur relit dans Administration.
- Recherche à la demande : le modèle ne reçoit que les résultats utiles. Recherche plein texte en français ;
  pgvector n'est pas justifié à ce volume.
- Table `knowledge_gaps` : sujets demandés sans fiche, à ajouter. Rien n'est ajouté automatiquement.

## Protections

- Fiches de bibliothèque filtrées par matériel ; avec une contrainte, les sauts, charges lourdes et zones sensibles
  sont écartés ; aucune fiche en cas de grossesse ou de contrainte cardiaque. Ces fiches n'ont pas de
  contre-indications vérifiées : le filtre est une précaution, pas un avis médical.
- HIIT : seulement pour un adulte non débutant dont le questionnaire ne signale aucune contrainte.
- Jeûne hydrique, jeûne de plus de 24 h et déficit extrême : expliqués, jamais planifiés.

## Traductions

Table `exercise_translations` (une ligne par fiche et par langue), exportée dans `public/i18n/exercices.<langue>.json`
par `scripts/export-translations.mjs`. 1 215 fiches sur 1 231 en français, traduction automatique non relue ;
le nom d'origine reste un nom alternatif. Aucune source ne fournit d'erreurs fréquentes.
La fonction `translate` est inerte sans jeton dans `job_tokens`.

## Illustrations

307 fiches illustrées sur 1 815, dont 100 dessins Everkinetic (CC BY-SA 4.0, https://github.com/everkinetic/data),
retenus sur nom identique puis vérification visuelle. Aucune animation ni recherche d'image à la demande.

## Vérification des fiches

Relecture par IA : 3 sur texte intégral, 25 sur résumé, 5 non vérifiables. Aucune relecture humaine.

## Limites

- 16 fiches d'exercices encore en anglais.
- Le matériel déduit du nom peut se tromper.
