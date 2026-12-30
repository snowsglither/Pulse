// Télécharge les images de scripts/images-selection.json (Wikimedia Commons), les optimise en WebP,
// puis écrit src/data/images.json et ASSET_CREDITS.md. Les fichiers déjà présents ne sont pas retéléchargés.
import sharp from 'sharp';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';

const selection = JSON.parse(readFileSync('scripts/images-selection.json', 'utf8'));
const previous = existsSync('src/data/images.json') ? JSON.parse(readFileSync('src/data/images.json', 'utf8')) : {};
const dates = Object.fromEntries(Object.values(previous).flat().map((p) => [p.source, p.retrieved]));
const today = new Date().toISOString().slice(0, 10);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync('public/img', { recursive: true });

async function download(title) {
  const url = `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(title.replace(/^File:/, ''))}?width=1280`;
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { headers: { 'User-Agent': 'PulseAssetFetcher/1.0 (offline personal app build)' } });
    if (res.ok) return Buffer.from(await res.arrayBuffer());
    if (res.status !== 429 || attempt >= 8) throw new Error(`${res.status} ${title}`);
    await sleep(30000);
  }
}
const manifest = {}, missing = [];
for (const [id, list] of Object.entries(selection)) {
  for (const item of list) {
    const base = createHash('sha1').update(item.source + (item.crop ?? '')).digest('hex').slice(0, 12);
    const files = [480, 960].map((w) => `public/img/${base}-${w}.webp`);
    try {
      if (!files.every((f) => existsSync(f) && statSync(f).size > 0)) {
        const input = await download(item.title);
        for (const [i, w] of [480, 960].entries()) {
          let image = sharp(await sharp(input).rotate().toBuffer());
          if (item.crop) {
            const { width, height } = await image.metadata();
            const [x, y, cw, ch] = item.crop;
            image = image.extract({ left: Math.round(x * width), top: Math.round(y * height), width: Math.floor(cw * width), height: Math.floor(ch * height) });
          }
          await image.flatten({ background: '#ffffff' }).resize({ width: w, height: Math.round(w * 1.25), fit: 'inside', withoutEnlargement: true }).webp({ quality: 74 }).toFile(files[i]);
        }
        await sleep(2500);
      }
    } catch (error) { missing.push(`${id} : ${error.message}`); continue; }
    const { width, height } = await sharp(files[1]).metadata();
    const { file: _, title: __, crop: ___, ...meta } = item;
    (manifest[id] ??= []).push({ base, w: width, h: height, ...meta, retrieved: dates[item.source] ?? today });
  }
}
const kept = new Set(Object.values(manifest).flat().map((p) => p.base));
// les sous-dossiers (bibliothèque d'exercices) ne sont pas concernés
for (const f of readdirSync('public/img')) if (f.endsWith('.webp') && !kept.has(f.split('-')[0]) && !missing.length) unlinkSync(`public/img/${f}`);
writeFileSync('src/data/images.json', JSON.stringify(manifest, null, 1) + '\n');

const rows = new Map();
for (const [id, list] of Object.entries(manifest)) for (const p of list) (rows.get(p.source) ?? rows.set(p.source, { ...p, ids: [] }).get(p.source)).ids.push(id);
// la partie « bibliothèque d'exercices » est écrite par d'autres scripts : elle est conservée telle quelle
const old = existsSync('ASSET_CREDITS.md') ? readFileSync('ASSET_CREDITS.md', 'utf8').replace(/\r\n/g, '\n') : '';
const library = old.indexOf('## Bibliothèque d’exercices');
writeFileSync('ASSET_CREDITS.md', `# Crédits et licences

Toutes les images viennent de Wikimedia Commons. Elles ont été redimensionnées, converties en WebP et parfois recadrées (aucune autre retouche ;
l'application affiche certaines en noir et blanc et les recadre à l'écran). Les images sous licence CC BY-SA restent sous cette licence.

Police : Inter (The Inter Project Authors), SIL Open Font License 1.1. Icônes : Lucide, licence ISC. Icône PULSE : créée pour ce projet.
Valeurs nutritionnelles : table CIQUAL 2025, ANSES, CC BY 4.0, https://zenodo.org/records/17550133
Schémas d'exercices et silhouettes : créés pour ce projet.

${[...rows.values()].map((p) => `## ${p.alt}
- Fichiers : \`public/img/${p.base}-480.webp\`, \`public/img/${p.base}-960.webp\`
- Utilisée pour : ${p.ids.join(', ')}
- URL originale : ${p.source}
- Auteur : ${p.author}
- Plateforme : Wikimedia Commons
- Licence : ${p.license}${p.licenseUrl ? ` (${p.licenseUrl})` : ''}
- Récupérée le : ${p.retrieved}
`).join('\n')}${library < 0 ? '' : `\n${old.slice(library)}`}`);
console.log(`${rows.size} images, ${Object.keys(manifest).length} emplacements.`);
if (missing.length) console.log('Manquantes :\n' + missing.join('\n'));
