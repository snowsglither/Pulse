import { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { addDays, range, shortDate, today as now, type ISODate } from '../core/date';
import { EXERCISE_BY_ID } from '../data/exercises';
import { planFor } from '../engine/calendar';
import { uid } from '../engine/generator';
import { allMeals, dayTotals } from '../engine/nutrition';
import { useStore } from '../state/store';
import { deletePhoto, getMeta, listPhotos, savePhoto, setMeta } from '../storage/db';
import type { DayLog, Photo } from '../types';
import { Card, DateSwitch, Empty, fmt, NumberField, PageHead, Segmented } from './common';

type Metric = 'weight' | 'waist' | 'sleep' | 'energy' | 'hunger' | 'steps' | 'kcal' | 'protein' | 'perf';
const METRICS: [Metric, string][] = [['weight', 'Poids (kg)'], ['waist', 'Tour de taille (cm)'], ['sleep', 'Sommeil (h)'], ['energy', 'Énergie /10'], ['hunger', 'Faim /10'], ['steps', 'Pas'], ['kcal', 'Calories consommées'], ['protein', 'Protéines consommées (g)'], ['perf', 'Performance par exercice']];
type Span = '7' | '30' | '90' | '180' | '365' | 'all';

export function Chart({ points, unit }: { points: { date: ISODate; value: number }[]; unit: string }) {
  const [hover, setHover] = useState<number | null>(null);
  if (!points.length) return <Empty>Aucune mesure sur cette période. La courbe apparaîtra après ta première saisie.</Empty>;
  const W = 640, H = 220, L = 44, R = 14, T = 14, B = 28;
  const values = points.map((p) => p.value);
  let lo = Math.min(...values), hi = Math.max(...values);
  if (lo === hi) { lo -= 1; hi += 1; }
  const first = Date.parse(points[0].date), span = Math.max(1, Date.parse(points.at(-1)!.date) - first);
  const x = (d: ISODate) => points.length === 1 ? (L + W - R) / 2 : L + ((Date.parse(d) - first) / span) * (W - L - R);
  const y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const shown = points[hover ?? points.length - 1];
  return (
    <figure className="chart">
      <figcaption><b>{fmt(shown.value, 1)} {unit}</b> · {shortDate(shown.date)} {shown.date.slice(0, 4)}</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${points.length} mesures, de ${fmt(Math.min(...values), 1)} à ${fmt(Math.max(...values), 1)} ${unit}`}
        onPointerLeave={() => setHover(null)}
        onPointerMove={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          const px = ((e.clientX - box.left) / box.width) * W;
          setHover(points.reduce((best, p, i) => (Math.abs(x(p.date) - px) < Math.abs(x(points[best].date) - px) ? i : best), 0));
        }}>
        {[lo, (lo + hi) / 2, hi].map((v) => <g key={v}><line className="gridline" x1={L} x2={W - R} y1={y(v)} y2={y(v)} /><text x={L - 8} y={y(v) + 4} textAnchor="end">{fmt(v, hi - lo < 10 ? 1 : 0)}</text></g>)}
        <polyline points={points.map((p) => `${x(p.date)},${y(p.value)}`).join(' ')} />
        {points.map((p, i) => <circle key={p.date + i} cx={x(p.date)} cy={y(p.value)} r={i === (hover ?? points.length - 1) ? 6 : points.length > 60 ? 0 : 3.5} />)}
        <text x={L} y={H - 6}>{shortDate(points[0].date)}</text>
        {points.length > 1 && <text x={W - R} y={H - 6} textAnchor="end">{shortDate(points.at(-1)!.date)}</text>}
      </svg>
    </figure>
  );
}

export function Progress() {
  const { data, foods, date, today, day, updateDay, updateSettings } = useStore();
  const [metric, setMetric] = useState<Metric>('weight');
  const [span, setSpan] = useState<Span>('30');
  const exercises = [...new Set(data.workouts.flatMap((w) => w.exercises.filter((x) => x.sets.some((s) => s.done)).map((x) => x.exerciseId)))];
  const [exercise, setExercise] = useState('');
  const chosen = exercise || exercises[0] || '';
  const from = span === 'all' ? '0000-00-00' : addDays(today, -Number(span) + 1);
  const days = Object.values(data.days).filter((d) => d.date >= from && d.date <= today).sort((a, b) => a.date.localeCompare(b.date));

  let points: { date: ISODate; value: number }[] = [];
  let unit = '';
  if (metric === 'perf') {
    const sets = data.workouts.filter((w) => w.endedAt && w.date >= from).sort((a, b) => a.startedAt - b.startedAt)
      .map((w) => ({ date: w.date, sets: w.exercises.filter((x) => x.exerciseId === chosen).flatMap((x) => x.sets.filter((s) => s.done)) }))
      .filter((w) => w.sets.length);
    const loaded = sets.some((w) => w.sets.some((s) => s.load));
    unit = loaded ? 'kg × rép.' : 'répétitions';
    points = sets.map((w) => ({ date: w.date, value: w.sets.reduce((n, s) => n + (s.reps ?? 0) * (loaded ? s.load ?? 0 : 1), 0) }));
  } else if (metric === 'kcal' || metric === 'protein') {
    unit = metric === 'kcal' ? 'kcal' : 'g';
    points = days.filter((d) => allMeals(d).some((m) => m.status === 'eaten')).map((d) => ({ date: d.date, value: dayTotals(d, foods).eaten[metric === 'kcal' ? 'kcal' : 'p'] }));
  } else {
    unit = { weight: 'kg', waist: 'cm', sleep: 'h', energy: '/10', hunger: '/10', steps: 'pas' }[metric];
    points = days.filter((d) => d.log[metric] != null).map((d) => ({ date: d.date, value: d.log[metric]! }));
  }

  const past = days.filter((d) => d.date <= today);
  const planned = past.flatMap((d) => Object.values(d.meals));
  const food = planned.length ? (planned.filter((m) => m.status === 'eaten').length / planned.length) * 100 : null;
  const firstWorkout = data.workouts.map((w) => w.date).sort()[0];
  const sportDays = firstWorkout ? range(from > firstWorkout ? from : firstWorkout, today).filter((d) => { const p = planFor(d, data.settings); return p.code && !p.optional; }) : [];
  const sport = sportDays.length ? Math.min(100, (data.workouts.filter((w) => w.endedAt && sportDays.includes(w.date)).length / sportDays.length) * 100) : null;
  const weights = Object.values(data.days).filter((d) => d.log.weight != null).length;

  const record = day(date);
  const set = (k: keyof DayLog, v: number | string | undefined) => updateDay(date, (d) => ({ ...d, log: { ...d.log, [k]: v } }));
  const field = (k: Exclude<keyof DayLog, 'note'>, label: string, suffix = '', max?: number) =>
    <NumberField key={k + date} label={label} suffix={suffix} max={max} value={record.log[k]} onCommit={(v) => set(k, v)} />;

  return (
    <div>
      <PageHead title="Progression"><span className="muted">Aucune pesée quotidienne demandée</span></PageHead>
      <Card>
        <label className="field"><span>Mesure affichée</span>
          <select value={metric} onChange={(e) => setMetric(e.target.value as Metric)}>{METRICS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        {metric === 'perf' && (exercises.length ? <label className="field"><span>Exercice (variante exacte)</span>
          <select value={chosen} onChange={(e) => setExercise(e.target.value)}>{exercises.map((id) => <option key={id} value={id}>{EXERCISE_BY_ID[id]?.name ?? id}</option>)}</select></label> : null)}
        <Segmented label="Période" value={span} onChange={setSpan} options={[['7', '7 j'], ['30', '30 j'], ['90', '3 mois'], ['180', '6 mois'], ['365', '1 an'], ['all', 'Tout']]} />
        <Chart points={points} unit={unit} />
        {metric === 'weight' && weights >= 2 && <p className="muted small">Entre deux pesées, l’eau et le glycogène peuvent faire varier le poids indépendamment de la masse grasse.</p>}
      </Card>

      <div className="macro-chips">
        <span><b>{food == null ? '—' : `${fmt(food)} %`}</b>régularité alimentaire</span>
        <span><b>{sport == null ? '—' : `${fmt(sport)} %`}</b>régularité sportive</span>
        <span><b>{data.workouts.filter((w) => w.endedAt && w.date >= from).length}</b>séances terminées</span>
      </div>

      <Card title="Bilan et journal">
        <DateSwitch date={date} />
        {date > today ? <Empty>Les mesures se saisissent le jour même ou après.</Empty> : (
          <>
            <div className="grid2">
              {field('weight', 'Poids', 'kg', 400)}{field('waist', 'Tour de taille au nombril', 'cm', 300)}{field('sleep', 'Sommeil', 'h', 24)}
              {field('energy', 'Énergie', '/10', 10)}{field('hunger', 'Faim', '/10', 10)}{field('steps', 'Pas')}
            </div>
            <details><summary>Mensurations et ressentis facultatifs</summary>
              <div className="grid2">{field('chest', 'Poitrine', 'cm')}{field('arm', 'Bras', 'cm')}{field('thigh', 'Cuisse', 'cm')}{field('hips', 'Hanches', 'cm')}{field('stress', 'Stress', '/10', 10)}{field('soreness', 'Courbatures', '/10', 10)}</div>
            </details>
            <label className="field"><span>Journal du jour</span><textarea key={date} rows={3} defaultValue={record.log.note ?? ''} onBlur={(e) => e.target.value !== (record.log.note ?? '') && set('note', e.target.value || undefined)} /></label>
          </>
        )}
      </Card>

      <Card title="Analyse physique">
        <p className="muted">Modèle vide : écris ou colle ici ton propre contenu. Il reste sur cet appareil.</p>
        <textarea rows={6} aria-label="Analyse physique" placeholder={'Forces à conserver :\nPoints à améliorer :\nPriorités d’entraînement :\nÉléments à surveiller :'} key={data.settings.analysis}
          defaultValue={data.settings.analysis} onBlur={(e) => e.target.value !== data.settings.analysis && updateSettings((s) => ({ ...s, analysis: e.target.value }))} />
      </Card>
      <Photos />
    </div>
  );
}

function Photos() {
  const [consent, setConsent] = useState(false);
  const [photos, setPhotos] = useState<(Photo & { url: string })[]>([]);
  const [view, setView] = useState('Face');
  const clear = () => setPhotos((old) => { old.forEach((p) => URL.revokeObjectURL(p.url)); return []; });
  const load = async () => {
    const list = (await listPhotos()).sort((a, b) => b.date.localeCompare(a.date));
    clear();
    setPhotos(list.map((p) => ({ ...p, url: URL.createObjectURL(new Blob([p.bytes], { type: p.type })) })));
  };
  useEffect(() => { getMeta<boolean>('photoConsent').then((v) => setConsent(!!v)); load(); }, []);
  return (
    <Card title="Photos de progression">
      <label className="toggle"><input type="checkbox" checked={consent} onChange={(e) => { setConsent(e.target.checked); setMeta('photoConsent', e.target.checked); }} />
        J’accepte que mes photos soient enregistrées sur cet appareil. Elles ne sont jamais envoyées.</label>
      {consent && (
        <div className="row">
          <label className="field"><span>Vue</span><select value={view} onChange={(e) => setView(e.target.value)}><option>Face</option><option>Dos</option><option>Profil</option></select></label>
          <label className="button">Ajouter une photo<input type="file" accept="image/jpeg,image/png,image/webp,image/heic" hidden onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            await savePhoto({ id: uid(), date: now(), view, type: file.type, bytes: await file.arrayBuffer() });
            await load();
          }} /></label>
        </div>
      )}
      {!photos.length && <Empty>Aucune photo. Même angle et même éclairage facilitent la comparaison.</Empty>}
      <div className="photos">
        {photos.map((p) => (
          <figure key={p.id}><img src={p.url} alt={`${p.view}, ${shortDate(p.date)}`} /><figcaption>{p.view} · {shortDate(p.date)} {p.date.slice(0, 4)}
            <button type="button" className="icon" aria-label="Supprimer la photo" onClick={async () => { if (confirm('Supprimer définitivement cette photo ?')) { await deletePhoto(p.id); await load(); } }}><Trash2 size={16} /></button></figcaption></figure>
        ))}
      </div>
    </Card>
  );
}
