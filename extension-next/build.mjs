// Builds extension-next into dist/: four bundles (service worker, content script, popup, side panel
// and full view), the pages, the stylesheet, the icons and the manifest. Load dist/ in
// chrome://extensions with "Load unpacked".
// BALTO_E2E_HOST=http://127.0.0.1:5200 builds the end-to-end variant: that one address is allowed in
// the manifest, so a test needs no click on Chrome's question.
import { build } from 'esbuild';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ALERT_FRAMES, alertPng, markPng } from './icons.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const dist = join(here, process.env.BALTO_E2E_HOST ? 'dist-e2e' : 'dist');
rmSync(dist, { recursive: true, force: true });

const entries = {
  'engine/index': 'src/engine/index.ts',
  'content/content': 'src/content/content.ts',
  'ui/popup/popup': 'src/ui/popup/popup.ts',
  'ui/app': 'src/ui/app/app.ts',
};
await build({
  entryPoints: Object.fromEntries(Object.entries(entries).map(([out, src]) => [out, join(here, src)])),
  outdir: dist,
  bundle: true,
  format: 'iife',
  target: 'chrome120',
  legalComments: 'none',
  logLevel: 'warning',
});

// Rule 20: the content script, which runs in GitLab's page, never holds the token.
const content = readFileSync(join(dist, 'content', 'content.js'), 'utf8');
if (/PRIVATE-TOKEN|settings\.token/.test(content)) {
  console.error('The content script must not contain the token or the token header.');
  process.exit(1);
}

mkdirSync(join(dist, 'ui', 'popup'), { recursive: true });
cpSync(join(here, 'src', 'ui', 'popup', 'popup.html'), join(dist, 'ui', 'popup', 'popup.html'));
cpSync(join(here, 'src', 'ui', 'app.html'), join(dist, 'ui', 'app.html'));
cpSync(join(here, 'src', 'ui', 'balto.css'), join(dist, 'ui', 'balto.css'));
mkdirSync(join(dist, 'icons'), { recursive: true });
for (const size of [16, 32, 48, 128]) writeFileSync(join(dist, 'icons', `icon-${size}.png`), markPng(size));
// The alert icon's frames: a watched MR due soon or late makes the toolbar icon glow red and pulse.
for (const size of [16, 32, 48]) ALERT_FRAMES.forEach((_, frame) => writeFileSync(join(dist, 'icons', `alert-${size}-${frame}.png`), alertPng(size, frame)));

const manifest = JSON.parse(readFileSync(join(here, 'manifest.json'), 'utf8'));
if (process.env.BALTO_E2E_HOST) manifest.host_permissions = [`${process.env.BALTO_E2E_HOST}/*`];
writeFileSync(join(dist, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`Built ${dist.slice(here.length + 1)}`);
