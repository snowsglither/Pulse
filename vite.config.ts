import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const walk = (dir: string): string[] => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? walk(p) : [p];
});

/** Écrit sw.js avec la liste exacte des fichiers : tout (photos comprises) est disponible hors connexion. */
function serviceWorker(): Plugin {
  return {
    name: 'pulse-sw', apply: 'build',
    closeBundle() {
      const files = walk('dist').filter((f) => !f.endsWith('sw.js')).map((f) => './' + relative('dist', f).replaceAll('\\', '/'));
      const hash = createHash('sha256');
      for (const f of walk('dist').filter((x) => !x.endsWith('sw.js')).sort()) hash.update(readFileSync(f));
      const version = hash.digest('hex').slice(0, 12);
      writeFileSync('dist/sw.js', readFileSync('scripts/sw-template.js', 'utf8')
        .replace('__VERSION__', version).replace('__FILES__', JSON.stringify(['./', ...files])));
    },
  };
}
/** Politique de sécurité ajoutée au site compilé seulement (le mode développement injecte un script en ligne). */
const csp = (): Plugin => ({
  name: 'pulse-csp', apply: 'build',
  transformIndexHtml: () => [{
    tag: 'meta', injectTo: 'head-prepend',
    attrs: { 'http-equiv': 'Content-Security-Policy', content: "default-src 'self'; connect-src 'self' https://klkptrgpmdgitleteuml.supabase.co wss://klkptrgpmdgitleteuml.supabase.co https://world.openfoodfacts.org; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; base-uri 'none'; form-action 'self'" },
  }],
});
export default defineConfig({
  base: './',
  plugins: [react(), csp(), serviceWorker()],
  // Écoute sur cette machine uniquement.
  preview: { host: '127.0.0.1' },
  test: { include: ['tests/**/*.test.ts'] },
});
