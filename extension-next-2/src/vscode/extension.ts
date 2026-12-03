// Balto in VS Code: the only file that knows VS Code's API (vscode.md, section 4). It is the shell
// the host is handed: the view in the side bar, the full view as an editor tab, the status bar,
// the commands. It decides nothing about merge requests; that is the engine's, as in Chrome.
import { randomBytes, randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';
import * as vscode from 'vscode';
import { claudeFiles, readText } from './claude/claude_files';
import { createProjects } from './claude/project';
import { createRun } from './claude/run';
import { listen } from './claude/server';
import { createShare } from './claude/share';
import { createHost, type Host } from './host';
import { pageHtml } from './page';
import { isRoute, type FromView, type ToView } from './protocol';
import type { Shell, StatusItem } from './shell';

const VIEW = 'balto.view';
/** Where VS Code's secret storage keeps the GitLab access token (UC-36 A5). */
const SECRET = 'balto.gitlabToken';

const BACKGROUND: Record<StatusItem['tone'], vscode.ThemeColor | undefined> = {
  calm: undefined,
  soon: new vscode.ThemeColor('statusBarItem.warningBackground'),
  late: new vscode.ThemeColor('statusBarItem.errorBackground'),
};

export function activate(context: vscode.ExtensionContext): void {
  const media = vscode.Uri.joinPath(context.extensionUri, 'media');
  const views = new Set<vscode.Webview>();
  let side: vscode.WebviewView | undefined;
  let full: vscode.WebviewPanel | undefined;
  let count = 0;
  // The shell needs the host to answer a view, and the host needs the shell: the host is put here once it exists.
  const running: { host?: Host } = {};

  /** One Balto page: the side view or the full view. Its messages go to the host and the answers come back. */
  function wire(webview: vscode.Webview, view: 'panel' | 'full', route: string, closed: (listener: () => void) => vscode.Disposable): void {
    webview.options = { enableScripts: true, localResourceRoots: [media] };
    const file = (name: string) => webview.asWebviewUri(vscode.Uri.joinPath(media, name)).toString();
    webview.html = pageHtml({ view, route, source: webview.cspSource, script: file('app.js'), styles: [file('balto.css'), file('vscode.css')], nonce: randomBytes(16).toString('base64') });
    views.add(webview);
    const heard = webview.onDidReceiveMessage((message) => {
      void running.host?.receive(message as FromView).then((answer) => (answer ? webview.postMessage(answer) : undefined), () => undefined);
    });
    closed(() => {
      views.delete(webview);
      heard.dispose();
    });
  }

  const status = vscode.window.createStatusBarItem('balto.status', vscode.StatusBarAlignment.Left, 50);
  status.name = 'Balto';
  status.command = 'balto.open';
  status.text = '$(git-pull-request) Balto';
  status.show();
  const branch = vscode.window.createStatusBarItem('balto.branch', vscode.StatusBarAlignment.Left, 49);
  branch.name = 'Balto: the merge request of my branch';
  branch.command = 'balto.branchMr';
  // UC-37: shown only while Claude Code is shared with Balto in Chrome; a click stops the sharing.
  const sharing = vscode.window.createStatusBarItem('balto.claude', vscode.StatusBarAlignment.Left, 48);
  sharing.name = 'Balto: Claude Code is shared with Chrome';
  sharing.command = 'balto.claudeStop';
  const badge = () => {
    if (side) side.badge = count > 0 ? { value: count, tooltip: status.tooltip ?? 'Balto' } : undefined;
  };

  const shell: Shell = {
    // The one place a VS Code notification is shown; only the dispatcher reaches it, through platform.ts (rule 4).
    toast: (urgent, text, buttons) => Promise.resolve(urgent ? vscode.window.showWarningMessage(text, ...buttons) : vscode.window.showInformationMessage(text, ...buttons)),
    status(item) {
      // "!" is Setup not finished; a number is what waits on the member; empty is calm.
      status.text = item.text === '!' ? '$(git-pull-request) Balto $(warning)' : item.text ? `$(git-pull-request) Balto ${item.text}` : '$(git-pull-request) Balto';
      status.tooltip = item.tooltip;
      status.backgroundColor = BACKGROUND[item.tone];
      count = Number(item.text) || 0;
      badge();
    },
    branchStatus(item) {
      if (!item) return branch.hide();
      branch.text = `$(git-merge) ${item.text}`;
      branch.tooltip = `${item.tooltip} · show it in Balto`;
      branch.backgroundColor = BACKGROUND[item.tone];
      branch.show();
    },
    openExternal: async (url) => void (await vscode.env.openExternal(vscode.Uri.parse(url))),
    revealView: async () => void (await vscode.commands.executeCommand(`${VIEW}.focus`)),
    async openFull(route) {
      if (full) {
        full.reveal();
        void full.webview.postMessage({ kind: 'go', route } satisfies ToView);
        return;
      }
      const panel = vscode.window.createWebviewPanel('balto.full', 'Balto', vscode.ViewColumn.Active, { enableScripts: true, localResourceRoots: [media], retainContextWhenHidden: true });
      panel.iconPath = vscode.Uri.joinPath(media, 'icon.png');
      full = panel;
      wire(panel.webview, 'full', route, (listener) => panel.onDidDispose(() => ((full = undefined), listener())));
    },
    post: (message) => views.forEach((webview) => void webview.postMessage(message)),
    copy: async (text) => void (await vscode.env.clipboard.writeText(text)),
    confirm: async (question) => (await vscode.window.showWarningMessage(question, { modal: true }, 'Yes')) === 'Yes',
    // In a dev container the port is in the container: VS Code forwards it to the member's computer and names the address there.
    forward: async (port) => (await vscode.env.asExternalUri(vscode.Uri.parse(`http://127.0.0.1:${port}`))).toString(),
    sharing(item) {
      if (!item) return sharing.hide();
      sharing.text = `$(broadcast) ${item.text}`;
      sharing.tooltip = item.tooltip;
      sharing.show();
    },
    say: (text) => void vscode.window.setStatusBarMessage(`Balto: ${text}`, 8000),
    // The command the Claude Code extension's own links use: it opens the conversation with that session.
    openInClaude: (session) => Promise.resolve(vscode.commands.executeCommand('claude-vscode.primaryEditor.open', session)).then(() => true, () => false),
    // UC-36 A5, rule 20: the token is typed into VS Code's own box and kept in VS Code's secret storage, never in Balto's files.
    askSecret: async (prompt) => vscode.window.showInputBox({ prompt, placeHolder: 'glpat-…', password: true, ignoreFocusOut: true }),
    secret: async () => context.secrets.get(SECRET),
    keepSecret: async (value) => void (value === undefined ? await context.secrets.delete(SECRET) : await context.secrets.store(SECRET, value)),
  };

  const config = () => vscode.workspace.getConfiguration('balto');
  const dataFolder = config().get<string>('dataFolder')?.trim();
  const balto = createHost({
    shell,
    dir: dataFolder || context.globalStorageUri.fsPath,
    fetch: (...args) => fetch(...args),
    setting: () => config().get<string>('gitlabUrl')?.trim() || null,
    env: process.env,
    folders: () => (vscode.workspace.workspaceFolders ?? []).map((folder) => folder.uri.fsPath),
  });
  running.host = balto;

  // UC-37: Claude Code for Balto in Chrome. Nothing listens until the member runs "Connect Chrome to Claude Code".
  const folders = () => (vscode.workspace.workspaceFolders ?? []).map((folder) => folder.uri.fsPath);
  const bundled = vscode.extensions.getExtension('anthropic.claude-code')?.extensionPath;
  const share = createShare({
    shell,
    store: balto.store,
    folders,
    // Claude Code as the terminal finds it, where its installer puts it, or the one inside the Claude Code extension.
    run: createRun({ candidates: () => ['claude', join(homedir(), '.local', 'bin', 'claude'), join(homedir(), '.claude', 'local', 'claude'), ...(bundled ? [join(bundled, 'resources', 'native-binary', 'claude')] : [])], env: process.env }),
    listen,
    random: () => randomBytes(32).toString('base64url'),
    newId: () => randomUUID(),
    // UC-37 A11: the Claude Code sessions open on this machine, and the project of each, read from their files.
    claudeFiles: claudeFiles(process.env),
    projectOf: createProjects({ read: readText, now: () => Date.now() }),
  });

  const go = async (route: string) => {
    await shell.revealView();
    if (isRoute(route)) shell.post({ kind: 'go', route });
  };

  context.subscriptions.push(
    status,
    branch,
    sharing,
    // The port is closed before the files it reads are let go.
    { dispose: () => void share.dispose().then(() => balto.dispose(), () => balto.dispose()) },
    vscode.commands.registerCommand('balto.claudeConnect', () => share.connect().catch(() => shell.say('The connection code could not be made.'))),
    vscode.commands.registerCommand('balto.claudeStop', () => share.stop().catch(() => undefined)),
    vscode.window.registerWebviewViewProvider(
      VIEW,
      {
        resolveWebviewView(view) {
          side = view;
          wire(view.webview, 'panel', 'home', (listener) => view.onDidDispose(() => ((side = undefined), listener())));
          badge();
        },
      },
      { webviewOptions: { retainContextWhenHidden: true } },
    ),
    vscode.commands.registerCommand('balto.open', () => shell.revealView()),
    vscode.commands.registerCommand('balto.openFull', () => shell.openFull('home')),
    vscode.commands.registerCommand('balto.settings', () => go('settings')),
    vscode.commands.registerCommand('balto.refresh', () => balto.refresh().catch(() => undefined)),
    vscode.commands.registerCommand('balto.myMrs', async () => {
      const url = await balto.myMrsUrl();
      if (url) await shell.openExternal(url);
      else await shell.revealView();
    }),
    vscode.commands.registerCommand('balto.branchMr', async () => {
      const key = await balto.branchKey();
      if (key) await balto.show(key);
      else await shell.revealView();
    }),
    // X1, the glance: what waits on the member first, each with whose move it is. Enter shows its row.
    vscode.commands.registerCommand('balto.pick', async () => {
      const picked = await vscode.window.showQuickPick(balto.queue(), { placeHolder: 'Go to a merge request: what waits on you first', matchOnDescription: true, matchOnDetail: true });
      if (picked) await balto.show(picked.key);
    }),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('balto.gitlabUrl')) void balto.settingChanged();
    }),
  );

  void balto.start();
  void share.start().catch(() => undefined);
}

export function deactivate(): void {}
