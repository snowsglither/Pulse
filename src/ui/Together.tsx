import { useCallback, useEffect, useState } from 'react';
import { shortDate } from '../core/date';
import { EXERCISE_BY_ID, exerciseOf, EXERCISES } from '../data/exercises';
import { choices, tidy } from '../engine/coach';
import { sessionChoices, sessionInfo } from '../engine/calendar';
import { summarize, available, createWorkout, fits } from '../engine/training';
import { uid } from '../engine/generator';
import { useStore } from '../state/store';
import { invoke, notifyPush } from '../sync/account';
import * as api from '../sync/together';
import type { Location, SessionCode } from '../types';
import { coachError, useAiStatus } from './Coach';
import { useAccess } from './Gate';
import { Card, Empty, go, PageHead, Segmented, updateApp } from './common';

const STATUS = { invited: 'invité·e', accepted: 'participe', declined: 'a refusé', left: 'a quitté' };

export function Together() {
  const { account } = useAccess();
  const { data, today, setActive, notify } = useStore();
  const [state, setState] = useState<api.Together | null>(null);
  const [offline, setOffline] = useState(false);
  const [code, setCode] = useState('');
  const [form, setForm] = useState({ code: 'A' as SessionCode, location: 'gym' as Location, date: today, time: '', minutes: 45, friends: [] as string[] });
  const [shareHealth, setShareHealth] = useState(false);
  const [ai] = useAiStatus();
  const [stale, setStale] = useState(false);
  const me = account?.userId ?? '';

  const load = useCallback(() => api.loadTogether().then((s) => { setState(s); setOffline(false); }, () => setOffline(true)), []);
  useEffect(() => { if (account?.status !== 'approved') return; load(); return api.watch(load); }, [account?.status, load]);
  if (account?.status !== 'approved') return <div><h1>PULSE Together</h1><Empty>Connecte-toi avec un compte accepté (Paramètres) pour t’entraîner à plusieurs.</Empty></div>;
  const run = async (work: () => Promise<unknown>, done?: string) => {
    try { await work(); if (done) notify(done); } catch { notify('Action impossible. Vérifie ta connexion.'); }
    await load();
  };
  const name = (id: string) => (id === me ? 'Moi' : state?.people.find((p) => p.id === id)?.display_name || state?.people.find((p) => p.id === id)?.pulse_id || 'Participant');
  const friends = state?.friendships.filter((f) => f.status === 'accepted').map((f) => (f.requester === me ? f.addressee : f.requester)) ?? [];
  // partage volontaire : niveau, objectif et, seulement si coché, les contraintes physiques
  const share = (): api.Share => ({
    niveau: data.settings.profile?.level, objectif: data.settings.profile?.goal, ia: !!ai?.consent, // consentement enregistré sur le compte, identique sur tous les appareils
    ...(shareHealth ? { contraintes: (data.settings.profile?.constraints.join(', ') || data.settings.medicalNote).slice(0, 300) } : {}),
  });

  const start = (s: api.Shared) => {
    if (data.active) return go('seance');
    const list = api.mySession(s, data.settings);
    if (!list.length) return notify('Aucun exercice réalisable avec ton matériel.');
    setActive({ ...createWorkout(uid(), today, s.code, s.location, list, Date.now()), shared: s.id, name: s.name });
    go('seance');
  };
  const adapt = (s: api.Shared, participants: api.Participant[]) => run(async () => {
    const exercises = EXERCISES.filter((e) => !e.source && fits(e, s.location) && available(e, data.settings)) // l'invité n'a pas mes fiches de bibliothèque
     .map((e) => `${e.id} | ${e.name} | ${e.muscles.join(', ')}`);
    try {
      const result = await invoke<{ text: string; actions: any[]; participants?: { niveau?: string }[]; ordre?: string[]; consignes?: { personne: number; consigne: string }[] }>('coach', {
        task: 'together', message: `Prépare la séance commune du ${s.date}, ${s.minutes} min maximum, adaptée au niveau de chaque participant. Réponds avec une seule action create (name, location ${s.location}, exercises).`,
        // les participants ne sont pas envoyés d'ici : le serveur les lit en base et vérifie l'accord de chacun à cet instant
        context: { sessionId: s.id, seancePrevue: s.name, lieu: s.location, minutes: s.minutes, exercices: exercises, planActuel: s.plan },
      });
      const created = result.actions.map(tidy).find((a) => Array.isArray(a?.exercises) && a.exercises.length);
      const seen = new Set<string>();
      let plan = (created?.exercises ?? []).slice(0, 20).flatMap((x: any) => {
        const sets = Math.round(Number(x.sets));
        if (!exercises.some((line) => line.startsWith(`${x.exercise} |`)) || seen.has(x.exercise) || !(sets >= 1 && sets <= 5)) return [];
        seen.add(x.exercise);
        return [{ exercise: String(x.exercise), sets, reps: String(x.reps).slice(0, 8) }];
      }).map((x: any, slot: number) => ({ slot, ...x }));
      if (!plan.length) return notify('Le coach n’a pas proposé de programme utilisable.');
      // la durée de la séance commune est un maximum
      const cut = choices({ type: 'create', name: s.name, location: s.location, items: plan }, s.minutes, { settings: data.settings, days: data.days, workouts: [], foods: {}, today });
      let shortened = '';
      if (cut.length > 1) {
        const short = cut[0].action as { items: { exercise: string; sets: number; reps: string }[] };
        plan = short.items.map((x, slot) => ({ slot, exercise: x.exercise, sets: x.sets, reps: x.reps }));
        shortened = `\n\nLa proposition dépassait ${s.minutes} min : ${cut[0].label}.`;
      }
      const left = participants.filter((p) => p.status === 'accepted').length - (result.participants?.length ?? 0);
      const without = left > 0 ? `\n\nPréparée sans les informations de ${left} participant${left > 1 ? 's' : ''} qui n’utilise${left > 1 ? 'nt' : ''} pas le coach.` : '';
      const names = plan.map((x: any) => `${EXERCISE_BY_ID[x.exercise].name} ${x.sets}×${x.reps}`).join('\n');
      // une ligne par personne transmise au coach, avec ce qu'il conseille ; sinon la règle que l'application applique vraiment
      const each = (result.participants ?? []).map((p, i) => {
        const level = { debutant: 'débutant', intermediaire: 'intermédiaire', avance: 'avancé' }[p.niveau ?? ''] ?? 'niveau non précisé';
        const advised = result.consignes?.find((c) => c.personne === i + 1)?.consigne;
        const who = result.ordre?.[i];
        return `${who ? name(who) : `Personne ${i + 1}`} (${level}) : ${advised ?? `pas de consigne du coach ; ${p.niveau === 'debutant' ? '3 séries maximum' : 'dosage commun'}, ses propres charges.`}`;
      }).join('\n');
      if (confirm(`${result.text}\n\n${each}\n\n${names}${shortened}${without}\n\nAppliquer à la séance commune ? (Tes programmes personnels ne changent pas.)`)) { await api.setPlan(s.id, plan, `Commune · ${summarize(plan.map((x: any) => ({ exercise: EXERCISE_BY_ID[x.exercise], sets: x.sets, reps: x.reps }))).dominant}`); notifyPush({ action: 'session', sessionId: s.id, event: 'plan' }); }
    } catch (e) {
      // l'application et le serveur ne parlent plus la même version
      if ((e as Error).message.includes('recharge')) setStale(true); else notify(coachError(e));
    }
  });

  return (
    <div>
      <PageHead title="PULSE Together" />
      {stale && <p className="warning" role="alert"><span>Cette page date d’une ancienne version de PULSE. Tes données restent sur l’appareil.</span><button type="button" className="primary" onClick={updateApp}>Mettre PULSE à jour</button></p>}
      {offline && <p className="note">Hors connexion : le partage reprendra avec Internet.</p>}
      <Card title="Mes amis">
        <p>Mon identifiant : <b className="code">{account.pulseId}</b></p>
        <form className="row" onSubmit={(e) => { e.preventDefault(); run(async () => { const r = await api.friendRequest(code); const fresh = await api.loadTogether(); for (const f of fresh.friendships) if (f.requester === me || f.addressee === me) notifyPush({ action: 'friend', to: f.requester === me ? f.addressee : f.requester }); notify(r === 'introuvable' ? 'Identifiant introuvable.' : r === 'accepté' ? 'Vous êtes amis.' : 'Demande envoyée.'); setCode(''); }); }}>
          <label className="field"><span>Identifiant PULSE d’un proche</span><input value={code} placeholder="PLS-XXXXXXXX" onChange={(e) => setCode(e.target.value)} /></label>
          <button type="submit" disabled={code.trim().length < 6}>Ajouter</button>
        </form>
        {state?.friendships.map((f) => {
          const other = f.requester === me ? f.addressee : f.requester;
          return (
            <div key={other} className="account-row">
              <p>{name(other)} <span className="muted small">{f.status === 'accepted' ? 'ami' : f.requester === me ? 'demande envoyée' : 'veut t’ajouter'}</span></p>
              <div className="actions">
                {f.status === 'pending' && f.addressee === me && <button type="button" className="primary" onClick={() => run(async () => { await api.acceptFriend(f.requester, me); notifyPush({ action: 'friend', to: f.requester }); })}>Accepter</button>}
                <button type="button" className="link" onClick={() => run(() => api.removeFriend(f))}>Retirer</button>
              </div>
            </div>
          );
        })}
      </Card>

      <Card title="Nouvelle séance commune">
        <div className="form">
          <label className="field"><span>Séance</span><select value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })}>{sessionChoices(data.settings).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label className="field"><span>Date</span><input type="date" min={today} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></label>
          <label className="field"><span>Heure</span><input type="time" value={form.time} onChange={(e) => setForm({ ...form, time: e.target.value })} /></label>
          <label className="field"><span>Durée</span><select value={form.minutes} onChange={(e) => setForm({ ...form, minutes: Number(e.target.value) })}>{[20, 30, 45, 60, 75].map((m) => <option key={m} value={m}>{m} min</option>)}</select></label>
        </div>
        <Segmented label="Lieu" value={form.location} options={[['home', 'Maison'], ['gym', 'Salle']]} onChange={(v) => setForm({ ...form, location: v })} />
        <div className="checks">{friends.map((id) => <label key={id}><input type="checkbox" checked={form.friends.includes(id)} onChange={() => setForm({ ...form, friends: form.friends.includes(id) ? form.friends.filter((x) => x !== id) : [...form.friends, id] })} />{name(id)}</label>)}</div>
        <button type="button" className="primary" disabled={!form.friends.length || !form.date} onClick={() => run(async () => {
          const { friends: invited, ...rest } = form;
          const s = await api.createShared(me, { ...rest, name: sessionInfo(form.code, data.settings).short.slice(0, 40), plan: api.planFrom(form.code, form.location, form.date, data.settings, form.minutes) }, invited);
          await api.answer(s.id, me, { share: share() });
          notifyPush({ action: 'session', sessionId: s.id, event: 'invite' });
          setForm({ ...form, friends: [] });
        }, 'Invitation envoyée.')}>Inviter</button>
        {!friends.length && <p className="muted small">Ajoute d’abord un ami.</p>}
      </Card>

      <label className="toggle"><input type="checkbox" checked={shareHealth} onChange={(e) => setShareHealth(e.target.checked)} /> Partager mes contraintes physiques avec les participants des séances que j’accepte ou crée (et avec le coach IA si je l’ai accepté)</label>
      {state && !state.sessions.length && <Empty>Aucune séance commune pour l’instant.</Empty>}
      {state?.sessions.map((s) => {
        const list = state.participants.filter((p) => p.session_id === s.id);
        const mine = list.find((p) => p.user_id === me);
        const host = s.host === me;
        const open = state.proposals.filter((p) => p.session_id === s.id);
        if (!host && (!mine || mine.status === 'declined' || mine.status === 'left')) return null;
        return (
          <Card key={s.id} title={`${s.name || sessionInfo(s.code, data.settings).short} · ${shortDate(s.date)}${s.time ? ` à ${s.time}` : ''}`} action={<span className="muted small">{s.location === 'home' ? 'Maison' : 'Salle'} · {s.minutes} min</span>}>
            {list.map((p) => <p key={p.user_id}>{name(p.user_id)} <span className="muted small">{STATUS[p.status]}{p.status === 'accepted' ? ` · ${p.progress.done.length} / ${s.plan.length} exercices` : ''}</span></p>)}
            <ol className="small">{s.plan.map((x) => <li key={x.slot}>{exerciseOf(x.exercise).name} · {x.sets}×{x.reps}</li>)}</ol>
            {api.missingFor(s, data.settings).length > 0 && <p className="note">Sans équivalent pour toi : {api.missingFor(s, data.settings).join(', ')}. Propose un changement ou garde ton propre exercice.</p>}
            {open.map((p) => (
              <p key={p.id} className="note">{name(p.user_id)} propose : {EXERCISE_BY_ID[p.exercise_id]?.name}
                {host && <span className="actions"><button type="button" onClick={() => run(async () => { await api.decide(p, s, true); notifyPush({ action: 'session', sessionId: s.id, event: 'plan' }); })}>Accepter</button><button type="button" onClick={() => run(() => api.decide(p, s, false))}>Refuser</button></span>}</p>
            ))}
            {mine?.status === 'invited' ? (
              <div className="actions">
                <button type="button" className="primary" onClick={() => run(async () => { await api.answer(s.id, me, { status: 'accepted', share: share() }); notifyPush({ action: 'session', sessionId: s.id, event: 'joined' }); })}>Participer</button>
                <button type="button" onClick={() => run(() => api.answer(s.id, me, { status: 'declined' }))}>Refuser</button>
              </div>
            ) : (
              <>
                <label className="field"><span>Proposer un autre exercice</span>
                  <select value="" onChange={(e) => { const [slot, ex] = e.target.value.split(':'); run(async () => { await api.propose(s.id, Number(slot), ex); notifyPush({ action: 'session', sessionId: s.id, event: 'proposal' }); }, 'Proposition envoyée.'); }}>
                    <option value="">Choisir…</option>
                    {api.mySession(s, data.settings).flatMap((r) => r.options.filter((o) => o.id !== r.exercise.id).map((o) => <option key={`${r.slot}:${o.id}`} value={`${r.slot}:${o.id}`}>{r.exercise.name} → {o.name}</option>))}
                  </select></label>
                <div className="actions">
                  {s.date === today && <button type="button" className="primary" onClick={() => start(s)}>{data.active ? 'Reprendre ma séance' : 'Démarrer ma séance'}</button>}
                  {host && ai?.enabled && <button type="button" onClick={() => adapt(s, list)}>Adapter avec le coach</button>}
                  {host ? <button type="button" className="danger" onClick={() => { if (confirm('Annuler cette séance pour tout le monde ?')) run(async () => { await api.cancelShared(s.id); notifyPush({ action: 'session', sessionId: s.id, event: 'cancel' }); }); }}>Annuler</button>
                    : <button type="button" onClick={() => run(() => api.answer(s.id, me, { status: 'left' }))}>Quitter</button>}
                </div>
              </>
            )}
          </Card>
        );
      })}
    </div>
  );
}
