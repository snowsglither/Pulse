import { useEffect, useState } from 'react';
import { useStore } from '../state/store';
import { enableNotifications, invoke } from '../sync/account';
import { supabase } from '../sync/client';
import { useAccess } from './Gate';
import { Card, Empty, fmt, NumberField, PageHead } from './common';

interface Row { id: string; email: string; display_name: string; pulse_id: string; role: string; status: string; confirmed: boolean; ai_limit: number; ai_budget: number; ai_requests: number; ai_tokens: number; ai_cost: number }
interface Config { ai_enabled: boolean; ai_monthly_requests: number; ai_monthly_budget_usd: number }
const usd = (v: number) => `${Number(v).toLocaleString('fr-BE', { minimumFractionDigits: 2, maximumFractionDigits: 4 })} $`;
const STATUS: Record<string, string> = { pending: 'En attente', approved: 'Accepté', rejected: 'Refusé', suspended: 'Suspendu', revoked: 'Révoqué' };

export function Admin() {
  const { account } = useAccess();
  const { notify } = useStore();
  const [rows, setRows] = useState<Row[]>([]);
  const [config, setConfig] = useState<Config | null>(null);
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

  const set = async (row: Row, status: string, limit = row.ai_limit, budget = Number(row.ai_budget)) => {
    const { error } = await supabase.rpc('admin_set_account', { target: row.id, new_status: status, new_limit: Math.min(100000, Math.round(limit)), new_budget: Math.min(1000, budget) });
    if (error) notify(error.message.includes('confirmée') ? 'Cette adresse e-mail n’est pas encore confirmée.' : 'Modification impossible.');
    load();
  };
  const setAi = async (patch: Partial<Config>) => {
    const next = { ...config!, ...patch };
    if (next.ai_enabled && !config!.ai_enabled && !confirm('Activer l’IA consomme le crédit de ton compte Ollama, dans les limites fixées ici. Continuer ?')) return;
    const { error } = await supabase.rpc('admin_set_config', { enabled: next.ai_enabled, requests: Math.min(100000, Math.round(next.ai_monthly_requests)), budget: Math.min(10000, Number(next.ai_monthly_budget_usd)) });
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
              <span className="muted small">{r.role === 'owner' ? 'Administrateur' : STATUS[r.status]}{r.confirmed ? '' : ' · e-mail non confirmé'} · IA ce mois : {r.ai_requests} demandes, {fmt(r.ai_tokens)} jetons, {usd(r.ai_cost)}</span></p>
            <NumberField label="Demandes IA / mois" value={r.ai_limit} max={100000} onCommit={(v) => set(r, r.status, v ?? 0)} />
            <NumberField label="Budget IA / mois ($)" value={Number(r.ai_budget)} max={1000} onCommit={(v) => set(r, r.status, r.ai_limit, v ?? 0)} />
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
          <label className="toggle"><input type="checkbox" checked={config.ai_enabled} onChange={(e) => setAi({ ai_enabled: e.target.checked })} /> Coach IA activé</label>
          <div className="row">
            <NumberField label="Demandes par mois, tous comptes" value={config.ai_monthly_requests} max={100000} onCommit={(v) => setAi({ ai_monthly_requests: v ?? 0 })} />
            <NumberField label="Budget par mois, tous comptes ($)" value={Number(config.ai_monthly_budget_usd)} max={10000} onCommit={(v) => setAi({ ai_monthly_budget_usd: v ?? 0 })} />
          </div>
          <p className="muted">Ce mois-ci : {rows.reduce((n, r) => n + r.ai_requests, 0)} demandes, {fmt(rows.reduce((n, r) => n + Number(r.ai_tokens), 0))} jetons, {usd(rows.reduce((n, r) => n + Number(r.ai_cost), 0))} estimés d’après le tarif public.</p>
          <button type="button" onClick={balance}>Voir mon solde Ollama (gratuit)</button>
          {ollama && <pre className="small">{ollama}</pre>}
        </Card>
      )}
      <Knowledge />
    </div>
  );
}

interface Sheet { id: number; title: string; body: string; status: string; evidence: string; stance: string; checked: string; sources: { titre: string; url: string }[] }
/** Les fiches du coach : rédigées par IA d'après des sources, à relire avant de les marquer vérifiées. */
function Knowledge() {
  const [sheets, setSheets] = useState<Sheet[]>([]);
  const [gaps, setGaps] = useState<{ query: string; hits: number }[]>([]);
  const load = () => Promise.all([
    supabase.from('knowledge').select('id, title, body, status, evidence, stance, checked, sources').order('status').order('title'),
    supabase.from('knowledge_gaps').select('query, hits').order('hits', { ascending: false }).limit(20),
  ]).then(([a, b]) => { setSheets((a.data ?? []) as Sheet[]); setGaps(b.data ?? []); });
  useEffect(() => { load(); }, []);
  const set = async (id: number, status: string) => { await supabase.from('knowledge').update({ status, checked_at: new Date().toISOString().slice(0, 10) }).eq('id', id); load(); };
  return (
    <Card title={`Connaissances du coach (${sheets.filter((s) => s.status === 'verifie').length} / ${sheets.length} relues)`}>
      {sheets.map((s) => (
        <details key={s.id} className="history">
          <summary>{s.title} · {s.status === 'verifie' ? 'relue' : s.status === 'propose' ? 'en attente' : 'sourcée, non relue'}</summary>
          <p>{s.body}</p><p className="muted small">Niveau de preuve : {s.evidence} · {s.stance} · vérifiée sur : {s.checked}</p>
          <ul>{s.sources.map((x) => <li key={x.url}><a href={x.url} target="_blank" rel="noreferrer">{x.titre}</a></li>)}</ul>
          <div className="actions">
            {s.status !== 'verifie' && <button type="button" onClick={() => set(s.id, 'verifie')}>Marquer comme relue</button>}
            {s.status !== 'propose' && <button type="button" onClick={() => set(s.id, 'propose')}>Retirer du coach</button>}
          </div>
        </details>
      ))}
      {gaps.length > 0 && <><h3>Sujets demandés sans fiche</h3><ul>{gaps.map((g) => <li key={g.query}>{g.query} ({g.hits})</li>)}</ul></>}
    </Card>
  );
}
