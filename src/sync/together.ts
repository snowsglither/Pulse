/** PULSE Together : amis et séances communes. Seul ce qui est nécessaire à la séance circule. */
import { EXERCISE_BY_ID, exerciseOf } from '../data/exercises';
import { alternatives, equivalents, available, fits, resolveSession, type Resolved } from '../engine/training';
import type { Location, SessionCode, Settings, Workout } from '../types';
import { supabase } from './client';

export interface PlanItem { slot: number; exercise: string; sets: number; reps: string }
export interface Shared { id: string; host: string; code: SessionCode; name: string; location: Location; date: string; time: string; minutes: number; plan: PlanItem[]; status: 'open' | 'cancelled' }
export interface Share { ia?: boolean; niveau?: string; fatigue?: number; contraintes?: string; objectif?: string }
export interface Participant { session_id: string; user_id: string; status: 'invited' | 'accepted' | 'declined' | 'left'; share: Share; progress: { done: number[] } }
export interface Proposal { id: number; session_id: string; user_id: string; slot: number; exercise_id: string; status: string }
export interface Person { id: string; display_name: string; pulse_id: string }
export interface Friendship { requester: string; addressee: string; status: 'pending' | 'accepted' }

const must = <T>(r: { data: T; error: unknown }) => { if (r.error) throw r.error; return r.data; };

export async function loadTogether() {
  const [people, friendships, sessions, participants, proposals] = await Promise.all([
    supabase.rpc('my_people'), supabase.from('friendships').select('*'),
    supabase.from('shared_sessions').select('*').eq('status', 'open').order('date', { ascending: false }).limit(30),
    supabase.from('shared_participants').select('*'), supabase.from('shared_proposals').select('*').eq('status', 'open'),
  ]);
  return {
    people: must(people) as Person[], friendships: must(friendships) as Friendship[], sessions: must(sessions) as Shared[],
    participants: must(participants) as Participant[], proposals: must(proposals) as Proposal[],
  };
}
export type Together = Awaited<ReturnType<typeof loadTogether>>;

export const planFrom = (code: SessionCode, location: Location, date: string, settings: Settings, minutes: number): PlanItem[] =>
  // une fiche de bibliothèque n'existe que chez moi : l'équivalent commun la remplace
  resolveSession(code, location, date, settings, {}, { minutes }).map((r) => ({
    slot: r.slot, exercise: (r.exercise.source && equivalents(r.exercise, location, settings).find((x) => !x.source)?.id) || r.exercise.id, sets: r.sets, reps: r.reps,
  }));

/** La séance de chacun : mêmes exercices quand son matériel et ses contraintes le permettent, sinon son alternative. */
export function mySession(shared: Shared, settings: Settings): Resolved[] {
  return shared.plan.flatMap((p, i) => {
    const wanted = EXERCISE_BY_ID[p.exercise];
    if (!wanted) return [];
    const similar = equivalents(wanted, shared.location, settings);
    const others = [...similar, ...alternatives(wanted, shared.location, settings).filter((o) => !similar.includes(o))];
    const exercise = available(wanted, settings) && fits(wanted, shared.location) ? wanted : similar[0];
    if (!exercise) return [];
    const sets = settings.profile?.level === 'debutant' ? Math.min(3, p.sets) : p.sets;
    const load = settings.loads[exercise.id];
    return [{ slot: p.slot, exercise: load ? { ...exercise, load } : exercise, sets, reps: p.reps, dose: `${sets}×${p.reps}`, main: i < 2,
      options: [exercise, ...others.filter((o) => o.id !== exercise.id)], equivalents: [exercise.id, ...similar.map((o) => o.id)], rpe: 'RPE 6–7 · 3–4 répétitions en réserve', replaced: exercise.id !== wanted.id }];
  });
}
/** Exercices du plan commun que je ne peux pas faire et pour lesquels il n'existe aucun équivalent : dits, jamais cachés. */
export const missingFor = (shared: Shared, settings: Settings) => {
  const mine = new Set(mySession(shared, settings).map((r) => r.slot));
  return shared.plan.filter((p) => !mine.has(p.slot)).map((p) => exerciseOf(p.exercise).name);
};
export const finishedSlots = (w: Workout) => w.exercises.filter((x) => x.sets.length && x.sets.every((s) => s.done)).map((x) => x.slot);

export async function createShared(userId: string, shared: Omit<Shared, 'id' | 'host' | 'status'>, friends: string[]) {
  const session = must(await supabase.from('shared_sessions').insert(shared).select().single()) as Shared;
  must(await supabase.from('shared_participants').insert({ session_id: session.id, user_id: userId, status: 'accepted' }));
  if (friends.length) must(await supabase.from('shared_participants').insert(friends.map((user_id) => ({ session_id: session.id, user_id, status: 'invited' }))));
  return session;
}
export const answer = async (sessionId: string, userId: string, patch: Partial<Pick<Participant, 'status' | 'share' | 'progress'>>) =>
  void must(await supabase.from('shared_participants').update({ ...patch, updated_at: new Date().toISOString() }).eq('session_id', sessionId).eq('user_id', userId));
export const friendRequest = async (code: string) => must(await supabase.rpc('friend_request', { code })) as string;
export const acceptFriend = async (requester: string, me: string) =>
  void must(await supabase.from('friendships').update({ status: 'accepted' }).eq('requester', requester).eq('addressee', me));
export const removeFriend = async (f: Friendship) => void must(await supabase.from('friendships').delete().eq('requester', f.requester).eq('addressee', f.addressee));
export const propose = async (session_id: string, slot: number, exercise_id: string) =>
  void must(await supabase.from('shared_proposals').insert({ session_id, slot, exercise_id }));
export const setPlan = async (id: string, plan: PlanItem[], name?: string) =>
  void must(await supabase.from('shared_sessions').update({ plan, ...(name ? { name: name.slice(0, 40) } : {}), updated_at: new Date().toISOString() }).eq('id', id));
export const cancelShared = async (id: string) => void must(await supabase.from('shared_sessions').update({ status: 'cancelled' }).eq('id', id));
export const decide = async (p: Proposal, shared: Shared, accept: boolean) => {
  if (accept) await setPlan(shared.id, shared.plan.map((x) => (x.slot === p.slot ? { ...x, exercise: p.exercise_id } : x)));
  must(await supabase.from('shared_proposals').update({ status: accept ? 'accepted' : 'declined' }).eq('id', p.id));
};

/** Recharge à chaque changement visible par ce compte (les règles RLS s’appliquent aussi au temps réel). */
export function watch(onChange: () => void) {
  let channel = supabase.channel(`together-${Math.random().toString(36).slice(2)}`);
  for (const table of ['shared_sessions', 'shared_participants', 'shared_proposals', 'friendships']) {
    channel = channel.on('postgres_changes', { event: '*', schema: 'public', table }, onChange);
  }
  // ce qui arrive pendant la connexion, ou pendant que l'iPhone dort, ne serait jamais diffusé : on relit
  channel.subscribe((status) => { if (status === 'SUBSCRIBED') onChange(); });
  const visible = () => { if (document.visibilityState === 'visible') onChange(); };
  document.addEventListener('visibilitychange', visible);
  return () => { document.removeEventListener('visibilitychange', visible); void supabase.removeChannel(channel); };
}
