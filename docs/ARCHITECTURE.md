# Architecture

```
PWA (GitHub Pages) ── session ──> Supabase : Postgres + RLS, Auth, Storage privé, Realtime
                   └───────────> Edge Functions : coach (── clé secrète ──> Ollama Cloud), push, delete-account
```

## Accès

- Dès qu’un propriétaire est désigné (`profiles.role = 'owner'`, fixé en base sur son UUID Auth), l’application est privée.
- Chaque inscription est `pending` ; seul le propriétaire accepte, refuse, suspend ou révoque. Les règles RLS exigent `approved`.
- Aucun rôle, statut ou quota n’est modifiable par un client : uniquement des fonctions SQL qui vérifient le rôle.
- L’écran d’attente est une commodité : la barrière réelle est la base. Le code publié est lisible par tous.
- Le propriétaire ne lit pas les données des membres depuis l’application ; l’administrateur du projet Supabase le peut.

## Données

- `records` : réglages, journées, séances, métadonnées de photos. IndexedDB reste la copie de travail (`src/sync`).
- Conflits : le plus récent l’emporte, sauf qu’un repas consommé n’est jamais effacé.
- Photos : bucket privé `photos/<uuid>/`, seulement après accord sur l’appareil.
- Together : amis par identifiant exact ; une séance commune partage le plan, l’avancement et ce que chacun coche.

## IA

- Modèle `gemma4:31b` (0,14 $ / 0,40 $ par million de jetons en entrée / sortie, relevé le 29/12/2026), appels d’outils.
- Rôle, règles et exemples : `supabase/functions/coach/knowledge.ts`. Bibliothèque : `src/data`.
- Le modèle propose des identifiants ; `src/engine/coach.ts` rejette tout ce qui sort du catalogue ou contredit les exclusions ; la personne accepte ou refuse.
- Désactivée par défaut. Quota par compte et plafond global réservés en base avant chaque appel.
- Envoyé au modèle, après consentement : demande, objectif, contraintes, calendrier, menus, dernières séances et retours. Ni nom, ni e-mail, ni photos.
- Fine-tuning : non engagé. À envisager seulement si l’évaluation (`tests/coach.eval.test.ts`, payante) montre des faiblesses ;
  l’hébergement d’un modèle personnalisé sur Ollama Cloud n’est pas documenté.

## À faire avant une ouverture plus large

SMTP dédié (l’envoi intégré de Supabase n’atteint que l’équipe du projet), obligations RGPD pour des données de santé,
plus de recettes pour les régimes restrictifs.

## Fermeture, consentements, budget et notifications

- **Fermé par défaut** : sans compte approuvé, seuls la connexion et la politique de confidentialité s’affichent. Hors connexion, le dernier compte approuvé sur l’appareil reste admis.
- **Consentements** : santé (exigé par les règles de la base avant toute écriture) et IA (exigé par la fonction `coach` et `ai_reserve`), horodatés et retirables.
- **Budget IA** : demandes et dollars, par compte et au total, réglables dans Administration. Le coût maximal est réservé avant l’appel puis remplacé par le coût réel, estimé au tarif public.
- **Isolation de l’IA** : la fonction `coach` ne lit aucune donnée d’utilisateur ; elle reçoit ce que l’application du compte connecté lui envoie. En séance commune, seuls les participants ayant accepté l’IA sont transmis.
- **Notifications** : la fonction `push` choisit les destinataires d’après la base (demande, invitation, séance), sans répétition sous 10 minutes. Sur iPhone : application ajoutée à l’écran d’accueil, puis « Activer les notifications ».
- **Variété** : les aliments ajoutés au catalogue d’origine ne servent qu’aux profils qui les acceptent (questionnaire ou Paramètres).

E-mails : [SMTP.md](SMTP.md). Base de connaissances : [CONNAISSANCES.md](CONNAISSANCES.md).

## Évaluation du modèle

`tests/coach.eval.test.ts` : 25 appels (6 profils fictifs × 4 situations, plus une séance commune). Payante, ignorée par défaut. Jetons et coûts sont écrits dans `coach-eval.json`.
