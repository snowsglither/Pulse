// Vérifie fichiers, licences et crédits des images. « --links » teste aussi les adresses sources (réseau).
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';

const images = JSON.parse(readFileSync('src/data/images.json', 'utf8'));
const prices = JSON.parse(readFileSync('src/data/prices.json', 'utf8'));
const credits = readFileSync('ASSET_CREDITS.md', 'utf8');
const allowed = /^(CC0|Public domain|CC BY(-SA)?( \d\.\d)?)/i;
const problems = [], used = new Set();

for (const [id, list] of Object.entries(images)) for (const p of list) {
  for (const w of [480, 960]) {
    const f = `public/img/${p.base}-${w}.webp`;
    used.add(`${p.base}-${w}.webp`);
    if (!existsSync(f) || !statSync(f).size) problems.push(`${id} : fichier manquant ${f}`);
  }
  if (!allowed.test(p.license) || /\b(NC|ND)\b/.test(p.license)) problems.push(`${id} : licence non admise ${p.license}`);
  if (!p.author || !p.source || !p.retrieved || !credits.includes(p.source)) problems.push(`${id} : crédit incomplet`);
}
for (const f of readdirSync('public/img')) if (f !== 'lib' && !used.has(f)) problems.push(`image sans crédit : ${f}`);
// illustrations de la bibliothèque : auteur et licence portés par chaque fiche
const library = JSON.parse(readFileSync('public/library.json', 'utf8'));
const libraryImages = new Map(library.flatMap((e) => e.img.map((i) => [i.f, i])));
for (const f of readdirSync('public/img/lib')) {
  const i = libraryImages.get(f);
  if (!i?.by || !allowed.test(i.lic) || /\b(NC|ND)\b/.test(i.lic) || !credits.includes(`\`${f}\``)) problems.push(`illustration sans crédit : ${f}`);
}
for (const p of prices) if (!(p.price > 0 && p.packQty > 0 && p.checkedAt && /^https:\/\/www\.(aldi|lidl|colruyt)\.be\//.test(p.url))) problems.push(`prix invalide : ${p.id}`);

if (process.argv.includes('--links')) {
  const urls = [...new Set([...prices.map((p) => p.url), ...Object.values(images).flat().map((p) => p.source)])];
  for (const url of urls) {
    let status = 0;
    for (let attempt = 0; attempt < 4; attempt++) {
      try { status = (await fetch(url, { method: 'HEAD', redirect: 'follow', headers: { 'User-Agent': 'PulseLinkCheck/1.0' } })).status; } catch { status = 0; }
      if (status !== 429) break;
      await new Promise((r) => setTimeout(r, 30000));
    }
    if (status !== 200) problems.push(`lien ${status} : ${url}`);
    await new Promise((r) => setTimeout(r, 1200));
  }
  console.log(`${urls.length} liens testés.`);
}
console.log(`${used.size / 2} images, ${prices.length} prix contrôlés.`);
if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
console.log('Aucun problème.');
