import { useEffect, useRef, useState } from 'react';
import { useStore } from '../state/store';
import * as api from '../sync/together';
import type { Workout } from '../types';
import { useAccess } from './Gate';
import { Card } from './common';

/** Pendant une séance commune : envoie mon avancement, montre celui des autres, applique les changements communs. */
export function SharedPanel({ workout }: { workout: Workout }) {
  const { setActive, data, notify } = useStore();
  const { account } = useAccess();
  const [state, setState] = useState<api.Together | null>(null);
  const me = account?.userId;
  const done = api.finishedSlots(workout);
  const latest = useRef({ workout: data.active, setActive, notify });
  latest.current = { workout: data.active, setActive, notify };

  useEffect(() => {
    const load = () => api.loadTogether().then((s) => {
      setState(s);
      const plan = s.sessions.find((x) => x.id === workout.shared)?.plan;
      const current = latest.current.workout;
      if (!plan || !current) return;
      let changed = false;
      const exercises = current.exercises.map((x) => {
        const common = plan.find((p) => p.slot === x.slot);
        // un exercice déjà commencé n'est jamais remplacé
        if (!common || x.sets.some((set) => set.done) || common.exercise === x.exerciseId) return x;
        const mine = api.mySession(s.sessions.find((q) => q.id === current.shared)!, data.settings).find((r) => r.slot === x.slot);
        if (!mine || mine.exercise.id === x.exerciseId) return x;
        changed = true;
        return { ...x, exerciseId: mine.exercise.id };
      });
      if (changed) { latest.current.setActive({ ...current, exercises }); latest.current.notify('Un exercice commun a changé.'); }
    }, () => {});
    load();
    return api.watch(load);
  }, [workout.shared]);

  const key = done.join(',');
  useEffect(() => { if (me && workout.shared) api.answer(workout.shared, me, { progress: { done } }).catch(() => {}); }, [key, me]);

  const others = state?.participants.filter((p) => p.session_id === workout.shared && p.user_id !== me && p.status === 'accepted') ?? [];
  return (
    <Card title="Séance commune">
      {!others.length && <p className="muted">En attente des autres participants.</p>}
      {others.map((p) => <p key={p.user_id}>{state?.people.find((x) => x.id === p.user_id)?.display_name || 'Participant'} <span className="muted">· {p.progress.done.length} / {workout.exercises.length} exercices terminés</span></p>)}
    </Card>
  );
}
