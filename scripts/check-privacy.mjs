// Vérifie que rien de personnel n'est dans les fichiers publiables ni dans le site compilé.
// Les termes personnels à rechercher sont lus dans un fichier PRIVÉ, hors du dépôt :
//   PULSE_FORBIDDEN=<chemin> (une expression par ligne). Par défaut : ~/PULSE-private/termes-interdits.txt
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const list = process.env.PULSE_FORBIDDEN ?? join(homedir(), 'PULSE-private', 'termes-interdits.txt');
const terms = existsSync(list) ? readFileSync(list, 'utf8').split(/\r?\n/).filter(Boolean).map((t) => new RegExp(t, 'i')) : [];
const generic = [/[\w.+-]+@(gmail|outlook|hotmail|yahoo|icloud)\.[a-z]+/i, /\b(sk|pk|api)[-_](live|test|key)[-_][A-Za-z0-9]{12,}/, /C:\\Users\\/i];

const walk = (d) => (existsSync(d) ? readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; }) : []);
const tracked = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' }).split('\n').filter(Boolean);
const files = [...new Set([...tracked, ...walk('dist')])].filter((f) => /\.(ts|tsx|js|mjs|json|md|html|css|py|svg|webmanifest|txt|ya?ml)$/i.test(f) && !f.endsWith('package-lock.json') && !f.endsWith('check-privacy.mjs') && !/(^|[\\/])(public|dist)[\\/](ciqual|library)\.json$/.test(f));

// ciqual.json et library.json sont des bases publiques telles quelles : ses noms d'aliments ne disent rien de personne.
const found = [];
for (const file of files) {
  const text = readFileSync(file, 'utf8');
  // les noms d'auteurs de photos sont publics : on ne contrôle pas les crédits pour les motifs personnels
  const personal = /ASSET_CREDITS\.md|images\.json|images-selection\.json/.test(file) ? terms.slice(0, 2) : terms;
  for (const rx of [...personal, ...generic]) if (rx.test(text)) found.push(`${file} : ${rx.source.slice(0, 4)}…`);
}
for (const f of tracked) if (/references\/|\.zip$|sauvegarde.*\.json$|suivi.*\.json$/i.test(f)) found.push(`fichier à ne pas publier : ${f}`);

console.log(`${files.length} fichiers contrôlés, ${terms.length} termes privés${terms.length ? '' : ' (liste absente : contrôle générique seulement)'}.`);
if (found.length) { console.error(found.join('\n')); process.exit(1); }
console.log('Aucune donnée personnelle détectée.');
