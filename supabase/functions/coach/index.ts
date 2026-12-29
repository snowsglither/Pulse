// Seul point qui parle à Ollama Cloud. La clé vit dans les secrets de la fonction, jamais dans l'application.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { MODEL, SYSTEM } from './knowledge.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

// La qualité prime : le modèle réfléchit avant de répondre ; seul le budget de réponse varie.
const TASKS: Record<string, { maxTokens: number }> = { chat: { maxTokens: 4000 }, adjust: { maxTokens: 4000 }, programme: { maxTokens: 10000 }, together: { maxTokens: 8000 } };
// Tarif Ollama Cloud de gemma4, en dollars par million de jetons (relevé le 29/12/2026).
const PRICE = { input: 0.14, output: 0.40 };
const cost = (input: number, output: number) => (input * PRICE.input + output * PRICE.output) / 1e6;
const TOOL = {
  type: 'function',
  function: {
    name: 'proposer',
    description: 'Propose des modifications à valider par la personne.',
    parameters: {
      type: 'object', required: ['explication', 'actions'],
      properties: {
        explication: { type: 'string', description: 'Pourquoi ces changements, en quelques phrases.' },
        actions: {
          type: 'array',
          items: {
            type: 'object', required: ['type'],
            properties: {
              type: { type: 'string', enum: ['session', 'move', 'adjust', 'meal', 'week'], description: 'session : ajouter, remplacer ou annuler (code « aucune ») la séance d’une date, avec son lieu. move : déplacer une séance existante de from vers to. adjust : adapter les exercices ou la durée d’une séance. meal : changer un repas. week : semaine type.' },
              date: { type: 'string', description: 'AAAA-MM-JJ, toujours indiquée' }, from: { type: 'string' }, to: { type: 'string' },
              code: { type: 'string', description: 'A, B, C, D, E1, E2, E3 ou aucune' },
              location: { type: 'string', enum: ['home', 'gym'] },
              minutes: { type: 'number' }, fatigue: { type: 'number' },
              exercises: { type: 'array', description: 'Liste COMPLÈTE des exercices de la séance adaptée : ceux absents sont retirés.', items: { type: 'object', properties: { slot: { type: 'number' }, exercise: { type: 'string' }, sets: { type: 'number' }, reps: { type: 'string' } } } },
              slot: { type: 'string', enum: ['breakfast', 'lunch', 'dinner'] }, recipe: { type: 'string' },
              week: { type: 'array', items: { type: 'string' }, description: '7 valeurs du lundi au dimanche : code de séance ou aucune' },
            },
          },
        },
      },
    },
  },
};

const leaked = (r: any) => !r.message?.tool_calls?.length && /<call:|<tool_call|<\|/.test(r.message?.content ?? '');

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply(405, { error: 'méthode' });
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data: auth } = await admin.auth.getUser(req.headers.get('Authorization')?.replace('Bearer ', '') ?? '');
  if (!auth.user) return reply(401, { error: 'non connecté' });
  const { data: profile } = await admin.from('profiles').select('status, role, ai_consent_at').eq('id', auth.user.id).single();
  if (profile?.status !== 'approved') return reply(403, { error: 'compte non approuvé' });

  const raw = await req.text();
  if (raw.length > 60000) return reply(413, { error: 'demande trop longue' });
  let body: { task?: string; message?: string; context?: unknown; history?: { role: string; text: string }[] };
  try { body = JSON.parse(raw); } catch { return reply(400, { error: 'demande illisible' }); }
  const key = Deno.env.get('OLLAMA_API_KEY');

  if (body.task === 'balance') {
    // lecture du solde et de la consommation chez Ollama : aucun jeton consommé
    if (profile.role !== 'owner') return reply(403, { error: 'réservé à l’administrateur' });
    if (!key) return reply(200, { configured: false });
    const get = async (path: string) => {
      const r = await fetch(`https://ollama.com/api/${path}`, { headers: { Authorization: `Bearer ${key}` } });
      return r.ok ? await r.json() : { error: r.status };
    };
    return reply(200, { configured: true, balance: await get('balance'), usage: await get('usage?range=30d') });
  }

  const task = TASKS[body.task ?? ''];
  if (!task || typeof body.message !== 'string' || !body.message.trim() || body.message.length > 2000) return reply(400, { error: 'demande incomplète' });
  if (!key) return reply(503, { error: 'clé absente' });
  if (!profile.ai_consent_at) return reply(403, { error: 'consentement requis' });
  // on réserve le coût maximal possible avant l'appel, puis on le remplace par le coût réel
  const estimate = cost((SYSTEM.length + raw.length) / 3, task.maxTokens);
  const reserved = await admin.rpc('ai_reserve', { account: auth.user.id, task: body.task, model: MODEL, estimate });
  if (reserved.error) return reply(429, { error: reserved.error.message });

  const history = (Array.isArray(body.history) ? body.history.slice(-6) : [])
    .map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.text).slice(0, 800) }));
  try {
    const payload = JSON.stringify({
      model: MODEL, stream: false, think: true, options: { num_predict: task.maxTokens }, tools: [TOOL],
      messages: [
        { role: 'system', content: SYSTEM },
        { role: 'system', content: `Données : ${JSON.stringify(body.context ?? {})}` },
        ...history,
        { role: 'user', content: body.message },
      ],
    });
    const usage = { prompt: 0, completion: 0 };
    let result: any;
    // Gemma écrit parfois l'appel d'outil en texte au lieu de l'appeler : un seul nouvel essai
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await fetch('https://ollama.com/api/chat', {
        method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(90000), body: payload,
      });
      if (!response.ok) {
        if (!attempt) await admin.from('ai_usage').update({ cost_usd: 0 }).eq('id', reserved.data); // refusé par Ollama : rien n'est facturé
        return reply(502, { error: response.status === 402 || response.status === 429 ? 'crédit épuisé' : 'modèle indisponible' });
      }
      result = await response.json();
      usage.prompt += result.prompt_eval_count ?? 0;
      usage.completion += result.eval_count ?? 0;
      if (!leaked(result)) break;
    }
    if (leaked(result)) result.message.content = 'Je n’ai pas réussi à préparer la proposition. Reformule ta demande.';
    let args = result.message?.tool_calls?.[0]?.function?.arguments;
    if (typeof args === 'string') { try { args = JSON.parse(args); } catch { args = undefined; } }
    const spent = cost(usage.prompt, usage.completion);
    await admin.from('ai_usage').update({ ok: true, prompt_tokens: usage.prompt, completion_tokens: usage.completion, cost_usd: spent }).eq('id', reserved.data);
    return reply(200, {
      usage: { ...usage, cost: spent },
      text: String(args?.explication ?? result.message?.content ?? '').slice(0, 2000),
      actions: Array.isArray(args?.actions) ? args.actions : [],
    });
  } catch {
    return reply(502, { error: 'modèle indisponible' });
  }
});
