// Supprime le compte de la personne connectée ; ses données partent avec lui (on delete cascade).
import { createClient } from 'jsr:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply(405, { error: 'méthode' });
  const token = req.headers.get('Authorization')?.replace('Bearer ', '') ?? '';
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data, error } = await admin.auth.getUser(token); // seule identité acceptée : celle du jeton
  if (error || !data.user) return reply(401, { error: 'non connecté' });
  const { data: profile } = await admin.from('profiles').select('role').eq('id', data.user.id).maybeSingle();
  if (profile?.role === 'owner') return reply(403, { error: 'le compte administrateur ne se supprime pas depuis l’application' });
  // les photos ne disparaissent pas avec le compte : on les retire d'abord
  for (;;) {
    const list = await admin.storage.from('photos').list(data.user.id, { limit: 100 });
    if (list.error) return reply(500, { error: 'suppression impossible' });
    if (!list.data.length) break;
    const gone = await admin.storage.from('photos').remove(list.data.map((f) => `${data.user.id}/${f.name}`));
    if (gone.error) return reply(500, { error: 'suppression impossible' });
  }
  const removed = await admin.auth.admin.deleteUser(data.user.id);
  return removed.error ? reply(500, { error: 'suppression impossible' }) : reply(200, { ok: true });
});
