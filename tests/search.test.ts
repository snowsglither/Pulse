import { unwrap } from '../supabase/functions/coach/library';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { resolveLogs, searchRows, type Found } from '../supabase/functions/coach/search';
import { defaultSettings } from '../src/data/defaults';
import { foodTable } from '../src/data/foods';
import { buildContext } from '../src/engine/coach';
import { generate } from '../src/engine/generator';
import { range } from '../src/core/date';

const rows = JSON.parse(readFileSync('public/ciqual.json', 'utf8'));

describe('recherche d’aliments', () => {
  it('trouve les aliments courants dans la table publique', () => {
    for (const q of ['riz cuit', 'poulet grillé', 'frites', 'lait demi-écrémé', 'hamburger']) {
      const [first] = searchRows(rows, q);
      expect(first, q).toBeDefined();
      expect(first.kcal, q).toBeGreaterThan(0);
    }
    expect(searchRows(rows, 'zzzz')).toEqual([]);
  });
  it('les valeurs viennent de la base : une référence inconnue est écartée', () => {
    const [rice] = searchRows(rows, 'riz cuit');
    const found = new Map<string, Found>([[rice.ref, rice]]);
    const { actions, missing } = resolveLogs([{ type: 'log', items: [{ ref: rice.ref, grams: 200, kcal: 9999 }, { ref: 'c:0', name: 'truc', grams: 50 }] }], found);
    expect(actions[0].items).toHaveLength(1);
    expect(actions[0].items[0].kcal).toBe(rice.kcal);
    expect(missing).toEqual(['truc']);
  });
  it('les données envoyées au coach restent sous la limite du serveur', () => {
    const settings = defaultSettings();
    settings.equipment = [...settings.equipment, 'corde', 'velo', 'tapis'];
    const foods = foodTable();
    const days = generate(range('2027-02-01', '2027-02-14'), {}, { settings, foods }).days;
    const size = JSON.stringify(buildContext({ settings, days, workouts: [], foods, today: '2027-02-01' }, '2027-02-01')).length;
    console.log('contexte', size);
    expect(size).toBeLessThan(40000);
  });
});

it('actions emballées par le modèle : remises à plat', () => {
  expect(unwrap({ create: { name: 'A', location: 'gym' } })).toEqual({ name: 'A', location: 'gym', type: 'create' });
  expect(unwrap({ meal: 'r1', slot: 'lunch' })).toEqual({ recipe: 'r1', slot: 'lunch', type: 'meal' });
  expect(unwrap({ type: 'recipe', recipe: { name: 'N' } })).toEqual({ name: 'N', type: 'recipe' });
  expect(unwrap({ items: [], log: {} })).toMatchObject({ type: 'log' });
  expect(unwrap({ action: 'goal', goal: 'masse' })).toEqual({ goal: 'masse', type: 'goal' });
});
