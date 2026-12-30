// Seul point qui parle à Ollama Cloud. La clé vit dans les secrets de la fonction, jamais dans l'application.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { MODEL, SYSTEM } from './knowledge.ts';
import { CHEF_ACTIONS, CHEF_SYSTEM, forbidden } from './chef.ts';
import { UNDERSTAND_SYSTEM, UNDERSTAND_TOOL } from './comprendre.ts';
import { unwrap, consenting, advice } from './library.ts';
import { resolveLogs, search, searchExercises, searchStudies, type Found, type Safety } from './search.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

// La qualité prime : le modèle réfléchit avant de répondre ; seul le budget de réponse varie.
const TASKS: Record<string, { maxTokens: number }> = { chat: { maxTokens: 8000 }, adjust: { maxTokens: 8000 }, programme: { maxTokens: 10000 }, together: { maxTokens: 8000 }, chef: { maxTokens: 6000 }, comprendre: { maxTokens: 1500 } };
// Tarif Ollama Cloud de gemma4, en dollars par million de jetons (relevé le 29/12/2026).
const PRICE = { input: 0.14, output: 0.40 };
const cost = (input: number, output: number) => (input * PRICE.input + output * PRICE.output) / 1e6;
const str = (description?: string) => ({ type: 'string', ...(description ? { description } : {}) });
const list = (items: unknown, description?: string) => ({ type: 'array', items, ...(description ? { description } : {}) });
const object = (properties: Record<string, unknown>) => ({ type: 'object', properties });
const SEARCH_TOOL = {
  type: 'function',
  function: {
    name: 'chercher_aliment',
    description: 'Cherche les valeurs nutritionnelles pour 100 g d’un aliment. Obligatoire avant toute action log.',
    parameters: {
      type: 'object', required: ['requete'],
      properties: { requete: str('Nom simple en français, un seul aliment à la fois'), marque: { type: 'boolean', description: 'vrai pour un produit de marque ou d’enseigne' } },
    },
  },
};
const tool = (name: string, description: string, properties: Record<string, unknown>, required: string[]) =>
  ({ type: 'function', function: { name, description, parameters: { type: 'object', required, properties } } });
const LOOKUPS = [
  SEARCH_TOOL,
  tool('chercher_exercice', 'Cherche dans la bibliothèque de 1 800 exercices quand la liste « exercices » ne suffit pas. Ne renvoie que ce qui est faisable.',
    { requete: str('nom ou mot-clé, en français ou en anglais (ex. kettlebell swing)'), lieu: { type: 'string', enum: ['home', 'gym'] } }, ['requete', 'lieu']),
  tool('consulter_connaissance', 'Fiches sourcées de PULSE sur les méthodes d’entraînement, la nutrition, les suppléments, la récupération.',
    { requete: str('quelques mots en français') }, ['requete']),
  tool('chercher_etude', 'Synthèses scientifiques (Europe PMC), seulement si aucune fiche ne répond.', { requete: str('mots-clés en anglais') }, ['requete']),
];
const TOOL = {
  type: 'function',
  function: {
    name: 'proposer',
    description: 'Propose des modifications à valider par la personne.',
    parameters: {
      type: 'object', required: ['explication', 'actions'],
      properties: {
        explication: str('Pourquoi ces changements, en quelques phrases.'),
        actions: list({
          type: 'object', required: ['action'],
          properties: {
            // « action » et non « type » : une propriété nommée « type » est perdue par le modèle
            action: { type: 'string', enum: ['create', 'update', 'delete', 'session', 'move', 'adjust', 'add', 'replace', 'week', 'meal', 'recipe', 'log', 'equipment', 'goal', 'like', 'remember', 'forget', 'stock'] },
            date: str('AAAA-MM-JJ du jour concerné ; obligatoire pour demain ou un autre jour'), from: str('move : date d’origine ; replace : identifiant de l’exercice à remplacer'), to: str(),
            code: str('code d’une séance enregistrée ou d’un modèle, ou aucune'),
            name: str('nom de la séance ou du plat'),
            location: { type: 'string', enum: ['home', 'gym'] },
            weekday: { type: 'number', description: 'create : jour habituel, 0 = lundi' },
            minutes: { type: 'number' }, fatigue: { type: 'number' },
            exercises: list(object({ slot: { type: 'number' }, exercise: str(), sets: { type: 'number' }, reps: str('nombre ou fourchette, ex. 8–12, 40 s, 10 min'), rest: { type: 'number', description: 'repos en SECONDES, ex. 90' }, load: str() }), 'create, update, adjust : liste COMPLÈTE, sans limite de nombre. add : seulement les nouveaux. replace : le seul remplaçant.'),
            slot: { type: 'string', enum: ['breakfast', 'lunch', 'dinner'] }, recipe: str('identifiant de recette'),
            ingredients: list(object({ food: str('identifiant d’aliment'), qty: { type: 'number', description: 'grammes, millilitres ou pièces' } })),
            steps: list(str()),
            label: str('log : intitulé du repas'),
            items: list(object({ ref: str('référence renvoyée par chercher_aliment'), name: str(), grams: { type: 'number' }, approx: { type: 'boolean', description: 'vrai si la quantité est estimée par toi' } })),
            add: list(str()), remove: list(str()),
            goal: { type: 'string', enum: ['seche', 'masse', 'recomposition', 'maintien', 'force', 'endurance', 'mobilite'] },
            kind: { type: 'string', enum: ['exercise', 'food', 'recipe'] }, id: str(), like: { type: 'boolean' },
            text: str('remember : information durable à retenir, une phrase'),
            months: { type: 'number', description: 'goal : durée en mois, recopiée telle que dite (« six mois » → 6). Ne la convertis jamais en semaines.' }, weeks: { type: 'number', description: 'goal : seulement si la personne parle en semaines' }, targetWeight: { type: 'number', description: 'goal : poids cible en kg, seulement si la personne le donne' },
            stock: list(object({ food: str('identifiant d’aliment'), qty: { type: 'number' }, op: { type: 'string', enum: ['add', 'set', 'remove'] } }), 'stock : changements du frigo'),
            week: list(str(), '7 valeurs du lundi au dimanche : code de séance ou aucune'),
          },
        }),
      },
    },
  },
};
const ROUNDS = 4;

const parse = (args: unknown): any => { if (typeof args !== 'string') return args ?? {}; try { return JSON.parse(args); } catch { return {}; } };
const leaked = (r: any) => !r.message?.tool_calls?.length && /<call:|<tool_call|<\||<proposer/.test(r.message?.content ?? '');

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
  if (body.task === 'comprendre') {
    // un seul appel court, sans réflexion ni recherche ; rien d'autre que la phrase, la date et les aliments permis
    const estimate = cost((UNDERSTAND_SYSTEM.length + raw.length) / 2, task.maxTokens);
    const reserved = await admin.rpc('ai_reserve', { account: auth.user.id, task: body.task, model: MODEL, estimate });
    if (reserved.error) return reply(429, { error: reserved.error.message });
    try {
      const response = await fetch('https://ollama.com/api/chat', {
        method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(20000),
        body: JSON.stringify({ model: MODEL, stream: false, think: false, options: { num_predict: task.maxTokens, temperature: 0.2 }, tools: [UNDERSTAND_TOOL],
          messages: [{ role: 'system', content: UNDERSTAND_SYSTEM }, { role: 'system', content: `Données : ${JSON.stringify(body.context ?? {})}` }, { role: 'user', content: body.message }] }),
      });
      if (!response.ok) throw new Error(String(response.status));
      const result = await response.json();
      const usage = { prompt: result.prompt_eval_count ?? 0, completion: result.eval_count ?? 0 };
      await admin.from('ai_usage').update({ ok: true, prompt_tokens: usage.prompt, completion_tokens: usage.completion, cost_usd: cost(usage.prompt, usage.completion) }).eq('id', reserved.data);
      const call = (result.message?.tool_calls ?? []).find((c: any) => c.function?.name === 'comprendre');
      return reply(200, { compris: call ? parse(call.function.arguments) : null, usage: { ...usage, cost: cost(usage.prompt, usage.completion) } });
    } catch {
      await admin.from('ai_usage').update({ ok: false }).eq('id', reserved.data);
      return reply(502, { error: 'modèle indisponible' });
    }
  }
  // séance commune : la liste envoyée par l'application est ignorée, le serveur la reconstruit
  let participants: Record<string, unknown>[] | undefined;
  let order: string[] | undefined; // qui est « personne 1, 2… » : rendu à l'hôte, jamais envoyé au modèle
  if (body.task === 'together') {
    const { sessionId, participants: _ignored, ...context } = (body.context ?? {}) as Record<string, unknown>;
    const { data: shared } = await admin.from('shared_sessions').select('id').eq('id', String(sessionId)).eq('host', auth.user.id).maybeSingle();
    if (!shared) return reply(403, { error: 'séance commune introuvable : recharge l’application' });
    const { data: rows } = await admin.from('shared_participants').select('user_id, status, share').eq('session_id', shared.id);
    const { data: agreed } = await admin.from('profiles').select('id').in('id', (rows ?? []).map((r) => r.user_id)).eq('status', 'approved').not('ai_consent_at', 'is', null);
    const consented = new Set((agreed ?? []).map((p) => p.id));
    participants = consenting(rows ?? [], consented);
    order = (rows ?? []).filter((r) => r.status === 'accepted' && consented.has(r.user_id)).map((r) => r.user_id);
    body.context = { ...context, participants };
  }
  // on réserve un coût large avant l'appel (plusieurs tours possibles), puis on le remplace par le coût réel
  const chef = body.task === 'chef';
  const system = chef ? CHEF_SYSTEM : SYSTEM;
  const estimate = cost(((system.length + raw.length) / 3) * 2, task.maxTokens);
  const reserved = await admin.rpc('ai_reserve', { account: auth.user.id, task: body.task, model: MODEL, estimate });
  if (reserved.error) return reply(429, { error: reserved.error.message });

  const history = (Array.isArray(body.history) ? body.history.slice(-6) : [])
    .map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.text).slice(0, 800) }));
  const usage = { prompt: 0, completion: 0 };
  const save = (ok: boolean) => admin.from('ai_usage').update({ ok, prompt_tokens: usage.prompt, completion_tokens: usage.completion, cost_usd: cost(usage.prompt, usage.completion) }).eq('id', reserved.data);
  try {
    const messages: any[] = [
      { role: 'system', content: system },
      { role: 'system', content: `Données : ${JSON.stringify(body.context ?? {})}` },
      ...history,
      { role: 'user', content: body.message },
    ];
    const found = new Map<string, Found>();
    const exercises = new Map<string, any>();
    const sources = new Map<string, string>();
    const safety = ((body.context as any)?.profilSecurite ?? {}) as Safety;
    const lookup = async (name: string, args: any): Promise<string> => {
      const query = String(args.requete ?? '').slice(0, 80);
      try {
        if (name === 'chercher_aliment') return await search(query, args.marque === true, found);
        if (name === 'chercher_exercice') return await searchExercises(query, args.lieu === 'gym' ? 'gym' : 'home', safety, exercises);
        if (name === 'chercher_etude') return await searchStudies(query, sources);
        const { data } = await admin.rpc('search_knowledge', { query });
        if (!data?.length) { await admin.rpc('note_gap', { query }); return 'Aucune fiche. Cherche une étude, ou dis que tu n’as pas de source fiable.'; }
        for (const k of data) for (const s of k.sources) sources.set(s.url, s.titre);
        return data.map((k: any) => `## ${k.title} (${k.stance} ; preuve : ${k.evidence} ; vérifié : ${k.checked}, sans relecture humaine)\n${k.body}${k.risk ? `\nPrécautions : ${k.risk}` : ''}`).join('\n');
      } catch { return 'Recherche indisponible pour le moment : ne complète pas de mémoire les valeurs manquantes.'; }
    };
    // séance commune : une consigne par personne est exigée, avec son niveau
    const people = body.task === 'together' ? participants?.length ?? 0 : 0;
    // le Chef n'a que ses actions et ses recherches
    const lookups = chef ? LOOKUPS.filter((l) => ['chercher_aliment', 'consulter_connaissance'].includes(l.function.name)) : LOOKUPS;
    const actionSchema = TOOL.function.parameters.properties.actions as any;
    const base = !chef ? TOOL : { ...TOOL, function: { ...TOOL.function, parameters: { ...TOOL.function.parameters, properties: { ...TOOL.function.parameters.properties,
      actions: { ...actionSchema, items: { ...actionSchema.items, properties: { ...actionSchema.items.properties, action: { type: 'string', enum: CHEF_ACTIONS } } } } } } } };
    const propose = !people ? base : { ...TOOL, function: { ...TOOL.function, parameters: { ...TOOL.function.parameters,
      required: ['explication', 'actions', 'parPersonne'],
      properties: { ...TOOL.function.parameters.properties, parPersonne: list(object({ personne: { type: 'number' },
        consigne: str('une phrase : son niveau et ce que cette personne ajuste (séries, répétitions, charge ou effort)') }), `exactement ${people} élément(s), un par participant`) } } } };
    let result: any;
    let proposal: any;
    let retries = 0;
    for (let round = 0; round < ROUNDS + retries; round++) {
      const response = await fetch('https://ollama.com/api/chat', {
        method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(90000),
        // au dernier tour, plus de recherche : il faut conclure
        body: JSON.stringify({ model: MODEL, stream: false, think: retries === 0, options: { num_predict: task.maxTokens }, tools: round < ROUNDS - 1 && !retries ? [...lookups, propose] : [propose], messages }),
      });
      if (!response.ok) {
        await save(false); // un appel refusé par Ollama n'est pas facturé ; les tours précédents le sont
        return reply(502, { error: response.status === 402 || response.status === 429 ? 'crédit épuisé' : 'modèle indisponible' });
      }
      result = await response.json();
      usage.prompt += result.prompt_eval_count ?? 0;
      usage.completion += result.eval_count ?? 0;
      const calls: any[] = result.message?.tool_calls ?? [];
      proposal = calls.find((c) => c.function?.name === 'proposer');
      if (proposal && people && retries < 1 && advice(parse(proposal.function.arguments).parPersonne, people).length < people) {
        messages.push(result.message, { role: 'tool', tool_name: 'proposer', content: `Incomplet : rappelle « proposer » avec la même séance et « parPersonne », une consigne pour chacune des ${people} personnes.` });
        proposal = undefined;
        retries++;
        continue;
      }
      if (proposal) break;
      const searches = calls.filter((c) => LOOKUPS.some((l) => l.function.name === c.function?.name)).slice(0, 8);
      if (searches.length) {
        messages.push(result.message);
        for (const c of searches) messages.push({ role: 'tool', tool_name: c.function.name, content: await lookup(c.function.name, parse(c.function.arguments)) });
        continue;
      }
      // Gemma écrit parfois l'appel d'outil en texte, ou rend une réponse vide : deux nouveaux essais, sans réflexion longue
      const silent = !String(result.message?.content ?? '').trim();
      if ((!leaked(result) && !silent) || retries >= 1) break;
      if (silent) messages.push({ role: 'user', content: 'Conclus maintenant avec l’outil « proposer ».' });
      retries++;
    }
    let args = parse(proposal?.function.arguments);
    const actionsOf = () => { const list = parse(args.actions); return Array.isArray(list) ? list : []; };
    const unusable = () => (!proposal && (leaked(result) || !String(result.message?.content ?? '').trim())) || (body.task === 'programme' && !actionsOf().length);
    if (unusable()) {
      // dernier recours quand l'appel d'outil n'est pas lisible : la même proposition en JSON, sans outil
      const response = await fetch('https://ollama.com/api/chat', {
        method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(60000),
        body: JSON.stringify({ model: MODEL, stream: false, think: false, options: { num_predict: task.maxTokens, temperature: 0.2 }, messages: [...messages, { role: 'user', content: `N’appelle aucun outil. Réponds uniquement par un objet JSON {"explication": "...", "actions": [{"action": "...", ...}]} conforme à ceci : ${JSON.stringify(TOOL.function.parameters.properties.actions)}` }] }),
      });
      if (response.ok) {
        const extra = await response.json();
        usage.prompt += extra.prompt_eval_count ?? 0;
        usage.completion += extra.eval_count ?? 0;
        const text = String(extra.message?.content ?? '');
        args = parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
      }
      if (!actionsOf().length && !String(args.explication ?? '').trim()) result.message.content = 'Je n’ai pas réussi à préparer la proposition. Reformule ta demande.';
    }
    let named = actionsOf().map(unwrap);
    if (chef) named = named.filter((a: any) => CHEF_ACTIONS.includes(a?.type));
    // exclusions relues dans les réglages du compte : la page ne peut pas les contourner
    const { data: saved } = await admin.from('records').select('data').eq('user_id', auth.user.id).eq('kind', 'settings').maybeSingle();
    const checked = forbidden(named, saved?.data ?? {});
    named = checked.actions;
    const logged = resolveLogs(named, found);
    const note = (checked.blocked.length ? ` Écarté à cause de tes exclusions : ${checked.blocked.join(', ')}.` : '')
      + (logged.missing.length ? ` Sans valeurs fiables, non comptés : ${logged.missing.join(', ')}.` : '')
      + (body.task === 'programme' && !logged.actions.length ? ' (Aucune séance n’a pu être préparée : réessaie.)' : '');
    await save(true);
    return reply(200, {
      usage: { ...usage, cost: cost(usage.prompt, usage.completion) },
      text: (String(args.explication ?? result.message?.content ?? '') + note).slice(0, 2000),
      actions: logged.actions,
      // fiches des exercices de la bibliothèque réellement proposés, et liens des sources consultées
      library: [...new Set<string>(logged.actions.flatMap((a: any) => (Array.isArray(a?.exercises) ? a.exercises.map((x: any) => x?.exercise) : [])))].flatMap((id) => exercises.get(id) ?? []),
      sources: [...sources].slice(0, 4).map(([url, titre]) => ({ url, titre })),
      // l'hôte voit exactement ce qui a été transmis au modèle sur les participants
      participants,
      ordre: order,
      consignes: people ? advice(args.parPersonne, people) : undefined,
    });
  } catch {
    return reply(502, { error: 'modèle indisponible' });
  }
});
