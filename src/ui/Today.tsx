import { useState } from 'react';
import { ArrowRight, Clock, Droplet, Footprints, Plus, ShoppingCart } from 'lucide-react';
import { addDays, addMonths, endOfMonth, longDate, monthKey, monthLabel, range, type ISODate } from '../core/date';
import { cycleFor, nextCycle, planFor, sessionInfo, stepTarget, suggestSession, weighDue } from '../engine/calendar';
import { compromise } from '../engine/generator';
import { allMeals, dayTotals, proteinState } from '../engine/nutrition';
import { needs } from '../engine/shopping';
import { placeFor, resolveSession, savedSession, summarize } from '../engine/training';
import { useStore } from '../state/store';
import { SLOTS, type Location } from '../types';
import { Bar, Card, DateSwitch, Empty, fmt, go, NumberField, Segmented } from './common';
import { MealRow, MealSheet, type MealRef } from './meals';
import { EatSheet } from './EatSheet';
import { asset, IMAGES } from './visuals';

export function CycleProgress({ date }: { date: ISODate }) {
  const { data } = useStore();
  const current = cycleFor(date, data.settings);
  if (!current) {
    const next = nextCycle(date, data.settings);
    return <div className="cycle"><span>{next ? `${next.name} : début le ${longDate(next.start).toLowerCase()}` : 'Programme permanent'}</span></div>;
  }
  const { cycle, day } = current;
  const filled = Math.round((day / cycle.days) * 12);
  return (
    <div className="cycle" aria-label={`${cycle.name} : jour ${day} sur ${cycle.days}`}>
      <div className="segments">{Array.from({ length: 12 }, (_, i) => <i key={i} className={i < filled ? 'on' : ''} />)}</div>
      <span>Jour {day} / {cycle.days}</span>
    </div>
  );
}
export function Ring({ eaten, target }: { eaten: number; target: number }) {
  const ratio = target ? eaten / target : 0;
  const left = target - eaten;
  const R = 92, C = 2 * Math.PI * R;
  return (
    <div className="ring">
      <svg viewBox="0 0 220 220" aria-hidden="true">
        <circle className="track" cx="110" cy="110" r={R} />
        <circle className="value" cx="110" cy="110" r={R} strokeDasharray={C} strokeDashoffset={C * (1 - Math.min(1, ratio))} transform="rotate(-90 110 110)" style={{ opacity: ratio > 0 ? 1 : 0 }} />
      </svg>
      <div><strong>{fmt(Math.abs(left))}</strong><span>{left >= 0 ? 'kcal restantes' : 'kcal au-dessus'}</span><em>{fmt(ratio * 100)}%</em></div>
    </div>
  );
}
function Macro({ label, value, target, tone }: { label: string; value: number; target: number; tone: string }) {
  return (
    <div className="macro">
      <div><b>{label}</b><span>{fmt(value)} / {fmt(target)} g</span></div>
      <Bar value={value} max={target} tone={tone} label={label} />
    </div>
  );
}

export function SessionCard({ date }: { date: ISODate }) {
  const { data, today, day, updateDay } = useStore();
  const plan = planFor(date, data.settings);
  const done = data.workouts.some((w) => w.date === date && w.endedAt);
  const active = data.active?.date === date ? data.active : null;
  const suggestion = date >= today ? suggestSession(date, data.settings, data.workouts) : null;
  const code = active?.code ?? plan.code ?? suggestion;
  const location = placeFor(code, day(date), data.settings);
  const saved = code ? savedSession(code, data.settings) : undefined;
  const summary = saved && code ? summarize(resolveSession(code, location, date, data.settings, day(date).swaps, day(date).adjust)) : null;
  const info = code ? sessionInfo(code, data.settings) : null;
  const name = info && summary ? { ...info, dominant: summary.dominant, minutes: summary.minutes } : info;
  // changer le lieu d'une séance enregistrée passe par l'écran qui montre ce que cela change
  const choosePlace = (v: Location) => {
    if (saved && v !== saved.location && v !== location) { sessionStorage.setItem('previewPlace', v); return go('entrainement'); }
    updateDay(date, (d) => (saved ? { ...d, place: null, swaps: {} } : code ? { ...d, place: { code, location: v } } : { ...d, location: v }));
  };
  const heroId = !code ? 'hero-rest' : /^[A-D]$/.test(code) ? `hero-${code}` : 'hero-E';
  const hero = IMAGES[heroId]?.[0];
  return (
    <section className="card session-card">
      {hero && <img className="session-photo" src={asset(`img/${hero.base}-960.webp`)} alt="" />}
      <div className="session-text">
        {name ? (
          <>
            <h2>{name.title}{!name.saved && <><br /><small>{name.dominant}</small></>}</h2>
            <p><Clock size={18} />{name.minutes} min{!plan.code && !active ? ' · suggestion' : plan.optional ? ' · facultative' : ''}{done ? ' · terminée' : ''}</p>
            <Segmented label="Lieu de la séance" value={location} options={[['home', 'Maison'], ['gym', 'Salle']]} onChange={choosePlace} />
            <button type="button" className="primary" onClick={() => go(active ? 'seance' : 'entrainement')}>{active ? 'Reprendre la séance' : 'Voir la séance'} <ArrowRight size={20} /></button>
          </>
        ) : (
          <>
            <h2>{plan.exception?.type === 'exam' ? 'Examen' : plan.movedTo ? 'Séance déplacée' : done ? 'Séance faite' : plan.chosen ? 'Séance annulée' : 'Séance libre'}</h2>
            <p>{plan.movedTo ? `Reportée au ${longDate(plan.movedTo).toLowerCase()}` : plan.label}</p>
            <p className="muted">Rien à rattraper.</p>
            <button type="button" onClick={() => go('entrainement')}>Lancer une séance <ArrowRight size={18} /></button>
          </>
        )}
      </div>
    </section>
  );
}

export function Today() {
  const { data, foods, date, today, day, updateDay, updateSettings } = useStore();
  const [open, setOpen] = useState<MealRef | null>(null);
  const [adding, setAdding] = useState(false);
  const record = day(date);
  const s = data.settings;
  const { eaten, planned } = dayTotals(record, foods);
  const state = proteinState(eaten.p, s.daily.proteinMin, s.daily.proteinMax);
  const meals = SLOTS.flatMap((slot) => (record.meals[slot] ? [{ key: slot as string, meal: record.meals[slot]! }] : []))
    .concat(record.extras.map((m) => ({ key: m.uid, meal: m })));
  const steps = stepTarget(date, s);
  const shopping = Object.keys(needs(data.days, date, addDays(date, 6), s.shoppingExtras)).length;
  const weighed = Object.values(data.days).filter((d) => d.log.weight != null).map((d) => d.date);
  const note = meals.length ? compromise(planned, s) : null;

  const previousMonth = addMonths(today, -1);
  const reviewKey = monthKey(previousMonth);
  const lastMonth = range(previousMonth, endOfMonth(previousMonth)).map((d) => data.days[d]).filter(Boolean);
  const eatenCount = lastMonth.flatMap(allMeals).filter((m) => m.status === 'eaten').length;
  const lastWorkouts = data.workouts.filter((w) => monthKey(w.date) === reviewKey && w.endedAt).length;
  const showReview = !s.reviewedMonths.includes(reviewKey) && (eatenCount > 0 || lastWorkouts > 0);

  return (
    <div className="today">
      <header className="page-head today-head">
        <div><h1>{date === today ? 'Aujourd’hui' : 'Journée'}</h1><DateSwitch date={date} /></div>
        <CycleProgress date={date} />
      </header>

      {showReview && (
        <div className="note">
          <p><b>Bilan de {monthLabel(previousMonth).toLowerCase()}</b> : {eatenCount} repas cochés, {lastWorkouts} séances terminées. Tes objectifs restent inchangés tant que tu ne les modifies pas.</p>
          <div className="actions">
            <button type="button" onClick={() => go('progression')}>Voir le détail</button>
            <button type="button" onClick={() => go('objectifs')}>Modifier les objectifs</button>
            <button type="button" onClick={() => updateSettings((x) => ({ ...x, reviewedMonths: [...x.reviewedMonths, reviewKey] }))}>Garder les objectifs</button>
          </div>
        </div>
      )}
      {date === today && weighDue(today, s, weighed) && (
        <div className="note"><p><b>Bilan proposé.</b> Si tu le souhaites, saisis ton poids et ton tour de taille. Aucune obligation quotidienne.</p>
          <div className="actions"><button type="button" onClick={() => go('progression')}>Faire le bilan</button></div></div>
      )}

      <div className="top-grid">
        <section className="card macros">
          <Ring eaten={eaten.kcal} target={s.daily.kcal} />
          <div className="macro-list">
            <Macro label="Protéines" value={eaten.p} target={s.daily.proteinMin} tone="accent" />
            <Macro label="Glucides" value={eaten.c} target={s.daily.carbs} tone="carb" />
            <Macro label="Lipides" value={eaten.f} target={s.daily.fat} tone="fat" />
          </div>
        </section>
        <SessionCard date={date} />
      </div>

      <p className="quick-links"><button type="button" className="link" onClick={() => go('objectifs')}>Mes objectifs · {fmt(s.daily.kcal)} kcal</button><button type="button" className="link" onClick={() => go('chef')}>Demander au Chef</button></p>

      <Card title="Repas du jour" className="meals" action={<button type="button" className="link" onClick={() => setAdding(true)}><Plus size={18} />Ajouter</button>}>
        {meals.length ? meals.map(({ key, meal }) => <MealRow key={key} date={date} mealKey={key} meal={meal} onOpen={() => setOpen({ date, key })} />)
          : <Empty>{date < today ? 'Aucun repas enregistré ce jour-là.' : 'Aucun menu : vérifie tes exclusions dans Paramètres.'}</Empty>}
        {note && <p className="muted small">{note}</p>}
      </Card>

      <div className="extra-grid">
        <Card title="Protéines">
          <p className={`badge ${state === 'atteint' ? 'ok' : ''}`}>{state === 'en cours' ? 'En cours' : state === 'atteint' ? 'Objectif atteint' : 'Objectif dépassé'}</p>
          <dl className="figures">
            <dt>Objectif</dt><dd>{fmt(s.daily.proteinMin)}–{fmt(s.daily.proteinMax)} g</dd>
            <dt>Prévues</dt><dd>{fmt(planned.p)} g</dd>
            <dt>Consommées</dt><dd>{fmt(eaten.p)} g</dd>
            <dt>Restantes</dt><dd>{fmt(Math.max(0, s.daily.proteinMin - eaten.p))} g</dd>
            <dt>Atteint</dt><dd>{fmt((eaten.p / s.daily.proteinMin) * 100)} %</dd>
          </dl>
        </Card>
        <Card title={<><Droplet size={18} />Hydratation</>}>
          <p className="big">{fmt(record.water / 1000, 2)} <small>/ {fmt(s.daily.waterMl / 1000, 2)} L</small></p>
          <Bar value={record.water} max={s.daily.waterMl} tone="carb" label="Hydratation" />
          <div className="actions">
            <button type="button" disabled={date > today} onClick={() => updateDay(date, (d) => ({ ...d, water: d.water + 250 }))}>+ 250 ml</button>
            <button type="button" disabled={date > today} onClick={() => updateDay(date, (d) => ({ ...d, water: d.water + 500 }))}>+ 500 ml</button>
            <button type="button" disabled={!record.water} onClick={() => updateDay(date, (d) => ({ ...d, water: Math.max(0, d.water - 250) }))}>− 250 ml</button>
          </div>
        </Card>
        <Card title={<><Footprints size={18} />Pas</>}>
          {steps ? (
            <>
              <p className="big">{fmt(record.log.steps ?? 0)} <small>/ {fmt(steps)}</small></p>
              <Bar value={record.log.steps ?? 0} max={steps} label="Pas" />
            </>
          ) : <p className="muted">Aucun objectif de pas ce jour-là. Aucun rattrapage.</p>}
          {date <= today && <NumberField label="Pas du jour" value={record.log.steps} onCommit={(v) => updateDay(date, (d) => ({ ...d, log: { ...d.log, steps: v } }))} />}
          {steps != null && <p className="muted small">Repère indicatif.</p>}
        </Card>
        <Card title={<><ShoppingCart size={18} />Courses</>}>
          <p className="big">{shopping} <small>ingrédients sur 7 jours</small></p>
          <div className="actions">
            <button type="button" onClick={() => go('courses')}>Ouvrir la liste</button>
            <button type="button" onClick={() => go('nutrition')}>Voir les menus</button>
          </div>
        </Card>
      </div>

      {open && <MealSheet target={open} onClose={() => setOpen(null)} />}
      {adding && <EatSheet date={date} slot={null} onClose={() => setAdding(false)} />}
    </div>
  );
}
