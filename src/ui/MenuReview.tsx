/** Après une mise à jour ou un changement d'exclusions : proposer, jamais imposer, la correction des menus à venir. */
import { shortDate } from '../core/date';
import { fixMenus, menuIssues, signature } from '../engine/menus';
import { useStore } from '../state/store';
import { SLOT_LABEL } from '../types';

export function MenuReview() {
  const { data, foods, today, updateDay, updateSettings, notify } = useStore();
  const s = data.settings;
  const mark = signature(s);
  if (s.menusChecked === mark) return null;
  const issues = menuIssues(data.days, s, foods, today);
  const open = issues.filter((i) => !i.locked);
  if (!open.length) return null;
  const done = () => updateSettings((x) => ({ ...x, menusChecked: signature(x) }));
  return (
    <section className="note menu-review" aria-label="Menus à corriger">
      <p><b>{open.length} repas à venir ne suivent pas tes exclusions ou tes préférences.</b> Les repas consommés, verrouillés et le passé ne changent pas.</p>
      <details><summary>Voir lesquels</summary>
        <ul>{issues.slice(0, 20).map((i) => <li key={i.meal.uid}>{shortDate(i.date)} · {i.slot ? SLOT_LABEL[i.slot] : 'en plus'} · {i.meal.name} : {i.why}{i.locked ? ' (verrouillé, conservé)' : ''}</li>)}</ul>
        {issues.length > 20 && <p className="small">et {issues.length - 20} autres.</p>}
      </details>
      <div className="actions">
        <button type="button" className="primary" onClick={() => {
          const result = fixMenus(data.days, { settings: s, foods }, today);
          for (const date of result.changed) updateDay(date, () => result.days[date]);
          done();
          const stuck = result.left.filter((i) => !i.locked).length;
          notify(`${result.replaced + result.removed} repas corrigés.${stuck ? ` ${stuck} sans remplaçant compatible : à changer à la main.` : ''}`);
        }}>Corriger les menus</button>
        <button type="button" onClick={done}>Garder mes menus</button>
      </div>
    </section>
  );
}
