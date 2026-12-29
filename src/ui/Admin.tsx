import { useEffect, useState } from 'react';
import { useStore } from '../state/store';
import { enableNotifications, invoke } from '../sync/account';
import { supabase } from '../sync/client';
import { useAccess } from './Gate';
import { Card, Empty, fmt, NumberField, PageHead } from './common';

interface Row { id: string; email: string; display_name: string; pulse_id: string; role: string; status: string; confirmed: boolean; ai_limit: number; ai_requests: number; ai_tokens: number }
const STATUS: Record<string, string> = { pending: 'En attente', approved: 'Accepté', rejected: 'Refusé', suspended: 'Suspendu', revoked: 'Révoqué' };

export function Admin() {
  const { account } = useAccess();
  const { notify } = useStore();
  const [rows, setRows] = useState<Row[]>([]);
  const [config, setConfig] = useState<{ ai_enabled: boolean; ai_monthly_requests: number } | null>(null);
  const [ollama, setOllama] = useState<string>('');

  const load = async () => {
    const [accounts, settings] = await Promise.all([supabase.rpc('admin_accounts'), supabase.rpc('admin_config')]);
    if (accounts.error || settings.error) return notify('Administration indisponible hors connexion.');
    setRows(accounts.data as Row[]);
    setConfig(settings.data as never);
  };
  // le serveur vérifie de toute façon le rôle à chaque appel
  useEffect(() => { if (account?.role === 'owner') load(); }, [account?.role]);
  if (account?.role !== 'owner') return <div><h1>Administration</h1><Empty>Réservé à l’administrateur.</Empty></div>;

  const set = async (row: Row, status: string, limit = row.ai_limit) => {
    const { error } = await supabase.rpc('admin_set_account', { target: row.id, new_status: status, new_limit: Math.min(1000, Math.round(limit)) });
    if (error) notify(error.message.includes('confirmée') ? 'Cette adresse e-mail n’est pas encore confirmée.' : 'Modification impossible.');
    load();
  };
  const setAi = async (enabled: boolean, requests: number) => {
    if (enabled && !config?.ai_enabled && !confirm('Activer l’IA peut consommer du crédit payant sur ton compte Ollama. Continuer ?')) return;
    const { error } = await supabase.rpc('admin_set_config', { enabled, requests: Math.round(requests) });
    if (error) notify('Modification impossible.');
    load();
  };
  const balance = async () => {
    setOllama('Lecture…');
    try {
      const r = await invoke<{ configured: boolean; balance?: unknown; usage?: unknown }>('coach', { task: 'balance' });
      setOllama(r.configured ? JSON.stringify({ solde: r.balance, consommation: r.usage }, null, 2) : 'Aucune clé Ollama dans les secrets Supabase.');
    } catch { setOllama('Ollama injoignable.'); }
  };

  return (
    <div>
      <PageHead title="Administration" />
      <Card title="Comptes">
        {!rows.length && <Empty>Aucun compte.</Empty>}
        {rows.map((r) => (
          <div key={r.id} className="account-row">
            <p><b>{r.display_name || r.email}</b> <span className="muted small">{r.email} · {r.pulse_id}</span><br />
              <span className="muted small">{r.role === 'owner' ? 'Administrateur' : STATUS[r.status]}{r.confirmed ? '' : ' · e-mail non confirmé'} · IA ce mois : {r.ai_requests} demandes, {fmt(r.ai_tokens)} jetons</span></p>
            <NumberField label="Demandes IA / mois" value={r.ai_limit} max={1000} onCommit={(v) => set(r, r.status, v ?? 0)} />
            {r.role !== 'owner' && (
              <div className="actions">
                {r.status !== 'approved' && <button type="button" className="primary" disabled={!r.confirmed} onClick={() => set(r, 'approved')}>{r.status === 'pending' ? 'Accepter' : 'Réactiver'}</button>}
                {r.status === 'pending' && <button type="button" onClick={() => set(r, 'rejected')}>Refuser</button>}
                {r.status === 'approved' && <button type="button" onClick={() => set(r, 'suspended')}>Suspendre</button>}
                {(r.status === 'approved' || r.status === 'suspended') && <button type="button" className="danger" onClick={() => { if (confirm(`Révoquer l’accès de ${r.display_name || r.email} ?`)) set(r, 'revoked'); }}>Révoquer</button>}
              </div>
            )}
          </div>
        ))}
        <div className="actions">
          <button type="button" onClick={load}>Actualiser</button>
          <button type="button" onClick={() => enableNotifications().then(notify, () => notify('Activation impossible.'))}>Me notifier les demandes</button>
        </div>
      </Card>
      {config && (
        <Card title="Consommation IA">
          <label className="toggle"><input type="checkbox" checked={config.ai_enabled} onChange={(e) => setAi(e.target.checked, config.ai_monthly_requests)} /> Coach IA activé</label>
          <NumberField label="Plafond de demandes par mois, tous comptes confondus" value={config.ai_monthly_requests} max={100000} onCommit={(v) => setAi(config.ai_enabled, v ?? 0)} />
          <p className="muted">Ce mois-ci : {rows.reduce((n, r) => n + r.ai_requests, 0)} demandes, {fmt(rows.reduce((n, r) => n + Number(r.ai_tokens), 0))} jetons.</p>
          <button type="button" onClick={balance}>Voir mon solde Ollama (gratuit)</button>
          {ollama && <pre className="small">{ollama}</pre>}
        </Card>
      )}
    </div>
  );
}
