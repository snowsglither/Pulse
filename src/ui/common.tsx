import { useEffect, useRef, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { addDays, longDate, type ISODate } from '../core/date';
import { useStore } from '../state/store';

export const fmt = (v: number, digits = 0) => v.toLocaleString('fr-BE', { maximumFractionDigits: digits });
/** Récupère la nouvelle version puis recharge. Seuls les fichiers de l'application changent : les données restent. */
export async function updateApp() {
  try { await (await navigator.serviceWorker?.getRegistration())?.update(); } catch { /* hors connexion : le rechargement suffit */ }
  location.reload();
}
export const euro = (v: number) => v.toLocaleString('fr-BE', { style: 'currency', currency: 'EUR' });
export const unitOf = (u: 'g' | 'ml' | 'piece', qty = 2) => (u === 'piece' ? (qty > 1 ? 'pièces' : 'pièce') : u);
export const go = (path: string) => { location.hash = `#/${path}`; };
/** Accepte la virgule décimale belge ; champ vide = absent. */
export const parseNumber = (s: string): number | undefined => {
  const n = Number(s.trim().replace(',', '.'));
  return s.trim() !== '' && Number.isFinite(n) && n >= 0 ? n : undefined;
};

export function Card({ title, action, children, className = '' }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card ${className}`}>
      {(title || action) && <header className="card-head">{title && <h2>{title}</h2>}{action}</header>}
      {children}
    </section>
  );
}
export function Bar({ value, max, tone = 'accent', label }: { value: number; max: number; tone?: string; label: string }) {
  return (
    <div className="bar" role="progressbar" aria-label={label} aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={Math.round(max)}>
      <span className={`fill ${tone}`} style={{ width: `${Math.min(100, max ? (value / max) * 100 : 0)}%` }} />
    </div>
  );
}
export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map(([v, text]) => <button type="button" key={v} className={v === value ? 'on' : ''} aria-pressed={v === value} onClick={() => onChange(v)}>{text}</button>)}
    </div>
  );
}
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    document.body.classList.add('locked');
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current(); };
    window.addEventListener('keydown', key);
    return () => { window.removeEventListener('keydown', key); document.body.classList.remove('locked'); previous?.focus?.(); };
  }, []);
  return (
    <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref}>
        <header className="sheet-head"><h2>{title}</h2><button type="button" className="icon" aria-label="Fermer" onClick={onClose}><X /></button></header>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  );
}
export function DateSwitch({ date }: { date: ISODate }) {
  const { today, setDate } = useStore();
  return (
    <div className="date-switch">
      <button type="button" className="icon" aria-label="Jour précédent" onClick={() => setDate(addDays(date, -1))}><ChevronLeft size={18} /></button>
      <span>{longDate(date)}</span>
      <button type="button" className="icon" aria-label="Jour suivant" onClick={() => setDate(addDays(date, 1))}><ChevronRight size={18} /></button>
      {date !== today && <button type="button" className="chip on" onClick={() => setDate(today)}>Aujourd’hui</button>}
    </div>
  );
}
/** La même ligne sur chaque écran : les objectifs viennent d'une seule source. */
export function Targets() {
  const { data } = useStore();
  const d = data.settings.daily;
  return <p className="muted small targets">Objectif du jour : {fmt(d.kcal)} kcal · {fmt(d.proteinMin)}–{fmt(d.proteinMax)} g de protéines · {fmt(d.carbs)} g de glucides · {fmt(d.fat)} g de lipides</p>;
}
export function PageHead({ title, children }: { title: string; children?: ReactNode }) {
  return <header className="page-head"><h1>{title}</h1>{children}</header>;
}
export const Empty = ({ children }: { children: ReactNode }) => <p className="empty">{children}</p>;
/** Champ numérique validé à la sortie, sans écraser la saisie en cours. */
export function NumberField({ label, value, onCommit, suffix, placeholder, max }: {
  label: string; value: number | null | undefined; onCommit: (v: number | undefined) => void; suffix?: string; placeholder?: string; max?: number;
}) {
  const text = value == null ? '' : String(value).replace('.', ',');
  return (
    <label className="field">
      <span>{label}</span>
      <span className="input">
        <input key={text} inputMode="decimal" defaultValue={text} placeholder={placeholder} onBlur={(e) => {
          const n = parseNumber(e.target.value);
          if (e.target.value.trim() && (n === undefined || (max != null && n > max))) { e.target.value = text; return; }
          if (n !== (value ?? undefined)) onCommit(n);
        }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
        {suffix && <em>{suffix}</em>}
      </span>
    </label>
  );
}
