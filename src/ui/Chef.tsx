import { askedDuration } from '../engine/goals';
import { half, remove, type Change } from '../engine/chefActions';
import { momentAllows, prefOf, withPref } from '../engine/moments';
import { ownFoods } from '../engine/myfoods';
import { fromIdea, fromModel, propose, understand, type Ask, type Idea as ModelIdea, type Proposal } from '../engine/understand';
import { invoke } from '../sync/account';
import { useAiStatus } from './Coach';
import { AdaptPrompt, ciqual, JournalDraft } from './journalUi';
import { ProposalCard } from './Proposal';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ChefHat, Heart, Send, ThumbsDown, ThumbsUp, Trash2 } from 'lucide-react';
import { addDays, range, shortDate, type ISODate } from '../core/date';
import { RECIPES, RECIPE_BY_ID, registerRecipes, SAUCES } from '../data/recipes';
import { adaptDish, adaptSteps, alternatives, applyStock, consume, foodFromCiqual, parseStock, readRequest, RAW_LABEL, readDish, readReplacement, recipeCost, remember, substitute, suggest, taste, type Idea, type Request, type StockReading } from '../engine/chef';
import { foodExcluded, isMedical, recipeAllowed, uid } from '../engine/generator';
import { adaptRest, parseMeal, recordMeal, searchCiqual, undoMeal, type CiqualRow, type Parsed } from '../engine/journal';
import { itemsTotals, mealTotals, setStatus } from '../engine/nutrition';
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

const APPLIANCES: [Appliance, string][] = [['plaques', 'Plaques'], ['four', 'Four'], ['airfryer', 'Airfryer'], ['micro-ondes', 'Micro-ondes']];
type View = { kind: 'ideas'; request: Request; ideas: Idea[] } | { kind: 'journal'; parsed: Parsed; date: ISODate; slot: Slot | null } | { kind: 'stock'; reading: StockReading; gone: string[] }
  | { kind: 'proposal'; ask: Ask; proposal: Proposal; skip: string[] } | { kind: 'change'; date: ISODate; change: Change } | { kind: 'pref'; ask: Ask } | { kind: 'sauce'; date: ISODate; slot: Slot } | { kind: 'note'; text: string } | null;

export function Chef() {
  const store = useStore();
  const { data, foods, today, date, day, updateDay, updateSettings, notify, setDate, regenerate } = store;
  const s = data.settings;
  const [text, setText] = useState('');
  const [view, setView] = useState<View>(null);
  const [slot, setSlot] = useState<Slot>(() => { const h = new Date().getHours(); return h < 10 ? 'breakfast' : h < 15 ? 'lunch' : 'dinner'; });
  const [open, setOpen] = useState<Idea | null>(null);
  const [panel, setPanel] = useState<'frigo' | 'favoris' | null>(null);
  const [ai, setAi] = useState<string | null>(null);
  const [adaptable, setAdaptable] = useState(false);

  const [status, readStatus] = useAiStatus();
  const aiOn = !!(status?.enabled && status.consent && navigator.onLine);
  const [reading, setReading] = useState(false);
  const [readBy, setReadBy] = useState('');
  const result = useRef<HTMLDivElement>(null);
  // sur un petit écran, la réponse arrive sous les boutons : on l'amène à la vue
  useEffect(() => { if (view) result.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, [view?.kind, view?.kind === 'ideas' ? view.request : null, view?.kind === 'proposal' ? view.proposal.recipe.id : null]); // eslint-disable-line react-hooks/exhaustive-deps
  const show = (request: Request) => {
    const wanted = { slot: slot, ...request, strict: request.strict };
    const ideas = suggest(wanted, s, foods, today);
    setView({ kind: 'ideas', request: wanted, ideas });
    if (ideas.length) updateSettings((x) => remember(x, ideas.map((i) => i.recipe.id)));
  };
  const readJournal = async (sentence: string, when: ISODate, where: Slot | null) => {
    try { setView({ kind: 'journal', parsed: parseMeal(sentence, await ciqual(), ownFoods(s, foods)), date: when, slot: where }); }
    catch { notify('La table des aliments n’a pas pu être chargée. Utilise la saisie manuelle dans Nutrition.'); }
  };
  const readStock = async (sentence: string, gone: string[]) => {
    try { setView({ kind: 'stock', reading: parseStock(sentence, foods, await ciqual(), today, addDays(today, 2)), gone }); }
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
    void interpret(sentence);
  };
  /** Avec le Chef IA activé, le modèle lit la phrase ; s'il ne répond pas, les règles locales prennent le relais. */
  const interpret = async (sentence: string) => {
    const local = understand(sentence, foods, today);
    setReadBy('');
    if (!aiOn) return handle(sentence, local);
    setReading(true);
    try {
      const allowed = Object.values(foods).filter((f) => !foodExcluded(f.id, foods, { ...s, extendedFoods: true })).map((f) => f.id);
      const answer = await invoke<{ compris: unknown }>('coach', { task: 'comprendre', message: sentence, context: { aujourdhui: today, aliments: allowed } });
      const read = fromModel(answer.compris, local, foods, today);
      setReadBy(read ? 'Demande comprise par Gemma.' : 'Réponse de Gemma illisible : demande comprise sans IA.');
      handle(sentence, read?.ask ?? local, read?.idea);
    } catch {
      setReadBy('Gemma indisponible : demande comprise sans IA.');
      handle(sentence, local);
    } finally { setReading(false); readStatus(); }
  };
  const cook = (request: Ask, skip: string[] = [], idea?: ModelIdea) => {
    const asked = request.options.flatMap((o) => o.foods);
    const barred = asked.filter((f) => foods[f] && foodExcluded(f, foods, { ...s, extendedFoods: true }));
    // un aliment exclu n'est ni proposé ni soumis à validation
    if (barred.length && request.options.every((o) => o.foods.some((f) => barred.includes(f)))) {
      const medical = barred.filter((f) => isMedical(f, foods, s));
      return setView({ kind: 'note', text: `${barred.map((f) => foods[f].name).join(', ')} : ${medical.length ? 'contraire à tes restrictions médicales, je ne le propose pas.' : 'tu l’as exclu de tes préférences. Retire l’exclusion dans Paramètres si tu as changé d’avis.'}` });
    }
    const world = { settings: s, foods, days: data.days, today };
    const proposal = (idea && fromIdea(idea, request, world)) || propose(request, world, skip);
    if (!proposal) {
      if (skip.length) return cook(request);
      return setView({ kind: 'note', text: 'Aucune recette ne respecte à la fois ta demande, tes exclusions et tes préférences. Retire un critère, ou demande au Chef IA.' });
    }
    setView({ kind: 'proposal', ask: request, proposal, skip });
    updateSettings((x) => remember(x, [proposal.recipe.id]));
  };
  const handle = (sentence: string, read: Ask, idea?: ModelIdea) => {
    const request = { ...read, date: read.date === today && date >= today && read.kind === 'cook' ? date : read.date, slot: read.slot ?? (read.kind === 'cook' ? slot : undefined) };
    const meals = request.slot && request.slot !== 'snack' ? request.slot : null;
    const record = day(request.date);
    if (request.kind === 'goal') {
      const t = sentence.toLowerCase();
      const kind = /masse|bulk/.test(t) ? (/lean/.test(t) ? 'lean-bulk' : 'masse-progressive') : /s[eè]che/.test(t) ? (/mod/.test(t) ? 'seche-moderee' : /agress/.test(t) ? 'seche-agressive' : 'seche-progressive') : /recompo/.test(t) ? 'recomposition' : /maint/.test(t) ? 'maintien' : undefined;
      sessionStorage.setItem(PRESET, JSON.stringify({ kind, ...askedDuration(sentence) }));
      return go('objectifs');
    }
    if (request.kind === 'cook') {
      // plusieurs plats demandés, ou « seulement avec ce que j'ai » : la liste à comparer
      const listed = readRequest(sentence, foods);
      if ((listed.count ?? 1) > 1 || listed.strict) return show({ ...listed, slot: meals ?? slot });
      cook(request, [], idea);
      if (request.unknown.length) notify(`Je ne connais pas « ${request.unknown.join(', ')} » dans le catalogue : la proposition n’en tient pas compte.`);
      return;
    }
    if (request.kind === 'journal') return void readJournal(sentence, request.date, request.slot === 'snack' ? null : meals ?? slot);
    if (request.kind === 'forgot') return void readJournal(sentence.replace(/^.*?(compter|noter|ajouter|mettre)/i, ''), request.date, null);
    if (request.kind === 'stock') return void readStock(sentence, request.refused);
    if (request.kind === 'replace') { if (replace(sentence)) setText(''); else setAi(sentence); return; }
    if (request.kind === 'half' || request.kind === 'remove') {
      const change = request.kind === 'half' ? half(record, foods, meals ?? undefined) : remove(record, sentence, foods, meals ?? undefined);
      return setView(change ? { kind: 'change', date: request.date, change } : { kind: 'note', text: 'Je ne trouve pas ce repas dans le journal de ce jour.' });
    }
    if (request.kind === 'pref') return setView({ kind: 'pref', ask: request });
    if (request.kind === 'sauce') {
      const where = meals ?? (day(date).meals[slot] ? slot : SLOTS.find((k) => day(date).meals[k]?.status === 'planned'));
      return setView(where && day(date).meals[where]?.status === 'planned' ? { kind: 'sauce', date, slot: where } : { kind: 'note', text: 'Aucun repas prévu à ce créneau dont je puisse changer la sauce.' });
    }
    if (request.kind === 'same') {
      const where = meals ?? slot;
      const before = day(addDays(today, -1)).meals[where];
      if (!before) return setView({ kind: 'note', text: `Je n’ai pas de ${SLOT_LABEL[where].toLowerCase()} enregistré hier.` });
      if (before.manual?.items) return setView({ kind: 'journal', date, slot: where, parsed: { unknown: [], notes: ['Même repas qu’hier.'], items: before.manual.items.map((i) => ({ ...i, text: i.name, choices: [], code: '', unit: 'g' as const })) } });
      const known = before.recipeId ? RECIPE_BY_ID[before.recipeId] : undefined;
      const recipe: Recipe = known ? { ...known, items: before.items, slot: where } : { id: `chef-hier-${where}`, name: before.name, slot: where, protein: '', prep: 0, cook: 0, items: before.items, sauce: 'none', steps: [], economic: '', quick: '' };
      return setView({ kind: 'proposal', ask: request, skip: [], proposal: { recipe, slot: where, date, why: ['Comme hier, à ta demande : exception à la règle de variété.'], newFoods: [], composed: false, option: 0 } });
    }
    setAi(sentence);
  };

  const accept = (ids: string[]) => {
    if (!ids.length) return true;
    if (!confirm(`Ajouter à ton alimentation : ${ids.map((id) => foods[id].name).join(', ')} ?`)) return false;
    updateSettings((x) => ({ ...x, acceptedFoods: [...new Set([...x.acceptedFoods, ...ids])] }));
    return true;
  };
  const useProposal = (p: Proposal, eaten: boolean) => {
    const existing = p.slot === 'snack' ? undefined : day(p.date).meals[p.slot];
    if (existing?.status === 'eaten') return notify('Ce repas est déjà noté comme consommé : choisis un autre créneau.');
    if (!eaten && existing?.locked && !confirm('Ce repas est verrouillé. Le remplacer quand même ?')) return;
    if (!accept(p.newFoods)) return;
    const known = RECIPE_BY_ID[p.recipe.id] ? null : p.recipe;
    if (known) { registerRecipes([known]); updateSettings((x) => ({ ...x, recipes: [...x.recipes.filter((r) => r.id !== known.id), known].slice(-60) })); }
    const meal: Meal = { uid: uid(), recipeId: p.recipe.id, name: p.recipe.name, sauce: 'none', locked: !eaten, status: 'planned', items: p.recipe.items };
    updateDay(p.date, (d) => {
      if (p.slot === 'snack') return { ...d, extras: [...d.extras, eaten ? setStatus(meal, 'eaten', foods) : meal] };
      // mangé à la place d'un autre plat : le prévu est gardé pour comparer, jamais additionné
      if (eaten) return recordMeal(d, existing && existing.recipeId === meal.recipeId ? setStatus({ ...meal, uid: existing.uid }, 'eaten', foods) : setStatus(meal, 'eaten', foods), p.slot);
      return { ...d, meals: { ...d.meals, [p.slot]: meal } };
    });
    notify(eaten ? 'Enregistré dans ton journal.' : `Ajouté au ${SLOT_LABEL[p.slot].toLowerCase()} du ${shortDate(p.date)}.`);
    if (eaten) setAdaptable(true);
    setView(null); setText('');
  };
  const savePref = (request: Ask) => {
    const pref = request.pref!;
    const next = withPref(s, pref.slot, pref);
    updateSettings((x) => withPref(x, pref.slot, pref));
    const dates = range(today, addDays(today, 13)).filter((d) => data.days[d]);
    if (pref.slot !== 'snack' && dates.length && confirm('Remplacer aussi les repas déjà prévus sur 14 jours qui ne suivent pas cette préférence ? Les repas consommés ou verrouillés restent.')) {
      regenerate(dates, (meal, _d, k) => k === pref.slot && !momentAllows(meal.items, pref.slot, next));
    }
    notify('Préférence mémorisée.');
    setView(null); setText('');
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
          <button type="submit" className="primary" disabled={!text.trim() || reading} aria-label="Envoyer au Chef"><Send size={18} /></button>
        </form>
        <label className="field inline"><span>Créneau</span><select value={slot} onChange={(e) => setSlot(e.target.value as Slot)}>{SLOTS.map((k) => <option key={k} value={k}>{SLOT_LABEL[k]}</option>)}</select></label>
        <p className="muted small">{aiOn ? 'Chef IA activé : ta phrase est lue par Gemma (Ollama Cloud), les quantités et les valeurs sont calculées sur l’appareil.' : 'Recettes, frigo et journal fonctionnent sans IA et hors connexion.'}</p>
        {reading && <p className="muted small" role="status"><span className="spinner" /> Le Chef lit ta demande…</p>}
        {!reading && readBy && <p className="muted small" role="status">{readBy}</p>}
        {(['breakfast', 'lunch', 'dinner', 'snack'] as const).filter((k) => prefOf(s, k).avoid.length || prefOf(s, k).only.length).map((k) => (
          <p key={k} className="muted small">{SLOT_LABEL[k]} : {prefOf(s, k).avoid.length ? `jamais ${prefOf(s, k).avoid.map((id) => foods[id]?.name).join(', ')}` : ''}{prefOf(s, k).only.length ? ` seulement avec ${prefOf(s, k).only.map((id) => foods[id]?.name).join(' ou ')}` : ''} <button type="button" className="link" onClick={() => updateSettings((x) => { const next = { ...x.moments }; delete next[k]; return { ...x, moments: next }; })}>Oublier</button></p>
        ))}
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
      {view?.kind === 'journal' && <JournalDraft key={view.parsed.items.map((i) => i.code + i.grams).join()} parsed={view.parsed} date={view.date} slot={view.slot} onClose={() => { setDate(view.date); setView(null); setText(''); setAdaptable(true); }} onCancel={() => setView(null)} />}
      {view?.kind === 'proposal' && <ProposalCard p={view.proposal} today={today} onPlan={() => useProposal(view.proposal, false)} onEat={() => useProposal(view.proposal, true)}
        onOther={() => cook(view.ask.kind === 'cook' ? view.ask : { ...view.ask, kind: 'cook', options: [{ foods: [], groups: [] }] }, [...view.skip, view.proposal.recipe.id])}
        onModify={() => { setDate(view.proposal.date); if (view.proposal.slot !== 'snack') setSlot(view.proposal.slot); setOpen({ recipe: view.proposal.recipe, cuisine: '', composed: view.proposal.composed, missing: [], uses: view.proposal.recipe.items.map((i) => i.food) }); }}
        onSave={() => { if (!RECIPE_BY_ID[view.proposal.recipe.id]) registerRecipes([view.proposal.recipe]); updateSettings((x) => taste(x, view.proposal.recipe, 'like')); notify('Recette enregistrée dans tes favoris.'); }} />}
      {view?.kind === 'note' && <Card title="Chef"><p>{view.text}</p><div className="actions"><button type="button" onClick={() => setAi(text)}>Demander au Chef IA</button><button type="button" onClick={() => setView(null)}>Fermer</button></div></Card>}
      {view?.kind === 'change' && (
        <Card title="À confirmer">
          <p><b>{view.change.title}</b> · {view.change.meal} : {fmt(view.change.before)} → {fmt(view.change.after)} kcal.</p>
          <div className="actions">
            <button type="button" className="primary" onClick={() => { updateDay(view.date, () => view.change.next); notify('Journal corrigé.'); setView(null); setText(''); setAdaptable(true); }}>Confirmer</button>
            <button type="button" onClick={() => setView(null)}>Annuler</button>
          </div>
        </Card>
      )}
      {view?.kind === 'pref' && view.ask.pref && (
        <Card title="Mémoriser cette préférence ?">
          <p>{SLOT_LABEL[view.ask.pref.slot]} : {view.ask.pref.avoid ? `ne plus jamais proposer ${view.ask.pref.avoid.map((id) => foods[id].name).join(', ')}` : `proposer seulement des repas avec ${view.ask.pref.only!.map((id) => foods[id].name).join(' ou ')}, en variant les préparations`}.</p>
          <div className="actions"><button type="button" className="primary" onClick={() => { if (accept((view.ask.pref!.only ?? []).filter((id) => foods[id].extra && !s.extendedFoods && !s.acceptedFoods.includes(id)))) savePref(view.ask); }}>Mémoriser</button><button type="button" onClick={() => setView(null)}>Annuler</button></div>
        </Card>
      )}
      {view?.kind === 'sauce' && day(view.date).meals[view.slot] && (
        <Card title={`Sauce · ${day(view.date).meals[view.slot]!.name}`}>
          <p className="muted">Seule la sauce change ; le reste du repas est conservé.</p>
          <div className="chips">{(Object.keys(SAUCES) as (keyof typeof SAUCES)[]).filter((k) => k !== day(view.date).meals[view.slot]!.sauce && SAUCES[k].items.every((i) => !foodExcluded(i.food, foods, s))).map((k) => (
            <button type="button" className="chip" key={k} onClick={() => { updateDay(view.date, (d) => { const m = d.meals[view.slot]!; return { ...d, meals: { ...d.meals, [view.slot]: { ...m, sauce: k, items: [...m.items.filter((i) => i.role !== 'sauce'), ...SAUCES[k].items.map((i) => ({ ...i }))] } } }; }); notify('Sauce remplacée.'); setView(null); setText(''); }}>{SAUCES[k].name}</button>
          ))}</div>
          <button type="button" onClick={() => setView(null)}>Fermer</button>
        </Card>
      )}
      {adaptable && <AdaptPrompt date={date} onDone={() => setAdaptable(false)} />}
      {view?.kind === 'stock' && <StockDraft reading={view.reading} onClose={() => {
        setText('');
        // « je n'ai plus de poulet » : si un repas prévu en contient, on propose de quoi le remplacer
        const where = SLOTS.find((k) => day(date).meals[k]?.status === 'planned' && day(date).meals[k]!.items.some((i) => view.gone.includes(i.food)));
        if (where) cook({ ...understand('choisis pour moi', foods, today), date, slot: where, refused: view.gone }); else setView(null);
      }} />}

      {logged.length > 0 && (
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

      {open && <IdeaSheet idea={open} onClose={() => setOpen(null)} onPlan={plan} onTaste={save} onChange={(recipe) => { setOpen({ ...open, recipe, composed: true, missing: [], uses: recipe.items.map((i) => i.food) }); if (view?.kind === 'proposal' && view.proposal.recipe.id === open.recipe.id) setView({ ...view, proposal: { ...view.proposal, recipe, composed: true } }); }} />}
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
