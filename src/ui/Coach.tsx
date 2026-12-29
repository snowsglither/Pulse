import { useEffect, useState, type FormEvent } from 'react';
import { Send } from 'lucide-react';
import { shortDate } from '../core/date';
import { planFor, sessionInfo } from '../engine/calendar';
import { optionalWithGoal, withDuration, review, apply, buildContext, describe, validate, type Action, type World, askedMinutes, choices, type Choice } from '../engine/coach';
import { registerRecipes } from '../data/recipes';
import { registerExercises, type Exercise } from '../data/exercises';
import { placeFor } from '../engine/training';
import { useStore } from '../state/store';
import { setMeta } from '../storage/db';
import { giveConsent, invoke } from '../sync/account';
import { supabase } from '../sync/client';
import type { Location } from '../types';
import { Card, DateSwitch, Empty, PageHead, Segmented, Targets } from './common';

export const COACH_ERRORS: Record<string, string> = {
  'ia désactivée': 'Le coach IA n’est pas encore activé par l’administrateur.', 'quota atteint': 'Ton quota de demandes du mois est atteint.',
  'clé absente': 'Le coach IA n’est pas encore configuré.', 'budget atteint': 'Le budget IA du mois est atteint.', 'consentement requis': 'Accepte d’abord l’envoi de tes données au coach.', 'crédit épuisé': 'Le crédit IA est épuisé pour le moment.',
};
export const coachError = (e: unknown) => COACH_ERRORS[(e as Error).message] ?? 'Le coach est indisponible. Le reste de PULSE fonctionne normalement.';
const EXAMPLES = ['Crée une séance jambes, bras et pectoraux.', 'J’ai mangé 200 g de riz avec du poulet.', 'Je n’ai que 30 minutes aujourd’hui.', 'Je préfère m’entraîner à la maison aujourd’hui.', 'Remplace mon souper par quelque chose avec du poulet.', 'Déplace ma séance à demain.', 'Construis-moi un programme adapté à mon profil.'];

export function useAiStatus() {
  const [status, setStatus] = useState<{ enabled: boolean; used: number; quota: number; cost: number; budget: number; consent: boolean } | null>(null);
  const read = () => supabase.rpc('ai_status').then(({ data }) => setStatus(data?.[0] ?? null));
  useEffect(() => { read(); }, []);
  return [status, read] as const;
}

export function Coach() {
  const { data, foods, today, date, day, updateDay, updateSettings, notify } = useStore();
  const [status, readStatus] = useAiStatus();
  const [message, setMessage] = useState('');
  useEffect(() => {
    const preset = sessionStorage.getItem('coachPreset');
    if (preset) { sessionStorage.removeItem('coachPreset'); setMessage(preset); }
  }, []);
  const [busy, setBusy] = useState(false);
  const [proposals, setProposals] = useState<{ action: Action; keep: boolean; options?: Choice[]; chosen?: number; limit?: number }[]>([]);
  const [notes, setNotes] = useState<string[]>([]);
  const record = day(date);
  const [minutes, setMinutes] = useState(record.adjust?.minutes ?? data.settings.profile?.minutes ?? 45);
  const [fatigue, setFatigue] = useState(record.adjust?.fatigue ?? 2);
  const world: World = { settings: data.settings, days: data.days, workouts: data.workouts, foods, today };
  const code = planFor(date, data.settings).code;
  const location = placeFor(code, record, data.settings);

  const adapt = () => {
    updateDay(date, (d) => ({ ...d, adjust: { ...(d.adjust?.code === (code ?? undefined) ? d.adjust : {}), code: code ?? undefined, minutes, fatigue } }));
    notify('Séance adaptée à ta forme et à ton temps.');
  };
  const ask = async (e?: FormEvent, preset?: string) => {
    e?.preventDefault();
    const text = (preset ?? message).trim();
    if (!text || busy) return;
    setBusy(true);
    setProposals([]);
    const history = data.settings.coachHistory;
    try {
      const programme = /semaine|programme|mes séances/i.test(text);
      // une séance proposée mais pas encore acceptée reste modifiable en continuant la conversation
      const pending = proposals.flatMap((p) => (p.action.type === 'create' ? [{ nom: p.action.name, lieu: p.action.location, date: p.action.date, exercices: p.action.items.map((i) => ({ exercise: i.exercise, sets: i.sets, reps: i.reps })) }] : []));
      const context = { ...buildContext(world, date), formeDuJour: { minutes, fatigue, lieu: location }, propositionEnAttente: pending.length ? pending : undefined };
      const result = await invoke<{ text: string; actions: unknown[]; library?: Exercise[]; sources?: { titre: string; url: string }[] }>('coach', { task: programme ? 'programme' : 'chat', message: text, context, history });
      registerExercises(result.library ?? []); // fiches trouvées par le serveur dans la bibliothèque
      const actions = withDuration(validate(result.actions, world, date), text);
      const limit = askedMinutes(text);
      setProposals(actions.map((action) => {
        const options = limit ? choices(action, limit, world) : [];
        return { action, keep: !optionalWithGoal(action, actions, text), limit, options: options.length ? options : undefined };
      }));
      setNotes(review(text, result.actions, actions, world, date));
      // le texte ne doit jamais faire croire à un enregistrement qui n'aura pas lieu
      if (!actions.length && /c’est noté|c'est noté|j’enregistre|je retiens|je note/i.test(result.text)) result.text += ' (Rien n’a été enregistré : redis-le autrement.)';
      updateSettings((s) => ({ ...s, coachHistory: [...s.coachHistory, { role: 'user' as const, text }, { role: 'assistant' as const, text: (result.text || 'Voici ma proposition.') + (result.sources?.length ? `\n\nSources : ${result.sources.map((s) => `${s.titre} — ${s.url}`).join(' ; ')}` : '') }].slice(-20) }));
      if (result.actions.length && !actions.length) notify('La proposition ne respectait pas tes règles : elle a été écartée.');
      setMessage('');
    } catch (error) { notify(coachError(error)); } finally { setBusy(false); readStatus(); }
  };
  const [undo, setUndo] = useState<{ settings: World['settings']; days: World['days'][string][] } | null>(null);
  const revert = () => {
    if (!undo) return;
    updateSettings(() => undo.settings);
    for (const d of undo.days) updateDay(d.date, () => d);
    registerRecipes(undo.settings.recipes);
    setUndo(null);
    notify('Changements annulés.');
  };
  const accept = () => {
    const chosen = proposals.filter((p) => p.keep).map((p) => p.action);
    const result = apply(chosen, world);
    setUndo({ settings: data.settings, days: Object.keys(result.days).map((d) => day(d)) });
    updateSettings(() => result.settings);
    for (const d of Object.values(result.days)) updateDay(d.date, () => d);
    setProposals([]);
    notify('Changements appliqués.');
  };

  return (
    <div>
      <PageHead title="Coach"><DateSwitch date={date} /></PageHead>
      <Targets />
      <Card title="Adapter ma séance">
        <p className="muted small">{code ? `Séance prévue : ${sessionInfo(code, data.settings).short}.` : 'Aucune séance prévue ce jour-là.'} Fonctionne sans IA.</p>
        <Segmented label="Lieu" value={location} options={[['home', 'Maison'], ['gym', 'Salle']]} onChange={(v: Location) => updateDay(date, (d) => (code ? { ...d, place: { code, location: v } } : { ...d, location: v }))} />
        <div className="row">
          <label className="field"><span>Temps disponible</span><select value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>{[20, 30, 45, 60, 75].map((m) => <option key={m} value={m}>{m} min</option>)}</select></label>
          <label className="field"><span>Fatigue</span><select value={fatigue} onChange={(e) => setFatigue(Number(e.target.value))}>{['Très en forme', 'En forme', 'Correct', 'Fatigué·e', 'Épuisé·e'].map((l, i) => <option key={l} value={i + 1}>{l}</option>)}</select></label>
          <button type="button" className="primary" onClick={adapt}>Adapter</button>
        </div>
        {fatigue >= 5 && <p className="note">Épuisement : le repos est un bon choix aujourd’hui.</p>}
      </Card>

      <Card title="Demander au coach IA" action={status && <span className="muted small">{status.used} / {status.quota} ce mois-ci</span>}>
        {!status?.enabled ? <Empty>Le coach IA n’est pas encore activé (ou tu n’es pas connecté). Tout le reste fonctionne sans lui.</Empty>
          : !status.consent ? (
            <>
              <p>Pour répondre, le coach envoie à Ollama Cloud (serveurs surtout aux États-Unis) ta demande, ton objectif, tes contraintes de santé, ton calendrier, tes menus, tes dernières séances et tes mesures. Ce que tu écris est aussi utilisé pour chercher des aliments ou des sources. Ni ton nom, ni ton e-mail, ni tes photos.</p>
              <a href="#/confidentialite">Lire la politique de confidentialité</a>
              <button type="button" className="primary" onClick={async () => {
                try { await giveConsent('ai', true); await setMeta('aiConsent', true); await readStatus(); } catch { notify('Impossible pour le moment.'); }
              }}>J’accepte</button>
            </>
          ) : (
            <>
              <div className="chips">{EXAMPLES.map((x) => <button type="button" className="chip" key={x} disabled={busy} onClick={() => setMessage(x)}>{x}</button>)}</div>
              <div className="chat">
                {data.settings.coachHistory.slice(-6).map((m, i) => <p key={i} className={m.role}>{m.text}</p>)}
                {busy && <p className="assistant muted"><span className="spinner" /> Le coach réfléchit…</p>}
              </div>
              <form className="row" onSubmit={ask}>
                <label className="field"><span>Ta demande (concerne le {shortDate(date)})</span><input value={message} maxLength={500} onChange={(e) => setMessage(e.target.value)} /></label>
                <button type="submit" className="primary" disabled={busy || !message.trim()} aria-label="Envoyer"><Send size={18} /></button>
              </form>
            </>
          )}
        {undo && !proposals.length && <button type="button" onClick={revert}>Annuler les derniers changements</button>}
        {proposals.length > 0 && (
          <div className="proposals">
            <h3>Propositions à valider</h3>
            <div className="checks">{proposals.map((p, i) => <label key={i}><input type="checkbox" checked={p.keep} onChange={() => setProposals(proposals.map((x, n) => (n === i ? { ...x, keep: !x.keep } : x)))} />{describe(p.action, world)}</label>)}</div>
            {notes.map((n) => <p key={n} className="note small">{n}</p>)}
            {proposals.map((p, i) => p.keep && p.options && (
              <fieldset key={i} className="note fit">
                <legend>Plus long que les {p.limit} min demandées : choisis</legend>
                {p.options.map((o, n) => (
                  <label key={n}><input type="radio" name={`fit-${i}`} checked={p.chosen === n}
                    onChange={() => setProposals(proposals.map((x, k) => (k === i ? { ...x, action: o.action, chosen: n } : x)))} />{o.label}</label>
                ))}
                {p.options.length === 1 && <p className="small">Impossible de tenir en {p.limit} min : l’échauffement et le retour au calme prennent déjà 13 min.</p>}
              </fieldset>
            ))}
            <div className="actions">
              <button type="button" className="primary" disabled={!proposals.some((p) => p.keep) || proposals.some((p) => p.keep && p.options && p.chosen === undefined)} onClick={accept}>Accepter</button>
              <button type="button" onClick={() => setProposals([])}>Refuser</button>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
