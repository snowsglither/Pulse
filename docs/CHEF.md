# PULSE Chef

## Sans IA (hors connexion)
- Frigo : saisie manuelle ou phrase (`parseStock`), dates limites, appareils de cuisson.
- Recettes : bibliothèque filtrée et plats composés à partir d'une protéine, d'un féculent et d'un légume (`compose`).
- Remplacements, mémoire des goûts, ajout au programme, coût si des prix actuels existent.
- Journal : phrase lue par `src/engine/journal.ts`, valeurs CIQUAL, portions usuelles, fourchette si une quantité est supposée.

## Avec IA (essayée avec le vrai modèle, pas encore en ligne)
Même modèle, même budget, tâche `chef` de la fonction `coach` (`supabase/functions/coach/chef.ts`). Conversation séparée (`chefHistory`). Le serveur relit les exclusions enregistrées du compte et écarte toute recette qui les contient.

## Photos (préparation, non développé)
La page Ollama de Gemma 4 annonce l'entrée image ; elle n'a pas été essayée avec PULSE. Avant développement : essai sur des images fictives, consentement distinct de celui du texte, photo réduite sur l'appareil et jamais conservée sur le serveur, résultat toujours proposé comme estimation modifiable (même écran que le journal).

## Limites
- Les portions usuelles du journal sont des choix PULSE.
- Les menus de marques (McDonald's, etc.) ne sont pas intégrés.
- Les plats composés sont simples ; la créativité demande le modèle.
- Synchronisation : les réglages modifiés sur deux appareils sont fusionnés (`src/sync/merge.ts`). Si le même aliment est changé des deux côtés, la version la plus récente est gardée et un avertissement le signale. Les quantités ne sont pas additionnées.
- Un appareil resté sur l'ancienne version de PULSE ne fusionne pas.
- « Adapte le deuxième plat » ne change que ce plat, même si d'autres contiennent l'aliment manquant.
