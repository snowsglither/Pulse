import { useState } from 'react';
import { Heart, RefreshCw } from 'lucide-react';
import { addDays, addMonths, endOfMonth, format, mondayOf, range, startOfMonth } from '../core/date';
import { RECIPES, SAUCES } from '../data/recipes';
import { compromise, makeMeal, recipeAllowed } from '../engine/generator';
import { dayTotals, mealTotals } from '../engine/nutrition';
import { useStore } from '../state/store';
import { SLOT_LABEL, SLOTS, type RecipeSlot } from '../types';
import { Card, DateSwitch, Empty, fmt, go, PageHead, Segmented, Sheet, Targets } from './common';
import { MealRow, MealSheet, type MealRef } from './meals';
import { EatSheet } from './EatSheet';
import { Photo } from './visuals';

export function Nutrition() {
  const { data, foods, date, today, day, setDate, regenerate, updateSettings } = useStore();
  const [open, setOpen] = useState<MealRef | null>(null);
  const [adding, setAdding] = useState(false);
  const [filter, setFilter] = useState<RecipeSlot | 'fav'>('lunch');
  const [recipeId, setRecipeId] = useState<string | null>(null);
  const record = day(date);
  const totals = dayTotals(record, foods);
  const monday = mondayOf(date);
  const note = compromise(totals.planned, data.settings);
  const mealsTarget = data.settings.targets.breakfast[0] + data.settings.targets.lunch[0] + data.settings.targets.dinner[0];

  const redo = (dates: string[], label: string) => {
    const usable = dates.filter((d) => d >= today);
    if (!usable.length) return;
    if (!confirm(`Renouveler ${label} ? Les repas consommés, sautés ou verrouillés sont conservés.`)) return;
    regenerate(usable, () => true);
  };
  const meals = SLOTS.flatMap((slot) => (record.meals[slot] ? [{ key: slot as string, meal: record.meals[slot]! }] : []))
    .concat(record.extras.map((m) => ({ key: m.uid, meal: m })));
  const list = RECIPES.filter((r) => (filter === 'fav' ? data.settings.favorites.includes(r.id) : r.slot === filter));
  const shown = recipeId ? RECIPES.find((r) => r.id === recipeId)! : null;

  return (
    <div>
      <PageHead title="Nutrition"><DateSwitch date={date} /></PageHead>
      <Targets />
      <div className="week" role="group" aria-label="Semaine">
        {range(monday, addDays(monday, 6)).map((d) => (
          <button type="button" key={d} className={`${d === date ? 'on' : ''} ${d === today ? 'now' : ''}`} onClick={() => setDate(d)}>
            <small>{format(d, { weekday: 'short' })}</small><b>{format(d, { day: 'numeric' })}</b>
          </button>
        ))}
      </div>

      <Card title={`Menu · ${fmt(totals.planned.kcal)} kcal · ${fmt(totals.planned.p)} g de protéines prévues`} className="meals"
        action={<button type="button" className="link" onClick={() => setAdding(true)}>+ Ajouter</button>}>
        {meals.length ? meals.map(({ key, meal }) => <MealRow key={key} date={date} mealKey={key} meal={meal} onOpen={() => setOpen({ date, key })} />) : <Empty>Aucun repas pour cette date.</Empty>}
        {meals.length > 0 && note && <p className="muted">{note}</p>}
        <p className="muted small">Consommé : {fmt(totals.eaten.kcal)} kcal · {fmt(totals.eaten.p)} g de protéines. Aucun horaire imposé.</p>
        {mealsTarget !== data.settings.daily.kcal && <p className="muted small">Objectif du jour : {fmt(data.settings.daily.kcal)} kcal. Les trois repas en visent {fmt(mealsTarget)} : {Math.abs(data.settings.daily.kcal - mealsTarget) <= 30 ? 'l’écart vient de l’arrondi par repas' : 'les cibles par repas se règlent dans Paramètres'}.</p>}
      </Card>

      <Card title="Renouveler les menus">
        <div className="actions">
          <button type="button" disabled={date < today} onClick={() => redo([date], 'cette journée')}><RefreshCw size={16} />La journée</button>
          <button type="button" disabled={addDays(monday, 6) < today} onClick={() => redo(range(monday, addDays(monday, 6)), 'la semaine')}><RefreshCw size={16} />La semaine</button>
          <button type="button" disabled={endOfMonth(date) < today} onClick={() => redo(range(startOfMonth(date), endOfMonth(date)), 'le mois')}><RefreshCw size={16} />Le mois</button>
          <button type="button" onClick={() => regenerate(range(startOfMonth(addMonths(date, 1)), endOfMonth(addMonths(date, 1))))}>Préparer le mois suivant</button>
        </div>
        <p className="muted small">Exclusions actives : {data.settings.excludedTerms.join(', ') || 'aucune'}. <button type="button" className="link" onClick={() => go('parametres')}>Modifier</button></p>
      </Card>

      <Card title={`Recettes (${RECIPES.length})`}>
        <Segmented label="Catégorie de recettes" value={filter} onChange={setFilter}
          options={[['breakfast', 'Déjeuners'], ['lunch', 'Dîners'], ['dinner', 'Soupers'], ['snack', 'Collations'], ['fav', 'Favoris']]} />
        {!list.length && <Empty>Aucun favori : touche le cœur d’une recette pour la retrouver ici.</Empty>}
        <div className="recipes">
          {list.map((r) => {
            const t = mealTotals(makeMeal(r, data.settings, foods), foods);
            const allowed = recipeAllowed(r, foods, data.settings);
            const fav = data.settings.favorites.includes(r.id);
            return (
              <article key={r.id} className={allowed ? '' : 'excluded'}>
                <button type="button" className="recipe-open" onClick={() => setRecipeId(r.id)}>
                  <Photo id={r.id} sizes="(max-width: 700px) 50vw, 260px" />
                  <span><b>{r.name}</b><small>{fmt(t.kcal)} kcal · {fmt(t.p)} g prot. · {r.prep + r.cook} min</small>{!allowed && <small>Écartée par tes exclusions</small>}</span>
                </button>
                <button type="button" className="icon fav" aria-pressed={fav} aria-label={`Favori : ${r.name}`}
                  onClick={() => updateSettings((s) => ({ ...s, favorites: fav ? s.favorites.filter((x) => x !== r.id) : [...s.favorites, r.id] }))}>
                  <Heart size={18} fill={fav ? 'currentColor' : 'none'} />
                </button>
              </article>
            );
          })}
        </div>
      </Card>

      {shown && (() => {
        const meal = makeMeal(shown, data.settings, foods);
        return (
          <Sheet title={shown.name} onClose={() => setRecipeId(null)}>
            <figure className="hero-photo"><Photo id={shown.id} sizes="620px" /></figure>
            <p className="muted">{SLOT_LABEL[shown.slot]} · préparation {shown.prep} min · cuisson {shown.cook} min · {SAUCES[shown.sauce].name}</p>
            <ul className="steps">{meal.items.map((i, n) => <li key={n}>{foods[i.food].name} : {i.qty} {foods[i.food].unit === 'piece' ? 'pièce(s)' : foods[i.food].unit}</li>)}</ul>
            <h3>Préparation pas à pas</h3>
            <ol className="steps">{shown.steps.map((x) => <li key={x}>{x}</li>)}</ol>
            <dl className="alternatives"><dt>Économique</dt><dd>{shown.economic}</dd><dt>Rapide</dt><dd>{shown.quick}</dd>{shown.airfryer && <><dt>Airfryer</dt><dd>{shown.airfryer}</dd></>}</dl>
          </Sheet>
        );
      })()}
      {open && <MealSheet target={open} onClose={() => setOpen(null)} />}
      {adding && <EatSheet date={date} slot={null} onClose={() => setAdding(false)} />}
    </div>
  );
}
