import { useState } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import { addDays, range, shortDate, type ISODate } from '../core/date';
import catalogue from '../data/prices.json';
import { basket, compareStores, needs, periodRange, shoppingLines, type Line, type Period } from '../engine/shopping';
import { uid } from '../engine/generator';
import { useStore } from '../state/store';
import type { Price, Store } from '../types';
import { Card, Empty, euro, fmt, NumberField, PageHead, parseNumber, Segmented, Sheet, unitOf } from './common';

export const CATALOGUE = catalogue as unknown as Price[];
export const STORE_NAME: Record<Store, string> = { colruyt: 'Colruyt', lidl: 'Lidl', aldi: 'Aldi' };
const STORE_URL: Record<Store, string> = { colruyt: 'https://www.colruyt.be/fr', lidl: 'https://www.lidl.be/', aldi: 'https://www.aldi.be/fr' };

export function Shopping() {
  const { data, foods, today, regenerate, updateSettings } = useStore();
  const s = data.settings;
  const [period, setPeriod] = useState<Period>('7');
  const [from, setFrom] = useState<ISODate>(today);
  const [to, setTo] = useState<ISODate>(addDays(today, 13));
  const [store, setStore] = useState<Store | 'compare'>('aldi');
  const [aisle, setAisle] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [start, end] = periodRange(period, today, from, to);
  const prices = [...s.customPrices, ...CATALOGUE];
  const need = needs(data.days, start, end, s.shoppingExtras);
  const missing = range(start > today ? start : today, end).filter((d) => !data.days[d] || Object.keys(data.days[d].meals).length < 3);
  const lines = shoppingLines(need, foods, s.pantry, store === 'compare' ? 'colruyt' : store, prices, today);
  const totals = basket(lines);
  const comparison = store === 'compare' ? compareStores(need, foods, s.pantry, prices, today) : null;
  const aisles = [...new Set(lines.map((l) => l.food.aisle))];
  const checkKey = (food: string) => `${start}_${end}_${food}`;
  const qty = (v: number, l: Line) => `${fmt(v)} ${unitOf(l.food.unit, v)}`;

  return (
    <div>
      <PageHead title="Courses"><span className="muted">{shortDate(start)} → {shortDate(end)}</span></PageHead>
      <Segmented label="Période" value={period} onChange={setPeriod} options={[['today', 'Aujourd’hui'], ['3', '3 jours'], ['7', '7 jours'], ['month', 'Mois'], ['custom', 'Période']]} />
      {period === 'custom' && (
        <div className="row">
          <label className="field"><span>Du</span><input type="date" value={from} min={today} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
          <label className="field"><span>Au</span><input type="date" value={to} min={from} max={addDays(from, 92)} onChange={(e) => e.target.value && setTo(e.target.value)} /></label>
        </div>
      )}
      {missing.length > 0 && missing.length <= 100 && <div className="note"><p>{missing.length} jour(s) de cette période n’ont pas encore de menu.</p><div className="actions"><button type="button" onClick={() => regenerate(missing)}>Préparer ces menus</button></div></div>}
      <Segmented label="Enseigne" value={store} onChange={setStore} options={[['aldi', 'Aldi'], ['colruyt', 'Colruyt'], ['lidl', 'Lidl'], ['compare', 'Comparer']]} />

      {comparison ? (
        <Card title="Comparaison des trois enseignes (Belgique)">
          <ul className="compare">
            {comparison.stores.map((c) => <li key={c.store} className={comparison.cheapest === c.store ? 'best' : ''}><b>{STORE_NAME[c.store]}</b><span>{c.complete ? euro(c.total) : `${c.priced} / ${c.items} prix disponibles`}</span></li>)}
          </ul>
          <p className="muted">{comparison.cheapest ? `Panier le moins cher : ${STORE_NAME[comparison.cheapest]}.` : 'Aucun classement : il manque des prix vérifiés et comparables. Complète-les à la main pour comparer.'}</p>
        </Card>
      ) : (
        <Card title={totals.priced ? `${euro(totals.total)} à la caisse` : 'Prix à vérifier'}>
          <p className="muted">{totals.priced} / {totals.items} produits avec un prix actuel{totals.priced ? ` · dont ${euro(totals.used)} réellement consommés par ces menus` : ''}. {!totals.complete && totals.items > 0 && 'Total partiel.'}</p>
          <a className="link" href={STORE_URL[store as Store]} target="_blank" rel="noreferrer noopener">Ouvrir {STORE_NAME[store as Store]} Belgique</a>
        </Card>
      )}

      <div className="chips">
        <button type="button" className={`chip ${aisle === '' ? 'on' : ''}`} onClick={() => setAisle('')}>Tous les rayons</button>
        {aisles.map((a) => <button type="button" key={a} className={`chip ${aisle === a ? 'on' : ''}`} onClick={() => setAisle(a)}>{a}</button>)}
      </div>
      {!lines.length && <Empty>Rien à acheter sur cette période : aucun repas à venir.</Empty>}
      {aisles.filter((a) => !aisle || a === aisle).map((a) => (
        <Card key={a} title={a}>
          <ul className="shop">
            {lines.filter((l) => l.food.aisle === a).map((l) => {
              const done = s.checked[checkKey(l.food.id)] === Math.round(l.need) || l.toBuy === 0;
              return (
                <li key={l.food.id} className={done ? 'done' : ''}>
                  <label>
                    <input type="checkbox" checked={done} disabled={l.toBuy === 0} onChange={(e) => updateSettings((x) => {
                      const checked = { ...x.checked };
                      if (e.target.checked) checked[checkKey(l.food.id)] = Math.round(l.need); else delete checked[checkKey(l.food.id)];
                      return { ...x, checked };
                    })} />
                    <span>
                      <b>{l.food.name}</b>
                      <small>Besoin : {qty(l.need, l)}{l.stock > 0 && ` · en stock ${qty(l.stock, l)} · à acheter ${qty(l.toBuy, l)}`}</small>
                      {l.price && l.packs != null && l.toBuy > 0 && <small>Achat : {l.packs} × {qty(l.price.packQty, l)} = {qty(l.bought!, l)} · reste {qty(l.rest!, l)}</small>}
                      {l.price && <small>{l.price.product}{l.price.brand ? ` (${l.price.brand})` : ''} · {euro(l.price.price)} · {euro((l.price.price / l.price.packQty) * (l.food.unit === 'piece' ? 1 : 1000))}/{l.food.unit === 'piece' ? 'pièce' : l.food.unit === 'ml' ? 'l' : 'kg'}
                        {l.price.checkedAt ? ` · ${l.price.origin === 'manuel' ? 'saisi' : 'vérifié'} le ${shortDate(l.price.checkedAt)}` : ' · sans date'}{l.price.promo ? ` · ${l.price.promo}` : ''}</small>}
                      {l.cost != null && <small>Coût : {euro(l.cost)} · consommé : {euro(l.usedCost!)}</small>}
                    </span>
                  </label>
                  <div className="shop-side">
                    {!l.current && store !== 'compare' && <em>Prix à vérifier</em>}
                    <button type="button" className="icon" aria-label={`Prix et stock : ${l.food.name}`} onClick={() => setEditing(l.food.id)}><Pencil size={16} /></button>
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      ))}

      {s.shoppingExtras.length > 0 && <button type="button" onClick={() => updateSettings((x) => ({ ...x, shoppingExtras: [] }))}><Trash2 size={16} />Retirer les ajouts manuels ({s.shoppingExtras.length})</button>}
      <Card title="Budget">
        <div className="grid2">
          <NumberField label="Budget hebdomadaire" suffix="€" value={s.budgetWeek} onCommit={(v) => updateSettings((x) => ({ ...x, budgetWeek: v ?? null }))} />
          <NumberField label="Budget mensuel" suffix="€" value={s.budgetMonth} onCommit={(v) => updateSettings((x) => ({ ...x, budgetMonth: v ?? null }))} />
        </div>
        {totals.priced > 0 && period === '7' && s.budgetWeek != null && <p>{totals.total <= s.budgetWeek ? 'Dans le budget' : 'Au-dessus du budget'} : {euro(totals.total)} / {euro(s.budgetWeek)}{totals.complete ? '' : ' (total partiel)'}</p>}
        {totals.priced > 0 && period === 'month' && s.budgetMonth != null && <p>{totals.total <= s.budgetMonth ? 'Dans le budget' : 'Au-dessus du budget'} : {euro(totals.total)} / {euro(s.budgetMonth)}{totals.complete ? '' : ' (total partiel)'}</p>}
      </Card>
      {editing && <PriceSheet food={editing} initial={store === 'compare' ? 'colruyt' : store} onClose={() => setEditing(null)} />}
    </div>
  );
}

function PriceSheet({ food, initial, onClose }: { food: string; initial: Store; onClose: () => void }) {
  const { data, foods, today, updateSettings } = useStore();
  const item = foods[food];
  const [store, setStore] = useState<Store>(initial);
  const [form, setForm] = useState({ product: item.name, pack: '', price: '' });
  const [error, setError] = useState('');
  const mine = data.settings.customPrices.filter((p) => p.food === food);
  const unit = item.unit === 'piece' ? 'pièces' : item.unit;
  return (
    <Sheet title={item.name} onClose={onClose}>
      <NumberField label="Déjà disponible à la maison" suffix={unit} value={data.settings.pantry[food]} onCommit={(v) => updateSettings((s) => {
        const pantry = { ...s.pantry };
        if (v) pantry[food] = v; else delete pantry[food];
        return { ...s, pantry };
      })} />
      <h3>Ajouter un prix vu en magasin</h3>
      <form className="form" onSubmit={(e) => {
        e.preventDefault();
        const pack = parseNumber(form.pack), price = parseNumber(form.price);
        if (!pack || !price) return setError('Indique le contenu du paquet et son prix.');
        updateSettings((s) => ({
          ...s, customPrices: [...s.customPrices.filter((p) => !(p.food === food && p.store === store)),
            { id: uid(), food, store, product: form.product.trim() || item.name, packQty: pack, price, checkedAt: today, origin: 'manuel' }],
        }));
        onClose();
      }}>
        <div className="wide"><Segmented label="Enseigne" value={store} onChange={setStore} options={[['colruyt', 'Colruyt'], ['lidl', 'Lidl'], ['aldi', 'Aldi']]} /></div>
        <label className="field wide"><span>Produit</span><input value={form.product} onChange={(e) => setForm({ ...form, product: e.target.value })} /></label>
        <label className="field"><span>Contenu du paquet ({unit})</span><input inputMode="decimal" value={form.pack} onChange={(e) => setForm({ ...form, pack: e.target.value })} /></label>
        <label className="field"><span>Prix du paquet (€)</span><input inputMode="decimal" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} /></label>
        {error && <p className="error" role="alert">{error}</p>}
        <button type="submit" className="primary wide">Enregistrer ce prix</button>
      </form>
      {mine.length > 0 && <ul className="compare">{mine.map((p) => <li key={p.id}><b>{STORE_NAME[p.store]}</b><span>{p.packQty} {unit} · {euro(p.price)}</span>
        <button type="button" className="icon" aria-label="Supprimer ce prix" onClick={() => updateSettings((s) => ({ ...s, customPrices: s.customPrices.filter((x) => x.id !== p.id) }))}><Trash2 size={16} /></button></li>)}</ul>}
    </Sheet>
  );
}
