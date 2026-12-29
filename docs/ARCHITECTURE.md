# Évolution : comptes, synchronisation et IA (conception, pas encore développé)

Sources consultées le 29/12/2026. Les offres changent : revérifier avant de s’engager.

```
PWA (GitHub Pages) ──session Supabase──> Supabase (Postgres + RLS, Auth)
                   └──────────────────> Edge Function ──clé secrète──> Ollama Cloud
```

## Ollama Cloud

- API : `https://ollama.com/api/chat`, en-tête `Authorization: Bearer`. [Authentification](https://docs.ollama.com/api/authentication)
- **Les sorties structurées (`format`) ne sont pas prises en charge dans le cloud.** [Source](https://docs.ollama.com/capabilities/structured-outputs)
  Donc : appel d’outils (selon le modèle), puis validation stricte côté serveur ; une réponse invalide est refusée.
- Paiement à l’usage sans abonnement (facturé au jeton), Pro 20 $/mois avec 60 $ de crédits. 3 requêtes simultanées. [Tarifs](https://ollama.com/pricing)
  La documentation ne précise ni quota gratuit, ni comportement à crédit épuisé.
- Exemples de prix par million de jetons (entrée / sortie) : `gpt-oss:20b` 0,07 / 0,30 $ ; `gpt-oss:120b` 0,15 / 0,60 $.
- Données non conservées ni utilisées pour l’entraînement ; hébergement surtout aux États-Unis. [Confidentialité](https://ollama.com/privacy)
- CORS non documenté, et une clé ne doit pas être dans le navigateur : un serveur est obligatoire.

## Serveur (sans Cloudflare)

| Option | Gratuit | Durée maximale | À savoir |
|---|---|---|---|
| Supabase Edge Functions (recommandé) | 500 000 appels/mois | 150 s | secrets, région UE ; projet mis en pause après 1 semaine d’inactivité ([limites](https://supabase.com/docs/guides/functions/limits), [tarifs](https://supabase.com/pricing)) |
| Vercel Functions | 1 M d’appels/mois | 300 s | un service de plus ([limites](https://vercel.com/docs/functions/limitations)) ; conditions d’usage à lire |
| Netlify Functions | 300 crédits/mois | 60 s | trop court pour un modèle lent |

## Base de données

Tables avec `user_id uuid references auth.users`, `updated_at`, `deleted_at` : `profiles`, `settings`, `days`, `workouts`, `programs`.
RLS activée sur toutes, politique `user_id = auth.uid()` en lecture et écriture, et un test qui tente de lire le compte d’un autre.
Offre gratuite : 500 Mo de base, 2 projets.

## Synchronisation

IndexedDB reste la copie de travail. File des changements locaux, envoi au retour du réseau, récupération par `updated_at`.
Conflits : par jour et par repas, le plus récent l’emporte, **sauf** qu’un repas consommé ou une séance terminée n’est jamais écrasé par un état « prévu ».
La première connexion envoie les données locales existantes après confirmation ; export JSON avant toute migration.

## IA dans l’application

1. Avant une séance : lieu, matériel, temps, fatigue, envie.
2. La fonction serveur envoie le strict nécessaire (ni nom ni e-mail) et la liste des exercices et aliments autorisés.
3. Le modèle propose des identifiants et des quantités ; les valeurs nutritionnelles sont calculées par l’application.
4. Validation : exclusions, matériel, bornes de volume et d’intensité, contraintes de santé du profil.
5. L’utilisateur accepte ou refuse. Sans IA ou sans crédit, l’application fonctionne comme aujourd’hui.

Quota par utilisateur et plafond de dépense côté serveur. Avant d’ouvrir à d’autres : RGPD (données de santé).
