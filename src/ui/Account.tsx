import { useEffect, useState, type FormEvent } from 'react';
import type { Session } from '@supabase/supabase-js';
import { getMeta, setMeta, wipeAll } from '../storage/db';
import { useStore } from '../state/store';
import { linkedUser, recovering, redirectTo, supabase, syncNow } from '../sync/client';
import { Card } from './common';
import { useAccess } from './Gate';
import { syncPhotos } from '../sync/photos';

const MESSAGES: Record<string, string> = {
  invalid_credentials: 'E-mail ou mot de passe incorrect.',
  email_not_confirmed: 'Confirme d’abord ton adresse avec le lien reçu par e-mail.',
  over_email_send_rate_limit: 'Trop d’e-mails envoyés : réessaie dans une heure.',
  email_address_not_authorized: 'Cette adresse ne peut pas encore recevoir d’e-mail de PULSE.',
  weak_password: 'Mot de passe trop faible.',
  user_already_exists: 'Un compte existe déjà avec cette adresse.',
};
const explain = (e: unknown) => MESSAGES[(e as { code?: string }).code ?? ''] ?? 'Opération impossible. Vérifie ta connexion Internet et réessaie.';

export function Account({ required = false }: { required?: boolean }) {
  const [photos, setPhotos] = useState(false);
  const access = useAccess();
  const { refresh, notify } = useStore();
  const [session, setSession] = useState<Session | null>(null);
  const [linked, setLinked] = useState<string>();
  const [last, setLast] = useState<string>();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [reset, setReset] = useState(recovering);
  const [busy, setBusy] = useState(false);

  const read = async () => { setLinked(await linkedUser()); setLast(await getMeta<string>('lastSync')); setPhotos(!!(await getMeta<boolean>('syncPhotos'))); };
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((event, next) => { setSession(next); if (event === 'PASSWORD_RECOVERY') setReset(true); });
    read();
    return () => data.subscription.unsubscribe();
  }, []);

  const act = async (work: () => Promise<unknown>) => {
    setBusy(true);
    try { await work(); } catch (e) { notify(explain(e)); } finally { setBusy(false); await read(); }
  };
  const check = <T extends { error: unknown }>(result: T) => { if (result.error) throw result.error; return result; };

  const signIn = (e: FormEvent) => {
    e.preventDefault();
    act(async () => { check(await supabase.auth.signInWithPassword({ email, password })); setPassword(''); });
  };
  const signUp = () => act(async () => {
    const { data } = check(await supabase.auth.signUp({ email, password, options: { emailRedirectTo: redirectTo() } }));
    setPassword('');
    notify(data.session ? 'Compte créé.' : 'Compte créé : confirme ton adresse avec le lien reçu, puis connecte-toi.');
  });
  const forgot = () => act(async () => {
    check(await supabase.auth.resetPasswordForEmail(email, { redirectTo: redirectTo() }));
    notify('Si ce compte existe, un e-mail de réinitialisation est parti.');
  });
  const synchronize = (first: boolean) => act(async () => {
    const result = await syncNow(session, first);
    if (!result) return notify('Pas de connexion : la synchronisation reprendra plus tard.');
    await refresh();
    notify(`Synchronisé : ${result.pulled} reçu(s), ${result.pushed} envoyé(s).`);
  });
  const enable = async () => {
    if (linked && linked !== session!.user.id) {
      if (!confirm('Cet appareil contient les données d’un autre compte. Les effacer d’ici avant de continuer ?')) return;
      await wipeAll();
    } else if (!confirm('Envoyer les données de cet appareil (repas, séances, mesures, profil, santé) vers ton compte en ligne ?')) return;
    await synchronize(true);
  };
  const removeAccount = () => act(async () => {
    if (!confirm('Supprimer ton compte et TOUTES tes données en ligne ? Cet appareil garde sa copie locale.')) return;
    check(await supabase.functions.invoke('delete-account'));
    await supabase.auth.signOut({ scope: 'local' });
    notify('Compte et données en ligne supprimés.');
  });

  if (reset && session) {
    return (
      <Card title="Nouveau mot de passe">
        <form className="form" onSubmit={(e) => { e.preventDefault(); act(async () => { check(await supabase.auth.updateUser({ password })); setPassword(''); setReset(false); notify('Mot de passe modifié.'); }); }}>
          <label className="field"><span>Au moins 8 caractères</span><input type="password" autoComplete="new-password" minLength={8} required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
          <button type="submit" className="primary wide" disabled={busy}>Enregistrer</button>
        </form>
      </Card>
    );
  }
  return (
    <Card title="Compte et synchronisation">
      {!session ? (
        <form className="form" onSubmit={signIn}>
          {!required && <p className="muted wide">Un compte synchronise tes appareils.</p>}
          <label className="field"><span>E-mail</span><input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
          <label className="field"><span>Mot de passe</span><input type="password" autoComplete="current-password" minLength={8} required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
          <div className="actions wide">
            <button type="submit" className="primary" disabled={busy}>Se connecter</button>
            <button type="button" disabled={busy || !email || password.length < 8} onClick={signUp}>Créer un compte</button>
            <button type="button" className="link" disabled={busy || !email} onClick={forgot}>Mot de passe oublié</button>
          </div>
        </form>
      ) : (
        <>
          <p>Connecté : <b>{session.user.email}</b></p>
          {access.account && <p className="muted small">Identifiant PULSE : <b className="code">{access.account.pulseId}</b></p>}
          {linked === session.user.id
            ? <>
                <p className="muted">Synchronisation active. {last ? `Dernière : ${new Date(last).toLocaleString('fr-BE')}.` : ''}</p>
                <label className="toggle"><input type="checkbox" checked={photos} onChange={async (e) => {
                  const on = e.target.checked;
                  await setMeta('syncPhotos', on);
                  setPhotos(on);
                  if (on) act(async () => { await syncPhotos(session.user.id); notify('Photos synchronisées.'); });
                }} /> Synchroniser aussi mes photos de progression (espace privé)</label>
              </>
            : <p className="muted">Synchronisation pas encore activée sur cet appareil : rien n’a été envoyé.</p>}
          <div className="actions">
            {linked === session.user.id
              ? <button type="button" className="primary" disabled={busy} onClick={() => synchronize(false)}>Synchroniser maintenant</button>
              : <button type="button" className="primary" disabled={busy} onClick={enable}>Activer la synchronisation</button>}
            <button type="button" disabled={busy} onClick={() => act(() => supabase.auth.signOut({ scope: 'local' }))}>Se déconnecter</button>
            {access.account?.role !== 'owner' && <button type="button" className="danger" disabled={busy} onClick={removeAccount}>Supprimer mon compte</button>}
            {access.account?.role === 'owner' && <a className="button" href="#/administration">Administration</a>}
          </div>
        </>
      )}
    </Card>
  );
}
