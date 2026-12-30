import { useState } from 'react';
import { Card } from './common';

export function Privacy() {
  return (
    <Card title="Confidentialité">
      <p className="muted small">Version du 29 décembre 2026. PULSE est une application privée, gérée à titre personnel par la personne qui administre ce site et approuve les comptes. Adresse-toi à elle pour toute question ou demande.</p>
      <h3>Ce qui est traité</h3>
      <p>E-mail et mot de passe (connexion) ; profil physique, objectifs, contraintes médicales, alimentation, séances, mesures et notes ; photos de progression si tu actives leur synchronisation ; demandes faites au coach et au Chef ; frigo et goûts culinaires ; amis et séances communes. Les informations de santé sont des données sensibles : elles ne sont enregistrées en ligne qu’avec ton consentement explicite.</p>
      <h3>Qui y a accès</h3>
      <p>Toi, dans l’application. Les autres membres ne voient que ce que tu partages pour une séance commune (ton prénom, ton avancement, ton niveau, ton objectif et, si tu le coches, tes contraintes physiques). L’administrateur voit ton e-mail, ton statut et ta consommation d’IA. Comme responsable de l’hébergement, il a aussi un accès technique à la base de données : il peut donc lire ce qui y est enregistré.</p>
      <h3>Prestataires</h3>
      <p>Supabase (base de données, comptes, photos ; Francfort, Union européenne) ; GitHub Pages (le site, avec les journaux techniques habituels) ; un service d’envoi d’e-mails pour la confirmation du compte ; le service de notification d’Apple ou de Google si tu actives les notifications.</p>
      <p>Coach IA, seulement si tu l’acceptes : Ollama Cloud, avec des serveurs surtout aux États-Unis, hors de l’Union européenne. Sont envoyés : ta demande, ton objectif, ton âge, ton sexe si tu l’as indiqué, ton matériel, tes jours disponibles, tes préférences et allergies alimentaires, tes contraintes de santé, ton calendrier, tes menus, tes dernières séances et performances, tes dernières mesures (poids, tour de taille), les informations que le coach a retenues et tes retours. Ni ton nom, ni ton e-mail, ni tes photos. Ollama indique ne pas conserver ces données ni les utiliser pour entraîner des modèles.</p>
      <p>Chef IA, avec le même accord : sont envoyés ta demande, tes objectifs nutritionnels, tes exclusions et allergies, ton frigo, tes appareils de cuisson, tes goûts et les repas du jour. Les recettes, le frigo et le journal fonctionnent sans envoi.</p>
      <p>Pour répondre, le serveur peut interroger Open Food Facts et Europe PMC avec les seuls mots recherchés (un nom d’aliment, un sujet), sans rien qui t’identifie.</p>
      <p>Quand le Chef IA est activé, chaque demande écrite au Chef part avec la date et la liste des aliments permis, pour que Gemma la comprenne.</p>
      <p>Quand tu cherches un produit par son code-barres, ton appareil envoie ce seul numéro à Open Food Facts (qui voit aussi ton adresse IP, comme tout site).</p>
      <h3>Durée et droits</h3>
      <p>Les données sont conservées tant que le compte existe. Tu peux les consulter, les corriger, les exporter (Paramètres → Exporter), retirer un consentement ou supprimer ton compte, ce qui efface les données en ligne. Tu peux aussi déposer une réclamation auprès de l’Autorité de protection des données (Belgique). L’accès est réservé aux personnes d’au moins 16 ans. PULSE n’est pas un dispositif médical.</p>
    </Card>
  );
}

/** Consentement explicite, séparé de l'acceptation du reste, avant tout enregistrement en ligne. */
export function HealthConsent({ disabled, label, onAccept }: { disabled?: boolean; label: string; onAccept: () => void }) {
  const [checked, setChecked] = useState(false);
  return (
    <>
      <label className="toggle"><input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} /> J’accepte que mes données, y compris de santé, soient enregistrées dans mon compte en ligne.</label>
      <a href="#/confidentialite">Lire la politique de confidentialité</a>
      <button type="button" className="primary" disabled={disabled || !checked} onClick={onAccept}>{label}</button>
    </>
  );
}
