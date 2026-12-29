import { useEffect, useState } from 'react';
import { BASE_FOODS } from '../data/foods';
import { useStore } from '../state/store';
import { getMeta, setMeta } from '../storage/db';
import { differences } from '../sync/merge';
import type { Settings } from '../types';

const KEY = 'avantMiseAJour';

/** Valeurs de cet appareil que la première synchronisation après une mise à jour n'a pas pu départager. */
export function Aside({ signal }: { signal: unknown }) {
  const { data, updateSettings } = useStore();
  const [aside, setAside] = useState<Record<string, unknown> | null>(null);
  useEffect(() => { getMeta<Record<string, unknown> | null>(KEY).then((v) => setAside(v ?? null)); }, [signal]);
  if (!aside) return null;
  const list = differences(aside, data.settings as unknown as Record<string, unknown>, (id) => BASE_FOODS.find((f) => f.id === id)?.name ?? id);
  const close = async () => { await setMeta(KEY, null); setAside(null); };
  if (!list.length) return null;
  return (
    <div className="warning aside" role="region" aria-label="Valeurs mises de côté">
      <p>Cet appareil avait des modifications non synchronisées. Vérifie et reprends celles que tu veux garder.</p>
      <ul>{list.map((d) => (
        <li key={d.label}><span>{d.label} : <b>{d.mine}</b> ici, {d.theirs} retenu</span>
          <button type="button" onClick={() => updateSettings((s) => d.restore(s as unknown as Record<string, unknown>) as unknown as Settings)}>Reprendre</button></li>
      ))}</ul>
      <button type="button" onClick={close}>J’ai vérifié</button>
    </div>
  );
}
