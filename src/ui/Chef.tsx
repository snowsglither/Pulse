import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ChefHat, Heart, Send, ThumbsDown, ThumbsUp, Trash2 } from 'lucide-react';
import { addDays, shortDate } from '../core/date';
import { RECIPES, RECIPE_BY_ID, registerRecipes } from '../data/recipes';
import { adaptDish, adaptSteps, alternatives, applyStock, consume, foodFromCiqual, intent, parseStock, RAW_LABEL, readDish, readReplacement, readRequest, recipeCost, remember, substitute, suggest, taste, type Idea, type Request, type StockReading } from '../engine/chef';
import { foodExcluded, recipeAllowed, uid } from '../engine/generator';
import { adaptRest, estimate, itemFromRow, journalMeal, parseMeal, recordMeal, searchCiqual, undoMeal, type CiqualRow, type Draft, type Parsed } from '../engine/journal';
import { itemsTotals, mealTotals } from '../engine/nutrition';
import { CATALOGUE } from './Shopping';
import { useStore } from '../state/store';
import { getMeta } from '../storage/db';
import { SLOT_LABEL, SLOTS, type Appliance, type Meal, type Recipe, type Slot } from '../types';
import { Card, DateSwitch, euro, fmt, go, PageHead, parseNumber, Sheet, Targets, unitOf } from './common';
import { PRESET } from './Goals';
import { asset, Photo } from './visuals';
import { ChefAi } from './ChefAi';

/** Ouvre Chef avec une demande préparée (depuis un repas). */
export function askChef(preset: { text?: string; slot?: Slot; recipe?: string }) {
  sessionStorage.setItem('chefPreset', JSON.stringify(preset));
  go('chef');
}

let table: Promise<CiqualRow[]> | null = null;
const ciqual = () => (table ??= fetch(asset('ciqual.json')).then((r) => (r.ok ? r.json() : Promise.reject(new Error('ciqual')))).catch((e) => { table = null; throw e; }));

const APPLIANCES: [Appliance, string][] = [['plaques', 'Plaques'], ['four', 'Four'], ['airfryer', 'Airfryer'], ['micro-ondes', 'Micro-ondes']];
type View = { kind: 'ideas'; request: Request; ideas: Idea[] } | { kind: 'journal'; parsed: Parsed } | { kind: 'stock'; reading: StockReading } | null;

export function Chef() {
  const store = useStore();
  const { data, foods, today, date, day, updateDay, updateSettings, notify } = store;
  const s = data.settings;
  const [text, setText] = useState('');
  const [view, setView] = useState<View>(null);
  const [slot, setSlot] = useState<Slot>('dinner');
  const [open, setOpen] = useState<Idea | null>(null);
  const [panel, setPanel] = useState<'frigo' | 'favoris' | null>(null);
  const [ai, setAi] = useState<string | null>(null);
  const [adaptable, setAdaptable] = useState(false);

  const result = useRef<HTMLDivElement>(null);
  // sur un petit écran, la réponse arrive sous les boutons : on l'amène à la vue
  useEffect(() => { if (view) result.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, [view?.kind, view?.kind === 'ideas' ? view.request : null]); // eslint-disable-line react-hooks/exhaustive-deps
  const show = (request: Request) => {
    const wanted = { slot: slot, ...request, strict: request.strict };
    const ideas = suggest(wanted, s, foods, today);
    setView({ kind: 'ideas', request: wanted, ideas });
    if (ideas.length) updateSettings((x) => remember(x, ideas.map((i) => i.recipe.id)));
  };
  const readJournal = async (sentence: string) => {
    try { setView({ kind: 'journal', parsed: parseMeal(sentence, await ciqual()) }); }
    catch { notify('La table des aliments n’a pas pu être chargée. Utilise la saisie manuelle dans Nutrition.'); }
  };
  const readStock = async (sentence: string) => {
    try { setView({ kind: 'stock', reading: parseStock(sentence, foods, await ciqual(), today, addDays(today, 2)) }); }
    catch { notify('La table des aliments n’a pas pu être chargée.'); }
  };

  /** Remplacement compris sans IA : appliqué à la recette du créneau choisi. Faux : la demande part au Chef IA. */
  const replace = (sentence: string) => {
    const wanted = readReplacement(sentence, foods);
    if (wanted.appliances) {
      updateSettings((x) => ({ ...x, appliances: [...new Set([...x.appliances.filter((a) => a !== 'four'), ...wanted.appliances!])] }));
      notify('Appareils mis à jour : les consignes n’utiliseront plus le four.');
      return true;
    }
    const { from, to, never } = wanted;
    if (!from) return false;
    if (never && confirm(`Ne plus jamais te proposer « ${foods[from].name} » ? Annuler : seulement cette fois.`)) {
      updateSettings((x) => ({ ...x, excludedFoods: [...new Set([...x.excludedFoods, from])] }));
    }
    const meal = day(date).meals[slot];
    const recipe = meal?.recipeId ? RECIPE_BY_ID[meal.recipeId] : undefined;
    if (!meal || !recipe || !meal.items.some((i) => i.food === from)) {
      notify(`« ${foods[from].name} » n’est pas dans le repas de ce créneau : choisis le bon créneau.`);
      return true;
    }
    const swapped = substitute({ ...recipe, items: meal.items }, from, to && !foodExcluded(to, foods, { ...s, extendedFoods: true }) ? to : null, foods);
    setOpen({ recipe: swapped, cuisine: '', composed: true, missing: [], uses: swapped.items.map((i) => i.food) });
    return true;
  };
  const ask = (e?: FormEvent, preset?: string) => {
    e?.preventDefault();
    const sentence = (preset ?? text).trim();
    if (!sentence) return;
    setAi(null);
    const dish = view?.kind === 'ideas' ? readDish(sentence, foods) : null;
    if (view?.kind === 'ideas' && dish && view.ideas[dish.index]) {
      const old = view.ideas[dish.index];
      const recipe = adaptDish(old.recipe, dish.food, dish.to, s, foods);
      if (dish.gone) updateSettings((x) => ({ ...x, pantry: Object.fromEntries(Object.entries(x.pantry).filter(([id]) => id !== dish.food)) }));
      if (recipe) setView({ ...view, ideas: view.ideas.map((i, n) => (n === dish.index ? { ...i, recipe, composed: true, missing: [], uses: recipe.items.map((x) => x.food) } : i)) });
      const others = view.ideas.filter((i, n) => n !== dish.index && i.recipe.items.some((x) => x.food === dish.food)).length;
      notify(`${recipe ? `Plat ${dish.index + 1} adapté` : `Le plat ${dish.index + 1} ne contient pas « ${foods[dish.food].name} » : il reste tel quel`}.${dish.gone ? ' Retiré du frigo.' : ''}${others ? ` ${others} autre(s) plat(s) en contiennent et n’ont pas été modifiés.` : ''}`);
      setText('');
      return;
    }
    const what = intent(sentence);
    if (what === 'journal') readJournal(sentence);
    else if (what === 'stock') readStock(sentence);
    else if (what === 'cook') show(readRequest(sentence, foods));
    else if (what === 'replace' && replace(sentence)) setText('');
    else if (what === 'goal') {
      const t = sentence.toLowerCase();
      const kind = /masse|bulk/.test(t) ? (/lean/.test(t) ? 'lean-bulk' : 'masse-progressive') : /s[eè]che/.test(t) ? (/mod/.test(t) ? 'seche-moderee' : /agress/.test(t) ? 'seche-agressive' : 'seche-progressive') : /recompo/.test(t) ? 'recomposition' : /maint/.test(t) ? 'maintien' : undefined;
      const months = Number(t.match(/(\d+|trois|six)\s*mois/)?.[1].replace('trois', '3').replace('six', '6'));
      sessionStorage.setItem(PRESET, JSON.stringify({ kind, weeks: months ? Math.round(months * 4.35) : undefined }));
      go('objectifs');
    } else setAi(sentence);
  };

  useEffect(() => {
    let preset: { text?: string; slot?: Slot; recipe?: string } = {};
    try { preset = JSON.parse(sessionStorage.getItem('chefPreset') ?? '{}'); sessionStorage.removeItem('chefPreset'); } catch { /* ignoré */ }
    if (preset.slot) setSlot(preset.slot);
    if (preset.text) setText(preset.text);
    const recipe = preset.recipe ? RECIPE_BY_ID[preset.recipe] : undefined;
    if (recipe) setOpen({ recipe: { ...recipe, items: day(date).meals[preset.slot!]?.items ?? recipe.items }, cuisine: '', composed: false, missing: [], uses: recipe.items.map((i) => i.food) });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const actions: [string, () => void][] = [
    ['Que puis-je cuisiner ?', () => show({ strict: Object.keys(s.pantry).length > 0 })],
    ['Générer un nouveau repas', () => show({})],
    ['J’ai mangé quelque chose', () => { setView(null); setText('J’ai mangé '); document.getElementById('chef-input')?.focus(); }],
    ['Remplacer un ingrédient', () => { const meal = day(date).meals[slot]; const r = meal?.recipeId ? RECIPE_BY_ID[meal.recipeId] : undefined; if (!meal || !r) return notify('Choisis d’abord un repas prévu avec une recette.'); setOpen({ recipe: { ...r, items: meal.items }, cuisine: '', composed: false, missing: [], uses: meal.items.map((i) => i.food) }); }],
    ['Adapter mon menu', () => {
      const { day: next, change } = adaptRest(day(date), s.daily.kcal, foods);
      if (!change) return notify('Le reste de la journée correspond déjà à ton objectif : rien à changer.');
      updateDay(date, () => next);
      notify(`Portions des repas restants ${change > 0 ? 'augmentées' : 'réduites'} d’environ ${fmt(Math.abs(change))} kcal.`);
    }],
    ['Mon frigo', () => setPanel('frigo')],
    ['Mes recettes favorites', () => setPanel('favoris')],
    ['Préparer mes courses', () => go('courses')],
  ];

  /** Ajoute la recette au programme ; un repas déjà consommé n'est jamais écrasé. */
  const plan = (recipe: Recipe) => {
    const existing = day(date).meals[slot];
    if (existing?.status === 'eaten') return notify('Ce repas est déjà consommé : choisis un autre créneau.');
    if (existing?.locked && !confirm('Ce repas est verrouillé. Le remplacer quand même ?')) return;
    const known = RECIPE_BY_ID[recipe.id] ? null : { ...recipe, slot };
    if (known) { registerRecipes([known]); updateSettings((x) => ({ ...x, recipes: [...x.recipes.filter((r) => r.id !== known.id), known].slice(-60) })); }
    const meal: Meal = { uid: uid(), recipeId: recipe.id, name: recipe.name, sauce: 'none', locked: true, status: 'planned', items: recipe.items };
    updateDay(date, (d) => ({ ...d, meals: { ...d.meals, [slot]: meal } }));
    notify(`Ajouté au ${SLOT_LABEL[slot].toLowerCase()} du ${shortDate(date)}.`);
    setOpen(null);
  };
  const save = (idea: Idea, value: 'like' | 'dislike' | 'redo' | 'never') => {
    if (!RECIPE_BY_ID[idea.recipe.id]) registerRecipes([idea.recipe]);
    updateSettings((x) => taste(x, idea.recipe, value));
    if (value === 'never') { setView((v) => (v?.kind === 'ideas' ? { ...v, ideas: v.ideas.filter((i) => i.recipe.id !== idea.recipe.id) } : v)); setOpen(null); }
    notify(value === 'never' ? 'Ce plat ne sera plus proposé.' : value === 'dislike' ? 'Noté : ce plat passera après les autres.' : value === 'redo' ? 'Noté : à refaire bientôt.' : 'Ajouté à tes favoris.');
  };

  const logged = SLOTS.flatMap((k) => (day(date).meals[k]?.manual ? [{ meal: day(date).meals[k]!, slot: k as string }] : []))
    .concat(day(date).extras.filter((m) => m.manual?.items).map((m) => ({ meal: m, slot: '' })));

  return (
    <div>
      <PageHead title="Chef"><DateSwitch date={date} /></PageHead>
      <Targets />
      <Card title={<><ChefHat size={18} />Qu’est-ce qu’on fait ?</>}>
        <div className="chips chef-actions">{actions.map(([label, run]) => <button type="button" className="chip" key={label} onClick={run}>{label}</button>)}
          <button type="button" className="chip" onClick={() => show({ surprise: true, count: 1 })}>Surprends-moi</button></div>
        <form className="row" onSubmit={ask}>
          <label className="field"><span>Ta demande (concerne le {shortDate(date)})</span><input id="chef-input" value={text} maxLength={500} placeholder="J’ai du poulet, du riz et des œufs" onChange={(e) => setText(e.target.value)} /></label>
          <button type="submit" className="primary" disabled={!text.trim()} aria-label="Envoyer au Chef"><Send size={18} /></button>
        </form>
        <label className="field inline"><span>Créneau</span><select value={slot} onChange={(e) => setSlot(e.target.value as Slot)}>{SLOTS.map((k) => <option key={k} value={k}>{SLOT_LABEL[k]}</option>)}</select></label>
        <p className="muted small">Recettes, frigo et journal fonctionnent sans IA et hors connexion.</p>
      </Card>

      {ai && <ChefAi message={ai} date={date} slot={slot} ideas={view?.kind === 'ideas' ? view.ideas.map((i) => i.recipe) : []} onDone={() => setAi(null)} />}

      <div ref={result} />
      {view?.kind === 'ideas' && (
        <Card title={view.request.strict ? 'Avec ce que tu as' : 'Propositions'}
          action={<button type="button" className="link" onClick={() => show({ ...view.request, surprise: true })}>D’autres idées</button>}>
          {!view.ideas.length && <p className="note">{view.request.strict ? 'Impossible avec le stock seul : ajoute des aliments au frigo, ou demande sans « seulement ».' : 'Aucune recette compatible avec tes exclusions.'}</p>}
          <ul className="pick">{view.ideas.map((idea) => {
            const t = itemsTotals(idea.recipe.items, foods);
            return (
              <li key={idea.recipe.id}><button type="button" onClick={() => setOpen(idea)}>
                <Photo id={idea.recipe.id} className="thumb" />
                <span><b>{idea.recipe.name}</b><small>{fmt(t.kcal)} kcal · {fmt(t.p)} g prot. · {idea.recipe.prep + idea.recipe.cook} min{idea.cuisine ? ` · cuisine ${idea.cuisine}` : ''}{idea.missing.length ? ` · il manque : ${idea.missing.map((m) => foods[m.food]?.name).join(', ')}` : Object.keys(s.pantry).length ? ' · tout est là' : ''}</small></span>
              </button></li>
            );
          })}</ul>
        </Card>
      )}
      {view?.kind === 'journal' && <JournalDraft key={view.parsed.items.map((i) => i.code + i.grams).join()} parsed={view.parsed} slot={slot} onClose={() => { setView(null); setText(''); setAdaptable(true); }} onCancel={() => setView(null)} />}
      {view?.kind === 'stock' && <StockDraft reading={view.reading} onClose={() => { setView(null); setText(''); }} />}

      {(logged.length > 0 || adaptable) && (
        <Card title="Noté dans le journal">
          {logged.map(({ meal, slot: k }) => (
            <div key={meal.uid} className="row between">
              <span><b>{meal.name}</b><small className="muted"> {k ? SLOT_LABEL[k as Slot] : 'en plus'} · {fmt(mealTotals(meal, foods).kcal)} kcal{meal.manual?.estimated ? ' (estimation)' : ''}{meal.replaced ? ` · remplace « ${meal.replaced.name} »` : ''}</small></span>
              <button type="button" onClick={() => { updateDay(date, (d) => undoMeal(d, meal.uid)); notify(meal.replaced ? 'Annulé : le repas prévu est revenu.' : 'Enregistrement annulé.'); }}>Annuler</button>
            </div>
          ))}
          <button type="button" className="link" onClick={() => go('nutrition')}>Corriger les quantités dans Nutrition</button>
        </Card>
      )}

      {open && <IdeaSheet idea={open} onClose={() => setOpen(null)} onPlan={plan} onTaste={save} onChange={(recipe) => setOpen({ ...open, recipe, composed: true, missing: [], uses: recipe.items.map((i) => i.food) })} />}
      {panel === 'frigo' && <Fridge onClose={() => setPanel(null)} />}
      {panel === 'favoris' && (
        <Sheet title="Mes recettes favorites" onClose={() => setPanel(null)}>
          {!s.favorites.length && <p className="muted">Aucune pour le moment : touche « J’aime » sur une recette.</p>}
          <ul className="pick">{s.favorites.flatMap((id) => (RECIPE_BY_ID[id] && recipeAllowed(RECIPE_BY_ID[id], foods, { ...s, extendedFoods: true }) ? [RECIPE_BY_ID[id]] : [])).map((r) => (
            <li key={r.id}><button type="button" onClick={() => { setPanel(null); setOpen({ recipe: r, cuisine: '', composed: false, missing: [], uses: r.items.map((i) => i.food) }); }}>
              <Photo id={r.id} className="thumb" /><span><b>{r.name}</b><small>{r.prep + r.cook} min{s.tastes[r.id] === 'redo' ? ' · à refaire' : ''}</small></span></button></li>
          ))}</ul>
        </Sheet>
      )}
    </div>
  );
}

function IdeaSheet({ idea, onClose, onPlan, onTaste, onChange }: {
  idea: Idea; onClose: () => void; onPlan: (r: Recipe) => void; onTaste: (i: Idea, v: 'like' | 'dislike' | 'redo' | 'never') => void; onChange: (r: Recipe) => void;
}) {
  const { data, foods, today, updateSettings, notify } = useStore();
  const s = data.settings;
  const r = idea.recipe;
  const t = itemsTotals(r.items, foods);
  const cost = recipeCost(r.items, [...s.customPrices, ...CATALOGUE], today);
  const [swap, setSwap] = useState<string | null>(null);
  const prepared = () => {
    if (!confirm('Retirer les quantités de cette recette de ton frigo ?')) return;
    updateSettings((x) => consume(x, r.items));
    notify('Stock mis à jour.');
  };
  return (
    <Sheet title={r.name} onClose={onClose}>
      <figure className="hero-photo"><Photo id={r.id} sizes="(max-width: 700px) 100vw, 620px" eager /></figure>
      <div className="macro-chips">
        <span><b>{fmt(t.kcal)}</b>kcal</span><span className="p"><b>{fmt(t.p)} g</b>protéines</span><span className="c"><b>{fmt(t.c)} g</b>glucides</span>
        <span className="f"><b>{fmt(t.f)} g</b>lipides</span><span><b>{t.fibPartial ? '≥ ' : ''}{fmt(t.fib)} g</b>fibres</span>
      </div>
      <p className="muted small">Préparation {r.prep} min · cuisson {r.cook} min · {cost ? `${cost.complete ? 'coût estimé' : 'au moins'} ${euro(cost.cost)}` : 'prix à vérifier'}</p>
      <div className="actions">
        <button type="button" className="primary" onClick={() => onPlan(r)}>Ajouter à mon programme</button>
        <button type="button" aria-pressed={s.tastes[r.id] === 'like'} onClick={() => onTaste(idea, 'like')}><ThumbsUp size={16} />J’aime</button>
        <button type="button" aria-pressed={s.tastes[r.id] === 'dislike'} onClick={() => onTaste(idea, 'dislike')}><ThumbsDown size={16} />Je n’aime pas</button>
        <button type="button" aria-pressed={s.tastes[r.id] === 'redo'} onClick={() => onTaste(idea, 'redo')}><Heart size={16} />À refaire</button>
        <button type="button" onClick={() => onTaste(idea, 'never')}>Ne plus proposer</button>
        <button type="button" onClick={prepared}>J’ai préparé ce plat</button>
        <button type="button" onClick={() => { updateSettings((x) => ({ ...x, shoppingExtras: [...x.shoppingExtras, ...r.items.map((i) => ({ food: i.food, qty: i.qty }))] })); notify('Ajouté à tes courses (le stock est déduit).'); }}>Ajouter aux courses</button>
      </div>
      <h3>Ingrédients</h3>
      <p className="muted small">{RAW_LABEL}</p>
      <ul className="ingredients">{r.items.map((i) => {
        const food = foods[i.food];
        if (!food) return null;
        return (
          <li key={i.food}>
            <div className="ing-name"><span>{food.name}</span><small>{(s.pantry[i.food] ?? 0) >= i.qty ? 'dans ton frigo' : s.pantry[i.food] ? `il en manque ${fmt(i.qty - s.pantry[i.food])}` : 'à acheter'}</small>
              <button type="button" className="link" onClick={() => setSwap(swap === i.food ? null : i.food)}>Remplacer</button></div>
            <b>{fmt(i.qty)} {unitOf(food.unit, i.qty)}</b>
          </li>
        );
      })}</ul>
      {swap && foods[swap] && (
        <div className="note">
          <p>Remplacer « {foods[swap].name} » :</p>
          <div className="chips">
            {alternatives(swap, foods, s).slice(0, 8).map((f) => <button type="button" className="chip" key={f.id} onClick={() => { onChange(substitute(r, swap, f.id, foods)); setSwap(null); }}>{f.name}{s.pantry[f.id] ? ' ✓' : ''}</button>)}
            <button type="button" className="chip" onClick={() => { onChange(substitute(r, swap, null, foods)); setSwap(null); }}>Sans, pour cette fois</button>
          </div>
          <button type="button" className="danger" onClick={() => {
            if (!confirm(`Ne plus jamais te proposer « ${foods[swap].name} » ?`)) return;
            updateSettings((x) => ({ ...x, excludedFoods: [...new Set([...x.excludedFoods, swap])] }));
            onChange(substitute(r, swap, null, foods)); setSwap(null); notify('Exclu de toutes les propositions. Réglable dans Paramètres.');
          }}>Je n’en mange jamais</button>
        </div>
      )}
      <h3>Préparation</h3>
      <ol className="steps">{adaptSteps(r, s.appliances).map((step) => <li key={step}>{step}</li>)}</ol>
      <dl className="alternatives"><dt>Économique</dt><dd>{r.economic}</dd><dt>Rapide</dt><dd>{r.quick}</dd></dl>
      <p className="muted small">Valeurs calculées avec la table CIQUAL 2025 (ANSES){idea.composed ? '. Plat composé par PULSE : goûte et ajuste l’assaisonnement' : ''}.</p>
    </Sheet>
  );
}

function JournalDraft({ parsed, slot, onClose, onCancel }: { parsed: Parsed; slot: Slot; onClose: () => void; onCancel: () => void }) {
  const { foods, date, today, day, updateDay, notify } = useStore();
  const [items, setItems] = useState<Draft[]>(parsed.items);
  const [where, setWhere] = useState<Slot | ''>(day(date).meals[slot]?.status === 'planned' ? slot : '');
  const [rows, setRows] = useState<CiqualRow[]>([]);
  useEffect(() => { ciqual().then(setRows).catch(() => {}); }, []);
  const total = estimate(items);
  const change = (n: number, patch: Partial<Draft>) => setItems(items.map((x, k) => (k === n ? { ...x, ...patch } : x)));
  const confirmLog = () => {
    const meal = journalMeal(items.map((i) => i.text || i.name).join(', ').slice(0, 80), items);
    updateDay(date, (d) => recordMeal(d, meal, where || null));
    notify('Repas enregistré.');
    onClose();
  };
  if (date > today) return <Card title="Journal"><p className="note">On ne note pas un repas à une date future : reviens à aujourd’hui.</p><button type="button" onClick={onCancel}>Fermer</button></Card>;
  return (
    <Card title="À confirmer avant d’enregistrer">
      {parsed.notes.map((n) => <p key={n} className="note">{n}</p>)}
      {parsed.unknown.length > 0 && <p className="note">Non reconnu, donc non compté : {parsed.unknown.join(', ')}. Précise l’aliment, ou saisis ses valeurs dans Nutrition → Ajouter.</p>}
      {items.map((item, n) => (
        <div key={`${item.text}-${n}`} className="row draft">
          <label className="field"><span>{item.text || 'Aliment'}{item.approx ? ' · quantité estimée' : ''}</span>
            <select value={item.code} onChange={(e) => { const row = rows.find((r) => r[0] === e.target.value); if (row) change(n, itemFromRow(row)); }}>
              {item.choices.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
            </select></label>
          <label className="field small-field"><span>{item.unit === 'ml' ? 'ml' : 'g'}</span>
            <input inputMode="decimal" aria-label={`Quantité : ${item.text}`} defaultValue={item.grams} onBlur={(e) => { const v = parseNumber(e.target.value); if (v && v <= 3000 && v !== item.grams) change(n, { grams: v, approx: false }); }} /></label>
          <button type="button" className="icon" aria-label={`Retirer ${item.text}`} onClick={() => setItems(items.filter((_, k) => k !== n))}><Trash2 size={16} /></button>
        </div>
      ))}
      {items.length > 0 && (
        <>
          <p><b>{fmt(total.kcal)} kcal · {fmt(total.p)} g de protéines</b>{total.low !== total.high && <span className="muted"> · estimation, probablement entre {fmt(total.low)} et {fmt(total.high)} kcal</span>}</p>
          {items.some((i) => i.approx) && <p className="muted small">Portions supposées, faute de quantité : {items.filter((i) => i.approx).map((i) => `${i.text || i.name} ${fmt(i.grams)} ${i.unit} (portion usuelle choisie par PULSE)`).join(' ; ')}.</p>}
          {total.ask.length > 0 && <p className="muted small">Si tu peux, précise la quantité de : {total.ask.join(', ')}.</p>}
          <label className="field"><span>Enregistrer comme</span><select value={where} onChange={(e) => setWhere(e.target.value as Slot | '')}>
            <option value="">En plus des repas prévus</option>
            {SLOTS.filter((k) => day(date).meals[k]?.status !== 'eaten').map((k) => <option key={k} value={k}>À la place du {SLOT_LABEL[k].toLowerCase()}{day(date).meals[k] ? ` (${day(date).meals[k]!.name})` : ''}</option>)}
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

const label = (op: string) => (op === 'remove' ? 'Retirer' : op === 'set' ? 'Il reste' : 'Ajouter');
function StockDraft({ reading, onClose }: { reading: StockReading; onClose: () => void }) {
  const { data, foods, updateSettings, notify } = useStore();
  const table = { ...foods, ...Object.fromEntries(reading.added.map((f) => [f.id, f])) };
  const [changes, setChanges] = useState(reading.changes);
  const accept = () => {
    updateSettings((x) => applyStock({ ...x, myFoods: [...x.myFoods, ...reading.added.filter((f) => !x.myFoods.some((o) => o.id === f.id))] }, changes));
    notify('Frigo mis à jour.');
    onClose();
  };
  const incomplete = changes.some((c) => c.op !== 'remove' && c.qty == null && data.settings.pantry[c.food] == null);
  return (
    <Card title="Mise à jour du frigo">
      {reading.unknown.length > 0 && <p className="note">Non reconnu : {reading.unknown.join(', ')}.</p>}
      {changes.map((c, n) => (
        <div key={c.food} className="row draft">
          <span><b>{label(c.op)} : {table[c.food]?.name}</b>{c.expires && <small className="muted"> · à utiliser avant le {shortDate(c.expires)}</small>}</span>
          {c.op !== 'remove' && <label className="field small-field"><span>{unitOf(table[c.food]?.unit ?? 'g')}</span>
            <input inputMode="decimal" aria-label={`Quantité : ${table[c.food]?.name}`} defaultValue={c.qty ?? ''} placeholder="?" onChange={(e) => setChanges(changes.map((x, k) => (k === n ? { ...x, qty: parseNumber(e.target.value) } : x)))} /></label>}
        </div>
      ))}
      {incomplete && <p className="muted small">Indique la quantité : sans elle, je ne peux pas savoir si tu en as assez.</p>}
      <div className="actions">
        <button type="button" className="primary" disabled={!changes.length || incomplete} onClick={accept}>Confirmer</button>
        <button type="button" onClick={onClose}>Annuler</button>
      </div>
    </Card>
  );
}

function Fridge({ onClose }: { onClose: () => void }) {
  const { data, foods, today, updateSettings, notify } = useStore();
  const s = data.settings;
  const [food, setFood] = useState('');
  const [qty, setQty] = useState('');
  const [query, setQuery] = useState('');
  const [rows, setRows] = useState<CiqualRow[]>([]);
  useEffect(() => { ciqual().then(setRows).catch(() => {}); }, []);
  const usable = Object.values(foods).filter((f) => !foodExcluded(f.id, foods, { ...s, extendedFoods: true })).sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  const stock = Object.keys(s.pantry).filter((id) => foods[id]).sort((a, b) => (s.pantryExpiry[a] ?? '9999').localeCompare(s.pantryExpiry[b] ?? '9999') || foods[a].name.localeCompare(foods[b].name, 'fr'));
  const add = (e: FormEvent) => {
    e.preventDefault();
    const amount = parseNumber(qty);
    if (!food || !amount) return notify('Choisis un aliment et une quantité.');
    updateSettings((x) => applyStock(x, [{ op: 'add', food, qty: amount }]));
    setFood(''); setQty('');
  };
  return (
    <Sheet title="Mon frigo" onClose={onClose}>
      <form className="form" onSubmit={add}>
        <label className="field"><span>Aliment</span><select value={food} onChange={(e) => setFood(e.target.value)}><option value="">—</option>{usable.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
        <label className="field"><span>Quantité{food ? ` (${unitOf(foods[food].unit)})` : ''}</span><input inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} /></label>
        <button type="submit" className="primary">Ajouter</button>
      </form>
      <label className="field"><span>Autre aliment (table CIQUAL)</span><input value={query} placeholder="ex. champignon" onChange={(e) => setQuery(e.target.value)} /></label>
      {query.trim().length > 2 && <div className="chips">{searchCiqual(rows, query, 6).map((row) => (
        <button type="button" className="chip" key={row[0]} onClick={() => { const next = foodFromCiqual(row); updateSettings((x) => ({ ...x, myFoods: [...x.myFoods.filter((f) => f.id !== next.id), next] })); setFood(next.id); setQuery(''); }}>{row[1]}</button>
      ))}</div>}
      {!stock.length && <p className="muted">Ton frigo est vide. Ajoute des aliments ici, ou écris « J’ai acheté 1 kg de poulet ».</p>}
      {stock.map((id) => (
        <div key={id} className="row draft">
          <span><b>{foods[id].name}</b>{s.pantryExpiry[id] && <small className={s.pantryExpiry[id] < today ? 'error' : 'muted'}> {s.pantryExpiry[id] < today ? 'date dépassée' : `avant le ${shortDate(s.pantryExpiry[id])}`}</small>}</span>
          <label className="field small-field"><span>{unitOf(foods[id].unit)}</span><input key={s.pantry[id]} inputMode="decimal" aria-label={`Stock : ${foods[id].name}`} defaultValue={s.pantry[id]}
            onBlur={(e) => { const v = parseNumber(e.target.value); if (v != null && v !== s.pantry[id]) updateSettings((x) => applyStock(x, [{ op: 'set', food: id, qty: v }])); }} /></label>
          <label className="field small-field"><span>Limite</span><input type="date" aria-label={`Date limite : ${foods[id].name}`} value={s.pantryExpiry[id] ?? ''} onChange={(e) => updateSettings((x) => { const next = { ...x.pantryExpiry }; if (e.target.value) next[id] = e.target.value as typeof today; else delete next[id]; return { ...x, pantryExpiry: next }; })} /></label>
          <button type="button" className="icon" aria-label={`Retirer ${foods[id].name}`} onClick={() => updateSettings((x) => applyStock(x, [{ op: 'remove', food: id }]))}><Trash2 size={16} /></button>
        </div>
      ))}
      <h3>Mes appareils de cuisson</h3>
      <div className="chips">{APPLIANCES.map(([id, name]) => <button type="button" key={id} className={`chip ${s.appliances.includes(id) ? 'on' : ''}`} aria-pressed={s.appliances.includes(id)}
        onClick={() => updateSettings((x) => ({ ...x, appliances: x.appliances.includes(id) ? x.appliances.filter((a) => a !== id) : [...x.appliances, id] }))}>{name}</button>)}</div>
    </Sheet>
  );
}
