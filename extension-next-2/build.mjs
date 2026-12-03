// Builds extension-next into dist/: four bundles (service worker, content script, popup, side panel
// and full view), the pages, the stylesheet, the icons and the manifest. Load dist/ in
// chrome://extensions with "Load unpacked".
// The same source also builds the VS Code extension into dist-vscode/ and packs it as
// balto-vscode.vsix (docs/extension-next/vscode.md): "code --install-extension balto-vscode.vsix".
// BALTO_E2E_HOST=http://127.0.0.1:5200 builds the end-to-end variant: that address, and this computer
// on any port, are allowed in the manifest, so a test needs no click on Chrome's question.
import { build } from 'esbuild';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ALERT_FRAMES, alertPng, markPng } from './icons.mjs';
import { writeVsix } from './vsix.mjs';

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
// The second address is this computer on any port: the bridge to Claude Code of e2e/claude.spec.ts (UC-37).
if (process.env.BALTO_E2E_HOST) manifest.host_permissions = [`${process.env.BALTO_E2E_HOST}/*`, 'http://127.0.0.1/*'];
writeFileSync(join(dist, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`Built ${dist.slice(here.length + 1)}`);

// ---------------------------------------------------------------- the VS Code extension
const code = join(here, 'dist-vscode');
rmSync(code, { recursive: true, force: true });
// The extension host: Node, CommonJS, with VS Code's own module left for VS Code to give.
await build({ entryPoints: [join(here, 'src/vscode/extension.ts')], outfile: join(code, 'extension.js'), bundle: true, format: 'cjs', platform: 'node', target: 'node18', external: ['vscode'], legalComments: 'none', logLevel: 'warning' });
// The view: the same screens as the Chrome side panel and full view.
await build({ entryPoints: [join(here, 'src/vscode/webview/main.ts')], outfile: join(code, 'media', 'app.js'), bundle: true, format: 'iife', target: 'chrome120', legalComments: 'none', logLevel: 'warning' });
// Rule 20 (UC-36 A5): the view, like every page, never holds a token, the header for one or the
// secret storage. The host puts GitLab's header on a request in one place: its transport.
if (/PRIVATE-TOKEN|settings\.token|\.secrets\b/.test(readFileSync(join(code, 'media', 'app.js'), 'utf8'))) {
  console.error('The VS Code view must not contain the token, the token header or the secret storage: media/app.js.');
  process.exit(1);
}
if ((readFileSync(join(code, 'extension.js'), 'utf8').match(/PRIVATE-TOKEN/g) ?? []).length !== 1) {
  console.error('The VS Code extension must put the token header on a request in one place: extension.js.');
  process.exit(1);
}
cpSync(join(here, 'src', 'ui', 'balto.css'), join(code, 'media', 'balto.css'));
cpSync(join(here, 'src', 'vscode', 'vscode.css'), join(code, 'media', 'vscode.css'));
cpSync(join(here, 'vscode', 'balto.svg'), join(code, 'media', 'balto.svg'));
writeFileSync(join(code, 'media', 'icon.png'), markPng(128));
cpSync(join(here, 'vscode', 'package.json'), join(code, 'package.json'));
cpSync(join(here, 'vscode', 'README.md'), join(code, 'README.md'));
writeVsix(code, join(here, 'balto-vscode.vsix'));
console.log('Built dist-vscode and balto-vscode.vsix');
