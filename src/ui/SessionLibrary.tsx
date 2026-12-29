import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { EQUIPMENT, EXERCISE_BY_ID, exerciseOf, EXERCISES, MUSCLE_LABEL, registerExercises, type Exercise } from '../data/exercises';
import { allowed, gearFor, localize, searchLibrary, toExercise, type LibraryEntry } from '../../supabase/functions/coach/library';
import { planFor, sessionInfo, setSession, TEMPLATES } from '../engine/calendar';
import { uid } from '../engine/generator';
import { available, fits, impactBlocked, parseDose, placeFor, resolveSession, summarize } from '../engine/training';
import { useStore } from '../state/store';
import type { Location, SavedSession, SessionItem } from '../types';
import { longDate } from '../core/date';
import { Card, Empty, Segmented, Sheet } from './common';
import { IMAGES, Photo, Sketch } from './visuals';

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
export function SessionEditor({ initial, occurrence, onClose }: { initial: SavedSession; occurrence?: boolean; onClose: (saved?: SavedSession) => void }) {
  const { data, date, updateDay, updateSettings, notify } = useStore();
  const [draft, setDraft] = useState(initial);
  const patch = (i: number, p: Partial<SessionItem>) => setDraft({ ...draft, items: draft.items.map((x, n) => (n === i ? { ...x, ...p } : x)) });
  const choices = EXERCISES.filter((e) => available(e, data.settings) && fits(e, draft.location) && !draft.items.some((i) => i.exercise === e.id));
  const save = () => {
    const saved = { ...draft, name: draft.name.trim() };
    if (occurrence) {
      // ce jour seulement : le modèle enregistré ne change pas
      if (planFor(date, data.settings).code !== saved.id) updateSettings((s) => setSession(s, date, saved.id));
      updateDay(date, (d) => ({ ...d, swaps: {}, adjust: { code: saved.id, items: saved.items }, place: { code: saved.id, location: saved.location } }));
      notify('Modifiée pour ce jour seulement.');
      return onClose(saved);
    }
    updateSettings((s) => ({ ...s, sessions: [...s.sessions.filter((x) => x.id !== saved.id), saved] }));
    onClose(saved);
  };
  return (
    <Card title={occurrence ? `Modifier cette occurrence : ${longDate(date).toLowerCase()}` : 'Composer une séance'}>
      {occurrence && <p className="note">Seul ce jour change. Le modèle « {initial.name} » reste tel quel.</p>}
      <label className="field"><span>Nom de la séance</span><input value={draft.name} maxLength={40} disabled={occurrence} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
      <Segmented label="Lieu de cette séance" value={draft.location} options={[['home', 'Maison'], ['gym', 'Salle']]} onChange={(location: Location) => setDraft({ ...draft, location })} />
      {draft.items.map((item, i) => (
        <div className="row" key={item.exercise}>
          <b className="grow">{exerciseOf(item.exercise).name}</b>
          <label className="field"><span>Séries</span><input type="number" min={1} max={8} value={item.sets} onChange={(e) => patch(i, { sets: Math.min(8, Math.max(1, Number(e.target.value) || 1)) })} /></label>
          <label className="field"><span>Répétitions</span><input value={item.reps} maxLength={8} onChange={(e) => patch(i, { reps: e.target.value })} /></label>
          <label className="field"><span>Repos (s)</span><input type="number" min={0} max={300} value={item.rest ?? exerciseOf(item.exercise).rest} onChange={(e) => patch(i, { rest: Number(e.target.value) })} /></label>
          <label className="field"><span>Charge</span><input value={item.load ?? ''} maxLength={30} onChange={(e) => patch(i, { load: e.target.value || undefined })} /></label>
          <button type="button" aria-label={`Retirer ${exerciseOf(item.exercise).name}`} onClick={() => setDraft({ ...draft, items: draft.items.filter((_, n) => n !== i) })}><Trash2 size={16} /></button>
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
        <button type="button" className="primary" disabled={!draft.name.trim() || !draft.items.length} onClick={save}>{occurrence ? 'Enregistrer pour ce jour' : 'Enregistrer la séance'}</button>
        <button type="button" onClick={() => onClose()}>Abandonner</button>
      </div>
    </Card>
  );
}

export const blankSession = (location: Location, today: string): SavedSession => ({ id: `s-${uid()}`, name: '', location, items: [], createdAt: today, source: 'manuel' });

const PLACE: Record<Location, string> = { home: 'Maison', gym: 'Salle' };
/** Contenu complet d'une séance enregistrée, sans rien programmer. */
function SessionSheet({ session, onClose, children }: { session: SavedSession; onClose: () => void; children: React.ReactNode }) {
  const { data } = useStore();
  const info = sessionInfo(session.id, data.settings);
  const list = session.items.map((i) => ({ ...i, exercise: { ...exerciseOf(i.exercise), rest: i.rest ?? exerciseOf(i.exercise).rest } }));
  const summary = summarize(list);
  const gear = [...new Set(list.flatMap((i) => i.exercise.equipment))].map((id) => EQUIPMENT.find((e) => e.id === id)?.name ?? id);
  const missing = [...new Set(list.flatMap((i) => i.exercise.equipment))].filter((id) => !data.settings.equipment.includes(id));
  return (
    <Sheet title={session.name} onClose={onClose}>
      <p><b>{PLACE[session.location]}</b> · {info.dominant} · {list.length} exercice{list.length > 1 ? 's' : ''}</p>
      <p className="muted small">Effort {summary.effortMin} min · pauses {summary.pauseMin} min · plus échauffement 8 min et retour au calme 5 min.</p>
      <p className="small"><b>Matériel :</b> {gear.join(', ') || 'aucun'}{missing.length > 0 && ` (non coché dans ton inventaire : ${missing.map((id) => EQUIPMENT.find((e) => e.id === id)?.name ?? id).join(', ')})`}</p>
      {list.map((i, n) => (
        <div className="row sheet-exercise" key={n}>
          <span className="exercise-thumb">{IMAGES[i.exercise.id] ? <Photo id={i.exercise.id} /> : <Sketch exercise={i.exercise} />}</span>
          <span className="grow"><b>{i.exercise.name}</b><br /><small>{i.sets}×{i.reps} · Repos {i.exercise.rest} s · {i.load || i.exercise.load}</small><br /><small className="muted">{i.exercise.goal}</small></span>
        </div>
      ))}
      <div className="actions">{children}</div>
    </Sheet>
  );
}

export function SessionLibrary({ onUse }: { onUse: (code: string) => void }) {
  const { data, date, today, day, updateSettings, notify } = useStore();
  const [editing, setEditing] = useState<{ session: SavedSession; occurrence?: boolean } | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  const location = data.settings.defaultLocation;
  const shown = data.settings.sessions.find((s) => s.id === viewing);
  const copy = (s: SavedSession) => {
    updateSettings((x) => ({ ...x, sessions: [...x.sessions, { ...s, id: `s-${uid()}`, name: `${s.name} (copie)`.slice(0, 40), createdAt: today }] }));
    notify('Séance dupliquée.');
  };
  const fromTemplate = (code: string) => setEditing({ session: {
    ...blankSession(location, today), name: TEMPLATES[code].title,
    items: resolveSession(code, location, date, data.settings).map((r) => ({ exercise: r.exercise.id, sets: r.sets, reps: r.reps })),
  } });
  const occurrence = (s: SavedSession) => {
    const record = day(date);
    const items = record.adjust?.code === s.id ? record.adjust.items : undefined;
    setEditing({ occurrence: true, session: { ...s, items: items ?? s.items, location: placeFor(s.id, record, data.settings) } });
  };
  if (editing) return <SessionEditor initial={editing.session} occurrence={editing.occurrence} onClose={() => setEditing(null)} />;
  return (
    <Card title="Mes séances" action={<button type="button" onClick={() => setEditing({ session: blankSession(location, today) })}><Plus size={16} />Créer à la main</button>}>
      {!data.settings.sessions.length && <Empty>Aucune séance enregistrée. Demande-en une au coach, compose la tienne ou pars d’un modèle.</Empty>}
      {data.settings.sessions.map((s) => (
        <div key={s.id} className="history library-row">
          <span className="grow"><b>{s.name}</b><br /><small className="muted">{PLACE[s.location]} · {s.items.length} exercice{s.items.length > 1 ? 's' : ''} · {sessionInfo(s.id, data.settings).minutes} min</small></span>
          <button type="button" aria-label={`Voir ${s.name}`} onClick={() => setViewing(s.id)}>Voir</button>
          <button type="button" aria-label={`Planifier ${s.name}`} onClick={() => onUse(s.id)}>Planifier</button>
        </div>
      ))}
      {shown && (
        <SessionSheet session={shown} onClose={() => setViewing(null)}>
          <button type="button" className="primary" onClick={() => { setViewing(null); onUse(shown.id); }}>Planifier</button>
          <button type="button" onClick={() => { setViewing(null); occurrence(shown); }}>Modifier cette occurrence</button>
          <button type="button" onClick={() => { setViewing(null); setEditing({ session: shown }); }}>Modifier le modèle</button>
          <button type="button" onClick={() => { const name = prompt('Nouveau nom', shown.name)?.trim().slice(0, 40); if (name) updateSettings((x) => ({ ...x, sessions: x.sessions.map((q) => (q.id === shown.id ? { ...q, name } : q)) })); }}>Renommer</button>
          <button type="button" onClick={() => { copy(shown); setViewing(null); }}>Dupliquer</button>
          <button type="button" className="danger" onClick={() => {
            if (!confirm(`Supprimer « ${shown.name} » ? L’historique des séances réalisées est conservé.`)) return;
            updateSettings((x) => {
              const cleared = { ...x, sessions: x.sessions.filter((q) => q.id !== shown.id), week: x.week.map((c) => (c === shown.id ? null : c)), moves: x.moves.filter((m) => m.code !== shown.id) };
              return Object.entries(x.overrides).filter(([, c]) => c === shown.id).reduce((acc, [d]) => setSession(acc, d, null), cleared);
            });
            setViewing(null);
          }}>Supprimer</button>
        </SessionSheet>
      )}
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
