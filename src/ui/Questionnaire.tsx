import { useState } from 'react';
import { EQUIPMENT, EXERCISES } from '../data/exercises';
import { BASE_FOODS } from '../data/foods';
import { ALLERGIES, buildProgram, CONSTRAINT_LABEL, DIETS, needsAdvice, nutritionTargets, type Answers } from '../engine/program';
import { useStore } from '../state/store';
import type { Constraint } from '../types';
import { Bar, Card, parseNumber } from './common';

type Step = 'toi' | 'niveau' | 'temps' | 'maison' | 'salle' | 'gouts' | 'exercices' | 'sante';
const TITLES: Record<Step, string> = { toi: 'Toi et tes objectifs', niveau: 'Ton niveau', temps: 'Ton temps', maison: 'Matériel à la maison', salle: 'Matériel à la salle', gouts: 'Alimentation', exercices: 'Tes exercices', sante: 'Santé' };
const DAYS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
const toggle = <T,>(list: T[], value: T) => (list.includes(value) ? list.filter((x) => x !== value) : [...list, value]);

export function Questionnaire() {
  const { today, updateSettings, notify } = useStore();
  const [step, setStep] = useState(0);
  const [text, setText] = useState({ age: '', height: '', weight: '', budget: '', excluded: '' });
  const [a, setA] = useState<Answers>({
    age: 0, sex: 'nc', height: 0, weight: 0, goal: 'maintien', level: 'debutant', experience: '', trainingDays: [0, 2, 4], minutes: 45,
    activity: 'moyenne', budgetWeek: null, constraints: [], medical: '', equipment: [], excluded: [],
    customGoal: '', place: 'both', difficulty: 'normale', likedFoods: [], allergies: [], diet: 'tout', cookMinutes: 30, habits: '',
    likedExercises: [], refusedExercises: [],
  });
  const set = (patch: Partial<Answers>) => setA({ ...a, ...patch });
  const full: Answers = {
    ...a, age: parseNumber(text.age) ?? 0, height: parseNumber(text.height) ?? 0, weight: parseNumber(text.weight) ?? 0,
    budgetWeek: parseNumber(text.budget) ?? null, excluded: text.excluded.split(/[,;\n]/).map((s) => s.trim()).filter(Boolean),
  };
  const bodyOk = full.age >= 16 && full.age <= 100 && full.height >= 120 && full.height <= 230 && full.weight >= 35 && full.weight <= 250;
  // les questions s'adaptent : pas de matériel de salle pour qui s'entraîne à la maison, et inversement
  const steps: Step[] = ['toi', 'niveau', 'temps', ...(a.place !== 'gym' ? ['maison' as const] : []), ...(a.place !== 'home' ? ['salle' as const] : []), 'gouts', 'exercices', 'sante'];
  const current = steps[Math.min(step, steps.length - 1)];
  const ok = current === 'toi' ? bodyOk : current === 'temps' ? a.trainingDays.length > 0 : true;
  const list = (key: 'allergies' | 'likedFoods', options: [string, string][]) => (
    <div className="checks wide">{options.map(([id, l]) => <label key={id}><input type="checkbox" checked={a[key].includes(id)} onChange={() => set({ [key]: toggle(a[key], id) })} />{l}</label>)}</div>
  );
  const taste = (exercise: string, value: string) => set({
    likedExercises: value === 'oui' ? [...new Set([...a.likedExercises, exercise])] : a.likedExercises.filter((x) => x !== exercise),
    refusedExercises: value === 'non' ? [...new Set([...a.refusedExercises, exercise])] : a.refusedExercises.filter((x) => x !== exercise),
  });
  const doable = EXERCISES.filter((e) => !e.mobility && e.equipment.every((q) => a.equipment.includes(q)));

  const num = (key: keyof typeof text, label: string) => (
    <label className="field"><span>{label}</span><input inputMode="decimal" value={text[key]} onChange={(e) => setText({ ...text, [key]: e.target.value })} /></label>
  );
  const pick = <K extends keyof Answers>(key: K, label: string, options: [Answers[K], string][]) => (
    <label className="field"><span>{label}</span>
      <select value={String(a[key])} onChange={(e) => set({ [key]: options.find(([v]) => String(v) === e.target.value)![0] } as Partial<Answers>)}>
        {options.map(([v, l]) => <option key={String(v)} value={String(v)}>{l}</option>)}
      </select></label>
  );
  const equipment = (place: 'home' | 'gym') => (
    <div className="checks wide">
      {EQUIPMENT.filter((e) => e.place === place).map((e) => (
        <label key={e.id}><input type="checkbox" checked={a.equipment.includes(e.id)} onChange={() => set({ equipment: toggle(a.equipment, e.id) })} />{e.name}</label>
      ))}
    </div>
  );
  const finish = () => {
    updateSettings((s) => ({ ...s, ...buildProgram(full, today), medicalAck: false }));
    notify('Tes repères sont prêts.');
    // le programme se construit avec le coach : la demande est préparée, rien n'est envoyé sans ton accord
    sessionStorage.setItem('coachPreset', 'Construis mon programme d’après mon questionnaire.');
    location.hash = '#/coach';
  };

  return (
    <Card title={TITLES[current]}>
      <Bar value={step + 1} max={steps.length} label="Avancement du questionnaire" />
      <div className="form">
        {current === 'toi' && <>
          {num('age', 'Âge (16 ans minimum)')}{num('height', 'Taille (cm)')}{num('weight', 'Poids (kg)')}
          {pick('sex', 'Sexe (pour le calcul des calories)', [['nc', 'Je préfère ne pas dire'], ['femme', 'Femme'], ['homme', 'Homme']])}
          {pick('goal', 'Objectif principal', [['seche', 'Perte de graisse'], ['masse', 'Prise de muscle'], ['recomposition', 'Recomposition corporelle'], ['force', 'Force'], ['endurance', 'Endurance'], ['maintien', 'Maintien physique'], ['mobilite', 'Mobilité']])}
          <label className="field wide"><span>Objectif personnel à préciser (facultatif)</span><input maxLength={200} value={a.customGoal} onChange={(e) => set({ customGoal: e.target.value })} /></label>
        </>}
        {current === 'niveau' && <>
          {pick('level', 'Niveau sportif', [['debutant', 'Débutant'], ['intermediaire', 'Intermédiaire'], ['avance', 'Avancé']])}
          {pick('difficulty', 'Difficulté souhaitée', [['douce', 'Tout en douceur'], ['normale', 'Normale'], ['soutenue', 'Soutenue']])}
          {pick('activity', 'Activité quotidienne, hors séances de sport', [['faible', 'Surtout assis'], ['moyenne', 'Un peu en mouvement'], ['elevee', 'Très actif']])}
          <label className="field wide"><span>{a.level === 'debutant' ? 'As-tu déjà fait du sport ? (facultatif)' : 'Ton expérience en musculation (années, mouvements maîtrisés)'}</span><textarea rows={3} maxLength={400} value={a.experience} onChange={(e) => set({ experience: e.target.value })} /></label>
        </>}
        {current === 'temps' && <>
          <p className="muted wide">Jours disponibles ({a.trainingDays.length} séance(s) par semaine)</p>
          <div className="checks wide">{DAYS.map((d, i) => <label key={d}><input type="checkbox" checked={a.trainingDays.includes(i)} onChange={() => set({ trainingDays: toggle(a.trainingDays, i).sort() })} />{d}</label>)}</div>
          {pick('minutes', 'Durée d’une séance', [[20, '20 min'], [30, '30 min'], [45, '45 min'], [60, '60 min'], [75, '75 min']])}
          {pick('place', 'Où t’entraînes-tu ?', [['both', 'Maison et salle'], ['home', 'À la maison'], ['gym', 'En salle']])}
        </>}
        {current === 'maison' && <><p className="muted wide">Coche ce que tu as vraiment. Sans rien, les exercices au poids du corps sont utilisés.</p>{equipment('home')}</>}
        {current === 'salle' && <><p className="muted wide">Coche les machines accessibles dans ta salle.</p>{equipment('gym')}</>}
        {current === 'gouts' && <>
          {pick('diet', 'Régime', Object.entries(DIETS).map(([k, v]) => [k as Answers['diet'], v.label]))}
          {pick('cookMinutes', 'Temps pour cuisiner', [[15, '15 min'], [30, '30 min'], [60, 'Une heure ou plus']])}
          {num('budget', 'Budget courses par semaine (€, facultatif)')}
          <p className="muted wide">Allergies et intolérances</p>{list('allergies', Object.entries(ALLERGIES).map(([k, v]) => [k, v.label]))}
          {a.allergies.length > 0 && <p className="note wide">Les traces d’allergènes ne sont pas vérifiées : lis toujours les étiquettes.</p>}
          <p className="muted wide">Aliments que tu apprécies</p>{list('likedFoods', BASE_FOODS.filter((f) => f.id !== 'whey').map((f) => [f.id, f.name]))}
          <label className="field wide"><span>Aliments refusés ou autres allergies (séparés par des virgules)</span><textarea rows={2} value={text.excluded} onChange={(e) => setText({ ...text, excluded: e.target.value })} /></label>
          <label className="field wide"><span>Habitudes (repas sautés, collations, horaires… facultatif)</span><textarea rows={2} maxLength={300} value={a.habits} onChange={(e) => set({ habits: e.target.value })} /></label>
          <p className="muted small wide">PULSE prévoit trois repas principaux, avec des collations à ajouter librement.</p>
        </>}
        {current === 'exercices' && <>
          <p className="muted wide">Facultatif : indique les exercices que tu aimes ou que tu refuses.</p>
          {doable.map((e) => (
            <label className="field" key={e.id}><span>{e.name}</span>
              <select value={a.likedExercises.includes(e.id) ? 'oui' : a.refusedExercises.includes(e.id) ? 'non' : ''} onChange={(ev) => taste(e.id, ev.target.value)}>
                <option value="">Sans avis</option><option value="oui">J’aime</option><option value="non">Je refuse</option>
              </select></label>
          ))}
        </>}
        {current === 'sante' && <>
          <div className="checks wide">{(Object.keys(CONSTRAINT_LABEL) as Constraint[]).map((c) => <label key={c}><input type="checkbox" checked={a.constraints.includes(c)} onChange={() => set({ constraints: toggle(a.constraints, c) })} />{CONSTRAINT_LABEL[c]}</label>)}</div>
          <label className="field wide"><span>Autre contrainte physique ou médicale (facultatif)</span><textarea rows={2} maxLength={400} value={a.medical} onChange={(e) => set({ medical: e.target.value })} /></label>
          {bodyOk && <p className="note wide">Repères calculés : {nutritionTargets(full).daily.kcal} kcal et environ {Math.round(nutritionTargets(full).daily.proteinMin + 10)} g de protéines par jour.{needsAdvice(full) ? ' Ton profil demande un avis médical avant de commencer.' : ' Ce sont des estimations, pas un avis médical.'}</p>}
        </>}
      </div>
      <div className="actions spread">
        <button type="button" disabled={step === 0} onClick={() => setStep(step - 1)}>Précédent</button>
        {step < steps.length - 1
          ? <button type="button" className="primary" disabled={!ok} onClick={() => setStep(step + 1)}>Suivant</button>
          : <button type="button" className="primary" disabled={!bodyOk} onClick={finish}>Créer mon programme</button>}
      </div>
    </Card>
  );
}
