// Builds Jura:
//   dist/                    the Chrome extension: load it unpacked in chrome://extensions
//   dist-bridge/bridge.mjs   the bridge, one file for Node 18 or later: copy it into the dev container
//   dist-vscode/, jura-vscode.vsix   the same bridge as a VS Code extension (JA-15):
//                            "code --install-extension extension-jura/jura-vscode.vsix"
// JURA_E2E_HOST=http://127.0.0.1:5300 builds the end-to-end variant into dist-e2e/: that address, and
// this computer on any port, are allowed in its manifest, so a test needs no click on Chrome's question.
import { build } from 'esbuild';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { markPng } from './icons.mjs';
import { writeVsix } from './vsix.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const e2e = process.env.JURA_E2E_HOST;
const dist = join(here, e2e ? 'dist-e2e' : 'dist');
rmSync(dist, { recursive: true, force: true });

await build({
  entryPoints: { 'engine/index': join(here, 'src/engine/index.ts'), 'ui/app': join(here, 'src/ui/app.ts') },
  outdir: dist,
  bundle: true,
  format: 'iife',
  target: 'chrome120',
  legalComments: 'none',
  logLevel: 'warning',
});

// JA-08.3: the page never holds a call's arguments or the code's secret.
const page = readFileSync(join(dist, 'ui', 'app.js'), 'utf8');
if (/\.secret\b|Authorization|X-Atlassian-Token/.test(page)) {
  console.error('The side panel must not hold the connection code\'s secret, an Authorization header or a request to Jira: ui/app.js.');
  process.exit(1);
}

mkdirSync(join(dist, 'ui'), { recursive: true });
cpSync(join(here, 'src', 'ui', 'app.html'), join(dist, 'ui', 'app.html'));
cpSync(join(here, 'src', 'ui', 'jura.css'), join(dist, 'ui', 'jura.css'));
mkdirSync(join(dist, 'icons'), { recursive: true });
for (const size of [16, 32, 48, 128]) writeFileSync(join(dist, 'icons', `icon-${size}.png`), markPng(size));
const manifest = JSON.parse(readFileSync(join(here, 'manifest.json'), 'utf8'));
if (e2e) manifest.host_permissions = [`${e2e}/*`, 'http://127.0.0.1/*'];
writeFileSync(join(dist, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`Built ${dist.slice(here.length + 1)}`);

if (!e2e) {
  const bridge = join(here, 'dist-bridge');
  rmSync(bridge, { recursive: true, force: true });
  await build({ entryPoints: [join(here, 'src/bridge/main.ts')], outfile: join(bridge, 'bridge.mjs'), bundle: true, format: 'esm', platform: 'node', target: 'node18', legalComments: 'none', logLevel: 'warning', banner: { js: '#!/usr/bin/env node' } });
  // JR-1: the bridge builds no request to Jira: none of src/jira/'s paths, and no header of Jira's.
  // (The catalogue's words for Claude name the API's roots; that is text, not a request.)
  if (/X-Atlassian-Token|\/rest\/api\/2\/(issue|search|myself)|\/rest\/agile\/1\.0\/(board|sprint)/.test(readFileSync(join(bridge, 'bridge.mjs'), 'utf8'))) {
    console.error('The bridge must not know a Jira path or header: dist-bridge/bridge.mjs.');
    process.exit(1);
  }
  console.log('Built dist-bridge/bridge.mjs');

  // JA-15: the VS Code extension. The extension host is Node and CommonJS; VS Code gives its own module.
  const code = join(here, 'dist-vscode');
  rmSync(code, { recursive: true, force: true });
  await build({ entryPoints: [join(here, 'src/vscode/extension.ts')], outfile: join(code, 'extension.js'), bundle: true, format: 'cjs', platform: 'node', target: 'node18', external: ['vscode'], legalComments: 'none', logLevel: 'warning' });
  // JR-1: the same bridge, so the same check.
  if (/X-Atlassian-Token|\/rest\/api\/2\/(issue|search|myself)|\/rest\/agile\/1\.0\/(board|sprint)/.test(readFileSync(join(code, 'extension.js'), 'utf8'))) {
    console.error('The VS Code extension must not know a Jira path or header: dist-vscode/extension.js.');
    process.exit(1);
  }
  mkdirSync(join(code, 'media'), { recursive: true });
  writeFileSync(join(code, 'media', 'icon.png'), markPng(128));
  cpSync(join(here, 'vscode', 'package.json'), join(code, 'package.json'));
  cpSync(join(here, 'vscode', 'README.md'), join(code, 'README.md'));
  writeVsix(code, join(here, 'jura-vscode.vsix'));
  console.log('Built dist-vscode and jura-vscode.vsix');
}
