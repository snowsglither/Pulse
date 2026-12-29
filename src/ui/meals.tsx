import { logMeal } from '../engine/coach';
import { useState } from 'react';
import { Check, ChefHat, Dumbbell, Flame, Heart, Lock, LockOpen, Minus, RefreshCw, ShoppingCart, SkipForward, Trash2 } from 'lucide-react';
import { type ISODate } from '../core/date';
import { RECIPE_BY_ID, RECIPES, SAUCES } from '../data/recipes';
import { candidates, foodExcluded, makeMeal, recipeAllowed, uid } from '../engine/generator';
import { mealDetail, mealTotals, setStatus } from '../engine/nutrition';
import { useStore } from '../state/store';
import { SLOT_LABEL, type Day, type Meal, type RecipeSlot, type SauceId, type Slot } from '../types';
import { fmt, parseNumber, Sheet, unitOf } from './common';
import { IMAGES, Photo } from './visuals';
import { askChef } from './Chef';

export type MealRef = { date: ISODate; key: Slot | string };
export const isSlot = (k: string): k is Slot => k === 'breakfast' || k === 'lunch' || k === 'dinner';
export const findMeal = (day: Day, key: string): Meal | undefined => (isSlot(key) ? day.meals[key] : day.extras.find((m) => m.uid === key));
export const withMeal = (day: Day, key: string, meal: Meal | null): Day => {
  if (isSlot(key)) {
    const meals = { ...day.meals };
    if (meal) meals[key] = meal; else delete meals[key];
    return { ...day, meals };
  }
  return { ...day, extras: meal ? day.extras.map((m) => (m.uid === key ? meal : m)) : day.extras.filter((m) => m.uid !== key) };
};

export function MealRow({ date, mealKey, meal, onOpen }: { date: ISODate; mealKey: string; meal: Meal; onOpen: () => void }) {
  const { foods, updateDay, today, notify } = useStore();
  const t = mealTotals(meal, foods);
  const eaten = meal.status === 'eaten';
  const future = date > today;
  const label = isSlot(mealKey) ? SLOT_LABEL[mealKey] : meal.manual ? 'Hors programme' : 'Collation';
  return (
    <div className={`meal-row ${meal.status}`}>
      <button type="button" className="meal-main" onClick={onOpen} aria-label={`Ouvrir ${label} : ${meal.name}`}>
        <Photo id={meal.recipeId ?? 'hors-programme'} className="thumb" sizes="180px" eager />
        <span className="meal-name"><b>{label}{meal.locked && <Lock size={12} aria-label="verrouillé" />}</b><span>{meal.name}</span>{meal.status === 'skipped' && <small>Repas sauté</small>}</span>
        <span className="meal-stat kcal"><Flame size={20} />{fmt(t.kcal)} kcal</span>
        <span className="meal-stat prot"><Dumbbell size={20} />{fmt(t.p)} g prot.</span>
      </button>
      <button type="button" className={`check ${eaten ? 'on' : ''}`} aria-pressed={eaten} aria-label={eaten ? `Décocher ${meal.name}` : `J’ai mangé : ${meal.name}`}
        onClick={() => {
          if (future && !eaten) return notify('Ce repas est prévu plus tard : il pourra être coché le jour même.');
          updateDay(date, (d) => withMeal(d, mealKey, setStatus(findMeal(d, mealKey)!, eaten ? 'planned' : 'eaten', foods)));
        }}>
        {eaten && <Check size={18} strokeWidth={3.5} />}
      </button>
    </div>
  );
}

export function MealSheet({ target, onClose }: { target: MealRef; onClose: () => void }) {
  const store = useStore();
  const { data, foods, day, updateDay, updateSettings, today, notify } = store;
  const { date, key } = target;
  const meal = findMeal(day(date), key);
  const [choosing, setChoosing] = useState(false);
  if (!meal) return null;
  const recipe = meal.recipeId ? RECIPE_BY_ID[meal.recipeId] : undefined;
  const totals = mealTotals(meal, foods);
  const detail = mealDetail(meal, foods);
  const editable = meal.status === 'planned';
  const save = (next: Meal | null) => updateDay(date, (d) => withMeal(d, key, next));
  const favorite = !!recipe && data.settings.favorites.includes(recipe.id);
  const image = recipe ? IMAGES[recipe.id]?.[0] : undefined;
  const slot: RecipeSlot = isSlot(key) ? key : 'snack';

  const changeSauce = (sauce: SauceId) => save({ ...meal, sauce, items: [...meal.items.filter((i) => i.role !== 'sauce'), ...SAUCES[sauce].items.map((i) => ({ ...i }))] });
  const choose = (id: string) => {
    save({ ...makeMeal(RECIPE_BY_ID[id], data.settings, foods), uid: meal.uid, locked: meal.locked });
    setChoosing(false);
  };
  const shuffle = () => {
    if (!isSlot(key)) return;
    const { strict } = candidates(key, date, data.days, store.context(), meal.recipeId);
    if (!strict.length) return notify('Aucune autre recette compatible avec tes exclusions et les règles de variété.');
    store.regenerate([date], (m, d, s) => d === date && s === key && m.uid === meal.uid);
  };
  const skip = () => {
    save(setStatus(meal, meal.status === 'skipped' ? 'planned' : 'skipped', foods));
  };

  if (choosing) {
    const { allowed, strict } = candidates(slot, date, data.days, store.context(), meal.recipeId);
    return (
      <Sheet title={`Changer le ${SLOT_LABEL[slot].toLowerCase()}`} onClose={() => setChoosing(false)}>
        <p className="muted">Les recettes mangées la veille ou prévues le lendemain sont écartées. Les exclusions s’appliquent toujours.</p>
        <ul className="pick">
          {allowed.filter((r) => r.id !== meal.recipeId).map((r) => {
            const ok = strict.some((x) => x.id === r.id);
            const t = mealTotals(makeMeal(r, data.settings, foods), foods);
            return (
              <li key={r.id}><button type="button" disabled={!ok} onClick={() => choose(r.id)}>
                <Photo id={r.id} className="thumb" />
                <span><b>{r.name}</b><small>{fmt(t.kcal)} kcal · {fmt(t.p)} g prot. · {r.prep + r.cook} min{ok ? '' : ' · trop proche dans le temps'}</small></span>
              </button></li>
            );
          })}
        </ul>
      </Sheet>
    );
  }

  return (
    <Sheet title={meal.name} onClose={onClose}>
      {recipe && <figure className="hero-photo"><Photo id={recipe.id} sizes="(max-width: 700px) 100vw, 620px" eager />{image?.note && <figcaption>{image.note}</figcaption>}</figure>}
      <div className="macro-chips">
        <span><b>{fmt(totals.kcal)}</b>kcal</span>
        <span className="p"><b>{fmt(totals.p)} g</b>protéines</span>
        <span className="c"><b>{meal.manual && meal.manual.c == null ? '—' : `${fmt(totals.c)} g`}</b>glucides</span>
        <span className="f"><b>{meal.manual && meal.manual.f == null ? '—' : `${fmt(totals.f)} g`}</b>lipides</span>
        <span><b>{meal.manual ? '—' : `${totals.fibPartial ? '≥ ' : ''}${fmt(totals.fib)} g`}</b>fibres</span>
      </div>
      <div className="actions">
        <button type="button" className="primary" disabled={date > today && meal.status !== 'eaten'} onClick={() => save(setStatus(meal, meal.status === 'eaten' ? 'planned' : 'eaten', foods))}>
          <Check size={18} />{meal.status === 'eaten' ? 'Décocher' : 'J’ai mangé'}
        </button>
        {isSlot(key) && editable && !meal.locked && <button type="button" onClick={() => setChoosing(true)}><RefreshCw size={18} />Changer le repas</button>}
        {isSlot(key) && editable && !meal.locked && <button type="button" onClick={shuffle}>Tirage aléatoire</button>}
        <button type="button" onClick={() => askChef({ slot: isSlot(key) ? key : undefined, recipe: isSlot(key) ? meal.recipeId ?? undefined : undefined, text: isSlot(key) && editable ? '' : 'J’ai mangé ' })}><ChefHat size={18} />Demander au Chef</button>
        <button type="button" aria-pressed={meal.locked} onClick={() => save({ ...meal, locked: !meal.locked })}>{meal.locked ? <Lock size={18} /> : <LockOpen size={18} />}{meal.locked ? 'Déverrouiller' : 'Verrouiller'}</button>
        {recipe && <button type="button" aria-pressed={favorite} onClick={() => updateSettings((s) => ({ ...s, favorites: favorite ? s.favorites.filter((x) => x !== recipe.id) : [...s.favorites, recipe.id] }))}>
          <Heart size={18} fill={favorite ? 'currentColor' : 'none'} />{favorite ? 'Favori' : 'Ajouter aux favoris'}
        </button>}
        {recipe && !data.settings.refusedRecipes.includes(recipe.id) && <button type="button" onClick={() => { if (confirm(`Ne plus proposer « ${recipe.name} » ?`)) updateSettings((s) => ({ ...s, refusedRecipes: [...s.refusedRecipes, recipe.id] })); }}>Ne plus proposer</button>}
        {!meal.manual && <button type="button" onClick={() => { updateSettings((s) => ({ ...s, shoppingExtras: [...s.shoppingExtras, ...meal.items.map((i) => ({ food: i.food, qty: i.qty }))] })); notify('Ingrédients ajoutés à tes courses.'); }}>
          <ShoppingCart size={18} />Ajouter à mes courses
        </button>}
        {meal.status !== 'eaten' && isSlot(key) && <button type="button" onClick={skip}><SkipForward size={18} />{meal.status === 'skipped' ? 'Reprendre ce repas' : 'Repas sauté'}</button>}
        {!isSlot(key) && <button type="button" className="danger" onClick={() => { save(null); onClose(); }}><Trash2 size={18} />Retirer</button>}
      </div>

      {meal.status === 'skipped' && <SkipAdvice date={date} />}

      {meal.manual ? (
        <>
          <p>Quantité : {meal.manual.quantity || 'non précisée'} · valeurs {meal.manual.estimated ? 'estimées' : 'vérifiées'}.</p>
          {meal.manual.items?.map((item, i) => (
            <label key={i} className="field"><span>{item.name} (g) · {item.source}</span>
              <input type="number" min={1} max={3000} defaultValue={item.grams} onBlur={(e) => {
                const grams = Math.min(3000, Math.max(1, Math.round(Number(e.target.value) || item.grams)));
                if (grams !== item.grams) save({ ...logMeal(meal.name, meal.manual!.items!.map((x, n) => (n === i ? { ...x, grams, approx: false } : x)), meal.uid), replaced: meal.replaced });
              }} /></label>
          ))}
        </>
      ) : (
        <>
          <h3>Ingrédients {meal.status === 'eaten' && <small>· valeurs figées à la consommation</small>}</h3>
          <p className="muted">Viandes, féculents et légumes pesés crus ; thon pesé égoutté.</p>
          <ul className="ingredients">
            {detail.map((line, i) => {
              const item = meal.items[i];
              const food = foods[item?.food];
              const swaps = food ? Object.values(foods).filter((f) => f.id !== food.id && f.aisle !== 'Compléments' && sameRole(food.id, f.id) && !foodExcluded(f.id, foods, data.settings)) : [];
              return (
                <li key={`${item?.food}-${i}`}>
                  <div className="ing-name">
                    {editable && swaps.length ? (
                      <select aria-label={`Remplacer ${line.name}`} value={item.food} onChange={(e) => save({ ...meal, items: meal.items.map((x, n) => (n === i ? { ...x, food: e.target.value, qty: convertQty(x.qty, food, foods[e.target.value]) } : x)) })}>
                        <option value={item.food}>{line.name}</option>
                        {swaps.map((f) => <option key={f.id} value={f.id}>Remplacer par : {f.name}</option>)}
                      </select>
                    ) : <span>{line.name}</span>}
                    <small>{fmt(line.kcal)} kcal · P {fmt(line.p, 1)} · G {fmt(line.c, 1)} · L {fmt(line.f, 1)}{food?.source === 'a-verifier' ? ' · à vérifier' : ''}</small>
                  </div>
                  <label className="qty">
                    <input key={line.qty} aria-label={`Quantité de ${line.name}`} inputMode="decimal" disabled={!editable} defaultValue={line.qty}
                      onBlur={(e) => {
                        let v = parseNumber(e.target.value);
                        if (v === undefined || v > 2000) { e.target.value = String(line.qty); return; }
                        if (item.food === 'pdt') {
                          const others = meal.items.reduce((s, x, n) => s + (n !== i && x.food === 'pdt' ? x.qty : 0), 0);
                          if (v + others > data.settings.potatoMax) { v = Math.max(0, data.settings.potatoMax - others); e.target.value = String(v); notify(`Maximum ${data.settings.potatoMax} g de pommes de terre par repas.`); }
                        }
                        if (v !== item.qty) save({ ...meal, items: meal.items.map((x, n) => (n === i ? { ...x, qty: v! } : x)) });
                      }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
                    <em>{unitOf(line.unit, line.qty)}</em>
                  </label>
                </li>
              );
            })}
          </ul>
          <label className="field inline">
            <span><Minus size={14} />Sauce</span>
            <select value={meal.sauce} disabled={!editable} onChange={(e) => changeSauce(e.target.value as SauceId)}>
              {(Object.keys(SAUCES) as SauceId[]).filter((s) => SAUCES[s].items.every((i) => !foodExcluded(i.food, foods, data.settings))).map((s) => <option key={s} value={s}>{SAUCES[s].name}</option>)}
            </select>
          </label>
        </>
      )}
      {recipe && (
        <>
          <p className="muted">Préparation {recipe.prep} min · Cuisson {recipe.cook} min</p>
          <h3>Préparation pas à pas</h3>
          <ol className="steps">{recipe.steps.map((s) => <li key={s}>{s}</li>)}</ol>
          <dl className="alternatives">
            <dt>Économique</dt><dd>{recipe.economic}</dd>
            <dt>Rapide</dt><dd>{recipe.quick}</dd>
            {recipe.airfryer && <><dt>Airfryer</dt><dd>{recipe.airfryer}</dd></>}
          </dl>
          <p className="muted small">Valeurs calculées avec la table CIQUAL 2025 (ANSES). Les étiquettes de tes produits peuvent différer : tu peux les saisir dans Paramètres.</p>
        </>
      )}
    </Sheet>
  );
}

const GROUPS = [['poulet', 'dinde', 'hache', 'steak', 'thon', 'jambon_dinde', 'oeuf'], ['riz', 'pates', 'pain', 'bun', 'tortilla', 'pdt'], ['haricots', 'brocoli'], ['huile'], ['gouda', 'creme', 'mayo'], ['lardons', 'jambon_dinde']];
const sameRole = (a: string, b: string) => GROUPS.some((g) => g.includes(a) && g.includes(b));
/** Remplacement à calories comparables, arrondi à 5 g. */
function convertQty(qty: number, from: { kcal: number; unit: string; gramsPerUnit?: number }, to: { kcal: number; unit: string; gramsPerUnit?: number; id?: string }) {
  const grams = from.unit === 'piece' ? qty * (from.gramsPerUnit ?? 1) : qty;
  const equivalent = (grams * from.kcal) / Math.max(1, to.kcal);
  if (to.unit === 'piece') return Math.max(1, Math.round(equivalent / (to.gramsPerUnit ?? 1)));
  const value = Math.max(5, Math.round(equivalent / 5) * 5);
  return to.id === 'pdt' ? Math.min(300, value) : Math.min(600, value);
}

function SkipAdvice({ date }: { date: ISODate }) {
  const { data, foods, day, updateDay, notify } = useStore();
  const addSnack = () => {
    const used = day(date).extras.map((m) => m.recipeId);
    const snack = RECIPES.find((r) => r.slot === 'snack' && !used.includes(r.id) && recipeAllowed(r, foods, data.settings));
    if (!snack) return notify('Aucune collation compatible avec tes exclusions.');
    updateDay(date, (d) => ({ ...d, extras: [...d.extras, { ...makeMeal(snack, data.settings, foods), uid: uid() }] }));
    notify(`Collation ajoutée : ${snack.name}.`);
  };
  const spread = () => {
    updateDay(date, (d) => {
      const meals = { ...d.meals };
      for (const [slot, m] of Object.entries(meals)) {
        if (m.status !== 'planned' || m.locked) continue;
        meals[slot as Slot] = { ...m, items: m.items.map((i) => (i.role === 'protein' || i.role === 'carb')
          ? { ...i, qty: foods[i.food]?.unit === 'piece' ? i.qty : i.food === 'pdt' ? Math.min(data.settings.potatoMax, i.qty) : Math.round((i.qty * 1.12) / 5) * 5 }
          : i) };
      }
      return { ...d, meals };
    });
    notify('Portions des autres repas augmentées d’environ 10 %.');
  };
  return (
    <div className="note">
      <p>Pas de rattrapage avec une assiette géante. Tu peux répartir un peu sur les autres repas et ajouter une collation.</p>
      <div className="actions"><button type="button" onClick={spread}>Répartir (+12 %)</button><button type="button" onClick={addSnack}>Ajouter une collation</button></div>
    </div>
  );
}

export function AddSheet({ date, onClose }: { date: ISODate; onClose: () => void }) {
  const { data, foods, updateDay, today } = useStore();
  const [form, setForm] = useState({ name: '', quantity: '', kcal: '', p: '', c: '', f: '', estimated: true, eaten: date <= today });
  const [error, setError] = useState('');
  const set = (k: string, v: string | boolean) => setForm((x) => ({ ...x, [k]: v }));
  const add = (meal: Meal) => { updateDay(date, (d) => ({ ...d, extras: [...d.extras, meal] })); onClose(); };
  return (
    <Sheet title="Ajouter" onClose={onClose}>
      <h3>Aliment hors programme</h3>
      <form className="form" onSubmit={(e) => {
        e.preventDefault();
        const kcal = parseNumber(form.kcal), p = parseNumber(form.p);
        if (!form.name.trim() || kcal === undefined || p === undefined) return setError('Indique au minimum le nom, les calories et les protéines.');
        const meal: Meal = {
          uid: uid(), recipeId: null, name: form.name.trim(), items: [], sauce: 'none', locked: false, status: 'planned',
          manual: { quantity: form.quantity.trim(), kcal, p, c: parseNumber(form.c) ?? null, f: parseNumber(form.f) ?? null, estimated: form.estimated },
        };
        add(form.eaten ? setStatus(meal, 'eaten', foods) : meal);
      }}>
        <label className="field wide"><span>Nom</span><input value={form.name} onChange={(e) => set('name', e.target.value)} /></label>
        <label className="field"><span>Quantité</span><input value={form.quantity} placeholder="ex. 1 portion" onChange={(e) => set('quantity', e.target.value)} /></label>
        {([['kcal', 'Calories (kcal)'], ['p', 'Protéines (g)'], ['c', 'Glucides (g, facultatif)'], ['f', 'Lipides (g, facultatif)']] as const).map(([k, label]) => (
          <label className="field" key={k}><span>{label}</span><input inputMode="decimal" value={form[k]} onChange={(e) => set(k, e.target.value)} /></label>
        ))}
        <label className="toggle"><input type="checkbox" checked={form.estimated} onChange={(e) => set('estimated', e.target.checked)} />Valeurs estimées</label>
        {date <= today && <label className="toggle"><input type="checkbox" checked={form.eaten} onChange={(e) => set('eaten', e.target.checked)} />Déjà mangé</label>}
        {error && <p className="error" role="alert">{error}</p>}
        <button type="submit" className="primary wide">Ajouter l’aliment</button>
      </form>
      <h3>Collations facultatives</h3>
      <ul className="pick">
        {RECIPES.filter((r) => r.slot === 'snack' && recipeAllowed(r, foods, data.settings)).map((r) => {
          const meal = makeMeal(r, data.settings, foods);
          const t = mealTotals(meal, foods);
          return <li key={r.id}><button type="button" onClick={() => add(meal)}><Photo id={r.id} className="thumb" /><span><b>{r.name}</b><small>{fmt(t.kcal)} kcal · {fmt(t.p)} g prot.</small></span></button></li>;
        })}
      </ul>
    </Sheet>
  );
}
