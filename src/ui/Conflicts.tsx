import { useEffect, useState } from 'react';
import { BASE_FOODS } from '../data/foods';
import { useStore } from '../state/store';
import { getMeta, setMeta } from '../storage/db';
import { applyChoice, describeChoice, type Choice } from '../sync/merge';
import type { Settings } from '../types';

const KEY = 'conflits';

/** Conflits de synchronisation : les deux valeurs sont montrées et la personne choisit. */
export function Conflicts({ signal }: { signal: unknown }) {
  const { data, foods, updateSettings } = useStore();
  const [list, setList] = useState<Choice[]>([]);
  useEffect(() => { getMeta<Choice[]>(KEY).then((v) => setList(v ?? [])); }, [signal]);
  if (!list.length) return null;
  const name = (id: string) => foods[id]?.name ?? BASE_FOODS.find((f) => f.id === id)?.name ?? id;
  const keep = async (choice: Choice, side: 'here' | 'there') => {
    const current = data.settings as unknown as Record<string, unknown>;
    const next = applyChoice(current, choice, side);
    if (JSON.stringify(next) !== JSON.stringify(current)) updateSettings(() => next as unknown as Settings);
    const rest = list.filter((c) => c.id !== choice.id);
    setList(rest);
    await setMeta(KEY, rest);
  };
  return (
    <div className="warning choices" role="region" aria-label="Conflits de synchronisation">
      <p>Deux valeurs différentes existent. Choisis celle à garder sur tous tes appareils.</p>
      <ul>{list.map((c) => {
        const d = describeChoice(c, name);
        return (
          <li key={c.id}><span>{d.label}</span>
            <button type="button" onClick={() => keep(c, 'here')}>Cet appareil : {d.here}</button>
            <button type="button" onClick={() => keep(c, 'there')}>Autre appareil : {d.there}</button>
          </li>
        );
      })}</ul>
    </div>
  );
}
