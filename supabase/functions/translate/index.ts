// Traduction de la bibliothèque d'exercices, une seule fois par fiche et par langue. Travail ponctuel :
// inerte sans le jeton inscrit dans job_tokens (supprimé une fois le travail fini).
import { createClient } from 'jsr:@supabase/supabase-js@2';

const LIBRARY_URL = 'https://snowsglither.github.io/Pulse/library.json';
const LANGS: Record<string, string> = { fr: 'français (tutoiement)', nl: 'néerlandais (Belgique, tutoiement)' };
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const TOOL = {
  type: 'function',
  function: {
    name: 'traductions', description: 'Rend les fiches traduites.',
    parameters: { type: 'object', required: ['fiches'], properties: { fiches: { type: 'array', items: { type: 'object', required: ['id', 'nom', 'description'], properties: { id: { type: 'string' }, nom: { type: 'string' }, description: { type: 'string' } } } } } },
  },
};

Deno.serve(async (req) => {
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data: job } = await admin.from('job_tokens').select('token').eq('name', 'translate').maybeSingle();
  if (!job || req.headers.get('x-job-token') !== job.token) return reply(403, { error: 'refusé' });
  const { lang = 'fr', ids = [] } = await req.json();
  if (!LANGS[lang] || !Array.isArray(ids) || ids.length > 12) return reply(400, { error: 'demande invalide' });
  const done = await admin.from('exercise_translations').select('exercise_id').eq('lang', lang).in('exercise_id', ids);
  const skip = new Set((done.data ?? []).map((r) => r.exercise_id));
  const all: { id: string; en: string; desc: string; lang: string }[] = await (await fetch(LIBRARY_URL)).json();
  const todo = all.filter((e) => ids.includes(e.id) && e.lang === 'en' && !skip.has(e.id));
  if (!todo.length) return reply(200, { saved: 0, prompt: 0, completion: 0 });
  const response = await fetch('https://ollama.com/api/chat', {
    method: 'POST', headers: { Authorization: `Bearer ${Deno.env.get('OLLAMA_API_KEY')}`, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(120000),
    body: JSON.stringify({
      model: 'gemma4:31b', stream: false, think: false, options: { num_predict: 9000, temperature: 0.1 }, tools: [TOOL],
      messages: [
        { role: 'system', content: `Traduis des fiches d'exercices de musculation de l'anglais vers le ${LANGS[lang]}. Traduction fidèle : n'ajoute, ne retire et ne corrige aucune consigne, garde les nombres. « nom » : le nom usuel du mouvement dans les salles (garde les termes consacrés comme kettlebell, squat, deadlift si c'est l'usage). Description vide si la source est vide. Réponds uniquement avec l'outil « traductions », une fiche par identifiant reçu.` },
        { role: 'user', content: JSON.stringify(todo.map((e) => ({ id: e.id, nom: e.en, description: e.desc }))) },
      ],
    }),
  });
  if (!response.ok) return reply(502, { error: response.status });
  const result = await response.json();
  let args = result.message?.tool_calls?.[0]?.function?.arguments;
  if (typeof args === 'string') { try { args = JSON.parse(args); } catch { args = null; } }
  const source = new Map(todo.map((e) => [e.id, e]));
  // seules les fiches demandées, avec un nom, et une description quand la source en a une
  const rows = (Array.isArray(args?.fiches) ? args.fiches : []).flatMap((f: any) => {
    const e = source.get(String(f?.id));
    const name = String(f?.nom ?? '').trim().slice(0, 90), description = String(f?.description ?? '').trim().slice(0, 1600);
    return e && name && (!e.desc || description.length > e.desc.length / 3) ? [{ exercise_id: e.id, lang, name, description }] : [];
  });
  if (rows.length) await admin.from('exercise_translations').upsert(rows);
  return reply(200, { saved: rows.length, prompt: result.prompt_eval_count ?? 0, completion: result.eval_count ?? 0 });
});
