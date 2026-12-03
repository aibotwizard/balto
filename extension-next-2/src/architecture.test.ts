import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const src = __dirname;
const files = (readdirSync(src, { recursive: true }) as string[]).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && !f.endsWith('.d.ts')).map((f) => join(src, f));
const text = (file: string) => readFileSync(file, 'utf8');
const rel = (file: string) => relative(src, file);

describe('Extension-next\'s structure (plan, section 1)', () => {
  it('rule 4: only the dispatcher shows a notification', () => {
    const callers = files.filter((f) => /notifications\.create\s*\(/.test(text(f))).map(rel);
    expect(callers).toEqual(['engine/dispatcher.ts']);
  });

  it('E1.1 AC2: the manifest asks for exactly the permissions of the plan and names no fixed host', () => {
    const manifest = JSON.parse(readFileSync(join(src, '..', 'manifest.json'), 'utf8')) as Record<string, unknown>;
    expect(manifest.permissions).toEqual(['storage', 'alarms', 'notifications', 'sidePanel', 'scripting', 'activeTab']);
    expect(manifest.host_permissions).toBeUndefined();
    expect(manifest.content_scripts).toBeUndefined();
    expect(manifest.optional_host_permissions).toEqual(['https://*/*', 'http://*/*']);
  });

  it('E3.4 AC4: nothing that runs on an alarm can change GitLab', () => {
    const writers = /setReviewers|commitFile|createProject|createBranch|updateMyFile|updateTeamFile|createSpace/;
    for (const name of ['engine/sync.ts', 'engine/dispatcher.ts', 'engine/badge.ts', 'engine/board.ts', 'engine/evaluate.ts']) {
      expect(writers.test(text(join(src, name))), name).toBe(false);
    }
    const alarm = /onAlarm\.addListener\(([\s\S]*?)\n\}\);/.exec(text(join(src, 'engine/index.ts')))?.[1] ?? '';
    expect(alarm).toMatch(/syncMine|syncTeam|refreshSurfaces/);
    expect(alarm).not.toMatch(/handle\(|writer|setReviewers|act/);
  });

  it('rule 20: the token never reaches a web page', () => {
    for (const file of files.filter((f) => rel(f).startsWith('content/') || rel(f).startsWith('ui/'))) expect(/\.token\b|PRIVATE-TOKEN/.test(text(file)), rel(file)).toBe(false);
  });

  it('rule 4 in VS Code: a notification is shown in one place, and only the dispatcher reaches it', () => {
    const vscode = files.filter((f) => rel(f).startsWith('vscode/'));
    // The shell's `toast` is the one line that shows a VS Code notification; a question before "Forget everything" is a dialog.
    const shows = vscode.flatMap((f) => text(f).split('\n').filter((line) => /show(Information|Warning|Error)Message/.test(line)).map((line) => `${rel(f)}: ${/modal: true/.test(line) ? 'dialog' : line.trim().split(':')[0]}`));
    expect(shows).toEqual(['vscode/extension.ts: toast', 'vscode/extension.ts: dialog']);
    // And `toast` is called from the engine's port alone, inside what the dispatcher calls: notifications.create.
    const callers = files.filter((f) => /\.toast\s*\(/.test(text(f))).map(rel);
    expect(callers).toEqual(['vscode/platform.ts']);
    expect(text(join(src, 'vscode/platform.ts')).match(/\.toast\s*\(/g)).toHaveLength(1);
  });

  it('UC-36: only extension.ts knows VS Code\'s API, so the host runs in the tests as it runs in VS Code', () => {
    const importers = files.filter((f) => /from 'vscode'/.test(text(f))).map(rel);
    expect(importers).toEqual(['vscode/extension.ts']);
  });

  it('rule 20 in VS Code: the token header is put on a request in one place, kept by VS Code alone, and never reaches the view', () => {
    const vscode = files.filter((f) => rel(f).startsWith('vscode/'));
    // UC-36 A5: GitLab's PRIVATE-TOKEN header is added by the transport alone, which sends no cookie.
    expect(vscode.filter((f) => /PRIVATE-TOKEN/.test(text(f))).map(rel)).toEqual(['vscode/http.ts']);
    expect(text(join(src, 'vscode/http.ts'))).toMatch(/credentials: 'omit'/);
    for (const file of vscode) expect(/settings\.token|Authorization/.test(text(file)), rel(file)).toBe(false);
    // VS Code's secret storage is reached from extension.ts alone, and read and written by the host alone.
    expect(files.filter((f) => /\.secrets\b/.test(text(f))).map(rel)).toEqual(['vscode/extension.ts']);
    expect(files.filter((f) => /\.(secret|keepSecret|askSecret)\(/.test(text(f))).map(rel)).toEqual(['vscode/host.ts']);
    // The view asks for the box by an action and holds no token: its code reaches no secret and no header.
    for (const file of files.filter((f) => rel(f).startsWith('vscode/webview/') || rel(f).startsWith('ui/'))) expect(/PRIVATE-TOKEN|\.secrets?\b|[sS]ecret\(/.test(text(file)), rel(file)).toBe(false);
  });

  it('UC-36: the VS Code manifest runs Balto in the workspace, asks for no fixed address, and its commands exist', () => {
    const manifest = JSON.parse(readFileSync(join(src, '..', 'vscode', 'package.json'), 'utf8')) as { extensionKind: string[]; main: string; contributes: { commands: { command: string }[]; menus: Record<string, { command: string }[]>; configuration: { properties: Record<string, { default: string }> } } };
    // Where the workspace is, for example in the dev container: that is where GitLab is reached.
    expect(manifest.extensionKind[0]).toBe('workspace');
    expect(Object.values(manifest.contributes.configuration.properties).map((p) => p.default)).toEqual(['', '']);
    const registered = [...text(join(src, 'vscode/extension.ts')).matchAll(/registerCommand\('([\w.]+)'/g)].map((m) => m[1]).sort();
    expect(manifest.contributes.commands.map((c) => c.command).sort()).toEqual(registered);
    for (const item of Object.values(manifest.contributes.menus).flat()) expect(registered).toContain(item.command);
  });

  it('rule 21: no GitLab or Jira address is written in the code', () => {
    for (const file of files) expect(/https?:\/\/(gitlab|jira)\.[a-z]/i.test(text(file)), rel(file)).toBe(false);
  });

  it('no server, in Chrome and in VS Code (UC-36): a request leaves from four places, three to the GitLab address they were given and one to the bridge on this computer (UC-37)', () => {
    // Every call of fetch in the source, with what it is sent to. Two shells hand the global fetch to the GitLab port,
    // and Chrome's also to the Claude tab's client; nothing else calls it.
    const calls = files.flatMap((f) => [...text(f).matchAll(/\b(?:fetch|doFetch)\(([^,)]*)/g)].map((m) => `${rel(f)}: ${m[1]}`)).sort();
    const toGitLab = '`$' + '{base}$' + '{path}`';
    expect(calls).toEqual([
      // The address of a connection code: this computer's loopback address and nothing else (claude/protocol.ts, parseCode).
      `claude/client.ts: ${toGitLab}`,
      'content/bridge.ts: `$' + '{base}$' + '{request.path}`',
      `engine/http.ts: ${toGitLab}`,
      `engine/http.ts: ${toGitLab}`,
      'engine/index.ts: ...args',
      'vscode/extension.ts: ...args',
      `vscode/http.ts: ${toGitLab}`,
      `vscode/http.ts: ${toGitLab}`,
    ]);
    // And there is no other way out: no socket, no beacon, no second process and no Node network module,
    // but for the two files of the bridge to Claude Code, each with the one module it is for.
    const other = /new (XMLHttpRequest|WebSocket|EventSource)\b|sendBeacon|importScripts|connectNative|sendNativeMessage|from '(node:)?(https?|http2|net|tls|dgram|dns|child_process|worker_threads)'|\brequire\(/g;
    const found = files.flatMap((f) => (text(f).match(other) ?? []).map((match) => `${rel(f)}: ${match}`)).sort();
    expect(found).toEqual(["vscode/claude/run.ts: from 'node:child_process'", "vscode/claude/server.ts: from 'node:http'"]);
  });

  it('UC-37: the bridge to Claude Code is apart from GitLab, listens on this computer only, and widens nothing Claude Code may do', () => {
    const bridge = files.filter((f) => rel(f).startsWith('vscode/claude/') || rel(f).startsWith('claude/') || rel(f) === 'engine/claude.ts');
    expect(bridge.map(rel).sort()).toEqual(['claude/client.ts', 'claude/protocol.ts', 'engine/claude.ts', 'vscode/claude/bridge.ts', 'vscode/claude/claude_files.ts', 'vscode/claude/conversation.ts', 'vscode/claude/elsewhere.ts', 'vscode/claude/pairing.ts', 'vscode/claude/project.ts', 'vscode/claude/run.ts', 'vscode/claude/server.ts', 'vscode/claude/share.ts', 'vscode/claude/stream.ts']);
    // UC-37 A11: Claude Code's files and git's are only read. Nothing of the bridge writes a file but the pairing, through the file store.
    for (const file of bridge) expect(/\b(writeFile|appendFile|rm|rmdir|unlink|rename|mkdir|copyFile|truncate|createWriteStream)(Sync)?\(|open\([^)]*['"](w|a)\+?['"]/.test(text(file)), rel(file)).toBe(false);
    // Nothing of it reads or writes GitLab, and nothing of GitLab's port knows the bridge: the code's secret and a prompt cannot reach GitLab.
    for (const file of bridge) expect(/from '[./]*(\/)?(gitlab|teamspace|content)\/|engine\/(http|sync|service)'/.test(text(file)), rel(file)).toBe(false);
    for (const file of files.filter((f) => /^(gitlab|teamspace|content|core)\//.test(rel(f)))) expect(/claude/i.test(text(file)), rel(file)).toBe(false);
    // The socket is bound to the loopback address, in the one file that listens.
    expect(text(join(src, 'vscode/claude/server.ts')).match(/\.listen\([^)]*/g)).toEqual([".listen(port, '127.0.0.1', ("]);
    // The connection code's header is read in one place, before anything is done.
    expect(files.filter((f) => /headers\.authorization/.test(text(f))).map(rel)).toEqual(['vscode/claude/bridge.ts']);
    // Claude Code is started with no flag that lets it do more than its own settings allow.
    expect(/permission-mode|dangerously|allowedTools|allowed-tools|add-dir/.test(text(join(src, 'vscode/claude/run.ts')))).toBe(false);
    // A page of GitLab cannot send the Claude tab's messages: the service worker takes them from Balto's own pages only.
    expect(text(join(src, 'engine/index.ts'))).toMatch(/if \(isClaudeMessage\(message\)\) \{[\s\S]{0,400}?if \(!fromExtensionPage\) return undefined;/);
  });
});
