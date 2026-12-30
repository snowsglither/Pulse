import { Component, useEffect, useState, type ReactNode } from 'react';
import { CalendarDays, ChartNoAxesColumnIncreasing, Dumbbell, House, Settings as Gear, Sparkles, ChefHat, Users, ShoppingCart, Utensils } from 'lucide-react';
import { useStore } from '../state/store';
import { useSync } from '../sync/useSync';
import { Admin } from './Admin';
import { BASE_FOODS } from '../data/foods';
import { Conflicts } from './Conflicts';
import { updateApp } from './common';
import { Calendar } from './Calendar';
import { Chef } from './Chef';
import { Goals } from './Goals';
import { Coach } from './Coach';
import { Logo } from './Logo';
import { MenuReview } from './MenuReview';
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
  aujourdhui: Today, entrainement: Training, seance: Session, nutrition: Nutrition, courses: Shopping, calendrier: Calendar, progression: Progress, parametres: Settings, coach: Coach, ensemble: Together, chef: Chef, objectifs: Goals, administration: Admin, confidentialite: Privacy,
};
const route = () => { const r = location.hash.replace('#/', ''); return PAGES[r] ? r : 'aujourdhui'; };

/** Une donnée invalide ne doit pas emporter toute l'application : le menu reste, rien n'est effacé. */
class PageBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { console.error(error); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="warning" role="alert">
        <div>
          <h1>Cet écran n’a pas pu s’afficher</h1>
          <p>Tes données sont intactes. Tu peux réessayer, ou passer par le menu.</p>
          <p className="muted small">{this.state.error.message}</p>
          <div className="actions">
            <button type="button" className="primary" onClick={() => this.setState({ error: null })}>Réessayer</button>
            <button type="button" onClick={() => location.reload()}>Recharger l’application</button>
          </div>
        </div>
      </div>
    );
  }
}

export function App() {
  const { toast, refresh } = useStore();
  useSync(refresh);
  const [page, setPage] = useState(route);
  const [online, setOnline] = useState(navigator.onLine);
  const [updated, setUpdated] = useState(false);
  const [lost, setLost] = useState<string[]>([]);
  useEffect(() => {
    const conflict = (e: Event) => setLost((e as CustomEvent<string[]>).detail);
    window.addEventListener('pulse-conflit', conflict);
    return () => window.removeEventListener('pulse-conflit', conflict);
  }, []);
  useEffect(() => {
    const worker = navigator.serviceWorker;
    if (!worker?.controller) return; // première installation : rien à recharger
    const ready = () => setUpdated(true);
    worker.addEventListener('controllerchange', ready);
    return () => worker.removeEventListener('controllerchange', ready);
  }, []);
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
          <a href="#/chef" className={current === 'chef' ? 'on' : ''}><ChefHat size={28} />Chef</a>
          <a href="#/ensemble" className={current === 'ensemble' ? 'on' : ''}><Users size={28} />Together</a>
        </nav>
        <a className={`settings ${current === 'parametres' ? 'on' : ''}`} href="#/parametres"><Gear size={28} />Paramètres</a>
      </aside>
      <header className="mobile-top"><Logo /><span><a href="#/chef" aria-label="Chef"><ChefHat size={22} /></a><a href="#/coach" aria-label="Coach"><Sparkles size={22} /></a><a href="#/ensemble" aria-label="PULSE Together"><Users size={22} /></a><a href="#/parametres" aria-label="Paramètres"><Gear size={22} /></a></span></header>
      <main>
        {!online && <p className="offline" role="status">Hors connexion : l’application reste utilisable, tes données sont enregistrées sur l’appareil.</p>}
        {updated && <p className="note" role="status">Une nouvelle version de PULSE est prête. Tes données restent sur l’appareil. <button type="button" onClick={updateApp}>Mettre PULSE à jour</button></p>}
        {lost.length > 0 && <p className="warning" role="alert"><span>Modifié sur deux appareils à la fois ; seule la version la plus récente est gardée pour : {lost.map((x) => x.replace(/: (.+)$/, (_, id) => `: ${BASE_FOODS.find((f) => f.id === id)?.name ?? id}`)).join(', ')}. Vérifie ces valeurs.</span><button type="button" onClick={() => setLost([])}>Vu</button></p>}
        <Conflicts signal={lost} />
        {(page === 'aujourdhui' || page === 'nutrition') && <MenuReview />}
        <PageBoundary key={page}><Page /></PageBoundary>
      </main>
      <nav className="tabbar" aria-label="Navigation">
        {NAV.map(([id, label, Icon]) => <a key={id} href={`#/${id}`} className={current === id ? 'on' : ''} aria-current={current === id ? 'page' : undefined}><Icon size={22} /><span>{label}</span></a>)}
      </nav>
      <div className="toast" role="status" aria-live="polite">{toast && <span>{toast}</span>}</div>
    </div>
  );
}
