/** « J'ai mangé autre chose » et « Ajouter un aliment » : décrire, chercher, code-barres, étiquette, saisie directe, mes aliments. */
import { useEffect, useState, type FormEvent } from 'react';
import type { ISODate } from '../core/date';
import { RECIPE_BY_ID, RECIPES } from '../data/recipes';
import { makeMeal, recipeAllowed, uid } from '../engine/generator';
import { itemFromRow, parseMeal, recordMeal, searchCiqual, type CiqualRow, type Draft, type Parsed } from '../engine/journal';
import { frequentMeals, ownFoods, productItem, recentItems } from '../engine/myfoods';
import { mealTotals, setStatus } from '../engine/nutrition';
import { useStore } from '../state/store';
import type { LoggedItem, Meal, Product, Slot } from '../types';
import { fmt, parseNumber, Sheet, Segmented } from './common';
import { ciqual, AdaptPrompt, JournalDraft } from './journalUi';
import { ChefAi } from './ChefAi';
import { Photo } from './visuals';

type Tab = 'decrire' | 'chercher' | 'mes' | 'code' | 'etiquette' | 'direct';
const draftOf = (i: LoggedItem, unit: 'g' | 'ml' = 'g'): Draft => ({ ...i, text: i.name, choices: [], code: '', unit });

export function EatSheet({ date, slot, replace = false, dropExtra, start = 'decrire', onClose }: {
  date: ISODate; slot: Slot | null; replace?: boolean; dropExtra?: string; start?: Tab; onClose: () => void;
}) {
  const { data, foods, today, day, updateDay, notify } = useStore();
  const s = data.settings;
  const [tab, setTab] = useState<Tab>(start);
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const [rows, setRows] = useState<CiqualRow[]>([]);
  const [plate, setPlate] = useState<Parsed>({ items: [], unknown: [], notes: [] });
  const [version, setVersion] = useState(0);
  const [adapt, setAdapt] = useState(false);
  const [askAi, setAskAi] = useState(false);
  useEffect(() => { ciqual().then(setRows).catch(() => notify('La table des aliments n’a pas pu être chargée.')); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const put = (items: Draft[], unknown: string[] = [], notes: string[] = []) => {
    setPlate((p) => ({ items: [...p.items, ...items], unknown, notes: [...new Set([...p.notes, ...notes])] }));
    setVersion((v) => v + 1);
  };
  const recorded = () => {
    if (dropExtra) updateDay(date, (d) => ({ ...d, extras: d.extras.filter((m) => m.uid !== dropExtra) }));
    setAdapt(true);
  };
  const addMeal = (meal: Meal) => {
    updateDay(date, (d) => {
      const planned = slot ? d.meals[slot] : undefined;
      const open = slot && replace && planned?.status === 'eaten' ? { ...d, meals: { ...d.meals, [slot]: setStatus(planned, 'planned', foods) } } : d;
      return recordMeal(open, meal, slot);
    });
    notify('Enregistré.');
    recorded();
  };
  const describe = (e: FormEvent) => {
    e.preventDefault();
    const parsed = parseMeal(text, rows, ownFoods(s, foods));
    setPlate(parsed);
    setVersion((v) => v + 1);
  };

  const needle = query.trim().toLowerCase();
  const found = needle.length < 2 ? [] : searchCiqual(rows, query, 6);
  const mine = needle.length < 2 ? [] : s.products.filter((p) => `${p.name} ${p.brand ?? ''}`.toLowerCase().includes(needle));

  if (adapt) return <Sheet title="Enregistré" onClose={onClose}><AdaptPrompt date={date} quiet onDone={onClose} /></Sheet>;
  return (
    <Sheet title={replace ? 'J’ai mangé autre chose' : 'Ajouter un aliment'} onClose={onClose}>
      <Segmented label="Façon de saisir" value={tab} onChange={setTab}
        options={[['decrire', 'Décrire'], ['chercher', 'Chercher / composer'], ['mes', 'Mes aliments'], ['code', 'Code-barres'], ['etiquette', 'Étiquette'], ['direct', 'Calories directes']]} />

      {tab === 'decrire' && (
        <form className="form" onSubmit={describe}>
          <label className="field wide"><span>Ce que tu as mangé</span><textarea rows={3} maxLength={500} value={text} placeholder="3 œufs, 2 tartines avec du beurre et un verre de lait" onChange={(e) => setText(e.target.value)} /></label>
          <button type="submit" className="primary wide" disabled={!text.trim() || !rows.length}>Lire mon repas</button>
          {plate.unknown.length > 0 && <button type="button" className="wide" onClick={() => setAskAi(true)}>Demander au Chef IA pour le reste</button>}
        </form>
      )}
      {askAi && <ChefAi message={`J’ai mangé ${text}`} date={date} slot={slot ?? 'dinner'} ideas={[]} onDone={() => setAskAi(false)} />}

      {tab === 'chercher' && (
        <>
          <label className="field"><span>Rechercher un aliment (tes produits et la table CIQUAL)</span><input value={query} placeholder="ex. riz cuit" onChange={(e) => setQuery(e.target.value)} /></label>
          <div className="chips">
            {mine.map((p) => <button type="button" className="chip" key={p.id} onClick={() => { put([draftOf(productItem(p), p.unit)]); setQuery(''); }}>{p.name}</button>)}
            {found.map((row) => <button type="button" className="chip" key={row[0]} onClick={() => { put([{ ...itemFromRow(row), text: row[1].split(',')[0], grams: 100, approx: true, choices: [{ code: row[0], name: row[1] }], unit: 'g' }]); setQuery(''); }}>{row[1]}</button>)}
          </div>
          <p className="muted small">Ajoute chaque élément de ton assiette, puis ajuste les grammes ci-dessous.</p>
        </>
      )}

      {tab === 'mes' && <MyFoods date={date} onPick={(items) => put(items.map((i) => draftOf(i)))} onSnack={addMeal} />}
      {tab === 'code' && <Barcode onProduct={(p) => { put([draftOf(productItem(p), p.unit)]); }} />}
      {tab === 'etiquette' && <Label onProduct={(p) => { put([draftOf(productItem(p), p.unit)]); }} />}
      {tab === 'direct' && <Direct onAdd={(meal) => addMeal(date <= today ? setStatus(meal, 'eaten', foods) : meal)} />}

      {plate.items.length + plate.unknown.length > 0 && (
        <JournalDraft key={version} parsed={plate} date={date} slot={slot} replace={replace}
          onItems={(items) => setPlate((p) => ({ ...p, items }))} onClose={recorded} onCancel={() => setPlate({ items: [], unknown: [], notes: [] })} />
      )}
      {date <= today && day(date).meals[slot as Slot]?.replaced && <p className="muted small">Un repas a déjà été remplacé à ce créneau : le repas prévu d’origine reste conservé.</p>}
      <p className="muted small">La photo d’un repas et la lecture automatique d’une étiquette ne sont pas encore disponibles.</p>
    </Sheet>
  );
}

function MyFoods({ date, onPick, onSnack }: { date: ISODate; onPick: (items: LoggedItem[]) => void; onSnack: (meal: Meal) => void }) {
  const { data, foods, updateSettings, notify } = useStore();
  const s = data.settings;
  const recent = recentItems(data.days);
  const frequent = frequentMeals(data.days);
  const recipes = s.favorites.flatMap((id) => (RECIPE_BY_ID[id] && recipeAllowed(RECIPE_BY_ID[id], foods, { ...s, extendedFoods: true }) ? [RECIPE_BY_ID[id]] : []));
  const snacks = RECIPES.filter((r) => r.slot === 'snack' && recipeAllowed(r, foods, s));
  const keep = (i: LoggedItem) => {
    updateSettings((x) => ({ ...x, products: [...x.products.filter((p) => p.name !== i.name), { id: uid(), name: i.name, kcal: i.kcal, p: i.p, c: i.c, f: i.f, fib: i.fib, portion: i.grams, unit: 'g', source: i.source }] }));
    notify('Gardé dans tes produits, avec cette portion.');
  };
  const card = (r: (typeof RECIPES)[number]) => {
    const meal = makeMeal(r, s, foods);
    const t = mealTotals(meal, foods);
    return <li key={r.id}><button type="button" onClick={() => onSnack(meal)}><Photo id={r.id} className="thumb" /><span><b>{r.name}</b><small>{fmt(t.kcal)} kcal · {fmt(t.p)} g prot.</small></span></button></li>;
  };
  return (
    <div key={date}>
      <h3>Mes produits et favoris</h3>
      {!s.products.length && <p className="muted">Aucun pour le moment : ils arrivent ici depuis « Code-barres », « Étiquette » ou le bouton « Garder ».</p>}
      {s.products.map((p) => (
        <div key={p.id} className="row between">
          <button type="button" className="chip" onClick={() => onPick([productItem(p)])}>{p.name}{p.brand ? ` (${p.brand})` : ''} · {fmt(p.portion)} {p.unit}</button>
          <button type="button" className="link" onClick={() => updateSettings((x) => ({ ...x, products: x.products.filter((o) => o.id !== p.id) }))}>Retirer</button>
        </div>
      ))}
      {recent.length > 0 && <><h3>Récents</h3>{recent.map((i) => (
        <div key={i.name} className="row between">
          <button type="button" className="chip" onClick={() => onPick([i])}>{i.name} · {fmt(i.grams)} g</button>
          <button type="button" className="link" onClick={() => keep(i)}>Garder</button>
        </div>
      ))}</>}
      {frequent.length > 0 && <><h3>Repas fréquents</h3><div className="chips">{frequent.map((m) => <button type="button" className="chip" key={m.label} onClick={() => onPick(m.items)}>{m.label} ({m.times} fois)</button>)}</div></>}
      {recipes.length > 0 && <><h3>Mes recettes</h3><ul className="pick">{recipes.map(card)}</ul></>}
      <h3>Collations facultatives</h3>
      <ul className="pick">{snacks.map(card)}</ul>
    </div>
  );
}

const save = (list: Product[], p: Product) => [...list.filter((o) => (p.barcode ? o.barcode !== p.barcode : o.name !== p.name || o.brand !== p.brand)), p].slice(-200);

function Barcode({ onProduct }: { onProduct: (p: Product) => void }) {
  const { data, updateSettings } = useStore();
  const [code, setCode] = useState('');
  const [state, setState] = useState('');
  const look = async (e: FormEvent) => {
    e.preventDefault();
    const clean = code.replace(/\D/g, '');
    if (clean.length < 8) return setState('Saisis les chiffres sous le code-barres (8 à 13).');
    const known = data.settings.products.find((p) => p.barcode === clean);
    if (known) return onProduct(known);
    setState('Recherche…');
    try {
      const response = await fetch(`https://world.openfoodfacts.org/api/v2/product/${clean}.json?fields=product_name,product_name_fr,brands,nutriments,serving_quantity`);
      const body = await response.json();
      const n = body.product?.nutriments;
      const name = body.product?.product_name_fr || body.product?.product_name;
      const kcal = Number(n?.['energy-kcal_100g']), p = Number(n?.proteins_100g);
      if (!name || !Number.isFinite(kcal) || !Number.isFinite(p)) return setState('Produit introuvable ou incomplet : utilise « Étiquette ».');
      const product: Product = {
        id: uid(), name: String(name).slice(0, 60), brand: String(body.product.brands ?? '').split(',')[0].slice(0, 40) || undefined, kcal, p,
        c: Number(n.carbohydrates_100g) || 0, f: Number(n.fat_100g) || 0, fib: Number.isFinite(Number(n.fiber_100g)) ? Number(n.fiber_100g) : null,
        portion: Number(body.product.serving_quantity) || 100, unit: 'g', source: 'Open Food Facts', barcode: clean,
      };
      updateSettings((x) => ({ ...x, products: save(x.products, product) }));
      setState(`${product.name} ajouté. Vérifie avec l’emballage.`);
      onProduct(product);
    } catch { setState('Open Food Facts est injoignable (hors connexion ?).'); }
  };
  return (
    <form className="form" onSubmit={look}>
      <label className="field wide"><span>Numéro du code-barres</span><input inputMode="numeric" value={code} onChange={(e) => setCode(e.target.value)} /></label>
      <button type="submit" className="primary wide">Chercher le produit</button>
      {state && <p className="note wide" role="status">{state}</p>}
      <p className="muted small wide">Seul ce numéro est envoyé à Open Food Facts (données ODbL). Le scan avec l’appareil photo n’est pas encore disponible.</p>
    </form>
  );
}

function Label({ onProduct }: { onProduct: (p: Product) => void }) {
  const { updateSettings } = useStore();
  const empty = { name: '', brand: '', kcal: '', p: '', c: '', f: '', fib: '', portion: '' };
  const [form, setForm] = useState(empty);
  const [unit, setUnit] = useState<'g' | 'ml'>('g');
  const [error, setError] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const n = (k: keyof typeof empty) => parseNumber(form[k]);
    if (!form.name.trim() || n('kcal') === undefined || n('p') === undefined || !n('portion')) return setError('Indique le nom, les calories, les protéines et la portion mangée.');
    const product: Product = { id: uid(), name: form.name.trim(), brand: form.brand.trim() || undefined, kcal: n('kcal')!, p: n('p')!, c: n('c') ?? 0, f: n('f') ?? 0, fib: n('fib') ?? null, portion: n('portion')!, unit, source: 'Étiquette' };
    updateSettings((x) => ({ ...x, products: save(x.products, product) }));
    setForm(empty); setError('');
    onProduct(product);
  };
  return (
    <form className="form" onSubmit={submit}>
      <p className="muted small wide">Recopie le tableau « pour 100 {unit} » de l’emballage. Le produit est gardé pour la prochaine fois.</p>
      {([['name', 'Produit'], ['brand', 'Marque (facultatif)'], ['kcal', `Calories pour 100 ${unit}`], ['p', 'Protéines'], ['c', 'Glucides'], ['f', 'Lipides'], ['fib', 'Fibres (facultatif)'], ['portion', `Portion habituelle (${unit})`]] as const).map(([k, label]) => (
        <label className="field" key={k}><span>{label}</span><input inputMode={k === 'name' || k === 'brand' ? 'text' : 'decimal'} value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} /></label>
      ))}
      <label className="field"><span>Unité</span><select value={unit} onChange={(e) => setUnit(e.target.value as 'g' | 'ml')}><option value="g">grammes</option><option value="ml">millilitres</option></select></label>
      {error && <p className="error wide" role="alert">{error}</p>}
      <button type="submit" className="primary wide">Enregistrer le produit</button>
    </form>
  );
}

function Direct({ onAdd }: { onAdd: (meal: Meal) => void }) {
  const [form, setForm] = useState({ name: '', quantity: '', kcal: '', p: '', c: '', f: '', estimated: true });
  const [error, setError] = useState('');
  const set = (k: string, v: string | boolean) => setForm((x) => ({ ...x, [k]: v }));
  return (
    <form className="form" onSubmit={(e) => {
      e.preventDefault();
      const kcal = parseNumber(form.kcal), p = parseNumber(form.p);
      if (!form.name.trim() || kcal === undefined || p === undefined) return setError('Indique au minimum le nom, les calories et les protéines.');
      onAdd({
        uid: uid(), recipeId: null, name: form.name.trim(), items: [], sauce: 'none', locked: false, status: 'planned',
        manual: { quantity: form.quantity.trim(), kcal, p, c: parseNumber(form.c) ?? null, f: parseNumber(form.f) ?? null, estimated: form.estimated },
      });
    }}>
      <label className="field wide"><span>Nom</span><input value={form.name} onChange={(e) => set('name', e.target.value)} /></label>
      <label className="field"><span>Quantité</span><input value={form.quantity} placeholder="ex. 1 portion" onChange={(e) => set('quantity', e.target.value)} /></label>
      {([['kcal', 'Calories (kcal)'], ['p', 'Protéines (g)'], ['c', 'Glucides (g, facultatif)'], ['f', 'Lipides (g, facultatif)']] as const).map(([k, label]) => (
        <label className="field" key={k}><span>{label}</span><input inputMode="decimal" value={form[k]} onChange={(e) => set(k, e.target.value)} /></label>
      ))}
      <label className="toggle"><input type="checkbox" checked={form.estimated} onChange={(e) => set('estimated', e.target.checked)} />Valeurs estimées</label>
      {error && <p className="error" role="alert">{error}</p>}
      <button type="submit" className="primary wide">Ajouter l’aliment</button>
    </form>
  );
}
