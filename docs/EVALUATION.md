# Qualification de PULSE Intelligence (gemma4:31b, 29/12/2026)

Comptes fictifs uniquement. Coûts **estimés** au tarif public (0,14 $ / 0,40 $ par million de jetons) ; le montant facturé se lit sur le compte Ollama.

## Résultats

- Banc `tests/coach.eval.test.ts` (46 cas, application des actions vérifiée) : 23, 39, 43, 45, 45, 44, 42 sur 46
  au fil des corrections, puis **46 / 46** sur la version finale. Seconde passe finale interrompue par le plafond de
  demandes après 29 réussites, sans échec du modèle avant l'arrêt.
- Parcours réels `e2e/live.spec.ts` (application, Supabase, modèle, deux comptes, deux appareils simulés sur Chromium) :
  **7 / 7**, joués avant les trois derniers correctifs de validation.
- Consommation de la phase : 451 appels, 5 027 144 jetons en entrée, 545 161 en sortie, 0,92 $ ;
  traduction de la bibliothèque : environ 0,10 $. Maximum par demande : 0,008 $.
- Temps de réponse : 1,5 à 10 s dans les parcours, 4 à 6 s en moyenne sur le banc.

## Défauts trouvés et corrigés

- Champ d'action nommé `type`, perdu par le modèle : renommé `action`, emballages remis à plat.
- Appels d'outil écrits en texte ou réponses vides : relance puis dernier recours en JSON.
- Repos exprimé en minutes ; jour de semaine mal converti en date ; « aucune » dans le mauvais champ.
- Exercice « maison » dans une séance en salle : remplacé au lieu d'être supprimé.
- Matériel acheté non utilisable dans la même réponse : liste des exercices débloqués ajoutée.
- Bibliothèque : environ 180 exercices donnés « sans matériel » alors qu'il en faut ; déduit du nom.
- Préférence hors catalogue perdue malgré « c'est noté ».
- Together : demandes d'ami pas diffusées en direct, événements perdus pendant la connexion,
  niveaux des participants non transmis au coach depuis un appareil neuf.

## Non couvert

iPhone réel et WebKit pour les parcours réels, notifications reçues sur un appareil, profil réel du fondateur.
L'indisponibilité de l'IA est testée par coupure simulée. Le banc précédent (séances A à E3) n'est plus pertinent.
