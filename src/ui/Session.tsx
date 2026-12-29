import { useEffect, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Pause, Play, Square, Timer } from 'lucide-react';
import { shortDate } from '../core/date';
import { EXERCISE_BY_ID } from '../data/exercises';
import { sessionInfo } from '../engine/calendar';
import { describeSets, elapsedSec, finish, lastPerformance, pause, resolveSession, resume } from '../engine/training';
import { useStore } from '../state/store';
import type { Workout } from '../types';
import { Bar, Card, Empty, go, parseNumber } from './common';
import { SharedPanel } from './SharedPanel';
import { ExerciseDetail, MedicalWarning } from './Training';

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export function Session() {
  const { data, day, updateDay, setActive, completeWorkout } = useStore();
  const [now, setNow] = useState(Date.now());
  const [ending, setEnding] = useState(false);
  const [summary, setSummary] = useState<Workout | null>(null);
  const [rpe, setRpe] = useState('');
  const [comment, setComment] = useState('');
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, []);
  const w = data.active;
  const rest = w?.restUntil ? Math.ceil((w.restUntil - now) / 1000) : 0;
  useEffect(() => { if (w?.restUntil && rest <= 0) { navigator.vibrate?.(300); setActive({ ...w, restUntil: null }); } }, [rest, w, setActive]);

  // garder l'écran allumé pendant la séance (le téléphone reprend la main si l'app passe en arrière-plan)
  const awake = !!w && !w.pausedAt;
  useEffect(() => {
    if (!awake || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | undefined, stopped = false;
    const take = () => {
      if (document.visibilityState !== 'visible') return;
      navigator.wakeLock.request('screen').then((l) => { if (stopped) l.release(); else lock = l; }).catch(() => {});
    };
    take();
    document.addEventListener('visibilitychange', take);
    return () => { stopped = true; document.removeEventListener('visibilitychange', take); lock?.release().catch(() => {}); };
  }, [awake]);

  if (summary) return <Summary workout={summary} />;
  if (!w) return <div><h1>Séance</h1><Empty>Aucune séance en cours.</Empty><button type="button" className="primary" onClick={() => go('entrainement')}>Choisir une séance</button></div>;

  const resolved = resolveSession(w.code, w.location, w.date, data.settings, day(w.date).swaps, day(w.date).adjust);
  const current = w.exercises[w.index];
  const exercise = EXERCISE_BY_ID[current.exerciseId];
  const item = resolved.find((r) => r.slot === current.slot);
  const total = w.exercises.reduce((n, x) => n + x.sets.length, 0);
  const done = w.exercises.reduce((n, x) => n + x.sets.filter((s) => s.done).length, 0);
  const last = lastPerformance(current.exerciseId, data.workouts, w.id);
  const paused = !!w.pausedAt;

  const update = (patch: Partial<Workout>) => setActive({ ...w, ...patch });
  const setSet = (i: number, patch: object) => update({
    exercises: w.exercises.map((x, n) => (n === w.index ? { ...x, sets: x.sets.map((s, m) => (m === i ? { ...s, ...patch } : s)) } : x)),
  });
  const validate = (i: number) => {
    const set = current.sets[i];
    const isDone = !set.done;
    setActive({
      ...w,
      restUntil: isDone && exercise.rest ? Date.now() + exercise.rest * 1000 : null,
      exercises: w.exercises.map((x, n) => (n === w.index ? { ...x, sets: x.sets.map((s, m) => (m === i ? { ...s, done: isDone } : s)) } : x)),
    });
  };
  const swap = (id: string) => {
    if (current.sets.some((s) => s.done) && !confirm('Des séries sont déjà validées pour cet exercice. Les effacer et changer ?')) return;
    updateDay(w.date, (d) => ({ ...d, swaps: { ...d.swaps, [`${w.code}:${w.location}:${current.slot}`]: id } }));
    update({ exercises: w.exercises.map((x, n) => (n === w.index ? { ...x, exerciseId: id, sets: x.sets.map(() => ({ reps: null, load: null, done: false })) } : x)) });
  };
  const complete = () => {
    const finished = finish(w, Date.now(), parseNumber(rpe), comment.trim() || undefined);
    completeWorkout(finished);
    setSummary(finished);
  };

  return (
    <div className="live">
      <header className="live-head">
        <div><h1>{w.name ?? sessionInfo(w.code, data.settings).short}</h1><p className="muted">{w.location === 'home' ? 'Maison' : 'Salle'} · {shortDate(w.date)}</p></div>
        <span className="clock" aria-label="Durée">{clock(elapsedSec(w, now))}</span>
        <button type="button" onClick={() => setActive(paused ? resume(w, Date.now()) : pause(w, Date.now()))}>{paused ? <Play size={18} /> : <Pause size={18} />}{paused ? 'Reprendre' : 'Pause'}</button>
        <button type="button" className="danger" onClick={() => setEnding(true)}><Square size={16} />Arrêter la séance</button>
      </header>
      <Bar value={done} max={total} label="Progression de la séance" />
      <p className="muted small">{done} / {total} séries · exercice {w.index + 1} / {w.exercises.length}</p>
      <MedicalWarning />
      {w.shared && <SharedPanel workout={w} />}

      {ending ? (
        <Card title="Terminer la séance">
          <label className="field"><span>Difficulté ressentie (1 à 10)</span><input inputMode="numeric" value={rpe} onChange={(e) => setRpe(e.target.value)} /></label>
          <label className="field"><span>Commentaire</span><textarea rows={3} value={comment} onChange={(e) => setComment(e.target.value)} /></label>
          <div className="actions">
            <button type="button" className="primary" onClick={complete}>Enregistrer la séance</button>
            <button type="button" onClick={() => setEnding(false)}>Continuer la séance</button>
            <button type="button" className="danger" onClick={() => { if (confirm('Abandonner sans enregistrer cette séance ?')) { setActive(null); go('entrainement'); } }}>Supprimer</button>
          </div>
        </Card>
      ) : paused ? (
        <Card title="Séance en pause"><p>Ta progression est enregistrée. Tu peux fermer l’application et reprendre plus tard.</p></Card>
      ) : (
        <>
          {rest > 0 && (
            <div className="rest" role="timer"><Timer size={22} /><span>Repos</span><b>{clock(rest)}</b>
              <button type="button" onClick={() => update({ restUntil: w.restUntil! + 30000 })}>+30 s</button>
              <button type="button" onClick={() => update({ restUntil: null })}>Passer</button></div>
          )}
          <Card title={exercise.name}>
            <p className="muted">{current.sets.length} séries de {item?.reps ?? '—'} · {item?.exercise.load ?? exercise.load} · {item?.rpe}</p>
            <ol className="sets">
              {current.sets.map((s, i) => (
                <li key={`${w.index}-${i}-${current.exerciseId}`} className={s.done ? 'done' : ''}>
                  <span>Série {i + 1}</span>
                  <label><small>{exercise.timed ? 'Durée' : 'Répétitions'}</small><input inputMode="numeric" aria-label={`Répétitions série ${i + 1}`} defaultValue={s.reps ?? ''} placeholder={item?.reps} onBlur={(e) => setSet(i, { reps: parseNumber(e.target.value) ?? null })} /></label>
                  <label><small>Charge (kg)</small><input inputMode="decimal" aria-label={`Charge série ${i + 1}`} defaultValue={s.load ?? ''} placeholder={last?.sets[i]?.load != null ? String(last.sets[i].load) : '—'} onBlur={(e) => setSet(i, { load: parseNumber(e.target.value) ?? null })} /></label>
                  <button type="button" className={`check ${s.done ? 'on' : ''}`} aria-pressed={s.done} aria-label={`Valider la série ${i + 1}`} onClick={() => validate(i)}>{s.done && <Check size={18} strokeWidth={3.5} />}</button>
                </li>
              ))}
            </ol>
            <p className="muted small">{last ? `Dernière fois (${shortDate(last.date)}) : ${describeSets(last.sets)}` : 'Première fois avec cette variante.'}</p>
            <div className="actions spread">
              <button type="button" disabled={w.index === 0} onClick={() => update({ index: w.index - 1, restUntil: null })}><ChevronLeft size={18} />Précédent</button>
              {w.index < w.exercises.length - 1
                ? <button type="button" className="primary" onClick={() => update({ index: w.index + 1 })}>Exercice suivant<ChevronRight size={18} /></button>
                : <button type="button" className="primary" onClick={() => setEnding(true)}>Terminer</button>}
            </div>
          </Card>
          {item && <Card title="Exécution"><ExerciseDetail item={{ ...item, exercise }} onSwap={swap} /></Card>}
        </>
      )}
    </div>
  );
}

function Summary({ workout }: { workout: Workout }) {
  const { data } = useStore();
  const done = workout.exercises.filter((x) => x.sets.some((s) => s.done));
  return (
    <div>
      <h1>Séance enregistrée</h1>
      <div className="macro-chips">
        <span><b>{Math.round((workout.durationSec ?? 0) / 60)} min</b>durée réelle</span>
        <span><b>{done.length}</b>exercices</span>
        <span><b>{done.reduce((n, x) => n + x.sets.filter((s) => s.done).length, 0)}</b>séries</span>
        <span><b>{workout.rpe ?? '—'}</b>difficulté</span>
      </div>
      <Card title="Performances et comparaison">
        {!done.length && <Empty>Aucune série validée.</Empty>}
        {done.map((x) => {
          const previous = lastPerformance(x.exerciseId, data.workouts.filter((w) => w.startedAt < workout.startedAt), workout.id);
          return (
            <p key={x.slot}><b>{EXERCISE_BY_ID[x.exerciseId].name}</b><br />Aujourd’hui : {describeSets(x.sets.filter((s) => s.done))}<br />
              <span className="muted">{previous ? `Précédente (${shortDate(previous.date)}) : ${describeSets(previous.sets)}` : 'Aucune séance comparable avec cette variante.'}</span></p>
          );
        })}
        {workout.comment && <p>{workout.comment}</p>}
      </Card>
      <button type="button" className="primary" onClick={() => go('aujourdhui')}>Retour à l’accueil</button>
    </div>
  );
}
