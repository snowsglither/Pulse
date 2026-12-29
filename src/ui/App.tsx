import { useEffect, useState } from 'react';
import { CalendarDays, ChartNoAxesColumnIncreasing, Dumbbell, House, Settings as Gear, Sparkles, Users, ShoppingCart, Utensils } from 'lucide-react';
import { useStore } from '../state/store';
import { useSync } from '../sync/useSync';
import { Admin } from './Admin';
import { Calendar } from './Calendar';
import { Coach } from './Coach';
import { Logo } from './Logo';
import { Together } from './Together';
import { Nutrition } from './Nutrition';
import { Privacy } from './Privacy';
import { Progress } from './Progress';
import { Session } from './Session';
import { Settings } from './Settings';
import { Shopping } from './Shopping';
import { Today } from './Today';
import { Training } from './Training';

const NAV = [
  ['aujourdhui', 'Aujourd’hui', House], ['entrainement', 'Entraînement', Dumbbell], ['nutrition', 'Nutrition', Utensils],
  ['courses', 'Courses', ShoppingCart], ['calendrier', 'Calendrier', CalendarDays], ['progression', 'Progression', ChartNoAxesColumnIncreasing],
] as const;
const PAGES: Record<string, () => React.JSX.Element> = {
  aujourdhui: Today, entrainement: Training, seance: Session, nutrition: Nutrition, courses: Shopping, calendrier: Calendar, progression: Progress, parametres: Settings, coach: Coach, ensemble: Together, administration: Admin, confidentialite: Privacy,
};
const route = () => { const r = location.hash.replace('#/', ''); return PAGES[r] ? r : 'aujourdhui'; };

export function App() {
  const { toast, refresh } = useStore();
  useSync(refresh);
  const [page, setPage] = useState(route);
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const change = () => { setPage(route()); window.scrollTo(0, 0); };
    const net = () => setOnline(navigator.onLine);
    window.addEventListener('hashchange', change);
    setPage(route()); // l’adresse a pu changer entre l’affichage et cet abonnement
    window.addEventListener('online', net);
    window.addEventListener('offline', net);
    return () => { window.removeEventListener('hashchange', change); window.removeEventListener('online', net); window.removeEventListener('offline', net); };
  }, []);
  const Page = PAGES[page];
  const current = page === 'seance' ? 'entrainement' : page;
  return (
    <div className="shell">
      <aside className="sidebar">
        <Logo />
        <nav aria-label="Navigation principale">
          {NAV.map(([id, label, Icon]) => <a key={id} href={`#/${id}`} className={current === id ? 'on' : ''} aria-current={current === id ? 'page' : undefined}><Icon size={28} />{label}</a>)}
          <a href="#/coach" className={current === 'coach' ? 'on' : ''}><Sparkles size={28} />Coach</a>
          <a href="#/ensemble" className={current === 'ensemble' ? 'on' : ''}><Users size={28} />Together</a>
        </nav>
        <a className={`settings ${current === 'parametres' ? 'on' : ''}`} href="#/parametres"><Gear size={28} />Paramètres</a>
      </aside>
      <header className="mobile-top"><Logo /><span><a href="#/coach" aria-label="Coach"><Sparkles size={22} /></a><a href="#/ensemble" aria-label="PULSE Together"><Users size={22} /></a><a href="#/parametres" aria-label="Paramètres"><Gear size={22} /></a></span></header>
      <main>
        {!online && <p className="offline" role="status">Hors connexion : l’application reste utilisable, tes données sont enregistrées sur l’appareil.</p>}
        <Page />
      </main>
      <nav className="tabbar" aria-label="Navigation">
        {NAV.map(([id, label, Icon]) => <a key={id} href={`#/${id}`} className={current === id ? 'on' : ''} aria-current={current === id ? 'page' : undefined}><Icon size={22} /><span>{label}</span></a>)}
      </nav>
      <div className="toast" role="status" aria-live="polite">{toast && <span>{toast}</span>}</div>
    </div>
  );
}
