// Balto's VS Code host over the GitLab model: a shell that records what VS Code would show, and a
// `fetch` that answers from the model and keeps every request, so a test can read its headers.
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHost, type HostOptions } from '../src/vscode/host';
import type { FromView, ToView } from '../src/vscode/protocol';
import type { Shell, StatusItem } from '../src/vscode/shell';
import type { Answer, Message } from '../src/engine/service';
import type { GitLabModel } from './gitlab_model';
import { BASE, scenario, type Scenario } from './scenario';

export type Sent = { method: string; url: string; headers: Record<string, string>; credentials: string | undefined };

/** `fetch` answered by the model. An address that is not the model's is another host: it answers 404, as a site that is not GitLab would. */
export function modelFetch(model: GitLabModel, base: string, sent: Sent[] = []): typeof fetch {
  return (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    const headers = Object.fromEntries(Object.entries((init.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]));
    sent.push({ method: init.method ?? 'GET', url, headers, credentials: init.credentials });
    if (!url.startsWith(`${base}/api/`)) return new Response('<html>Not GitLab</html>', { status: 404, headers: { 'content-type': 'text/html' } });
    const answer = model.handle({ method: init.method ?? 'GET', path: url.slice(base.length), body: init.body ? JSON.parse(String(init.body)) : undefined });
    return new Response(JSON.stringify(answer.body), { status: answer.status, headers: { 'content-type': 'application/json', ...(answer.headers ?? {}) } });
  }) as typeof fetch;
}

export type FakeShell = Shell & {
  toasts: { urgent: boolean; text: string; buttons: string[]; press(button: string | undefined): void }[];
  statusNow: StatusItem | null;
  branchNow: StatusItem | null;
  opened: string[];
  revealed: number;
  full: string[];
  posted: ToView[];
  copied: string[];
  /** What the member answers to a question. */
  says: boolean;
  /** UC-37: the ports made reachable from the member's computer, and the port VS Code gives there when it is another one. */
  forwarded: number[];
  externalPort: number | null;
  sharingNow: { text: string; tooltip: string } | null;
  said: string[];
  claudeOpened: string[];
  /** Whether VS Code's own Claude Code is installed. */
  claudePanel: boolean;
  /** What the member types into VS Code's own box (UC-36 A5); undefined closes it. */
  types: string | undefined;
  /** What VS Code's secret storage keeps. */
  secrets: string | undefined;
  /** The prompts of VS Code's own box. */
  asked: string[];
};

export function fakeShell(): FakeShell {
  const shell: FakeShell = {
    toasts: [],
    statusNow: null,
    branchNow: null,
    opened: [],
    revealed: 0,
    full: [],
    posted: [],
    copied: [],
    says: true,
    forwarded: [],
    externalPort: null,
    sharingNow: null,
    said: [],
    claudeOpened: [],
    claudePanel: true,
    forward: async (port) => (shell.forwarded.push(port), `http://127.0.0.1:${shell.externalPort ?? port}/`),
    sharing: (item) => void (shell.sharingNow = item),
    say: (text) => void shell.said.push(text),
    openInClaude: async (session) => (shell.claudeOpened.push(session), shell.claudePanel),
    types: undefined,
    secrets: undefined,
    asked: [],
    toast: (urgent, text, buttons) => new Promise((press) => void shell.toasts.push({ urgent, text, buttons, press })),
    status: (item) => void (shell.statusNow = item),
    branchStatus: (item) => void (shell.branchNow = item),
    openExternal: async (url) => void shell.opened.push(url),
    revealView: async () => void (shell.revealed += 1),
    openFull: async (route) => void shell.full.push(route),
    post: (message) => void shell.posted.push(message),
    copy: async (text) => void shell.copied.push(text),
    confirm: async () => shell.says,
    askSecret: async (prompt) => (shell.asked.push(prompt), shell.types),
    secret: async () => shell.secrets,
    keepSecret: async (value) => void (shell.secrets = value),
  };
  return shell;
}

/** A folder of a workspace with git's own files: a branch checked out and a remote. */
export function workspaceFolder(remote: string, branch = 'main'): string {
  const folder = mkdtempSync(join(tmpdir(), 'balto-ws-'));
  mkdirSync(join(folder, '.git'));
  writeFileSync(join(folder, '.git', 'HEAD'), `ref: refs/heads/${branch}\n`);
  writeFileSync(join(folder, '.git', 'config'), `[core]\n\tbare = false\n[remote "origin"]\n\turl = ${remote}\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n`);
  return folder;
}

type WithoutId<T> = T extends unknown ? Omit<T, 'id'> : never;

export function vscodeHarness(s: Scenario = scenario(), over: Partial<HostOptions> = {}) {
  const shell = fakeShell();
  const sent: Sent[] = [];
  const dir = over.dir ?? mkdtempSync(join(tmpdir(), 'balto-vscode-'));
  const host = createHost({ shell, dir, fetch: modelFetch(s.model, BASE, sent), now: () => s.clock.now, setting: () => null, env: {}, folders: () => [], ...over });
  let id = 0;
  const ask = (message: WithoutId<FromView>) => host.receive({ ...message, id: (id += 1) } as FromView);
  const send = async (message: Message): Promise<Answer> => ((await ask({ kind: 'call', message })) as Extract<ToView, { kind: 'answer' }>).answer;
  /** Lets the timers that draw the status bar run. */
  const settle = () => new Promise((resolve) => setTimeout(resolve, 120));
  return { s, shell, sent, dir, host, ask, send, settle };
}
