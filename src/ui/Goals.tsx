import { useState, type FormEvent } from 'react';
import { addDays, monthsLater, type ISODate } from '../core/date';
import { adjustPlan, applyPlan, comparePaces, compatibleSecondary, complete, fr, frDate, GOAL_KINDS, knownInputs, mealTargets, planGoal, reviewProgress, type Computation } from '../engine/goals';
import { useStore } from '../state/store';
import type { Activity, Constraint, GoalInputs, GoalKind, Sex } from '../types';
import { CONSTRAINT_LABEL } from '../engine/program';
import { Card, fmt, go, PageHead, parseNumber } from './common';

const KINDS = Object.keys(GOAL_KINDS) as GoalKind[];
/** Proposition préparée ailleurs (Chef ou coach) : reprise dans le formulaire. */
export const PRESET = 'goalPreset';

export function Goals() {
  const { data, today, updateSettings, notify } = useStore();
  const s = data.settings;
  const known = knownInputs(s, today, data.days);
  const [form, setForm] = useState(() => {
    let preset: { kind?: GoalKind; months?: number; weeks?: number } = {};
    try { preset = JSON.parse(sessionStorage.getItem(PRESET) ?? '{}'); sessionStorage.removeItem(PRESET); } catch { /* ignoré */ }
    const text = (v: number | undefined) => (v == null ? '' : String(v).replace('.', ','));
    return {
      kind: (preset.kind ?? known.kind ?? 'maintien') as GoalKind, secondary: known.secondary ?? [] as GoalKind[],
      start: today as string, end: preset.months ? monthsLater(today, preset.months) : preset.weeks ? addDays(today, preset.weeks * 7) : known.end && known.end > today ? known.end : '',
      age: text(known.age), sex: (known.sex ?? '') as Sex | '', height: text(known.height), weight: text(known.weight),
      target: text(known.targetWeight), pace: text(known.pace), activity: (known.activity ?? '') as Activity | '', steps: text(known.steps),
      sessions: text(known.sessions ?? 3), minutes: text(known.minutes ?? 60), priorities: known.priorities ?? '',
      constraints: known.constraints ?? [] as Constraint[], included: known.trainingIncluded == null ? '' : known.trainingIncluded ? 'oui' : 'non', confirmed: false,
    };
  });
  const [plan, setPlan] = useState<Computation | null>(null);
  const [error, setError] = useState('');
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => { setForm((f) => ({ ...f, [key]: value })); setPlan(null); };

  const inputs = (): GoalInputs | null => {
    const n = (v: string) => parseNumber(v);
    const out: Partial<GoalInputs> = {
      kind: form.kind, secondary: form.secondary, start: form.start, end: form.end || undefined, age: n(form.age), sex: form.sex || undefined,
      height: n(form.height), weight: n(form.weight), targetWeight: n(form.target), pace: n(form.pace), activity: form.activity || undefined,
      steps: n(form.steps), trainingIncluded: form.included === 'oui', sessions: n(form.sessions), minutes: n(form.minutes), constraints: form.constraints, priorities: form.priorities.trim() || undefined,
    };
    if (!complete(out)) return null;
    if (out.age < 14 || out.age > 100 || out.height < 120 || out.height > 230 || out.weight < 35 || out.weight > 300) return null;
    return out;
  };
  const calculate = (e: FormEvent) => {
    e.preventDefault();
    const i = inputs();
    if (!i) return setError('Complète l’âge (14 à 100), le sexe, la taille, le poids actuel et l’activité.');
    if (!form.confirmed) return setError('Confirme que le poids et l’activité sont à jour.');
    if (i.sessions && !form.included) return setError('Dis si tes séances sont déjà comprises dans tes pas ou ton activité : sinon elles seraient peut-être comptées deux fois.');
    setError('');
    setPlan(planGoal(i));
  };
  const validate = () => {
    updateSettings((x) => applyPlan(x, plan!, today));
    setPlan(null);
    notify('Objectif enregistré : repas à venir, courses et coachs sont à jour.');
  };
  const current = s.goalPlan;
  const review = current ? reviewProgress(current, data.days, today) : null;
  const adjust = () => {
    const next = adjustPlan(current!, review!.kcalChange);
    updateSettings((x) => ({
      ...x, goalPlan: next, daily: { ...x.daily, kcal: next.kcal, carbs: next.carbs }, targets: mealTargets(next.kcal, next.protein),
      goalHistory: [...x.goalHistory, { ...current!, until: today }].slice(-40),
    }));
    notify('Ajustement appliqué.');
  };
  const comparison = plan ? comparePaces(plan.inputs) : null;
  const rows: [string, string, string][] = plan ? [
    ['Objectif', current ? GOAL_KINDS[current.kind].label : 'Repères actuels', GOAL_KINDS[plan.kind].label],
    ['Calories', `${fmt(s.daily.kcal)} kcal`, `${fmt(plan.kcal)} kcal`],
    ['Protéines', `${fmt(s.daily.proteinMin)}–${fmt(s.daily.proteinMax)} g`, `${fmt(plan.proteinMin)}–${fmt(plan.proteinMax)} g`],
    ['Glucides', `${fmt(s.daily.carbs)} g`, `${fmt(plan.carbs)} g`],
    ['Lipides', `${fmt(s.daily.fat)} g`, `${fmt(plan.fat)} g`],
    ['Fibres', s.daily.fibre ? `${s.daily.fibre} g` : '—', `${plan.fibre} g`],
    ['Eau', `${fr(s.daily.waterMl / 1000)} L`, `${fr(plan.waterMl / 1000)} L`],
    ['Date demandée', current?.inputs.end ? frDate(current.inputs.end) : 'aucune', plan.inputs.end ? frDate(plan.inputs.end) : 'aucune'],
    ['Date estimée', current?.end ? frDate(current.end) : 'aucune', plan.end ? frDate(plan.end) : 'aucune'],
  ] : [];

  return (
    <div>
      <PageHead title="Mes objectifs" />
      {current && (
        <Card title={GOAL_KINDS[current.kind].label}>
          <p>Depuis le {frDate(current.start)}{current.inputs.end ? `, date demandée : ${frDate(current.inputs.end)}` : ''}{current.end && current.end !== current.inputs.end ? `, date estimée : ${frDate(current.end)}` : ''} : {fmt(s.daily.kcal)} kcal, {fmt(s.daily.proteinMin)}–{fmt(s.daily.proteinMax)} g de protéines.
            {current.weeklyKg ? ` Prévision : ${fr(current.weeklyKg)} kg par semaine.` : ' Poids prévu stable.'}</p>
          {review && <p className="note"><span><b>Analyse : {review.status}.</b> {review.message}</span>
            {review.status === 'ajustement proposé' && <span className="actions"><button type="button" className="primary" onClick={adjust}>Appliquer l’ajustement</button></span>}</p>}
          <button type="button" className="link" onClick={() => go('progression')}>Noter mon poids et voir la progression</button>
        </Card>
      )}

      <Card title={current ? 'Changer d’objectif' : 'Définir mon objectif'}>
        <form className="form" onSubmit={calculate}>
          <label className="field wide"><span>Objectif principal</span><select value={form.kind} onChange={(e) => { set('kind', e.target.value as GoalKind); set('secondary', []); }}>
            {KINDS.map((k) => <option key={k} value={k}>{GOAL_KINDS[k].label}{k === 'seche-agressive' ? ' (soumise à conditions)' : ''}</option>)}
          </select></label>
          <fieldset className="wide"><legend>Objectifs secondaires compatibles</legend><div className="chips">
            {compatibleSecondary(form.kind).map((k) => <button type="button" key={k} className={`chip ${form.secondary.includes(k) ? 'on' : ''}`} aria-pressed={form.secondary.includes(k)}
              onClick={() => set('secondary', form.secondary.includes(k) ? form.secondary.filter((x) => x !== k) : [...form.secondary, k])}>{GOAL_KINDS[k].label}</button>)}
          </div></fieldset>
          <label className="field"><span>Début</span><input type="date" value={form.start} min={today} onChange={(e) => set('start', (e.target.value || today) as ISODate)} /></label>
          <label className="field"><span>Fin souhaitée (facultatif)</span><input type="date" value={form.end} min={form.start} onChange={(e) => set('end', e.target.value)} /></label>
          {([['age', 'Âge', ''], ['height', 'Taille (cm)', ''], ['weight', 'Poids actuel (kg)', ''], ['target', 'Poids cible (facultatif)', ''], ['pace', 'Rythme (% du poids par semaine)', 'automatique'], ['steps', 'Pas par jour (facultatif)', ''], ['sessions', 'Séances par semaine', ''], ['minutes', 'Minutes par séance', '']] as const).map(([key, label, hint]) => (
            <label className="field" key={key}><span>{label}</span><input inputMode="decimal" value={form[key]} placeholder={hint} onChange={(e) => set(key, e.target.value)} /></label>
          ))}
          <label className="field"><span>Sexe (pour l’estimation)</span><select value={form.sex} onChange={(e) => set('sex', e.target.value as Sex)}><option value="">—</option><option value="femme">Femme</option><option value="homme">Homme</option><option value="nc">Ne pas préciser</option></select></label>
          <label className="field"><span>Activité quotidienne et travail, hors séances</span><select value={form.activity} onChange={(e) => set('activity', e.target.value as Activity)}><option value="">—</option><option value="faible">Surtout assis</option><option value="moyenne">Souvent debout</option><option value="elevee">Travail physique</option></select></label>
          <label className="field wide"><span>Tes séances sont-elles déjà dans tes pas ou cette activité ?</span><select value={form.included} onChange={(e) => set('included', e.target.value)}><option value="">—</option><option value="non">Non : PULSE les ajoute</option><option value="oui">Oui : ne pas les ajouter une seconde fois</option></select></label>
          <label className="field wide"><span>Priorités physiques (facultatif)</span><input value={form.priorities} maxLength={200} onChange={(e) => set('priorities', e.target.value)} /></label>
          <fieldset className="wide"><legend>Situations à prendre en compte</legend><div className="chips">
            {(Object.keys(CONSTRAINT_LABEL) as Constraint[]).map((c) => <button type="button" key={c} className={`chip ${form.constraints.includes(c) ? 'on' : ''}`} aria-pressed={form.constraints.includes(c)}
              onClick={() => set('constraints', form.constraints.includes(c) ? form.constraints.filter((x) => x !== c) : [...form.constraints, c])}>{CONSTRAINT_LABEL[c]}</button>)}
          </div></fieldset>
          <label className="toggle wide"><input type="checkbox" checked={form.confirmed} onChange={(e) => set('confirmed', e.target.checked)} />
            Mon poids et mon activité sont à jour{known.weightDate ? ` (dernière pesée notée le ${frDate(known.weightDate)})` : ''}</label>
          {error && <p className="error wide" role="alert">{error}</p>}
          <button type="submit" className="primary wide">Calculer la proposition</button>
        </form>
      </Card>

      {plan && (
        <Card title="Avant / après">
          {plan.notes.map((n) => <p key={n} className="note">{n}</p>)}
          <table className="compare-table">
            <thead><tr><th scope="col" /><th scope="col">Avant</th><th scope="col">Après</th></tr></thead>
            <tbody>{rows.map(([label, a, b]) => <tr key={label}><th scope="row">{label}</th><td>{a}</td><td>{b}</td></tr>)}</tbody>
          </table>
          <p><b>Alimentation :</b> les repas à venir non verrouillés sont recalculés pour ces cibles ; les repas consommés ne changent pas.</p>
          <p><b>Entraînement :</b> {GOAL_KINDS[plan.kind].training} Les séances enregistrées et terminées ne sont pas modifiées.</p>
          <p className="muted small">Estimations : métabolisme de base {fmt(plan.bmr)} kcal, dépense quotidienne {fmt(plan.tdee)} kcal {plan.inputs.trainingIncluded ? ' (séances comprises dans les pas ou l’activité, non ajoutées)' : ` (dont ${fmt(plan.training)} kcal d’entraînement en moyenne)`}.
            {plan.direction !== 'hold' && ` Rythme visé : ${fr(plan.weeklyKg)} kg par semaine${plan.expectedWeight ? `, environ ${fr(plan.expectedWeight)} kg à l’échéance` : ''}.`} Ce n’est pas un avis médical.</p>
          {comparison && plan.direction !== 'hold' && (
            <>
              <h3>Comparer les durées</h3>
              <ul className="pick">{comparison.map(({ months, plan: p }) => (
                <li key={String(months)}><button type="button" onClick={() => { const end = months ? monthsLater(form.start as ISODate, months) : ''; setForm((f) => ({ ...f, end, pace: '' })); setPlan(planGoal({ ...plan.inputs, end: end || undefined, pace: undefined })); }}>
                  <span><b>{months ? `${months} mois` : 'Sans date de fin'}</b><small>{fmt(p.kcal)} kcal · {fr(p.weeklyKg)} kg par semaine{months && p.inputs.end && p.end !== p.inputs.end ? ` · date estimée : ${frDate(p.end!)}` : ''}</small></span>
                </button></li>
              ))}</ul>
            </>
          )}
          <div className="actions">
            <button type="button" className="primary" onClick={validate}>Accepter</button>
            <button type="button" onClick={() => setPlan(null)}>Annuler</button>
          </div>
        </Card>
      )}

      {s.goalHistory.length > 0 && (
        <Card title="Anciens objectifs">
          <dl className="figures">{[...s.goalHistory].reverse().map((h, i) => (
            <div key={i} style={{ display: 'contents' }}><dt>{h.kind ? GOAL_KINDS[h.kind].label : 'Repères précédents'} · jusqu’au {frDate(h.until)}</dt><dd>{fmt(h.kcal)} kcal</dd></div>
          ))}</dl>
        </Card>
      )}
    </div>
  );
}
