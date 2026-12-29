import { useEffect, useRef, useState } from 'react';
import { BASE_FOODS } from '../data/foods';
import { useStore } from '../state/store';
import { getMeta, setMeta } from '../storage/db';
import { applyChoice, describeChoice, type Choice } from '../sync/merge';
import type { Settings } from '../types';

const KEY = 'conflits';

/** Conflits de synchronisation : les deux valeurs sont montrées et la personne choisit. */
export function Conflicts({ signal }: { signal: unknown }) {
  const { foods, updateSettings } = useStore();
  const [list, setList] = useState<Choice[]>([]);
  const left = useRef<Choice[]>([]); // à jour dès le clic, sans attendre que l'écran soit redessiné
  useEffect(() => { getMeta<Choice[]>(KEY).then((v) => { left.current = v ?? []; setList(left.current); }); }, [signal]);
  if (!list.length) return null;
  const name = (id: string) => foods[id]?.name ?? BASE_FOODS.find((f) => f.id === id)?.name ?? id;
  // chaque choix part de l'état le plus récent : deux clics rapprochés ne s'annulent pas
  const keep = (choice: Choice, side: 'here' | 'there') => {
    updateSettings((s) => applyChoice(s as unknown as Record<string, unknown>, choice, side) as unknown as Settings);
    left.current = left.current.filter((c) => c.id !== choice.id);
    setList(left.current);
    void setMeta(KEY, left.current);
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
