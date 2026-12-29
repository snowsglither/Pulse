# Envoi des e-mails de confirmation

Sans serveur d’envoi propre, Supabase n’écrit qu’aux membres du projet. Conditions relevées le 29/12/2026.

## Solution gratuite : un compte Gmail dédié à PULSE

Aucun nom de domaine nécessaire. Ne pas utiliser son adresse personnelle : les destinataires la voient.

1. Créer un compte Gmail réservé à PULSE et activer la validation en deux étapes.
2. Compte Google → Mots de passe des applications : en créer un ([aide](https://support.google.com/accounts/answer/185833)).
3. Supabase → Authentication → SMTP Settings → activer le SMTP personnalisé :
   - Host `smtp.gmail.com`, port `587`
   - Username : l’adresse Gmail ; Password : le mot de passe d’application (à saisir seulement ici)
   - Sender email : la même adresse ; Sender name : `PULSE`
4. Authentication → URL Configuration : `https://snowsglither.github.io/Pulse/` en *Site URL* et en *Redirect URL*.
5. Authentication → Rate Limits : Supabase limite à 30 e-mails par heure avec un SMTP personnalisé.

Gmail bloque temporairement au-delà d’environ 500 envois par jour. Les messages peuvent arriver dans les indésirables.

## Avec un nom de domaine (payant)

[Resend](https://resend.com/pricing) offre 3 000 e-mails par mois (100 par jour), mais exige un
[domaine vérifié](https://resend.com/docs/dashboard/domains/introduction). Meilleure délivrabilité.
