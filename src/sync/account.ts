/** Qui est connecté et a-t-il le droit d’entrer ? La vraie barrière est dans la base (RLS) ; ceci pilote l’écran. */
import { getMeta, setMeta } from '../storage/db';
import { supabase } from './client';

export interface Account { userId: string; role: 'member' | 'owner'; status: string; pulseId: string; name: string }
export interface Access { isPrivate: boolean; account: Account | null }

/** Hors connexion, on se fie au dernier état connu sur cet appareil. */
export async function readAccess(): Promise<Access> {
  let isPrivate = (await getMeta<boolean>('private')) ?? false;
  let account = (await getMeta<Account | null>('account')) ?? null;
  if (!navigator.onLine) return { isPrivate, account };
  try {
    const rpc = await supabase.rpc('app_is_private').abortSignal(AbortSignal.timeout(12000));
    if (!rpc.error) { isPrivate = !!rpc.data; await setMeta('private', isPrivate); }
    const { data, error } = await supabase.auth.getSession();
    if (!data.session) {
      if (!error) { account = null; await setMeta('account', null); }
    } else {
      const row = await supabase.from('profiles').select('role,status,pulse_id,display_name').eq('id', data.session.user.id)
        .abortSignal(AbortSignal.timeout(12000)).single();
      if (row.data) {
        account = { userId: data.session.user.id, role: row.data.role, status: row.data.status, pulseId: row.data.pulse_id, name: row.data.display_name };
        await setMeta('account', account);
      }
    }
  } catch { /* réseau capricieux : dernier état connu */ }
  return { isPrivate, account };
}

export async function invoke<T = any>(name: string, body: unknown): Promise<T> {
  const { data, error } = await supabase.functions.invoke(name, { body: body as object });
  if (error) {
    const detail = await (error as { context?: Response }).context?.json?.().catch(() => null);
    throw new Error(detail?.error ?? 'indisponible');
  }
  return data as T;
}

const bytes = (base64: string) => Uint8Array.from(atob(base64.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
export async function enableNotifications(): Promise<string> {
  if (!('PushManager' in window) || !('serviceWorker' in navigator)) return 'Notifications indisponibles ici. Sur iPhone, ouvre l’application installée sur l’écran d’accueil.';
  if ((await Notification.requestPermission()) !== 'granted') return 'Notifications refusées.';
  const { key } = await invoke<{ key: string }>('push', { action: 'key' });
  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) });
  const { endpoint, keys } = subscription.toJSON();
  const { error } = await supabase.from('push_subscriptions').upsert({ endpoint, keys });
  if (error) throw error;
  return 'Notifications activées sur cet appareil.';
}
