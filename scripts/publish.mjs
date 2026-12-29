// Publie le site COMPILÉ sur la branche gh-pages, après les contrôles. Le code source n'est pas touché.
import { execSync } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';

const run = (cmd, options = {}) => execSync(cmd, { stdio: 'inherit', ...options });
const read = (cmd) => execSync(cmd, { encoding: 'utf8' }).trim();

const [remote, name, email] = ['git remote get-url origin', 'git config user.name', 'git config user.email'].map(read);
run('npm test');
run('npm run build');
run('npm run check:privacy');
run('npm run check:assets');
writeFileSync('dist/.nojekyll', '');
rmSync('dist/.git', { recursive: true, force: true });
const inside = { cwd: 'dist' };
run('git init -q -b gh-pages', inside);
run(`git config user.name "${name}"`, inside);
run(`git config user.email "${email}"`, inside);
run('git add -A', inside);
run('git commit -q -m "Publication de PULSE"', inside);
// branche de déploiement, régénérée à chaque fois ; identification par GitHub CLI, sans fenêtre qui bloque
run(`git -c credential.helper= -c "credential.helper=!gh auth git-credential" push -f -q "${remote}" gh-pages`,
  { ...inside, timeout: 120000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' } });
rmSync('dist/.git', { recursive: true, force: true });
