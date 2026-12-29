import { useState } from 'react';
import { ChevronLeft, ChevronRight, Trash2 } from 'lucide-react';
import { addDays, addMonths, endOfMonth, format, longDate, mondayOf, monthLabel, range, shortDate, startOfMonth } from '../core/date';
import { adjacencyWarning, cycleFor, EXCEPTION_LABEL, moveSession, planFor, resetSession, sessionChoices, sessionInfo, setSession, stepTarget } from '../engine/calendar';
import { allMeals } from '../engine/nutrition';
import { uid } from '../engine/generator';
import { useStore } from '../state/store';
import type { ExceptionType, SessionCode } from '../types';
import { Card, go, PageHead } from './common';
import { minutesDone } from './Training';

export function Calendar() {
  const { data, date, today, setDate, updateSettings, notify } = useStore();
  const [month, setMonth] = useState(startOfMonth(date));
  const [form, setForm] = useState<{ type: ExceptionType; session: string; note: string; until: string }>({ type: 'busy', session: 'keep', note: '', until: '' });
  const [moving, setMoving] = useState('');
  const s = data.settings;
  const cells = range(mondayOf(month), addDays(mondayOf(endOfMonth(month)), 6));
  const plan = planFor(date, s);
  const move = s.moves.find((m) => m.to === date || m.from === date);
  const day = data.days[date];
  const workouts = data.workouts.filter((w) => w.date === date && w.endedAt).sort((a, b) => a.startedAt - b.startedAt);
  const warning = adjacencyWarning(date, s);

  const addException = () => {
    const last = form.until && form.until > date ? form.until : date;
    const dates = range(date, last).slice(0, 92);
    updateSettings((x) => ({
      ...x,
      overrides: Object.fromEntries(Object.entries(x.overrides).filter(([d]) => !dates.includes(d))),
      exceptions: [...x.exceptions.filter((e) => !dates.includes(e.date)), ...dates.map((d) => ({
        id: uid(), date: d, type: form.type, note: form.note.trim(),
        session: form.session === 'keep' ? undefined : form.session === 'none' ? null : (form.session as SessionCode),
      }))],
    }));
    notify(`Exception enregistrée sur ${dates.length} jour(s).`);
  };

  return (
    <div>
      <PageHead title="Calendrier">
        <div className="date-switch">
          <button type="button" className="icon" aria-label="Mois précédent" onClick={() => setMonth(addMonths(month, -1))}><ChevronLeft size={18} /></button>
          <span>{monthLabel(month)}</span>
          <button type="button" className="icon" aria-label="Mois suivant" onClick={() => setMonth(addMonths(month, 1))}><ChevronRight size={18} /></button>
          <button type="button" className="chip" onClick={() => { setMonth(startOfMonth(today)); setDate(today); }}>Aujourd’hui</button>
        </div>
      </PageHead>
      <Card>
        <div className="month">
          {['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'].map((d) => <b key={d}>{d}</b>)}
          {cells.map((d) => {
            const p = planFor(d, s);
            const eaten = data.days[d] ? allMeals(data.days[d]).filter((m) => m.status === 'eaten').length : 0;
            const finished = data.workouts.filter((w) => w.date === d && w.endedAt);
            const done = finished.length > 0;
            const kind = p.code ? 'train' : p.exception?.type === 'exam' ? 'exam' : '';
            // toujours un nom lisible, jamais l'identifiant interne
            const first = finished[0];
            const title = first ? first.name ?? sessionInfo(first.code, s).short : p.code ? sessionInfo(p.code, s).short : p.exception ? EXCEPTION_LABEL[p.exception.type] : '—';
            const tag = finished.length > 1 ? `${finished.length}× ${title}` : title;
            return (
              <button type="button" key={d} aria-label={`${longDate(d)} : ${p.code ? sessionInfo(p.code, data.settings).short : p.label}`} aria-pressed={d === date}
                className={`${kind} ${d.slice(0, 7) !== month.slice(0, 7) ? 'out' : ''} ${d === date ? 'on' : ''} ${d === today ? 'now' : ''} ${cycleFor(d, s) ? 'in-cycle' : ''}`}
                onClick={() => setDate(d)}>
                <span>{format(d, { day: 'numeric' })}</span><small title={tag}>{tag}</small>
                <i>{done && <em className="d1" />}{eaten > 0 && <em className="d2" />}</i>
              </button>
            );
          })}
        </div>
        <p className="muted small legend"><em className="d1" />séance terminée <em className="d2" />repas cochés · contour : cycle actif</p>
      </Card>

      <Card title={longDate(date)}>
        <p><b>{plan.code ? sessionInfo(plan.code, data.settings).title : plan.label}</b>{plan.optional && plan.code ? ' (facultative)' : ''}{plan.exception ? ` · ${EXCEPTION_LABEL[plan.exception.type]}` : ''}</p>
        {plan.movedFrom && <p className="muted">Déplacée depuis le {shortDate(plan.movedFrom)}.</p>}
        {plan.movedTo && <p className="muted">Déplacée au {shortDate(plan.movedTo)}.</p>}
        {warning && <p className="note">{warning}</p>}
        <p className="muted">Objectif de pas : {stepTarget(date, s)?.toLocaleString('fr-BE') ?? 'aucun'}.
          {day && ` Repas cochés : ${allMeals(day).filter((m) => m.status === 'eaten').length} / ${allMeals(day).length}.`}</p>
        {workouts.map((w) => <p key={w.id} className="muted">Réalisé : {w.name ?? sessionInfo(w.code, s).short} ({w.location === 'home' ? 'Maison' : 'Salle'}), {minutesDone(w.durationSec)}.</p>)}
        <div className="actions">
          <button type="button" onClick={() => go('nutrition')}>Menu du jour</button>
          <button type="button" onClick={() => go('entrainement')}>Séance</button>
          {move && <button type="button" onClick={() => updateSettings((x) => ({ ...x, moves: x.moves.filter((m) => m.id !== move.id) }))}>Annuler le déplacement</button>}
        </div>
        <div className="row">
          <label className="field"><span>Séance ce jour-là (ajouter, remplacer, annuler)</span>
            <select value={plan.code ?? 'none'} onChange={(e) => updateSettings((x) => setSession(x, date, e.target.value === 'none' ? null : (e.target.value as SessionCode)))}>
              <option value="none">Aucune</option>
              {sessionChoices(data.settings).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select></label>
          {plan.chosen && <button type="button" onClick={() => updateSettings((x) => resetSession(x, date))}>Revenir au planning</button>}
        </div>
        {plan.code && (
          <div className="row">
            <label className="field"><span>Déplacer la séance au</span><input type="date" value={moving} onChange={(e) => setMoving(e.target.value)} /></label>
            <button type="button" disabled={!moving} onClick={() => {
              if (planFor(moving, s).code && !confirm('Une séance est déjà prévue à cette date. La remplacer ?')) return;
              updateSettings((x) => moveSession(x, date, moving)); setMoving('');
            }}>Déplacer</button>
          </div>
        )}
      </Card>

      <Card title="Ajouter ou modifier une exception">
        <div className="form">
          <label className="field"><span>Type</span>
            <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as ExceptionType })}>
              {(Object.keys(EXCEPTION_LABEL) as ExceptionType[]).map((t) => <option key={t} value={t}>{EXCEPTION_LABEL[t]}</option>)}
            </select></label>
          <label className="field"><span>Séance ce jour-là</span>
            <select value={form.session} onChange={(e) => setForm({ ...form, session: e.target.value })}>
              <option value="keep">Selon le type</option><option value="none">Aucune</option>
              {sessionChoices(data.settings).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select></label>
          <label className="field"><span>Jusqu’au (facultatif)</span><input type="date" min={date} value={form.until} onChange={(e) => setForm({ ...form, until: e.target.value })} /></label>
          <label className="field"><span>Note</span><input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /></label>
          <button type="button" className="primary wide" onClick={addException}>Enregistrer pour le {shortDate(date)}</button>
        </div>
        <details>
          <summary>Exceptions enregistrées ({s.exceptions.length})</summary>
          <ul className="compare">
            {[...s.exceptions].sort((a, b) => a.date.localeCompare(b.date)).map((e) => (
              <li key={e.id}><b>{shortDate(e.date)} {e.date.slice(0, 4)}</b><span>{EXCEPTION_LABEL[e.type]}{e.session ? ` · ${sessionInfo(e.session, s).short}` : ''}{e.note ? ` · ${e.note}` : ''}</span>
                <button type="button" className="icon" aria-label={`Supprimer l’exception du ${shortDate(e.date)}`} onClick={() => updateSettings((x) => ({ ...x, exceptions: x.exceptions.filter((y) => y.id !== e.id) }))}><Trash2 size={16} /></button></li>
            ))}
          </ul>
        </details>
      </Card>
    </div>
  );
}
