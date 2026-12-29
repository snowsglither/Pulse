/** Compte et synchronisation. L’adresse et la clé « publishable » sont publiques : la protection vient des règles RLS. */
import { createClient, type Session } from '@supabase/supabase-js';
import { getMeta, localStore, setMeta, trackExisting } from '../storage/db';
import { sync, type Remote, type RemoteRow } from './engine';
import type { Choice } from './merge';

const URL = 'https://klkptrgpmdgitleteuml.supabase.co';
const KEY = 'sb_publishable_mzDukzSVutFwf2xa0Ywqcw_bhT6-TAd';

export const supabase = createClient(URL, KEY, { auth: { persistSession: true, autoRefreshToken: true, flowType: 'implicit' } });
export const redirectTo = () => location.origin + location.pathname;

/** Lien « mot de passe oublié » : retenu dès le chargement, avant l’affichage de l’écran. */
export let recovering = false;
supabase.auth.onAuthStateChange((event) => {
  if (event === 'PASSWORD_RECOVERY') { recovering = true; location.hash = '#/parametres'; }
  if (event === 'USER_UPDATED') recovering = false;
});

const remote: Remote = {
  async pull(since) {
    const rows: RemoteRow[] = [];
    // marge d’une minute : une écriture en cours au moment du dernier passage n’est pas perdue
    const from = since ? new Date(Date.parse(since) - 60000).toISOString() : null;
    for (let page = 0; ; page++) {
      let query = supabase.from('records').select('kind,id,data,modified_at,synced_at').neq('kind', 'photo').order('synced_at').order('kind').order('id').range(page * 500, page * 500 + 499);
      if (from) query = query.gte('synced_at', from);
      const { data, error } = await query;
      if (error) throw error;
      rows.push(...(data as RemoteRow[]));
      if (data.length < 500) return rows;
    }
  },
  async push(rows) {
    for (let i = 0; i < rows.length; i += 200) {
      const { error } = await supabase.from('records').upsert(rows.slice(i, i + 200), { onConflict: 'user_id,kind,id' });
      if (error) throw error;
    }
  },
};

export const linkedUser = () => getMeta<string>('syncUser');
let running: Promise<{ pulled: number; pushed: number; lost: string[]; choices: Choice[] }> | null = null;
/** Une seule synchronisation à la fois. Ne fait rien tant que l’appareil n’est pas rattaché au compte connecté. */
export async function syncNow(session: Session | null, first = false) {
  if (!session || !navigator.onLine) return null;
  if (first) {
    await trackExisting();
  } else if ((await linkedUser()) !== session.user.id) return null;
  running ??= sync(localStore, remote, { first }).then(async (r) => {
    // les choix restent proposés, même après fermeture, jusqu'à ce qu'ils soient faits
    if (r.choices.length) {
      const before = (await getMeta<Choice[]>('conflits')) ?? [];
      await setMeta('conflits', [...before.filter((x) => !r.choices.some((y) => y.id === x.id)), ...r.choices]);
    }
    // ce que la fusion n'a pas pu garder reste affiché jusqu'à ce qu'on l'ait lu
    if (r.lost.length) window.dispatchEvent(new CustomEvent('pulse-conflit', { detail: r.lost }));
    return r;
  }).finally(() => { running = null; });
  const result = await running;
  if (first) await setMeta('syncUser', session.user.id);
  await setMeta('lastSync', new Date().toISOString());
  return result;
}
