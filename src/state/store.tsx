import { registerRecipes } from '../data/recipes';
import { registerExercises } from '../data/exercises';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { addDays, endOfMonth, range, today as brusselsToday, type ISODate } from '../core/date';
import { defaultSettings } from '../data/defaults';
import { foodTable } from '../data/foods';
import { isExamPeriod } from '../engine/calendar';
import { emptyDay, generate, violates, type Context, type Result } from '../engine/generator';
import { isLegacyKey, mergeLegacy, readLegacy } from '../engine/migrate';
import * as storage from '../storage/db';
import type { AppData, Day, Food, Meal, Settings, Slot, Workout } from '../types';

export interface Store {
  data: AppData; foods: Record<string, Food>; today: ISODate; date: ISODate;
  setDate: (d: ISODate) => void; day: (d: ISODate) => Day;
  updateDay: (d: ISODate, fn: (day: Day) => Day) => void;
  updateSettings: (fn: (s: Settings) => Settings) => void;
  regenerate: (dates: ISODate[], replace?: (m: Meal, d: ISODate, s: Slot) => boolean) => void;
  context: () => Context;
  setActive: (w: Workout | null) => void; completeWorkout: (w: Workout) => void;
  reload: () => Promise<void>;
  /** Relit le stockage après une synchronisation, sans écran de chargement. */
  refresh: () => Promise<void>;
  toast: string; notify: (message: string) => void;
}
const Ctx = createContext<Store | null>(null);
export const useStore = () => useContext(Ctx)!;

const buildContext = (settings: Settings): Context => ({ settings, foods: foodTable(settings.foodOverrides, settings.myFoods), isExamPeriod: isExamPeriod(settings) });
/** Menus générés une fois : aujourd'hui jusqu'à la fin du mois, et au moins 7 jours devant. */
export const horizon = (from: ISODate) => range(from, [endOfMonth(from), addDays(from, 7)].sort().at(-1)!);

async function migrateLocalStorage(data: AppData): Promise<{ data: AppData; imported: number }> {
  const done = (await storage.getMeta<string[]>('migratedKeys')) ?? [];
  let next = data;
  const found: string[] = [];
  for (let i = 0; i < (globalThis.localStorage?.length ?? 0); i++) {
    const key = localStorage.key(i)!;
    if (!isLegacyKey(key) || done.includes(key)) continue;
    try {
      const raw = localStorage.getItem(key)!;
      const legacy = readLegacy(JSON.parse(raw));
      if (!legacy) continue;
      await storage.setMeta(`legacy:${key}`, raw); // copie brute conservée
      next = mergeLegacy(next, legacy);
      found.push(key);
    } catch { /* valeur illisible : laissée en place, jamais effacée */ }
  }
  if (found.length) {
    await storage.saveSettings(next.settings);
    await storage.saveDays(Object.values(next.days));
    await storage.setMeta('migratedKeys', [...done, ...found]);
  }
  return { data: next, imported: found.length };
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<AppData | null>(null);
  const [error, setError] = useState('');
  const [today, setToday] = useState(brusselsToday);
  const [picked, setPicked] = useState<ISODate | null>(null);
  const [toast, setToast] = useState('');
  const ref = useRef<AppData | null>(null);

  const fail = useCallback((e: unknown) => {
    console.error(e);
    setToast('Enregistrement impossible sur cet appareil. Exporte tes données dans Paramètres.');
  }, []);
  const commit = useCallback((next: AppData) => { ref.current = next; setData(next); }, []);

  const applyResult = useCallback((base: AppData, result: Result, manual = false) => {
    commit({ ...base, days: result.days });
    storage.saveDays(result.changed.map((d) => result.days[d]), manual).catch(fail);
    if (result.problems.length) setToast(result.problems[0]);
  }, [commit, fail]);

  const load = useCallback(async () => {
    try {
      let loaded = await storage.loadData(defaultSettings());
      const migrated = await migrateLocalStorage(loaded);
      loaded = migrated.data;
      const result = generate(horizon(brusselsToday()), loaded.days, buildContext(loaded.settings));
      if (!(await storage.getMeta('firstUse'))) await storage.setMeta('firstUse', brusselsToday());
      // les menus sont enregistrés AVANT d'être affichés : ils ne peuvent plus changer au rechargement
      await storage.saveDays(result.changed.map((d) => result.days[d]), false);
      commit({ ...loaded, days: result.days });
      if (result.problems.length) setToast(result.problems[0]);
      if (migrated.imported) setToast('Données de l’ancienne version importées.');
      navigator.storage?.persist?.().catch(() => {});
    } catch (e) {
      console.error(e);
      setError('Impossible d’ouvrir le stockage local. Vérifie que la navigation privée est désactivée, puis recharge la page.');
    }
  }, [commit]);
  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    const tick = () => setToday(brusselsToday());
    const timer = setInterval(tick, 20000);
    document.addEventListener('visibilitychange', tick);
    window.addEventListener('focus', tick);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', tick); window.removeEventListener('focus', tick); };
  }, []);
  // nouveau jour ou nouveau mois : compléter sans rien remplacer
  useEffect(() => {
    const current = ref.current;
    if (current) applyResult(current, generate(horizon(today), current.days, buildContext(current.settings)));
  }, [today, applyResult]);

  const date = picked ?? today;
  const recipes = data?.settings.recipes;
  if (recipes) registerRecipes(recipes);
  const adopted = data?.settings.library;
  if (adopted) registerExercises(adopted); // avant tout rendu qui affiche un plat créé par le coach
  const theme = data?.settings.theme ?? 'dark';
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#090A0B' : '#F4F5F2');
  }, [theme]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 4500);
    return () => clearTimeout(t);
  }, [toast]);

  const foods = useMemo(() => foodTable(data?.settings.foodOverrides, data?.settings.myFoods), [data?.settings.foodOverrides, data?.settings.myFoods]);

  const actions = useMemo(() => ({
    setDate: (d: ISODate) => {
      setPicked(d === brusselsToday() ? null : d);
      const current = ref.current!;
      // un jour futur consulté reçoit son menu ; le passé reste tel quel
      if (d >= brusselsToday() && SlotCount(current.days[d]) < 3) {
        applyResult(current, generate([d], current.days, buildContext(current.settings)));
      }
    },
    updateDay: (d: ISODate, fn: (day: Day) => Day) => {
      const current = ref.current!;
      const next = fn(current.days[d] ?? emptyDay(d));
      commit({ ...current, days: { ...current.days, [d]: next } });
      storage.saveDays([next]).catch(fail);
    },
    updateSettings: (fn: (s: Settings) => Settings) => {
      const current = ref.current!;
      const before = current.settings;
      const settings = fn(before);
      const next = { ...current, settings };
      commit(next);
      storage.saveSettings(settings).catch(fail);
      const rules = (s: Settings) => JSON.stringify([s.excludedTerms, s.excludedFoods, s.useWhey, s.potatoMax, s.targets, s.refusedRecipes, s.extendedFoods]);
      if (rules(before) !== rules(settings)) {
        const ctx = buildContext(settings);
        const targetsChanged = JSON.stringify([before.targets, before.potatoMax]) !== JSON.stringify([settings.targets, settings.potatoMax]);
        const t = brusselsToday();
        applyResult(next, generate(horizon(t), next.days, ctx, (m) => targetsChanged || violates(m, ctx.foods, settings)), true);
        // jours déjà préparés au-delà de l'horizon
        const after = ref.current!;
        const far = Object.keys(after.days).filter((d) => d > horizon(t).at(-1)!).sort();
        if (far.length) applyResult(after, generate(far, after.days, ctx, (m) => targetsChanged || violates(m, ctx.foods, settings)), true);
      }
    },
    regenerate: (dates: ISODate[], replace?: (m: Meal, d: ISODate, s: Slot) => boolean) => {
      const current = ref.current!;
      applyResult(current, generate(dates, current.days, buildContext(current.settings), replace), true);
    },
    context: () => buildContext(ref.current!.settings),
    setActive: (w: Workout | null) => {
      commit({ ...ref.current!, active: w });
      storage.saveActive(w).catch(fail);
    },
    completeWorkout: (w: Workout) => {
      const current = ref.current!;
      commit({ ...current, active: null, workouts: [...current.workouts.filter((x) => x.id !== w.id), w] });
      storage.saveWorkout(w).then(() => storage.saveActive(null)).catch(fail);
    },
    refresh: async () => {
      const loaded = await storage.loadData(defaultSettings());
      const ctx = buildContext(loaded.settings);
      // les repas à venir qui contredisent le profil reçu sont remplacés
      applyResult(loaded, generate(horizon(brusselsToday()), loaded.days, ctx, (m) => violates(m, ctx.foods, loaded.settings)));
    },
    reload: async () => { ref.current = null; setData(null); setPicked(null); await load(); },
    notify: setToast,
  }), [applyResult, commit, fail, load]);

  if (error) return <div className="boot" role="alert">{error}</div>;
  if (!data) return <div className="boot"><span className="spinner" />Préparation de ton programme…</div>;
  const value: Store = { data, foods, today, date, toast, day: (d) => data.days[d] ?? emptyDay(d), ...actions };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
const SlotCount = (day?: Day) => (day ? Object.keys(day.meals).length : 0);
