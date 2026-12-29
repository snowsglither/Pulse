import { useState } from 'react';
import type { ISODate } from '../core/date';
import type { Recipe, Slot } from '../types';
import { apply, describe, validate, type Action, type World } from '../engine/coach';
import { chefContext, withSlot } from '../engine/chefContext';
import { useStore } from '../state/store';
import { setMeta } from '../storage/db';
import { giveConsent, invoke } from '../sync/account';
import { Card } from './common';
import { coachError, useAiStatus } from './Coach';

/** Demandes libres : seules celles que l'application ne sait pas traiter elle-même partent vers le modèle. */
export function ChefAi({ message, date, slot, ideas, onDone }: { message: string; date: ISODate; slot: Slot; ideas: Recipe[]; onDone: () => void }) {
  const { data, foods, today, day, updateDay, updateSettings, notify } = useStore();
  const [status, readStatus] = useAiStatus();
  const [busy, setBusy] = useState(false);
  const [proposals, setProposals] = useState<Action[]>([]);
  const world: World = { settings: data.settings, days: data.days, workouts: data.workouts, foods, today };
  const history = data.settings.chefHistory;
  const ask = async () => {
    setBusy(true);
    try {
      const result = await invoke<{ text: string; actions: unknown[] }>('coach', { task: 'chef', message, context: chefContext(world, date, ideas), history });
      // un repas noté sans créneau prend celui choisi à l'écran : il remplace le repas prévu au lieu de s'y ajouter
      // un plat verrouillé peut être remplacé, après confirmation : le proposer ne change rien
      const unlocked = { ...world, days: Object.fromEntries(Object.entries(world.days).map(([d, x]) => [d, { ...x, meals: Object.fromEntries(Object.entries(x.meals).map(([k, m]) => [k, { ...m, locked: false }])) }])) };
      const kept = validate(withSlot(result.actions, slot), unlocked, date);
      const dish = (a: unknown) => ['recipe', 'meal'].includes((a as { type?: string })?.type ?? '');
      if (result.actions.filter(dish).length > 0 && !kept.some(dish)) notify('Aucun plat proposé n’est applicable : repas déjà consommé, aliment exclu ou recette incomplète.');
      setProposals(kept.filter((a) => ['recipe', 'meal', 'log', 'like', 'remember', 'forget', 'stock'].includes(a.type))
        .map((a) => (a.type === 'log' && a.date === date ? { ...a, slot: a.slot ?? slot } : a)));
      updateSettings((s) => ({ ...s, chefHistory: [...s.chefHistory, { role: 'user' as const, text: message }, { role: 'assistant' as const, text: result.text || 'Voici ma proposition.' }].slice(-20) }));
    } catch (error) {
      notify((error as Error).message === 'demande incomplète' ? 'Le Chef IA n’est pas encore en ligne. Le frigo, les recettes et le journal fonctionnent sans lui.' : coachError(error));
    } finally { setBusy(false); readStatus(); }
  };
  const accept = (chosen: Action[] = proposals) => {
    const locked = chosen.some((a) => (a.type === 'recipe' || a.type === 'meal') && world.days[a.date]?.meals[a.type === 'recipe' ? a.recipe.slot as Slot : a.slot]?.locked);
    if (locked && !confirm('Ce repas est verrouillé. Le remplacer quand même ?')) return;
    const result = apply(chosen, world);
    updateSettings(() => result.settings);
    for (const d of Object.values(result.days)) updateDay(d.date, () => d);
    setProposals([]);
    notify('Changements appliqués.');
  };
  // plusieurs plats pour le même créneau : un seul peut y entrer, on le choisit
  const dishes = proposals.filter((a) => a.type === 'recipe');
  const choose = dishes.length > 1;
  return (
    <Card title="Demander au Chef IA" action={<button type="button" className="link" onClick={onDone}>Fermer</button>}>
      <div className="chat">
        {history.slice(-4).map((m, i) => <p key={i} className={m.role}>{m.text}</p>)}
        {busy && <p className="assistant muted"><span className="spinner" /> Le Chef réfléchit…</p>}
      </div>
      {!status?.enabled ? <p className="note">Cette demande demande l’IA, qui n’est pas disponible (hors connexion, non connecté ou non activée). Les boutons ci-dessus fonctionnent sans elle.</p>
        : !status.consent ? (
          <>
            <p>Pour répondre, le Chef envoie à Ollama Cloud (serveurs surtout aux États-Unis) ta demande, tes objectifs nutritionnels, tes exclusions et allergies, ton frigo et tes repas. Ni ton nom, ni ton e-mail, ni tes photos.</p>
            <a href="#/confidentialite">Lire la politique de confidentialité</a>
            <button type="button" className="primary" onClick={async () => { try { await giveConsent('ai', true); await setMeta('aiConsent', true); await readStatus(); } catch { notify('Impossible pour le moment.'); } }}>J’accepte</button>
          </>
        ) : <button type="button" className="primary" disabled={busy} onClick={ask}>Envoyer « {message.slice(0, 60)} »</button>}
      {proposals.length > 0 && (
        <div className="proposals">
          <h3>Propositions à valider</h3>
          <ul>{proposals.map((a, i) => <li key={i}>{describe(a, world)}{choose && a.type === 'recipe' && <button type="button" onClick={() => accept([a, ...proposals.filter((x) => x.type !== 'recipe')])}>Choisir ce plat</button>}</li>)}</ul>
          <div className="actions">{!choose && <button type="button" className="primary" onClick={() => accept()}>Accepter</button>}<button type="button" onClick={() => setProposals([])}>Refuser</button></div>
        </div>
      )}
      <p className="muted small">Aujourd’hui : {day(date).extras.length} aliment(s) en plus des repas prévus.</p>
    </Card>
  );
}
