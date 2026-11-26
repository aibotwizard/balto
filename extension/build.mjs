// Builds the Chrome extension into dist/: TypeScript compiled to ES modules, plus the manifest
// and the popup's page and styles. Load dist/ in chrome://extensions with "Load unpacked".
import { execFileSync } from 'node:child_process';
import { build } from 'esbuild';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipOf } from './zip.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const dist = join(here, 'dist');
rmSync(dist, { recursive: true, force: true });
execFileSync(join(here, '..', 'node_modules', '.bin', 'tsc'), ['-p', join(here, 'tsconfig.json')], { stdio: 'inherit' });
// Chrome loads a content script as one classic file, so the panel is bundled. Its imports from
// background/ are types only, which leaves no background code, and no token, in the bundle.
rmSync(join(dist, 'content', 'panel'), { recursive: true, force: true });
rmSync(join(dist, 'content', 'clicks'), { recursive: true, force: true });
await build({ entryPoints: [join(here, 'src', 'content', 'panel', 'index.ts')], outfile: join(dist, 'content', 'panel.js'), bundle: true, format: 'iife', target: 'chrome116', legalComments: 'none', logLevel: 'warning' });
if (/token_store|Authorization/.test(readFileSync(join(dist, 'content', 'panel.js'), 'utf8'))) {
  console.error('The content script must not contain the token store or an Authorization header.');
  process.exit(1);
}
mkdirSync(join(dist, 'popup'), { recursive: true });
cpSync(join(here, 'manifest.json'), join(dist, 'manifest.json'));
for (const file of ['popup.html', 'popup.css']) cpSync(join(here, 'src', 'popup', file), join(dist, 'popup', file));
// Chrome loads ES modules by their full path: every relative import must name its .js file.
const bare = readdirSync(dist, { recursive: true })
  .filter((f) => String(f).endsWith('.js'))
  .flatMap((f) => [...readFileSync(join(dist, String(f)), 'utf8').matchAll(/from '(\.{1,2}\/[^']*)'/g)].filter((m) => !m[1].endsWith('.js')).map((m) => `${f}: ${m[1]}`));
if (bare.length > 0) {
  console.error(`Imports without .js, which Chrome cannot load:\n${bare.join('\n')}`);
  process.exit(1);
}
console.log('Built extension/dist');

// UC-23 A6: the extension is downloaded from Balto's own page. The archive goes into the web
// app's build, which the binary embeds and serves, with a small file that states its version. The
// root build runs the web app's build first; built alone, the extension leaves the download out.
const site = join(here, '..', 'app', 'dist');
if (existsSync(join(site, 'index.html'))) {
  const names = readdirSync(dist, { recursive: true }).map(String).filter((f) => statSync(join(dist, f)).isFile()).sort();
  const archive = zipOf(names.map((name) => ({ name: name.split('\\').join('/'), data: readFileSync(join(dist, name)) })));
  const { version } = JSON.parse(readFileSync(join(dist, 'manifest.json'), 'utf8'));
  mkdirSync(join(site, 'downloads'), { recursive: true });
  writeFileSync(join(site, 'downloads', 'balto-extension.zip'), archive);
  writeFileSync(join(site, 'downloads', 'extension.json'), JSON.stringify({ version, file: 'balto-extension.zip', bytes: archive.length }));
  console.log(`Wrote app/dist/downloads/balto-extension.zip (${version}, ${archive.length} bytes)`);
} else {
  console.log('app/dist is not built: the download of the extension was not written. Run "npm run build" from the root.');
}
