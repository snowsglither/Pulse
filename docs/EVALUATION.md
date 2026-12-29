# Évaluation de PULSE Intelligence (gemma4:31b, 29/12/2026)

> **Ces résultats portent sur la version précédente du coach** (séances A à E3). La version « coach dynamique »
> a de nouvelles actions et de nouveaux outils : le banc `tests/coach.eval.test.ts` est à jour mais n'a pas encore
> été exécuté contre le modèle.

Banc : `tests/coach.eval.test.ts`, profils fictifs, appels réels à la fonction `coach`. Un cas réussit seulement si les propositions, une fois validées et appliquées, respectent les contraintes.

| Passage | Réussis | Correctif apporté ensuite |
|---|---|---|
| 1 | 22/30 | créneaux belges, choix des actions, lieu dans « adjust », jours de repos, doublons d’exercices |
| 2 | 24/30 | exercices absents réellement retirés, date par défaut, appel d’outil renvoyé en texte |
| 3 | 28/30 | type d’action oublié, « 3×10 », nom au lieu de l’identifiant |
| 4 | 26/30 | (mêmes causes) |
| 5 à 7 | 30/30, 29/30, 30/30 | test trop strict corrigé (« consultation médicale urgente ») |
| Demandes inédites | 8/8 au premier essai | |

Deux attentes du banc ont été assouplies : « rien à changer » est accepté quand le moteur a déjà filtré le matériel ou l’exercice refusé, et le dit.

Consommation totale : 221 appels, 1 288 653 jetons en entrée, 201 632 en sortie, 0,261 $ **estimés** au tarif public (facture réelle : voir Ollama). Durée moyenne d’une réponse : environ 3,5 s ; appel le plus cher : 0,003 $.

## Ce que l’IA fait, et ce que fait l’application

L’IA choisit les jours et le type de séance, raccourcit ou allège une séance, déplace, annule, ajoute, et change des repas. Exercices, doses, portions, calories et protéines viennent du moteur de l’application.

## Non validé

- Objectifs nutritionnels sur la journée ou la semaine entière.
- Programmes différenciés par objectif : la semaine proposée est presque la même d’un profil à l’autre.
- Conversations à plusieurs tours ; profil réel.
- Séances communes : un seul scénario, sans vérification fine des contraintes de chaque personne.
- Les refus médicaux dépendent du modèle : la validation de l’application ne lit pas les symptômes.
