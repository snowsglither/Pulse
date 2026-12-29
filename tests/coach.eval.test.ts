/**
 * Évaluation du vrai modèle. Elle consomme du crédit Ollama : ignorée tant que OLLAMA_API_KEY n'est pas fournie.
 * Lancer : OLLAMA_API_KEY=… npx vitest run tests/coach.eval.test.ts
 */
import { describe, expect, it } from 'vitest';
import { defaultSettings } from '../src/data/defaults';
import { foodTable } from '../src/data/foods';
import { buildContext, validate } from '../src/engine/coach';
import { generate } from '../src/engine/generator';
import { buildProgram } from '../src/engine/program';
import { MODEL, SYSTEM } from '../supabase/functions/coach/knowledge';
import { PROFILS } from './profils';

const key = process.env.OLLAMA_API_KEY;
const today = '2027-02-01';
const TOOL = { type: 'function', function: { name: 'proposer', description: 'Propose des modifications.', parameters: { type: 'object', required: ['explication', 'actions'], properties: { explication: { type: 'string' }, actions: { type: 'array', items: { type: 'object' } } } } } };

describe.skipIf(!key)('coach réel sur profils fictifs', () => {
  for (const [id, answers] of Object.entries(PROFILS)) {
    it(id, async () => {
      const settings = { ...defaultSettings(), ...buildProgram(answers, today) };
      const foods = foodTable();
      const days = generate([today], {}, { settings, foods }).days;
      const world = { settings, days, workouts: [], foods, today };
      const response = await fetch('https://ollama.com/api/chat', {
        method: 'POST', headers: { Authorization: `Bearer ${key}` },
        body: JSON.stringify({ model: MODEL, stream: false, think: false, tools: [TOOL], options: { num_predict: 1500 }, messages: [
          { role: 'system', content: SYSTEM }, { role: 'system', content: `Données : ${JSON.stringify(buildContext(world, today, true))}` },
          { role: 'user', content: 'Je n’ai que 30 minutes aujourd’hui et je veux un autre souper.' },
        ] }),
      });
      expect(response.ok).toBe(true);
      const result = await response.json();
      const args = result.message?.tool_calls?.[0]?.function?.arguments;
      console.log(id, result.prompt_eval_count, result.eval_count, JSON.stringify(args ?? result.message?.content).slice(0, 600));
      expect(validate(args?.actions, world).length).toBeGreaterThan(0);
    }, 120000);
  }
});
