// Jura's structure (architecture, section 3; rules). It lists exact files on purpose: changing a list
// is a structural change to state in the merge request, never a way past a failure (JR-15).
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const src = __dirname;
const files = (readdirSync(src, { recursive: true }) as string[]).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && !f.endsWith('.d.ts')).map((f) => join(src, f));
const text = (file: string) => readFileSync(file, 'utf8');
const rel = (file: string) => relative(src, file).replace(/\\/g, '/');
const imports = (file: string) => [...text(file).matchAll(/^import (type )?[^;]*?from '([^']+)';/gms)].map((m) => ({ type: Boolean(m[1]), from: m[2] ?? '' }));
const inDir = (dir: string) => files.filter((f) => rel(f).startsWith(`${dir}/`));

describe('Jura\'s structure', () => {
  it('JR-1, JR-14: a request leaves from three places: the Jira port (and its script in a Jira tab), the bridge client, and the service worker that hands them fetch', () => {
    const calls = files.flatMap((f) => [...text(f).matchAll(/\bfetch\(([^,)]*)/g)].map((m) => `${rel(f)}: ${m[1]}`)).sort();
    expect(calls).toEqual(['engine/client.ts: `$' + '{o.base}$' + '{path}`', 'engine/index.ts: ...args', 'jira/port.ts: url', 'jira/port.ts: url']);
    const other = /new (XMLHttpRequest|WebSocket|EventSource)\b|sendBeacon|importScripts|connectNative|from '(node:)?(https?|http2|net|tls|dgram|dns|child_process|worker_threads)'|\brequire\(/g;
    const found = files.flatMap((f) => (text(f).match(other) ?? []).map((m) => `${rel(f)}: ${m}`)).sort();
    // JR-9, JR-14: one file listens, one starts a process, both in the bridge.
    expect(found).toEqual(["bridge/run.ts: from 'node:child_process'", "bridge/server.ts: from 'node:http'"]);
    expect(text(join(src, 'bridge/server.ts')).match(/\.listen\([^)]*/g)).toEqual([".listen(o.port, '127.0.0.1', ("]);
  });

  it('JR-1: the bridge imports only the shared code and itself, and builds no request to Jira', () => {
    for (const f of inDir('bridge')) for (const i of imports(f)) expect(i.from.startsWith('node:') || i.from.startsWith('./') || i.from.startsWith('../shared/'), `${rel(f)} imports ${i.from}`).toBe(true);
    for (const f of inDir('bridge')) expect(/X-Atlassian-Token|\/rest\/api\/2\/(issue|search|myself)|\/rest\/agile\/1\.0\/(board|sprint)/.test(text(f)), rel(f)).toBe(false);
  });

  it('JR-14, JA-15: the VS Code shell is the bridge and its own files: only extension.ts knows VS Code, and it neither listens nor starts a process itself', () => {
    expect(inDir('vscode').map(rel).sort()).toEqual(['vscode/extension.ts', 'vscode/share.ts']);
    for (const f of inDir('vscode')) for (const i of imports(f)) expect(i.from.startsWith('node:') || i.from.startsWith('./') || /^\.\.\/(bridge|shared)\//.test(i.from) || (i.from === 'vscode' && rel(f) === 'vscode/extension.ts'), `${rel(f)} imports ${i.from}`).toBe(true);
    for (const f of inDir('vscode')) expect(/\.listen\(|createServer|spawn\(|X-Atlassian-Token|\/rest\//.test(text(f)), rel(f)).toBe(false);
    // Nothing starts with VS Code: the bridge listens only after "Jura: Start the Bridge" (JA-15.1).
    expect(JSON.parse(readFileSync(join(src, '..', 'vscode', 'package.json'), 'utf8')).activationEvents).toEqual([]);
  });

  it('JR-1: only src/jira/ holds a request path of Jira\'s', () => {
    expect(files.filter((f) => /'\/rest\/(api\/2|agile\/1\.0)'/.test(text(f))).map(rel)).toEqual(['jira/guard.ts']);
    expect(files.filter((f) => /['`]\/rest\/(api\/2|agile\/1\.0)\/[a-zA-Z]/.test(text(f))).map(rel)).toEqual([]);
    expect(files.filter((f) => /\$\{(API|AGILE)\}/.test(text(f))).map(rel).sort()).toEqual(['jira/guard.ts', 'jira/ops.ts', 'jira/setup.ts']);
  });

  it('shared/ and policy/ are pure: they import only each other, and no Chrome, DOM, Node, time or network', () => {
    for (const f of [...inDir('shared'), ...inDir('policy')]) {
      for (const i of imports(f)) expect(/^\.\.?\/((shared|policy)\/)?[\w]+$/.test(i.from) && !/engine|jira|ui|bridge/.test(i.from), `${rel(f)} imports ${i.from}`).toBe(true);
      expect(/\bchrome\.|\bdocument\b|\bwindow\b|Date\.now|new Date\(\)|\bfetch\(/.test(text(f)), rel(f)).toBe(false);
    }
  });

  it('JR-12: a view imports types, the shared code, and only the pure parts of the engine', () => {
    const pure = ['../engine/log', '../engine/store'];
    for (const f of inDir('ui')) for (const i of imports(f)) if (i.from.startsWith('../engine/') && !i.type) expect(pure.includes(i.from) && /^import \{ (csv|filtered|FIRST_PROMPTS|line)/m.test(text(f)), `${rel(f)} imports ${i.from}`).toBe(true);
    for (const f of inDir('ui')) expect(/from '\.\.\/(jira|bridge)\//.test(text(f)), rel(f)).toBe(false);
  });

  it('JR-4, JA-06.4: the service worker answers its own pages only, and nothing else is asked first', () => {
    const index = text(join(src, 'engine/index.ts'));
    expect(index).toMatch(/onMessage\.addListener\(\(message, sender, sendResponse\) => \{\n\s+if \(!fromOwnPage\(sender, chrome\.runtime\.id\)\) return undefined;/);
    expect(index.match(/addListener/g)).toHaveLength(4);
  });

  it('JR-7: no Jira address is written in the code, and the manifest asks for no host', () => {
    for (const f of files) expect(/https?:\/\/jira\.[a-z]/i.test(text(f)), rel(f)).toBe(false);
    const manifest = JSON.parse(readFileSync(join(src, '..', 'manifest.json'), 'utf8')) as Record<string, unknown>;
    // activeTab names no host: it lets Jura read the address of the tab it is opened on (JA-01.6).
    expect(manifest.permissions).toEqual(['storage', 'sidePanel', 'scripting', 'activeTab']);
    expect(manifest.host_permissions).toBeUndefined();
    expect(manifest.content_scripts).toBeUndefined();
    expect(manifest.optional_host_permissions).toEqual(['https://*/*', 'http://*/*']);
  });

  it('JA-01.2: Chrome is asked for an address in one place, a page, during a click', () => {
    expect(files.filter((f) => /permissions\.request\(/.test(text(f))).map(rel)).toEqual(['ui/app.ts']);
  });

  it('JR-8: only the bridge starts Claude Code, and its flags are in one place', () => {
    expect(files.filter((f) => /spawn\(/.test(text(f))).map(rel)).toEqual(['bridge/run.ts']);
    expect(files.filter((f) => /--tools|--allowedTools|--mcp-config/.test(text(f))).map(rel)).toEqual(['bridge/run.ts']);
  });
});
