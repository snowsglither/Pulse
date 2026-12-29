// Exporte les traductions de la base vers public/i18n/exercices.<langue>.json (lu hors connexion par l'application).
// PULSE_EVAL_EMAIL / PULSE_EVAL_PASSWORD : un compte approuvé quelconque. Langue en argument (fr par défaut).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
const SERVER = 'https://klkptrgpmdgitleteuml.supabase.co';
const KEY = 'sb_publishable_mzDukzSVutFwf2xa0Ywqcw_bhT6-TAd';
const lang = process.argv[2] ?? 'fr';
const { PULSE_EVAL_EMAIL: email, PULSE_EVAL_PASSWORD: password } = process.env;
const auth = await (await fetch(`${SERVER}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) })).json();
const out = {};
for (let from = 0; ; from += 1000) {
  const r = await fetch(`${SERVER}/rest/v1/exercise_translations?select=exercise_id,name,description&lang=eq.${lang}&order=exercise_id&offset=${from}&limit=1000`, { headers: { apikey: KEY, Authorization: `Bearer ${auth.access_token}` } });
  const rows = await r.json();
  if (!r.ok) throw new Error(JSON.stringify(rows));
  for (const x of rows) out[x.exercise_id] = [x.name, x.description];
  if (rows.length < 1000) break;
}
const ids = new Set(JSON.parse(readFileSync('public/library.json', 'utf8')).map((e) => e.id));
for (const id of Object.keys(out)) if (!ids.has(id)) delete out[id];
mkdirSync('public/i18n', { recursive: true });
writeFileSync(`public/i18n/exercices.${lang}.json`, JSON.stringify(out));
console.log(lang, Object.keys(out).length, 'fiches');
