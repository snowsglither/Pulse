/** Brouillon de repas à confirmer, et proposition d'ajustement du reste de la journée. */
import { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import type { ISODate } from '../core/date';
import { adaptRest, estimate, itemFromRow, journalMeal, recordMeal, type CiqualRow, type Draft, type Parsed } from '../engine/journal';
import { dayTotals, mealTotals, setStatus } from '../engine/nutrition';
import { useStore } from '../state/store';
import { SLOT_LABEL, SLOTS, type Slot } from '../types';
import { Card, fmt, parseNumber } from './common';
import { asset } from './visuals';

let table: Promise<CiqualRow[]> | null = null;
export const ciqual = () => (table ??= fetch(asset('ciqual.json')).then((r) => (r.ok ? r.json() : Promise.reject(new Error('ciqual')))).catch((e) => { table = null; throw e; }));

/** `replace` : le repas de ce créneau est remplacé même s'il était coché par erreur. */
export function JournalDraft({ parsed, date, slot, replace = false, onClose, onCancel, onItems }: {
  parsed: Parsed; date: ISODate; slot: Slot | null; replace?: boolean; onClose: (slot: Slot | null) => void; onCancel: () => void; onItems?: (items: Draft[]) => void;
}) {
  const { foods, today, day, updateDay, notify } = useStore();
  const [items, setList] = useState<Draft[]>(parsed.items);
  const setItems = (next: Draft[]) => { setList(next); onItems?.(next); };
  const free = (k: Slot) => (replace && k === slot) || day(date).meals[k]?.status !== 'eaten';
  const [where, setWhere] = useState<Slot | ''>(slot && free(slot) && (day(date).meals[slot] || replace) ? slot : '');
  const [rows, setRows] = useState<CiqualRow[]>([]);
  useEffect(() => { ciqual().then(setRows).catch(() => {}); }, []);
  const total = estimate(items);
  const change = (n: number, patch: Partial<Draft>) => setItems(items.map((x, k) => (k === n ? { ...x, ...patch } : x)));
  const confirmLog = () => {
    const meal = journalMeal(items.map((i) => i.text || i.name).join(', ').slice(0, 80), items);
    updateDay(date, (d) => {
      const planned = where ? d.meals[where] : undefined;
      const open = where && replace && planned?.status === 'eaten' ? { ...d, meals: { ...d.meals, [where]: setStatus(planned, 'planned', foods) } } : d;
      return recordMeal(open, meal, where || null);
    });
    notify('Repas enregistré.');
    onClose(where || null);
  };
  if (date > today) return <Card title="Journal"><p className="note">On ne note pas un repas à une date future : reviens à aujourd’hui.</p><button type="button" onClick={onCancel}>Fermer</button></Card>;
  return (
    <Card title="À confirmer avant d’enregistrer">
      {parsed.notes.map((n) => <p key={n} className="note">{n}</p>)}
      {parsed.unknown.length > 0 && <p className="note">Non reconnu, donc non compté : {parsed.unknown.join(', ')}. Précise l’aliment, ou ajoute-le avec « J’ai mangé autre chose ».</p>}
      {items.map((item, n) => (
        <div key={`${item.text}-${n}`} className="row draft">
          <label className="field"><span>{item.text || 'Aliment'}{item.approx ? ' · quantité estimée' : ''}</span>
            {item.choices.length ? (
              <select value={item.code} onChange={(e) => { const row = rows.find((r) => r[0] === e.target.value); if (row) change(n, itemFromRow(row)); }}>
                {item.choices.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
              </select>
            ) : <output>{item.name} · {item.source}</output>}</label>
          <label className="field small-field"><span>{item.unit === 'ml' ? 'ml' : 'g'}</span>
            <input inputMode="decimal" aria-label={`Quantité : ${item.text}`} defaultValue={item.grams} onBlur={(e) => { const v = parseNumber(e.target.value); if (v && v <= 3000 && v !== item.grams) change(n, { grams: v, approx: false }); }} /></label>
          <button type="button" className="icon" aria-label={`Retirer ${item.text}`} onClick={() => setItems(items.filter((_, k) => k !== n))}><Trash2 size={16} /></button>
        </div>
      ))}
      {items.length > 0 && (
        <>
          <p><b>{fmt(total.kcal)} kcal · {fmt(total.p)} g de protéines</b>{total.low !== total.high && <span className="muted"> · estimation, probablement entre {fmt(total.low)} et {fmt(total.high)} kcal</span>}</p>
          {items.some((i) => i.approx) && <p className="muted small">Portions supposées, faute de quantité : {items.filter((i) => i.approx).map((i) => `${i.text || i.name} ${fmt(i.grams)} ${i.unit} (portion choisie par PULSE, modifiable)`).join(' ; ')}.</p>}
          {total.ask.length > 0 && <p className="muted small">Si tu peux, précise la quantité de : {total.ask.join(', ')}.</p>}
          <label className="field"><span>Enregistrer comme</span><select value={where} onChange={(e) => setWhere(e.target.value as Slot | '')}>
            <option value="">En plus des repas prévus</option>
            {SLOTS.filter(free).map((k) => <option key={k} value={k}>À la place du {SLOT_LABEL[k].toLowerCase()}{day(date).meals[k] ? ` (${day(date).meals[k]!.name})` : ''}</option>)}
          </select></label>
          {where && day(date).meals[where] && <p className="muted small">Le repas prévu ({fmt(mealTotals(day(date).meals[where]!, foods).kcal)} kcal) ne sera pas compté.</p>}
        </>
      )}
      <div className="actions">
        <button type="button" className="primary" disabled={!items.length} onClick={confirmLog}>Enregistrer</button>
        <button type="button" onClick={onCancel}>Annuler</button>
      </div>
    </Card>
  );
}

/** Après un imprévu : ce qu'il reste, et trois choix. Les repas consommés ne changent jamais. */
/** `quiet` : se ferme seule quand il n'y a rien à proposer. */
export function AdaptPrompt({ date, onDone, quiet = false }: { date: ISODate; onDone: () => void; quiet?: boolean }) {
  const { data, foods, day, updateDay, notify } = useStore();
  const [shown, setShown] = useState(false);
  const record = day(date);
  const eaten = dayTotals(record, foods).eaten;
  const next = adaptRest(record, data.settings.daily.kcal, foods);
  useEffect(() => { if (quiet && !next.change) onDone(); }, [quiet, next.change]); // eslint-disable-line react-hooks/exhaustive-deps
  const left = (target: number, done: number, unit: string) => (target >= done ? `${fmt(target - done)} ${unit} restants` : `${fmt(done - target)} ${unit} au-dessus`);
  const apply = () => { updateDay(date, () => next.day); notify(`Portions des repas restants ${next.change > 0 ? 'augmentées' : 'réduites'} d’environ ${fmt(Math.abs(next.change))} kcal.`); onDone(); };
  return (
    <Card title="Le reste de la journée">
      <p>Consommé : <b>{fmt(eaten.kcal)} kcal</b>. {left(data.settings.daily.kcal, eaten.kcal, 'kcal')} · protéines : {left(data.settings.daily.proteinMin, eaten.p, 'g')} · glucides : {left(data.settings.daily.carbs, eaten.c, 'g')} · lipides : {left(data.settings.daily.fat, eaten.f, 'g')}.</p>
      {next.change ? <p>Veux-tu que j’adapte les prochains repas à ce que tu viens de manger ?</p> : <p className="muted">Les repas encore prévus n’ont pas besoin de changer.</p>}
      {shown && <ul className="figures">{SLOTS.filter((k) => record.meals[k]?.status === 'planned').map((k) => <li key={k}>{SLOT_LABEL[k]} : {fmt(mealTotals(record.meals[k]!, foods).kcal)} → {fmt(mealTotals(next.day.meals[k]!, foods).kcal)} kcal</li>)}</ul>}
      <div className="actions">
        {next.change !== 0 && <button type="button" className="primary" onClick={apply}>Adapter automatiquement</button>}
        {next.change !== 0 && !shown && <button type="button" onClick={() => setShown(true)}>Voir les propositions</button>}
        <button type="button" onClick={onDone}>{next.change ? 'Garder mon planning' : 'Fermer'}</button>
      </div>
    </Card>
  );
}
