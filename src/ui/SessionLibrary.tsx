import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { EXERCISE_BY_ID, EXERCISES, MUSCLE_LABEL, registerExercises, type Exercise } from '../data/exercises';
import { allowed, gearFor, localize, searchLibrary, toExercise, type LibraryEntry } from '../../supabase/functions/coach/library';
import { sessionInfo, setSession, TEMPLATES } from '../engine/calendar';
import { uid } from '../engine/generator';
import { available, fits, impactBlocked, parseDose, resolveSession } from '../engine/training';
import { useStore } from '../state/store';
import type { Location, SavedSession, SessionItem } from '../types';
import { Card, Empty, Segmented } from './common';

let catalogue: Promise<LibraryEntry[]> | null = null;
const get = (path: string) => fetch(`${import.meta.env.BASE_URL}${path}`).then((r) => r.json());
const loadLibrary = () => (catalogue ??= Promise.all([get('library.json'), get('i18n/exercices.fr.json').catch(() => ({}))])
  .then(([entries, fr]) => localize(entries, fr)).catch((e) => { catalogue = null; throw e; }));

/** Les 1 800 fiches de la bibliothèque, chargées à la première recherche, filtrées selon le matériel et les contraintes. */
function LibraryPicker({ location, onPick }: { location: Location; onPick: (exercise: Exercise) => void }) {
  const { data } = useStore();
  const [query, setQuery] = useState('');
  const [entries, setEntries] = useState<LibraryEntry[]>([]);
  const person = { constraints: data.settings.profile?.constraints ?? [], medical: impactBlocked(data.settings), level: data.settings.profile?.level };
  const results = searchLibrary(entries.filter((e) => allowed(e, person) && gearFor(e, location)?.every((q) => data.settings.equipment.includes(q))), query, 8);
  return (
    <div>
      <label className="field"><span>Chercher dans la bibliothèque étendue</span>
        <input value={query} placeholder="ex. kettlebell swing, rowing, gainage" onChange={(e) => { setQuery(e.target.value); loadLibrary().then(setEntries).catch(() => {}); }} /></label>
      <div className="chips">{results.map((e) => <button type="button" className="chip" key={e.id} onClick={() => { onPick(toExercise(e, location) as Exercise); setQuery(''); }}>{e.n}{e.img.length ? '' : ''}</button>)}</div>
      {query.length > 2 && entries.length > 0 && !results.length && <p className="muted small">Rien qui convienne à ce lieu, à ton matériel et à tes contraintes.</p>}
    </div>
  );
}

/** Création et modification à la main : fonctionne sans IA et hors connexion. */
export function SessionEditor({ initial, onClose }: { initial: SavedSession; onClose: (saved?: SavedSession) => void }) {
  const { data, updateSettings } = useStore();
  const [draft, setDraft] = useState(initial);
  const patch = (i: number, p: Partial<SessionItem>) => setDraft({ ...draft, items: draft.items.map((x, n) => (n === i ? { ...x, ...p } : x)) });
  const choices = EXERCISES.filter((e) => available(e, data.settings) && fits(e, draft.location) && !draft.items.some((i) => i.exercise === e.id));
  const save = () => {
    const saved = { ...draft, name: draft.name.trim() };
    updateSettings((s) => ({ ...s, sessions: [...s.sessions.filter((x) => x.id !== saved.id), saved] }));
    onClose(saved);
  };
  return (
    <Card title="Composer une séance">
      <label className="field"><span>Nom de la séance</span><input value={draft.name} maxLength={40} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
      <Segmented label="Lieu de cette séance" value={draft.location} options={[['home', 'Maison'], ['gym', 'Salle']]} onChange={(location: Location) => setDraft({ ...draft, location })} />
      {draft.items.map((item, i) => (
        <div className="row" key={item.exercise}>
          <b className="grow">{EXERCISE_BY_ID[item.exercise]?.name}</b>
          <label className="field"><span>Séries</span><input type="number" min={1} max={8} value={item.sets} onChange={(e) => patch(i, { sets: Math.min(8, Math.max(1, Number(e.target.value) || 1)) })} /></label>
          <label className="field"><span>Répétitions</span><input value={item.reps} maxLength={8} onChange={(e) => patch(i, { reps: e.target.value })} /></label>
          <label className="field"><span>Repos (s)</span><input type="number" min={0} max={300} value={item.rest ?? EXERCISE_BY_ID[item.exercise]?.rest ?? 60} onChange={(e) => patch(i, { rest: Number(e.target.value) })} /></label>
          <label className="field"><span>Charge</span><input value={item.load ?? ''} maxLength={30} onChange={(e) => patch(i, { load: e.target.value || undefined })} /></label>
          <button type="button" aria-label={`Retirer ${EXERCISE_BY_ID[item.exercise]?.name}`} onClick={() => setDraft({ ...draft, items: draft.items.filter((_, n) => n !== i) })}><Trash2 size={16} /></button>
        </div>
      ))}
      <label className="field"><span>Ajouter un exercice</span>
        <select value="" onChange={(e) => { const dose = parseDose(EXERCISE_BY_ID[e.target.value].dose); setDraft({ ...draft, items: [...draft.items, { exercise: e.target.value, sets: dose.sets, reps: dose.reps }] }); }}>
          <option value="">Choisir…</option>
          {choices.map((e) => <option key={e.id} value={e.id}>{MUSCLE_LABEL[e.muscles[0]]} · {e.name}</option>)}
        </select></label>
      <LibraryPicker location={draft.location} onPick={(exercise) => {
        if (draft.items.some((i) => i.exercise === exercise.id)) return;
        updateSettings((s) => (s.library.some((x) => x.id === exercise.id) ? s : { ...s, library: [...s.library, exercise] }));
        registerExercises([exercise]);
        const dose = parseDose(exercise.dose);
        setDraft({ ...draft, items: [...draft.items, { exercise: exercise.id, sets: dose.sets, reps: dose.reps }] });
      }} />
      <div className="actions">
        <button type="button" className="primary" disabled={!draft.name.trim() || !draft.items.length} onClick={save}>Enregistrer la séance</button>
        <button type="button" onClick={() => onClose()}>Abandonner</button>
      </div>
    </Card>
  );
}

export const blankSession = (location: Location, today: string): SavedSession => ({ id: `s-${uid()}`, name: '', location, items: [], createdAt: today, source: 'manuel' });

export function SessionLibrary({ onUse }: { onUse: (code: string) => void }) {
  const { data, date, today, updateSettings, notify } = useStore();
  const [editing, setEditing] = useState<SavedSession | null>(null);
  const location = data.settings.defaultLocation;
  const copy = (s: SavedSession) => {
    updateSettings((x) => ({ ...x, sessions: [...x.sessions, { ...s, id: `s-${uid()}`, name: `${s.name} (copie)`.slice(0, 40), createdAt: today }] }));
    notify('Séance dupliquée.');
  };
  const fromTemplate = (code: string) => setEditing({
    ...blankSession(location, today), name: TEMPLATES[code].title,
    items: resolveSession(code, location, date, data.settings).map((r) => ({ exercise: r.exercise.id, sets: r.sets, reps: r.reps })),
  });
  if (editing) return <SessionEditor initial={editing} onClose={() => setEditing(null)} />;
  return (
    <Card title="Mes séances" action={<button type="button" onClick={() => setEditing(blankSession(location, today))}><Plus size={16} />Créer à la main</button>}>
      {!data.settings.sessions.length && <Empty>Aucune séance enregistrée. Demande-en une au coach, compose la tienne ou pars d’un modèle.</Empty>}
      {data.settings.sessions.map((s) => (
        <details key={s.id} className="history">
          <summary>{s.name} · {s.location === 'home' ? 'Maison' : 'Salle'} · {s.items.length} exercices · {sessionInfo(s.id, data.settings).minutes} min</summary>
          <ul>{s.items.map((i) => <li key={i.exercise}>{EXERCISE_BY_ID[i.exercise]?.name} · {i.sets}×{i.reps}</li>)}</ul>
          <div className="actions">
            <button type="button" className="primary" onClick={() => onUse(s.id)}>Prévoir ce jour</button>
            <button type="button" onClick={() => setEditing(s)}>Modifier</button>
            <button type="button" onClick={() => { const name = prompt('Nouveau nom', s.name)?.trim().slice(0, 40); if (name) updateSettings((x) => ({ ...x, sessions: x.sessions.map((q) => (q.id === s.id ? { ...q, name } : q)) })); }}>Renommer</button>
            <button type="button" onClick={() => copy(s)}>Dupliquer</button>
            <button type="button" className="danger" onClick={() => {
              if (!confirm(`Supprimer « ${s.name} » ? L’historique des séances réalisées est conservé.`)) return;
              updateSettings((x) => {
                const cleared = { ...x, sessions: x.sessions.filter((q) => q.id !== s.id), week: x.week.map((c) => (c === s.id ? null : c)), moves: x.moves.filter((m) => m.code !== s.id) };
                return Object.entries(x.overrides).filter(([, c]) => c === s.id).reduce((acc, [d]) => setSession(acc, d, null), cleared);
              });
            }}>Supprimer</button>
          </div>
        </details>
      ))}
      <details>
        <summary>Modèles PULSE</summary>
        <p className="muted small">Des points de départ : copie-en un pour le modifier.</p>
        <div className="chips">{Object.entries(TEMPLATES).map(([code, t]) => (
          <span key={code}><button type="button" className="chip" onClick={() => onUse(code)}>{t.title}{/^E\d$/.test(code) ? ` ${code[1]}` : ''}</button><button type="button" className="link" onClick={() => fromTemplate(code)}>Copier</button></span>
        ))}</div>
      </details>
    </Card>
  );
}
