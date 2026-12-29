// Notifie l'administrateur d'une demande d'inscription (Web Push, gratuit).
import { createClient } from 'jsr:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data: auth } = await admin.auth.getUser(req.headers.get('Authorization')?.replace('Bearer ', '') ?? '');
  if (!auth.user) return reply(401, { error: 'non connecté' });
  const { action } = await req.json().catch(() => ({ action: '' }));

  // les clés de signature sont créées ici au premier besoin et ne sortent jamais du serveur
  let { data: config } = await admin.from('push_config').select('*').eq('id', 1).maybeSingle();
  if (!config) {
    const keys = webpush.generateVAPIDKeys();
    await admin.from('push_config').upsert({ id: 1, public_key: keys.publicKey, private_key: keys.privateKey }, { onConflict: 'id', ignoreDuplicates: true });
    ({ data: config } = await admin.from('push_config').select('*').eq('id', 1).single());
  }
  if (action === 'key') return reply(200, { key: config!.public_key });
  if (action !== 'signup') return reply(400, { error: 'action inconnue' });

  // une seule notification par demande, et seulement pour un compte réellement en attente
  const claimed = await admin.from('profiles').update({ notified_at: new Date().toISOString() })
    .eq('id', auth.user.id).eq('status', 'pending').is('notified_at', null).select('id');
  if (!claimed.data?.length) return reply(200, { sent: 0 });
  const { data: owner } = await admin.from('profiles').select('id').eq('role', 'owner').maybeSingle();
  if (!owner) return reply(200, { sent: 0 });
  const { data: devices } = await admin.from('push_subscriptions').select('endpoint, keys').eq('user_id', owner.id);
  webpush.setVapidDetails('https://snowsglither.github.io/Pulse/', config!.public_key, config!.private_key);
  let sent = 0;
  for (const device of devices ?? []) {
    try {
      await webpush.sendNotification({ endpoint: device.endpoint, keys: device.keys }, JSON.stringify({ title: 'PULSE', body: 'Nouvelle demande d’inscription à valider.', url: './#/administration' }));
      sent++;
    } catch (e) {
      if ([404, 410].includes((e as { statusCode?: number }).statusCode ?? 0)) await admin.from('push_subscriptions').delete().eq('endpoint', device.endpoint);
    }
  }
  return reply(200, { sent });
});
