/** Fiche de la recette proposée par le Chef, avec ses actions. */
import { RECIPE_BY_ID } from '../data/recipes';
import { itemsTotals } from '../engine/nutrition';
import type { Proposal } from '../engine/understand';
import { useStore } from '../state/store';
import { SLOT_LABEL, type Recipe } from '../types';
import { adaptSteps } from '../engine/chef';
import { Card, fmt, unitOf } from './common';
import { IMAGES, Photo } from './visuals';
import { shortDate } from '../core/date';

/** Photos choisies à la main pour des plats qui se ressemblent vraiment. Sinon aucune photo plutôt qu'une fausse. */
const LOOKS_LIKE: Record<string, string> = { 'm-brouilles-tartines': 'b-brouilles-dinde' };
function photoFor(recipe: Recipe): { id: string; illustrative: boolean } {
  const close = !IMAGES[recipe.id] && LOOKS_LIKE[recipe.id];
  return close && IMAGES[close] ? { id: close, illustrative: true } : { id: recipe.id, illustrative: false };
}

export function ProposalCard({ p, today, onPlan, onEat, onOther, onModify, onSave }: {
  p: Proposal; today: string; onPlan: () => void; onEat: () => void; onOther: () => void; onModify: () => void; onSave: () => void;
}) {
  const { data, foods } = useStore();
  const r = p.recipe;
  const t = itemsTotals(r.items, foods);
  const photo = photoFor(r);
  const sauce = r.items.filter((i) => i.role === 'sauce').map((i) => foods[i.food]?.name).join(', ');
  return (
    <Card title={r.name}>
      <p className="muted small">{p.date === today ? 'Aujourd’hui' : `Le ${shortDate(p.date)}`} · {SLOT_LABEL[p.slot].toLowerCase()} · préparation {r.prep} min · cuisson {r.cook} min</p>
      <figure className="hero-photo"><Photo id={photo.id} sizes="(max-width: 700px) 100vw, 620px" eager />{photo.illustrative && <figcaption>Photo illustrative</figcaption>}</figure>
      <div className="macro-chips">
        <span><b>{fmt(t.kcal)}</b>kcal</span><span className="p"><b>{fmt(t.p)} g</b>protéines</span><span className="c"><b>{fmt(t.c)} g</b>glucides</span><span className="f"><b>{fmt(t.f)} g</b>lipides</span>
      </div>
      {p.why.map((w) => <p key={w} className="note">{w}</p>)}
      {p.newFoods.length > 0 && <p className="note">Nouveau dans ton alimentation : {p.newFoods.map((id) => foods[id].name).join(', ')}. Je te demanderai de le valider avant de l’ajouter.</p>}
      <div className="actions">
        <button type="button" className="primary" onClick={onPlan}>Ajouter à mon planning</button>
        <button type="button" disabled={p.date > today} onClick={onEat}>J’ai mangé</button>
        <button type="button" onClick={onOther}>Autre proposition</button>
        <button type="button" onClick={onModify}>Modifier</button>
        <button type="button" aria-pressed={data.settings.favorites.includes(r.id)} onClick={onSave}>Enregistrer la recette</button>
      </div>
      <h3>Ingrédients</h3>
      <ul className="steps">{r.items.map((i) => <li key={i.food}>{foods[i.food].name} : {fmt(i.qty)} {unitOf(foods[i.food].unit, i.qty)}</li>)}</ul>
      <p className="muted small">Sauce : {sauce || 'sans sauce'}. {RECIPE_BY_ID[r.id] ? '' : 'Plat composé par PULSE. '}Valeurs calculées avec CIQUAL 2025.</p>
      <h3>Préparation</h3>
      <ol className="steps">{adaptSteps(r, data.settings.appliances).map((s) => <li key={s}>{s}</li>)}</ol>
    </Card>
  );
}
