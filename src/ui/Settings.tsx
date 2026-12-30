import { ALLERGIES } from '../engine/program';
import { useEffect, useState } from 'react';
import { Download, Trash2, Upload } from 'lucide-react';
import { addDays, shortDate } from '../core/date';
import { defaultSettings } from '../data/defaults';
import { EQUIPMENT } from '../data/exercises';
import { BASE_FOODS } from '../data/foods';
import { decodePhoto, encodePhoto, ImportError, makeBackup, parseBackup, readProfile } from '../engine/backup';
import { sessionChoices } from '../engine/calendar';
import { uid } from '../engine/generator';
import { useStore } from '../state/store';
import { listPhotos, replaceAll, wipeAll } from '../storage/db';
import { prefOf, withPref } from '../engine/moments';
import { SLOT_LABEL, type Goal, type SessionCode, type Settings as S } from '../types';
import { Account } from './Account';
import { Card, NumberField, PageHead, Segmented } from './common';
import { IMAGES } from './visuals';

/** Sur téléphone, passe par la feuille de partage (« Enregistrer dans Fichiers ») ; sinon, télécharge. */
async function saveFile(blob: Blob, name: string) {
  const file = new File([blob], name, { type: blob.type });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return true;
    } catch (error) {
      if ((error as Error).name === 'AbortError') return false; // partage annulé
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  return true;
}

/** État utile pour vérifier l'installation sur un téléphone. */
function DeviceStatus() {
  const [state, setState] = useState({ offline: 'vérification…', persisted: 'vérification…' });
  useEffect(() => {
    const check = async () => {
      const ready = !!navigator.serviceWorker?.controller && (await caches.keys()).some((k) => k.startsWith('pulse-'));
      const persisted = await navigator.storage?.persisted?.();
      setState({ offline: ready ? 'prêt' : 'pas encore prêt (HTTPS requis, patiente puis rouvre)', persisted: persisted ? 'protégé' : 'non garanti : fais des exports' });
    };
    check().catch(() => setState({ offline: 'indisponible', persisted: 'inconnu' }));
  }, []);
  const installed = matchMedia('(display-mode: standalone)').matches;
  return (
    <Card title="Cet appareil">
      <p>Application installée : <b>{installed ? 'oui' : 'non (ouverte dans le navigateur)'}</b></p>
      <p>Mode hors connexion : <b>{state.offline}</b></p>
      <p>Stockage : <b>{state.persisted}</b></p>
    </Card>
  );
}

export const GOALS: Record<Goal, string> = { seche: 'Sèche', maintien: 'Maintien', masse: 'Prise de masse progressive', recomposition: 'Recomposition corporelle', force: 'Force', endurance: 'Endurance', mobilite: 'Mobilité' };

/** Préférences de chaque moment de la journée, aussi mémorisées depuis le Chef. */
function Moments() {
  const { data, foods, updateSettings } = useStore();
  const s = data.settings;
  const names = Object.values(foods).sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  return (
    <Card title="Préférences par moment">
      <p className="muted small">Le matin, PULSE ne propose pas spontanément de pommes de terre, riz, pâtes, viandes ou poissons : « accepter » lève cette règle pour un aliment.</p>
      {(['breakfast', 'lunch', 'dinner', 'snack'] as const).map((slot) => (
        <fieldset key={slot}><legend>{SLOT_LABEL[slot]}</legend>
          {([['avoid', 'Jamais'], ['only', 'Seulement avec'], ['allow', 'Accepter']] as const).map(([key, label]) => (
            <div key={key}>
              <label className="field inline"><span>{label}</span><select value="" aria-label={`${SLOT_LABEL[slot]} : ${label}`} onChange={(e) => e.target.value && updateSettings((x) => withPref(x, slot, key === 'only' ? { only: [...new Set([...prefOf(x, slot).only, e.target.value])] } : { [key]: [e.target.value] }))}>
                <option value="">Ajouter…</option>{names.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
              </select></label>
              <div className="chips">{prefOf(s, slot)[key].map((id) => <button type="button" className="chip on" key={id} aria-label={`Retirer ${foods[id]?.name}`} onClick={() => updateSettings((x) => ({ ...x, moments: { ...x.moments, [slot]: { ...prefOf(x, slot), [key]: prefOf(x, slot)[key].filter((f) => f !== id) } } }))}>{foods[id]?.name} ✕</button>)}</div>
            </div>
          ))}
        </fieldset>
      ))}
    </Card>
  );
}

export function Settings() {
  const { data, foods, today, updateSettings, reload, notify } = useStore();
  const s = data.settings;
  const [term, setTerm] = useState('');
  const [withPhotos, setWithPhotos] = useState(false);
  const [food, setFood] = useState('poulet');
  const [cycle, setCycle] = useState<{ name: string; start: string; days: string; goal: Goal }>({ name: '', start: addDays(today, 1), days: '30', goal: 'maintien' });
  const patch = (p: Partial<S>) => updateSettings((x) => ({ ...x, ...p }));
  const daily = (k: keyof S['daily'], v?: number) => v && updateSettings((x) => ({ ...x, daily: { ...x.daily, [k]: v } }));
  const target = (slot: keyof S['targets'], i: 0 | 1, v?: number) => v && updateSettings((x) => {
    const next: [number, number] = [...x.targets[slot]];
    next[i] = v;
    return { ...x, targets: { ...x.targets, [slot]: next } };
  });

  const exportData = async () => {
    const photos = withPhotos ? await Promise.all((await listPhotos()).map(encodePhoto)) : undefined;
    const blob = new Blob([JSON.stringify(makeBackup(data, new Date().toISOString(), photos))], { type: 'application/json' });
    if (!(await saveFile(blob, `pulse-sauvegarde-${today}.json`))) return;
    patch({ lastExport: today });
  };
  const importData = async (file: File) => {
    try {
      const text = await file.text();
      const profile = readProfile(text);
      if (profile) {
        if (!confirm('Appliquer ce profil ? Ton historique est conservé, les menus à venir sont adaptés.')) return;
        updateSettings((x) => ({ ...x, ...profile }));
        return notify('Profil importé.');
      }
      const result = parseBackup(text, data, defaultSettings());
      const question = result.legacy ? 'Fusionner cette ancienne sauvegarde avec tes données actuelles ?' : 'Remplacer toutes les données de cet appareil par cette sauvegarde ?';
      if (!confirm(question)) return;
      await replaceAll(result.data, result.photos ? result.photos.map(decodePhoto) : null);
      await reload();
      notify('Import terminé.');
    } catch (e) {
      notify(e instanceof ImportError ? e.message : 'Import impossible : fichier invalide.');
    }
  };
  const label = foods[food];
  const override = (k: 'kcal' | 'p' | 'c' | 'f' | 'fib', v?: number) => updateSettings((x) => {
    const next = { ...x.foodOverrides[food], [k]: v, source: 'etiquette' as const };
    if (v === undefined) delete next[k];
    return { ...x, foodOverrides: { ...x.foodOverrides, [food]: next } };
  });

  return (
    <div>
      <PageHead title="Paramètres" />
      <Account />
      <a href="#/confidentialite">Politique de confidentialité</a>
      <Moments />
      <Card title="Variété des repas">
        <label className="toggle"><input type="checkbox" checked={data.settings.extendedFoods} onChange={(e) => updateSettings((s) => ({ ...s, extendedFoods: e.target.checked }))} /> Proposer aussi les aliments ajoutés (poissons, légumineuses, fruits, céréales…)</label>
      </Card>
      {(data.settings.refusedExercises.length > 0 || data.settings.refusedRecipes.length > 0) && (
        <Card title="Propositions écartées">
          <p className="muted">{data.settings.refusedExercises.length} exercice(s), {data.settings.refusedRecipes.length} recette(s).</p>
          <button type="button" onClick={() => updateSettings((s) => ({ ...s, refusedExercises: [], refusedRecipes: [] }))}>Tout réautoriser</button>
        </Card>
      )}
      <DeviceStatus />
      <Card title="Mémoire du coach">
        <p className="muted small">Ce que le coach a retenu avec ton accord. Il le relit à chaque demande : corrige ou supprime ce qui n’est plus vrai.</p>
        {!data.settings.memory.length && <p className="muted">Rien pour l’instant.</p>}
        {data.settings.memory.map((m) => (
          <div className="row" key={m.id}>
            <label className="field grow"><span>Retenu le {m.date}</span>
              <input defaultValue={m.text} maxLength={200} onBlur={(e) => { const text = e.target.value.trim(); if (text && text !== m.text) updateSettings((s) => ({ ...s, memory: s.memory.map((x) => (x.id === m.id ? { ...x, text } : x)) })); }} /></label>
            <button type="button" onClick={() => updateSettings((s) => ({ ...s, memory: s.memory.filter((x) => x.id !== m.id) }))}>Oublier</button>
          </div>
        ))}
        {data.settings.coachHistory.length > 0 && <button type="button" className="link" onClick={() => updateSettings((s) => ({ ...s, coachHistory: [] }))}>Effacer la conversation avec le coach</button>}
      </Card>

      <Card title="Apparence">
        <Segmented label="Thème" value={s.theme} options={[['dark', 'Sombre'], ['light', 'Clair']]} onChange={(theme) => patch({ theme })} />
      </Card>

      <Card title="Objectifs nutritionnels" action={<a href="#/objectifs">Mes objectifs</a>}>
        <p className="muted">Estimations de départ. Rien n’est modifié sans ta validation.</p>
        <div className="grid2">
          <NumberField label="Calories par jour" value={s.daily.kcal} suffix="kcal" onCommit={(v) => daily('kcal', v)} />
          <NumberField label="Eau par jour" value={s.daily.waterMl} suffix="ml" onCommit={(v) => daily('waterMl', v)} />
          <NumberField label="Protéines minimum" value={Math.round(s.daily.proteinMin)} suffix="g" onCommit={(v) => daily('proteinMin', v)} />
          <NumberField label="Protéines maximum" value={Math.round(s.daily.proteinMax)} suffix="g" onCommit={(v) => daily('proteinMax', v)} />
          <NumberField label="Glucides (indicatif)" value={Math.round(s.daily.carbs)} suffix="g" onCommit={(v) => daily('carbs', v)} />
          <NumberField label="Lipides (indicatif)" value={Math.round(s.daily.fat)} suffix="g" onCommit={(v) => daily('fat', v)} />
        </div>
        <details><summary>Cibles par repas</summary>
          <div className="grid2">
            {([['breakfast', 'Déjeuner'], ['lunch', 'Dîner'], ['dinner', 'Souper']] as const).flatMap(([slot, name]) => [
              <NumberField key={slot + 'k'} label={`${name} : kcal`} value={s.targets[slot][0]} onCommit={(v) => target(slot, 0, v)} />,
              <NumberField key={slot + 'p'} label={`${name} : protéines`} suffix="g" value={s.targets[slot][1]} onCommit={(v) => target(slot, 1, v)} />,
            ])}
          </div>
          <p className="muted small">Changer une cible recalcule les repas à venir non verrouillés.</p>
        </details>
      </Card>

      <Card title="Préférences : aliments que je ne veux pas">
        <div className="chips">
          {s.excludedTerms.map((t) => <button type="button" key={t} className="chip on" aria-label={`Ne plus exclure ${t}`} onClick={() => confirm(`Ne plus exclure « ${t} » ?`) && patch({ excludedTerms: s.excludedTerms.filter((x) => x !== t) })}>{t} ×</button>)}
        </div>
        <form className="row" onSubmit={(e) => { e.preventDefault(); const t = term.trim().toLowerCase(); if (t.length > 1 && !s.excludedTerms.includes(t)) patch({ excludedTerms: [...s.excludedTerms, t] }); setTerm(''); }}>
          <label className="field"><span>Ajouter une exclusion</span><input value={term} onChange={(e) => setTerm(e.target.value)} /></label>
          <button type="submit">Exclure</button>
        </form>
        <details><summary>Exclure un ingrédient du catalogue</summary>
          <div className="checks">{BASE_FOODS.filter((f) => f.id !== 'whey').map((f) => (
            <label className="toggle" key={f.id}><input type="checkbox" checked={s.excludedFoods.includes(f.id)} onChange={(e) => patch({ excludedFoods: e.target.checked ? [...s.excludedFoods, f.id] : s.excludedFoods.filter((x) => x !== f.id) })} />{f.name}</label>
          ))}</div>
        </details>
        <label className="toggle"><input type="checkbox" checked={s.useWhey} onChange={(e) => patch({ useWhey: e.target.checked })} />Utiliser la whey (facultative)</label>
        <NumberField label="Pommes de terre maximum par repas" suffix="g" max={300} value={s.potatoMax} onCommit={(v) => v !== undefined && patch({ potatoMax: v })} />
      </Card>

      <Medical />

      <Card title="Valeurs de tes étiquettes">
        <label className="field"><span>Aliment (valeurs pour 100 g ou 100 ml)</span>
          <select value={food} onChange={(e) => setFood(e.target.value)}>{BASE_FOODS.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
        <p className="muted small">{label.source === 'ciqual' ? `Source : CIQUAL 2025, ${label.ciqualName}` : label.source === 'etiquette' ? 'Source : ton étiquette' : 'Valeur indicative à vérifier sur l’emballage'}</p>
        <div className="grid2">
          {([['kcal', 'Calories'], ['p', 'Protéines'], ['c', 'Glucides'], ['f', 'Lipides'], ['fib', 'Fibres']] as const).map(([k, l]) => (
            <NumberField key={food + k} label={l} value={label[k]} max={900} onCommit={(v) => override(k, v)} />
          ))}
        </div>
        {s.foodOverrides[food] && <button type="button" onClick={() => updateSettings((x) => { const o = { ...x.foodOverrides }; delete o[food]; return { ...x, foodOverrides: o }; })}>Revenir aux valeurs CIQUAL</button>}
        <p className="muted small">Les repas déjà cochés gardent leurs valeurs d’origine.</p>
      </Card>

      <Card title="Cycles et objectifs">
        <ul className="compare">{s.cycles.map((c) => (
          <li key={c.id}><b>{c.name}</b><span>{shortDate(c.start)} {c.start.slice(0, 4)} · {c.days} jours · {GOALS[c.goal]}</span>
            <button type="button" className="icon" aria-label={`Supprimer le cycle ${c.name}`} onClick={() => confirm('Supprimer ce cycle ? Les données des jours concernés sont conservées.') && patch({ cycles: s.cycles.filter((x) => x.id !== c.id) })}><Trash2 size={16} /></button></li>
        ))}</ul>
        <div className="form">
          <label className="field"><span>Nom du cycle</span><input value={cycle.name} onChange={(e) => setCycle({ ...cycle, name: e.target.value })} /></label>
          <label className="field"><span>Objectif</span><select value={cycle.goal} onChange={(e) => setCycle({ ...cycle, goal: e.target.value as Goal })}>{Object.entries(GOALS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label className="field"><span>Début</span><input type="date" value={cycle.start} onChange={(e) => setCycle({ ...cycle, start: e.target.value })} /></label>
          <label className="field"><span>Durée (jours)</span><input inputMode="numeric" value={cycle.days} onChange={(e) => setCycle({ ...cycle, days: e.target.value })} /></label>
          <button type="button" className="primary wide" onClick={() => {
            const days = Math.round(Number(cycle.days));
            if (!cycle.start || !(days >= 1 && days <= 366)) return notify('Indique une date et une durée entre 1 et 366 jours.');
            patch({ cycles: [...s.cycles, { id: uid(), name: cycle.name.trim() || GOALS[cycle.goal], start: cycle.start, days, goal: cycle.goal }] });
            notify('Cycle ajouté. Ajuste les objectifs nutritionnels si tu le souhaites.');
          }}>Ajouter le cycle</button>
        </div>
        <p className="muted small">L’objectif choisi est un repère : il ne change ni tes calories ni tes séances.</p>
      </Card>

      <Card title="Planning d’entraînement">
        <Segmented label="Mode" value={s.planning} options={[['libre', 'Libre'], ['semaine', 'Semaine type']]} onChange={(planning) => patch({ planning })} />
        <p className="muted small">{s.planning === 'libre' ? 'Aucune séance imposée : PULSE propose la suivante, tu choisis quand.' : 'Modèle modifiable, chaque jour reste ajustable dans le calendrier.'}</p>
        {s.planning === 'semaine' && (
          <div className="grid2">{['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'].map((name, i) => (
            <label className="field" key={name}><span>{name}</span>
              <select value={s.week[i] ?? ''} onChange={(e) => patch({ week: s.week.map((c, j) => (j === i ? ((e.target.value || null) as SessionCode | null) : c)) })}>
                <option value="">Aucune</option>
                {sessionChoices(s).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select></label>
          ))}</div>
        )}
      </Card>

      <Card title="Mon matériel">
        {(['home', 'gym'] as const).map((place) => (
          <fieldset key={place}><legend>{place === 'home' ? 'Maison' : 'Salle'}</legend>
            <div className="checks">{EQUIPMENT.filter((e) => e.place === place).map((e) => (
              <label className="toggle" key={e.id}><input type="checkbox" checked={s.equipment.includes(e.id)} onChange={(ev) => patch({ equipment: ev.target.checked ? [...s.equipment, e.id] : s.equipment.filter((x) => x !== e.id) })} />{e.name}</label>
            ))}</div>
          </fieldset>
        ))}
        <p className="muted small">Un exercice sans matériel disponible est remplacé par un autre du même mouvement.</p>
      </Card>

      <Card title="Pas et pesée">
        <NumberField label="Objectif de pas quotidien (vide = aucun)" value={s.stepsAfter} onCommit={(v) => patch({ stepsAfter: v ?? null })} />
        <label className="field"><span>Fréquence des bilans de poids</span>
          <select value={s.weighFrequency} onChange={(e) => patch({ weighFrequency: e.target.value as S['weighFrequency'] })}>
            <option value="monthly">Mensuelle</option><option value="biweekly">Toutes les deux semaines</option><option value="custom">Personnalisée</option><option value="off">Désactivée</option>
          </select></label>
        {s.weighFrequency === 'custom' && <NumberField label="Tous les … jours" value={s.weighEveryDays} onCommit={(v) => v && v >= 7 && patch({ weighEveryDays: v })} />}
      </Card>

      <Card title="Mes données">
        <p className="muted">Tes données sont sur cet appareil, et en ligne seulement si tu actives la synchronisation. Aucun traceur. Pour changer d’appareil, exporte puis importe. {s.lastExport ? `Dernier export : ${shortDate(s.lastExport)} ${s.lastExport.slice(0, 4)}.` : 'Aucun export pour l’instant.'}</p>
        <label className="toggle"><input type="checkbox" checked={withPhotos} onChange={(e) => setWithPhotos(e.target.checked)} />Inclure mes photos dans l’export (fichier à garder privé)</label>
        <div className="actions">
          <button type="button" className="primary" onClick={exportData}><Download size={18} />Exporter (JSON)</button>
          <label className="button"><Upload size={18} />Importer<input type="file" accept=".json,application/json" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) importData(f); }} /></label>
          <button type="button" className="danger" onClick={async () => {
            if (!confirm('Supprimer TOUTES les données personnelles de cet appareil (repas, séances, mesures, photos) ? Cette action est définitive.')) return;
            if (!confirm('Dernière confirmation : as-tu exporté ce que tu veux garder ?')) return;
            await wipeAll();
            Object.keys(localStorage).filter((k) => k === 'suivi-v1' || k.endsWith('-jan27-v1')).forEach((k) => localStorage.removeItem(k));
            await reload();
            notify('Données supprimées.');
          }}><Trash2 size={18} />Tout supprimer</button>
        </div>
      </Card>

      <Card title="Sources et crédits">
        <p>Valeurs nutritionnelles : table CIQUAL 2025, ANSES, licence CC BY 4.0 ; produits de marque : Open Food Facts (ODbL).</p>
        <p>Exercices : wger (CC BY-SA, auteurs sur chaque fiche) et free-exercise-db (domaine public).</p>
        <details><summary>Photographies et licences</summary>
          <ul className="credits">{Object.entries(IMAGES).flatMap(([id, list]) => list.map((p) => (
            <li key={id + p.base}><a href={p.source} target="_blank" rel="noreferrer noopener">{p.alt}</a> : {p.author}, <a href={p.licenseUrl || p.source} target="_blank" rel="noreferrer noopener">{p.license}</a> (recadrée et redimensionnée)</li>
          )))}</ul>
        </details>
      </Card>
    </div>
  );
}

/** Séparées des goûts : aucune demande ne les lève, et le Chef ne propose jamais de les valider. */
function Medical() {
  const { data, updateSettings, notify } = useStore();
  const s = data.settings;
  const [term, setTerm] = useState('');
  const declared = (s.profile?.allergies ?? []).map((a) => ALLERGIES[a]?.label).filter(Boolean);
  const add = (t: string) => updateSettings((x) => ({ ...x, medicalTerms: [...new Set([...x.medicalTerms, t])], excludedTerms: x.excludedTerms.filter((y) => y !== t) }));
  return (
    <Card title="Restrictions médicales">
      <p className="muted small">Allergies, intolérances, interdits médicaux. « fruits », « viande », « poisson » ou « produit laitier » couvrent toute la famille. Lis toujours les étiquettes : les traces ne sont pas vérifiées.</p>
      {declared.length > 0 && <p className="small">Déclarées au questionnaire : {declared.join(', ')}.</p>}
      <div className="chips">
        {s.medicalTerms.map((t) => <button type="button" key={t} className="chip on" aria-label={`Lever la restriction ${t}`} onClick={() => confirm(`Lever la restriction médicale « ${t} » ?`) && updateSettings((x) => ({ ...x, medicalTerms: x.medicalTerms.filter((y) => y !== t) }))}>{t} ×</button>)}
      </div>
      <form className="row" onSubmit={(e) => { e.preventDefault(); const t = term.trim().toLowerCase(); if (t.length > 1) { add(t); notify('Restriction enregistrée.'); } setTerm(''); }}>
        <label className="field"><span>Ajouter une restriction médicale</span><input value={term} onChange={(e) => setTerm(e.target.value)} /></label>
        <button type="submit">Ajouter</button>
      </form>
      {s.excludedTerms.length > 0 && (
        <details><summary>Classer une préférence existante comme médicale</summary>
          <div className="chips">{s.excludedTerms.map((t) => <button type="button" className="chip" key={t} onClick={() => add(t)}>{t}</button>)}</div>
        </details>
      )}
    </Card>
  );
}
