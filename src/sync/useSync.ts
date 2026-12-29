import { useEffect, useRef } from 'react';
import { onChange } from '../storage/db';
import { linkedUser, supabase, syncNow } from './client';
import { syncPhotos } from './photos';

/** Synchronise à l’ouverture, au retour du réseau ou de l’application, et peu après chaque modification. */
export function useSync(refresh: () => Promise<void>) {
  const latest = useRef(refresh);
  latest.current = refresh;
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const run = async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const result = await syncNow(data.session);
        if (result?.pulled) await latest.current();
        const user = data.session?.user.id;
        if (user && (await linkedUser()) === user) await syncPhotos(user);
      } catch (error) {
        console.warn('Synchronisation reportée', error); // réessayée au prochain déclencheur
      }
    };
    const soon = () => { clearTimeout(timer); timer = setTimeout(run, 2500); };
    const visible = () => { if (document.visibilityState === 'visible') soon(); };
    const stop = onChange(soon);
    window.addEventListener('online', soon);
    document.addEventListener('visibilitychange', visible);
    soon();
    return () => { clearTimeout(timer); stop(); window.removeEventListener('online', soon); document.removeEventListener('visibilitychange', visible); };
  }, []);
}
