import { describe, expect, it } from 'vitest';
import { CHEF_ACTIONS, CHEF_SYSTEM, forbidden } from '../supabase/functions/coach/chef';
import { defaultSettings } from '../src/data/defaults';
import { foodTable } from '../src/data/foods';
import { chefContext } from '../src/engine/chefContext';
import { apply, validate } from '../src/engine/coach';

const recipe = (name: string, food: string) => ({ type: 'recipe', date: '2027-02-01', slot: 'dinner', name, ingredients: [{ food, qty: 150 }, { food: 'riz', qty: 80 }], steps: ['Cuire.'] });

describe('Chef côté serveur', () => {
  it('écarte une recette contenant un aliment exclu, même si la page ne l’a pas filtrée', () => {
    const r = forbidden([recipe('Riz au poulet', 'poulet'), recipe('Riz à la dinde', 'dinde'), { type: 'log', label: 'poulet' }], { excludedFoods: ['poulet'] });
    expect(r.actions.map((a) => a.name ?? a.label)).toEqual(['Riz à la dinde', 'poulet']);
    expect(forbidden([recipe('Riz aux arachides', 'riz')], { excludedTerms: ['arachide'] }).actions).toEqual([]);
  });
  it('limite le Chef à l’alimentation', () => {
    expect(CHEF_ACTIONS).not.toContain('create');
    expect(CHEF_SYSTEM).toContain('absolues');
  });
});

describe('Chef côté application', () => {
  const settings = { ...defaultSettings(), extendedFoods: true, excludedFoods: ['poulet'], medicalNote: 'secret', coachHistory: [{ role: 'user' as const, text: 'conversation sport' }], loads: { x: '20 kg' } };
  const world = { settings, days: {}, workouts: [], foods: foodTable(), today: '2027-02-01' };
  it('n’envoie ni la conversation du coach, ni les charges, ni la note médicale', () => {
    const sent = JSON.stringify(chefContext(world, '2027-02-01'));
    for (const hidden of ['conversation sport', 'secret', '20 kg']) expect(sent).not.toContain(hidden);
    expect(sent).not.toContain('"poulet"');
  });
  it('valide puis applique un changement de stock, et refuse un aliment exclu', () => {
    const actions = validate([{ type: 'stock', stock: [{ food: 'riz', qty: 500, op: 'add' }, { food: 'inconnu', qty: 1, op: 'add' }] }, recipe('Riz au poulet', 'poulet')], world, '2027-02-01');
    expect(actions.map((a) => a.type)).toEqual(['stock']);
    expect(apply(actions, world).settings.pantry).toEqual({ riz: 500 });
  });
});
