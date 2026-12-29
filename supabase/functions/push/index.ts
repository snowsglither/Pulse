// Notifications Web Push (gratuites). Le serveur choisit lui-même les destinataires d'après la base.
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
  const me = auth.user.id;
  const body = await req.json().catch(() => ({}));

  // les clés de signature sont créées ici au premier besoin et ne sortent jamais du serveur
  let { data: config } = await admin.from('push_config').select('*').eq('id', 1).maybeSingle();
  if (!config) {
    const keys = webpush.generateVAPIDKeys();
    await admin.from('push_config').upsert({ id: 1, public_key: keys.publicKey, private_key: keys.privateKey }, { onConflict: 'id', ignoreDuplicates: true });
    ({ data: config } = await admin.from('push_config').select('*').eq('id', 1).single());
  }
  if (body.action === 'key') return reply(200, { key: config!.public_key });

  const { data: profile } = await admin.from('profiles').select('status, display_name, pulse_id').eq('id', me).single();
  const name = profile?.display_name || profile?.pulse_id || 'Quelqu’un';
  let recipients: string[] = [], text = '', url = './#/ensemble', tag = '';

  if (body.action === 'signup') {
    // une seule notification par demande, et seulement pour un compte réellement en attente
    const claimed = await admin.from('profiles').update({ notified_at: new Date().toISOString() })
      .eq('id', me).eq('status', 'pending').is('notified_at', null).select('id');
    if (!claimed.data?.length) return reply(200, { sent: 0 });
    const { data: owner } = await admin.from('profiles').select('id').eq('role', 'owner').maybeSingle();
    recipients = owner ? [owner.id] : [];
    text = 'Nouvelle demande d’inscription à valider.';
    url = './#/administration';
    tag = 'signup';
  } else {
    if (profile?.status !== 'approved') return reply(403, { error: 'compte non approuvé' });
    if (body.action === 'friend') {
      const { data: rows } = await admin.from('friendships').select('requester, addressee, status').or(`requester.eq.${me},addressee.eq.${me}`);
      const row = (rows ?? []).find((f) => (f.requester === me ? f.addressee : f.requester) === body.to);
      // demande envoyée par moi, ou demande de l'autre que je viens d'accepter
      if (row && row.status === 'pending' && row.requester === me) text = `${name} veut t’ajouter sur PULSE Together.`;
      if (row && row.status === 'accepted' && row.addressee === me) text = `${name} a accepté ta demande.`;
      if (text) recipients = [body.to];
      tag = `friend-${row?.status}`;
    } else if (body.action === 'session') {
      const { data: session } = await admin.from('shared_sessions').select('id, host, date, status').eq('id', String(body.sessionId)).maybeSingle();
      const { data: people } = session ? await admin.from('shared_participants').select('user_id, status').eq('session_id', session.id) : { data: [] };
      const mine = people?.find((p) => p.user_id === me);
      if (!session || (session.host !== me && mine?.status !== 'accepted')) return reply(403, { error: 'séance inaccessible' });
      const host = session.host === me;
      const others = (statuses: string[]) => (people ?? []).filter((p) => p.user_id !== me && statuses.includes(p.status)).map((p) => p.user_id);
      const day = new Date(`${session.date}T12:00:00`).toLocaleDateString('fr-BE', { day: 'numeric', month: 'long' });
      if (body.event === 'invite' && host) { recipients = others(['invited']); text = `${name} t’invite à une séance le ${day}.`; }
      else if (body.event === 'plan' && host) { recipients = others(['accepted']); text = `La séance commune du ${day} a changé.`; }
      else if (body.event === 'cancel' && host && session.status === 'cancelled') { recipients = others(['accepted', 'invited']); text = `La séance du ${day} est annulée.`; }
      else if (body.event === 'joined' && !host) { recipients = [session.host]; text = `${name} participe à la séance du ${day}.`; }
      else if (body.event === 'proposal' && !host) { recipients = [session.host]; text = `${name} propose un changement d’exercice.`; }
      tag = `${body.event}-${session.id}`;
    } else return reply(400, { error: 'action inconnue' });
  }

  webpush.setVapidDetails('https://snowsglither.github.io/Pulse/', config!.public_key, config!.private_key);
  let sent = 0;
  for (const recipient of recipients) {
    if (body.action !== 'signup') {
      // pas deux fois la même notification en moins de 10 minutes
      const { data: last } = await admin.from('push_log').select('sent_at').eq('sender', me).eq('recipient', recipient).eq('tag', tag).maybeSingle();
      if (last && Date.now() - Date.parse(last.sent_at) < 600000) continue;
      await admin.from('push_log').upsert({ sender: me, recipient, tag, sent_at: new Date().toISOString() });
    }
    const { data: devices } = await admin.from('push_subscriptions').select('endpoint, keys').eq('user_id', recipient);
    for (const device of devices ?? []) {
      try {
        await webpush.sendNotification({ endpoint: device.endpoint, keys: device.keys }, JSON.stringify({ title: 'PULSE', body: text, url }));
        sent++;
      } catch (e) {
        if ([404, 410].includes((e as { statusCode?: number }).statusCode ?? 0)) await admin.from('push_subscriptions').delete().eq('endpoint', device.endpoint);
      }
    }
  }
  return reply(200, { sent });
});
