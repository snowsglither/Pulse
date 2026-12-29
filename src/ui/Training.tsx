import { useState } from 'react';
import { AlertTriangle, ArrowRight, ChevronDown, Play } from 'lucide-react';
import { addDays, longDate, shortDate } from '../core/date';
import { EXERCISE_BY_ID, MUSCLE_LABEL } from '../data/exercises';
import { adjacencyWarning, moveSession, planFor, resetSession, SESSION_NAMES, setSession, suggestSession } from '../engine/calendar';
import { createWorkout, describeSets, lastPerformance, resolveSession, type Resolved } from '../engine/training';
import { uid } from '../engine/generator';
import { useStore } from '../state/store';
import type { SessionCode } from '../types';
import { Card, DateSwitch, Empty, go, PageHead, Segmented } from './common';
import { ExerciseVisual, MuscleMap, Photo, Sketch, IMAGES } from './visuals';

export function MedicalWarning() {
  const note = useStore().data.settings.medicalNote;
  return (
    <div className="warning" role="note">
      <AlertTriangle size={22} />
      <p>{note || 'En cas de doute ou d’antécédent, demande un avis médical avant de t’entraîner. Arrête au moindre vertige, douleur ou malaise.'} <a href="tel:112">Urgence : 112</a>.</p>
    </div>
  );
}

export function ExerciseDetail({ item, onSwap }: { item: Resolved; onSwap?: (id: string) => void }) {
  const { data, updateSettings, notify } = useStore();
  const ex = item.exercise;
  const liked = data.settings.likedExercises.includes(ex.id);
  const last = lastPerformance(ex.id, data.workouts);
  return (
    <div className="exercise-detail">
      <ExerciseVisual exercise={ex} />
      <div className="detail-grid">
        <MuscleMap muscles={ex.muscles} />
        <dl>
          <dt>Muscles</dt><dd>{ex.muscles.map((m) => MUSCLE_LABEL[m]).join(', ')}</dd>
          <dt>Objectif</dt><dd>{ex.goal}</dd>
          <dt>Charge</dt><dd>{ex.load}</dd>
          <dt>Repos</dt><dd>{ex.rest ? `${ex.rest} s` : '—'}</dd>
          <dt>Effort</dt><dd>{item.rpe}</dd>
        </dl>
      </div>
      <p><b>Consignes.</b> {ex.cues}</p>
      <p><b>À éviter.</b> {ex.errors}</p>
      {ex.easier !== ex.id && <p><b>Plus facile.</b> {EXERCISE_BY_ID[ex.easier].name}</p>}
      <p><b>Dernière performance.</b> {last ? `${shortDate(last.date)} : ${describeSets(last.sets)}${last.rpe ? ` · RPE ${last.rpe}` : ''}` : 'Aucune pour cette variante exacte.'}</p>
      <div className="actions">
        <button type="button" aria-pressed={liked} onClick={() => updateSettings((s) => ({ ...s, likedExercises: liked ? s.likedExercises.filter((x) => x !== ex.id) : [...s.likedExercises, ex.id] }))}>{liked ? 'Apprécié ✓' : 'J’aime cet exercice'}</button>
        {item.options.length > 1 && <button type="button" onClick={() => { if (confirm(`Ne plus proposer « ${ex.name} » ? Tu pourras l’autoriser à nouveau dans Paramètres.`)) { updateSettings((s) => ({ ...s, refusedExercises: [...s.refusedExercises, ex.id] })); notify('Exercice écarté.'); } }}>Ne plus proposer</button>}
      </div>
      {onSwap && item.options.length > 1 && (
        <label className="field">
          <span>Changer (même mouvement)</span>
          <select value={ex.id} onChange={(e) => onSwap(e.target.value)}>
            {item.options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
        </label>
      )}
    </div>
  );
}

export function Training() {
  const { data, date, today, day, updateDay, updateSettings, setActive, notify } = useStore();
  const [library, setLibrary] = useState<SessionCode | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [moving, setMoving] = useState('');
  const plan = planFor(date, data.settings);
  const suggestion = date >= today ? suggestSession(date, data.settings, data.workouts) : null;
  const code = library ?? plan.code ?? suggestion;
  const record = day(date);
  const location = record.location ?? data.settings.defaultLocation;
  const list = code ? resolveSession(code, location, date, data.settings, record.swaps, record.adjust) : [];
  const warning = adjacencyWarning(date, data.settings);
  const history = [...data.workouts].filter((w) => w.endedAt).sort((a, b) => b.startedAt - a.startedAt).slice(0, 12);
  const doneToday = data.workouts.find((w) => w.date === date && w.endedAt);

  const start = () => {
    if (!code) return;
    if (data.active) return go('seance');
    if (!data.settings.medicalAck) {
      if (!confirm(data.settings.medicalNote || 'Avant de commencer : arrête-toi au moindre symptôme. En cas de doute, demande un avis médical.')) return;
      updateSettings((s) => ({ ...s, medicalAck: true }));
    }
    setActive(createWorkout(uid(), today, code, location, list, Date.now()));
    go('seance');
  };

  return (
    <div>
      <PageHead title="Entraînement"><DateSwitch date={date} /></PageHead>
      <MedicalWarning />
      {data.active && (
        <div className="note"><p><b>Séance en cours</b> : {SESSION_NAMES[data.active.code].short}, commencée le {shortDate(data.active.date)}.</p>
          <div className="actions"><button type="button" className="primary" onClick={() => go('seance')}>Reprendre</button></div></div>
      )}
      <Card className="session-head">
        <div className="session-title">
          <div>
            <h2>{code ? `${SESSION_NAMES[code].short} · ${SESSION_NAMES[code].title}` : plan.label}</h2>
            <p className="muted">{library ? 'Séance au choix' : plan.movedFrom ? `Déplacée depuis le ${shortDate(plan.movedFrom)}` : plan.code ? `${plan.label}${plan.optional ? ' · facultative' : ''}` : suggestion ? 'Suggestion : choisis celle que tu veux' : `${plan.label}. Choisis une séance pour en lancer une.`}
              {doneToday && ' · une séance a été terminée ce jour-là'}</p>
          </div>
          <Segmented label="Lieu" value={location} options={[['home', 'Maison'], ['gym', 'Salle']]} onChange={(v) => updateDay(date, (d) => ({ ...d, location: v }))} />
        </div>
        <Segmented label="Choisir une séance" value={code ?? ('' as SessionCode)} onChange={(v) => { setLibrary(v === (plan.code ?? suggestion) ? null : v); setOpen(null); }}
          options={(Object.keys(SESSION_NAMES) as SessionCode[]).map((k) => [k, k])} />
        {warning && !library && <p className="note">{warning}</p>}
        {code && <p className="muted small">Échauffement 8 min · {SESSION_NAMES[code].minutes} min environ · retour au calme 5 min. Aucun HIIT, saut, test maximal ni charge lourde.</p>}
        {code && date === today && <button type="button" className="primary block" onClick={start}><Play size={18} />{data.active ? 'Reprendre la séance en cours' : 'Démarrer la séance'}</button>}
        {code && date !== today && <p className="muted small">Le mode séance active s’ouvre pour la date du jour.</p>}
      </Card>

      {list.map((item, i) => (
        <article className="card exercise" key={`${item.slot}-${item.exercise.id}`}>
          <button type="button" className="exercise-head" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}>
            <span className="exercise-thumb">{IMAGES[item.exercise.id] ? <Photo id={item.exercise.id} /> : <Sketch exercise={item.exercise} />}</span>
            <span><b>{item.exercise.name}</b><small>{item.dose} · {item.exercise.load} · repos {item.exercise.rest ? `${item.exercise.rest} s` : '—'}</small></span>
            <ChevronDown size={20} />
          </button>
          {open === i && <ExerciseDetail item={item} onSwap={(id) => code && updateDay(date, (d) => ({ ...d, swaps: { ...d.swaps, [`${code}:${location}:${item.slot}`]: id } }))} />}
        </article>
      ))}
      {code && !list.length && <Empty>Aucun exercice réalisable avec ce matériel. Vérifie « Mon matériel » dans Paramètres.</Empty>}

      <Card title="Organiser ce jour">
        <div className="actions">
          {code && code !== plan.code && <button type="button" onClick={() => { updateSettings((s) => setSession(s, date, code)); setLibrary(null); notify('Séance programmée.'); }}>{plan.code ? 'Remplacer par celle-ci' : 'Programmer cette séance'}</button>}
          {plan.code && <button type="button" onClick={() => { updateSettings((s) => setSession(s, date, null)); setLibrary(null); notify('Séance annulée.'); }}>Annuler la séance</button>}
          {(plan.chosen || plan.movedFrom || plan.movedTo) && <button type="button" onClick={() => updateSettings((s) => resetSession(s, date))}>Revenir au planning</button>}
        </div>
        {plan.code && (
          <div className="row">
            <label className="field"><span>Déplacer au</span><input type="date" value={moving} min={addDays(today, 0)} onChange={(e) => setMoving(e.target.value)} /></label>
            <button type="button" disabled={!moving} onClick={() => {
              if (planFor(moving, data.settings).code && !confirm('Une séance est déjà prévue à cette date. La remplacer ?')) return;
              updateSettings((s) => moveSession(s, date, moving));
              notify(`Séance déplacée au ${longDate(moving).toLowerCase()}.`);
              setMoving('');
            }}>Déplacer <ArrowRight size={16} /></button>
          </div>
        )}
      </Card>
      <button type="button" className="link" onClick={() => go('parametres')}>Mon matériel</button>

      <Card title="Historique">
        {!history.length && <Empty>Aucune séance enregistrée pour l’instant.</Empty>}
        {history.map((w) => (
          <details key={w.id} className="history">
            <summary>{shortDate(w.date)} {w.date.slice(0, 4)} · {SESSION_NAMES[w.code].short} · {w.location === 'home' ? 'Maison' : 'Salle'} · {Math.round((w.durationSec ?? 0) / 60)} min{w.rpe ? ` · RPE ${w.rpe}` : ''}</summary>
            <ul>{w.exercises.filter((x) => x.sets.some((s) => s.done)).map((x) => <li key={x.slot}><b>{EXERCISE_BY_ID[x.exerciseId]?.name ?? x.exerciseId}</b> : {describeSets(x.sets.filter((s) => s.done))}</li>)}</ul>
            {w.comment && <p>{w.comment}</p>}
          </details>
        ))}
      </Card>
    </div>
  );
}
