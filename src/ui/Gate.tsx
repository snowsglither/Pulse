import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { defaultSettings } from '../data/defaults';
import { loadData, wipeAll } from '../storage/db';
import { useStore } from '../state/store';
import { giveConsent, invoke, readAccess, signOut, type Access } from '../sync/account';
import { linkedUser, recovering, supabase, syncNow } from '../sync/client';
import { Account } from './Account';
import { Logo } from './Logo';
import { HealthConsent, Privacy } from './Privacy';
import { Questionnaire } from './Questionnaire';
import { Card } from './common';

const Ctx = createContext<Access>({ account: null });
export const useAccess = () => useContext(Ctx);

const REFUSED: Record<string, string> = {
  rejected: 'Ta demande d’inscription a été refusée.', suspended: 'Ton accès est suspendu.', revoked: 'Ton accès a été retiré.',
};

export function Gate({ children }: { children: ReactNode }) {
  const { data, reload, notify, toast } = useStore();
  const [access, setAccess] = useState<Access | null>(null);
  const [linked, setLinked] = useState<string | null>();
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const [recover, setRecover] = useState(recovering);
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const change = () => setHash(location.hash);
    window.addEventListener('hashchange', change);
    return () => window.removeEventListener('hashchange', change);
  }, []);

  const check = useCallback(async () => { setAccess(await readAccess()); setLinked((await linkedUser()) ?? null); }, []);
  useEffect(() => {
    check();
    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') setRecover(true);
      if (event === 'USER_UPDATED') setRecover(false);
      setTimeout(check, 0); // ne pas appeler Supabase depuis son propre rappel
    });
    const visible = () => { if (document.visibilityState === 'visible') check(); };
    window.addEventListener('online', check);
    document.addEventListener('visibilitychange', visible);
    return () => { sub.subscription.unsubscribe(); window.removeEventListener('online', check); document.removeEventListener('visibilitychange', visible); };
  }, [check]);

  const account = access?.account ?? null;
  const waiting = account?.status === 'pending';
  useEffect(() => {
    if (!waiting || !account) return;
    invoke('push', { action: 'signup' }).catch(() => {}); // prévient l’administrateur une seule fois
    const channel = supabase.channel('mon-compte')
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'profiles', filter: `id=eq.${account.userId}` }, check).subscribe();
    const timer = setInterval(check, 30000);
    return () => { clearInterval(timer); void supabase.removeChannel(channel); };
  }, [waiting, account?.userId, check]);

  if (!access || linked === undefined) return <div className="boot"><span className="spinner" />Ouverture de PULSE…</div>;
  const inside = <Ctx.Provider value={access}>{children}</Ctx.Provider>;

  const page = (content: ReactNode) => (
    <div className="gate"><Logo />{content}<div className="toast" role="status">{toast && <span>{toast}</span>}</div></div>
  );
  // lisible avant toute inscription
  if (hash === '#/confidentialite' && (!account || account.status !== 'approved' || !linked)) return page(<><Privacy /><a href="#/">Retour</a></>);
  if (!account || recover) return page(<><p className="muted">Application privée : connecte-toi ou demande un accès.</p><Account required /><a href="#/confidentialite">Confidentialité</a></>);
  if (account.status !== 'approved') {
    return page(
      <Card title={account.status === 'pending' ? 'En attente d’approbation' : 'Accès fermé'}>
        {account.status === 'pending' ? (
          <>
            <p>Ta demande est enregistrée. L’application s’ouvrira dès qu’elle sera acceptée.</p>
            <p>Ton identifiant PULSE : <b className="code">{account.pulseId}</b></p>
            <label className="field"><span>Ton prénom, pour que l’on te reconnaisse</span><input value={name || account.name} maxLength={40} onChange={(e) => setName(e.target.value)}
              onBlur={async () => { if (name.trim()) { await supabase.rpc('set_display_name', { name }); await check(); } }} /></label>
          </>
        ) : <p>{REFUSED[account.status]}</p>}
        <div className="actions">
          <button type="button" className="primary" onClick={check}>Vérifier</button>
          <button type="button" onClick={signOut}>Se déconnecter</button>
        </div>
      </Card>,
    );
  }

  const link = async (send: boolean) => {
    setBusy(true);
    try {
      if (!send) await wipeAll();
      if (!send) await loadData(defaultSettings());
      await giveConsent('health', true);
      const { data: auth } = await supabase.auth.getSession();
      if (!(await syncNow(auth.session, true))) throw new Error('hors connexion');
      await reload();
      await check();
    } catch { notify('Connexion impossible pour le moment. Réessaie.'); } finally { setBusy(false); }
  };
  const personal = !!data.settings.profile || data.workouts.length > 0 || Object.values(data.days).some((d) => Object.values(d.meals).some((m) => m.status !== 'planned'));

  if (linked && linked !== account.userId) {
    return page(
      <Card title="Appareil utilisé par un autre compte">
        <p>Les données de l’autre compte doivent être effacées de cet appareil avant de continuer.</p>
        <div className="actions">
          <button type="button" className="danger" disabled={busy} onClick={() => { if (confirm('Effacer de cet appareil les données de l’autre compte ?')) link(false); }}>Effacer et continuer</button>
          <button type="button" onClick={signOut}>Se déconnecter</button>
        </div>
      </Card>,
    );
  }
  // le propriétaire garde son profil existant et active la synchronisation quand il le souhaite (Paramètres)
  if (account.role === 'owner') return inside;
  if (!linked) {
    return page(
      <Card title="Ton espace personnel">
        <p>Tes données (profil, santé, repas, séances) sont enregistrées dans ton compte en ligne, visibles par toi seul dans l’application. L’hébergeur est Supabase, à Francfort.</p>
        {personal && <p className="note">Cet appareil contient déjà des données. Ne les envoie que si elles sont à toi.</p>}
        <div className="actions">
          <HealthConsent disabled={busy} label={personal ? 'Ce sont les miennes : les envoyer' : 'Continuer'} onAccept={() => link(true)} />
          {personal && <button type="button" className="danger" disabled={busy} onClick={() => { if (confirm('Effacer définitivement les données de cet appareil ?')) link(false); }}>Repartir de zéro</button>}
          <button type="button" onClick={signOut}>Se déconnecter</button>
        </div>
      </Card>,
    );
  }
  if (!data.settings.profile) return page(<Questionnaire />);
  return inside;
}
