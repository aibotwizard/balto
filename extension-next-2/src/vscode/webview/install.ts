// The view's host in VS Code (vscode.md, section 4): what ui/transport.ts is over `chrome`, over
// the messages of a webview. It runs before the screens start, so they find it in place.
import type { Answer } from '../../engine/service';
import { setHost, type ViewHost } from '../../ui/transport';
import type { FromView, ToView } from '../protocol';

declare function acquireVsCodeApi(): { postMessage(message: unknown): void; getState(): unknown; setState(state: unknown): void };

type WithoutId<T> = T extends { id: number } ? Omit<T, 'id'> : never;

const api = acquireVsCodeApi();
const page = document.documentElement;
const waiting = new Map<number, (value: unknown) => void>();
const listeners = { changed: [] as (() => void)[], branch: [] as (() => void)[], go: [] as ((route: string) => void)[] };
let seq = 0;

const tell = (message: FromView): void => api.postMessage(message);
const ask = <T>(message: WithoutId<FromView>): Promise<T> =>
  new Promise<T>((resolve) => {
    const id = (seq += 1);
    waiting.set(id, resolve as (value: unknown) => void);
    tell({ ...message, id } as FromView);
  });

window.addEventListener('message', (event: MessageEvent) => {
  const message = event.data as ToView | undefined;
  if (!message || typeof message !== 'object') return;
  if (message.kind === 'answer' || message.kind === 'done') {
    const resolve = waiting.get(message.id);
    waiting.delete(message.id);
    resolve?.(message.kind === 'answer' ? message.answer : message.value);
  } else if (message.kind === 'changed') listeners.changed.forEach((l) => l());
  else if (message.kind === 'branch') listeners.branch.forEach((l) => l());
  else if (message.kind === 'go') listeners.go.forEach((l) => l(message.route));
});

// The controls follow VS Code's theme, light or dark, and a change of it while the view is open.
const scheme = () => void (page.dataset.scheme = document.body.classList.contains('vscode-light') || document.body.classList.contains('vscode-high-contrast-light') ? 'light' : 'dark');
scheme();
new MutationObserver(scheme).observe(document.body, { attributes: true, attributeFilter: ['class'] });

const host: ViewHost = {
  send: (message) => ask<Answer>({ kind: 'call', message }),
  openInGitLab: async (url) => tell({ kind: 'open', url }),
  openFullView: async (screen = 'home') => tell({ kind: 'full', route: screen }),
  openSidePanel: () => ask<boolean>({ kind: 'panel' }),
  start: () => ({ view: page.dataset.view === 'full' ? 'full' : 'panel', route: (api.getState() as { route?: string } | undefined)?.route ?? page.dataset.route ?? 'home' }),
  routeChanged: (route) => api.setState({ route }),
  onChanged: (listener) => void listeners.changed.push(listener),
  activeMrUrl: () => ask<string | null>({ kind: 'branch' }),
  onActiveMr: (listener) => void listeners.branch.push(listener),
  onGo: (listener) => void listeners.go.push(listener),
  async copy(text) {
    if (!(await ask<boolean>({ kind: 'copy', text }))) throw new Error('VS Code did not copy it.');
  },
  confirm: (question) => ask<boolean>({ kind: 'confirm', question }),
  // The Claude tab is Chrome's: in VS Code, Claude Code is beside Balto.
  claude: async () => ({ ok: false, error: 'not_connected' }),
  allowAddress: async () => false,
  gitlabToken: (action) => ask<Answer | null>({ kind: 'token', action }),
};

setHost(host);
