// The popup's view (X1, docs/ux/extension.md). It shows what the background reports and sends
// the member's choices back. It holds no rule of its own and never sees the token after "Use".
import type { ConnectAnswer } from '../background/service.js';
import type { Status } from '../background/status.js';
import { normaliseServerAddress, SERVER_ADDRESS_EXAMPLE, UNPROTECTED_SERVER } from '../server_address.js';
import { addressBlocks, type AddressActions, type PageInfo } from './address_view.js';

export type PopupActions = AddressActions & {
  /** ROADMAP R13: Balto's address, already tidied and allowed by Chrome, and a token for it. */
  connect(server: string, token: string, acceptUnprotected: boolean): Promise<ConnectAnswer>;
  /** Opens a page of the Balto server this browser talks to. */
  openBalto(url: string): void;
  openGitLab(base: string): void;
  setBackgroundRefresh(on: boolean): Promise<Status>;
  importHistory(projectPath: string): Promise<Status>;
  /** Clears the token; the address stays in the field, so the member can change it (UC-23). */
  disconnect(): Promise<Status>;
};

/** What the popup learnt when it opened: the current tab, and whether this browser may read the team's addresses. */
export type PopupContext = {
  now: Date;
  page: PageInfo | null;
  access: { gitlab: boolean | null; jira: boolean | null; balto?: boolean | null };
};

const BERN = 'Europe/Zurich';

/** "just now", "12 min ago", "2 h ago", then a day in Bern time. */
export function syncedAgo(at: string, now: Date): string {
  const mins = Math.max(0, Math.floor((now.getTime() - Date.parse(at)) / 60_000));
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  if (mins < 24 * 60) return `${Math.floor(mins / 60)} h ago`;
  return new Intl.DateTimeFormat(undefined, { timeZone: BERN, day: 'numeric', month: 'short' }).format(new Date(at));
}

function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, text?: string, className?: string): HTMLElementTagNameMap[K] {
  const node = doc.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function block(doc: Document, mark: string, lines: string[], button?: { label: string; onClick: () => void }): HTMLElement {
  const section = el(doc, 'section', undefined, 'block');
  const first = el(doc, 'p', `${mark} ${lines[0] ?? ''}`.trim(), 'lead');
  section.append(first);
  for (const line of lines.slice(1)) section.append(el(doc, 'p', line, 'muted'));
  if (button) {
    const b = el(doc, 'button', button.label, 'primary');
    b.type = 'button';
    b.addEventListener('click', button.onClick);
    section.append(b);
  }
  return section;
}

const OFF = 'Balto is off for this address. Click Use to be asked again, or open Chrome\'s settings for this extension and choose Site access.';

/**
 * UC-23 steps 3 and 4, ROADMAP R13: Balto's address and an API token. The address is tidied and
 * Chrome is asked for exactly it during the click, then the token goes to the background once and
 * the field is cleared. An http:// address off this computer needs "Use it anyway" first.
 */
function tokenForm(doc: Document, status: Status, actions: PopupActions, onConnected: (status: Status) => void): HTMLElement {
  const form = el(doc, 'form', undefined, 'token');
  const serverLabel = el(doc, 'label', 'Balto\'s address');
  const server = el(doc, 'input');
  server.type = 'text';
  server.name = 'server';
  server.id = 'server';
  server.inputMode = 'url';
  server.autocomplete = 'url' as AutoFill;
  server.spellcheck = false;
  server.placeholder = SERVER_ADDRESS_EXAMPLE;
  server.value = status.baltoUrl ?? '';
  serverLabel.htmlFor = 'server';
  const serverHint = el(doc, 'p', 'The address you open Balto at in your browser.', 'muted');
  const label = el(doc, 'label', 'API token');
  const input = el(doc, 'input');
  input.type = 'password';
  input.name = 'token';
  input.autocomplete = 'off';
  input.placeholder = 'balto_…';
  input.id = 'token';
  label.htmlFor = 'token';
  const use = el(doc, 'button', 'Use');
  use.type = 'submit';
  const error = el(doc, 'p', '', 'error');
  error.setAttribute('role', 'alert');
  // Shown only after the warning about an unprotected address.
  const anyway = el(doc, 'button', 'Use it anyway', 'secondary');
  anyway.type = 'button';
  const hint = el(doc, 'p', 'Create one in Balto under Settings, API tokens.', 'muted');
  form.append(serverLabel, server, serverHint, label, input, use, error, hint);

  /** The address the member accepted to use unprotected, if any. */
  let accepted: string | null = null;
  const submit = () => {
    error.textContent = '';
    anyway.remove();
    const address = normaliseServerAddress(server.value);
    if (!address.ok) {
      error.textContent = address.message;
      return;
    }
    server.value = address.base;
    if (address.unprotected && accepted !== address.base) {
      error.textContent = UNPROTECTED_SERVER;
      error.after(anyway);
      return;
    }
    const value = input.value;
    input.value = '';
    use.disabled = true;
    // Chrome grants access only inside the click, so its question comes before anything else.
    void actions.requestAccess(address.base).then(async (granted) => {
      if (!granted) {
        use.disabled = false;
        error.textContent = OFF;
        return;
      }
      const answer = await actions.connect(address.base, value, address.unprotected);
      use.disabled = false;
      if (answer.ok) onConnected(answer.status);
      else error.textContent = answer.message;
    });
  };
  anyway.addEventListener('click', () => {
    const address = normaliseServerAddress(server.value);
    accepted = address.ok ? address.base : null;
    submit();
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    submit();
  });
  return form;
}

/** ROADMAP R13: Chrome no longer lets this browser reach the Balto server it was connected to. */
function allowBaltoBlock(doc: Document, base: string, actions: PopupActions, onAllowed: () => void): HTMLElement {
  const section = el(doc, 'section', undefined, 'block');
  section.append(el(doc, 'p', `Allow Balto on ${base}?`, 'lead'), el(doc, 'p', 'This browser cannot reach your Balto server until you allow it. Nothing is sent meanwhile.', 'muted'));
  const note = el(doc, 'p', '', 'error');
  note.setAttribute('role', 'alert');
  const allow = el(doc, 'button', 'Allow', 'primary');
  allow.type = 'button';
  allow.addEventListener('click', () => {
    void actions.requestAccess(base).then((granted) => {
      if (granted) onAllowed();
      else note.textContent = 'Balto is off for this address. Click Allow to be asked again, or open Chrome\'s settings for this extension and choose Site access.';
    });
  });
  section.append(allow, note);
  return section;
}

export function renderPopup(root: HTMLElement, status: Status, context: PopupContext, actions: PopupActions): void {
  const doc = root.ownerDocument;
  const now = context.now;
  root.replaceChildren();
  const rerender = (next: Status, access = context.access) => renderPopup(root, next, { ...context, access }, actions);
  // Chrome allowed the address during the click that connected.
  const connected = (next: Status) => rerender(next, { ...context.access, balto: true });

  // Every link to Balto goes to the server the member set (ROADMAP R13); none before one is set.
  const baltoUrl = status.baltoUrl ?? null;
  const header = el(doc, 'header');
  header.append(el(doc, 'strong', 'Balto'));
  if (baltoUrl && (status.connection || status.problem)) {
    const open = el(doc, 'button', 'Open ↗', 'link');
    open.type = 'button';
    open.addEventListener('click', () => actions.openBalto(`${baltoUrl}/`));
    header.append(open);
  }
  root.append(header);

  if (status.problem?.kind === 'token_refused') {
    root.append(block(doc, '▲', ['Your token expired or was revoked.', 'Nothing is being sent.'], baltoUrl ? {
      label: 'Reconnect',
      onClick: () => actions.openBalto(`${baltoUrl}/settings/tokens`),
    } : undefined));
    root.append(tokenForm(doc, status, actions, connected));
    return;
  }

  // ROADMAP R13: no Balto address or no token yet is the setup state.
  if (!status.connection || !baltoUrl) {
    root.append(block(doc, '', ['This browser is not connected', 'Nothing is read and nothing is sent.']));
    root.append(tokenForm(doc, status, actions, connected));
    return;
  }

  const c = status.connection;
  const connectedBlock = block(doc, '●', [`Connected as ${c.memberFirstName} · ${c.teamName}`, baltoUrl]);
  // UC-23: Balto is self-hosted, so the server is the member's choice and can change.
  const change = el(doc, 'button', 'Change server', 'secondary');
  change.type = 'button';
  change.addEventListener('click', () => {
    change.disabled = true;
    void actions.disconnect().then((next) => rerender(next));
  });
  connectedBlock.append(change);
  root.append(connectedBlock);
  if (context.access.balto === false) root.append(allowBaltoBlock(doc, baltoUrl, actions, () => rerender(status, { ...context.access, balto: true })));

  if (status.problem?.kind === 'unreachable') {
    const kept = status.queued ?? 0;
    root.append(block(doc, '▲', ['Balto cannot be reached.', kept > 0
      ? `Keeping the latest state of ${kept} ${kept === 1 ? 'MR' : 'MRs'} for up to 24 hours.`
      : 'Nothing is lost: the next sync sends the latest state.']));
  } else if (status.problem?.kind === 'slowed_down') {
    const at = new Intl.DateTimeFormat(undefined, { timeZone: BERN, hour: '2-digit', minute: '2-digit' }).format(new Date(status.problem.until));
    root.append(block(doc, '', [`Balto asked this browser to slow down. Next sync at ${at}.`]));
  }
  if (status.gitlab?.kind === 'not_signed_in' && c.gitlabUrl) {
    const base = c.gitlabUrl;
    root.append(block(doc, '▲', ['You are not signed in to GitLab.', 'Balto cannot read your MRs and sends nothing.'], { label: 'Open GitLab', onClick: () => actions.openGitLab(base) }));
  } else if (status.gitlab?.kind === 'reader_out_of_date') {
    const version = status.gitlab.gitlabVersion ? `GitLab ${status.gitlab.gitlabVersion}` : 'this GitLab';
    root.append(block(doc, '▲', [`Balto cannot read ${version} yet.`, `${status.gitlab.detail} That part is not sent, and nothing is guessed. Your admins were told.`]));
  }
  root.append(...addressBlocks(doc, status, context.page, context.access, actions, rerender));

  const sync = el(doc, 'section', undefined, 'block');
  // UC-24 E6: "Synced" only once every open MR was read.
  sync.append(el(doc, 'p', status.reading
    ? `Reading ${status.reading.read} of ${status.reading.total} open MRs…`
    : status.lastSync
    ? `Synced ${status.lastSync.count} ${status.lastSync.count === 1 ? 'MR' : 'MRs'}, ${syncedAgo(status.lastSync.at, now)}`
    : 'Nothing synced yet', 'lead'));
  if (c.projectPaths.length > 0) {
    const list = el(doc, 'ul');
    for (const path of c.projectPaths) list.append(el(doc, 'li', path));
    sync.append(list);
  } else {
    sync.append(el(doc, 'p', 'Your team tracks no project yet.', 'muted'));
  }
  root.append(sync);

  if (c.gitlabUrl && context.access.gitlab && c.projectPaths.length > 0) root.append(historyBlock(doc, status, actions, rerender));
  root.append(refreshSwitch(doc, status, actions, rerender));
}

/** UC-01 step 8, A5, E7: one line per project, with a bar whose count is also written out. */
function historyBlock(doc: Document, status: Status, actions: PopupActions, rerender: (s: Status) => void): HTMLElement {
  const section = el(doc, 'section', undefined, 'block');
  section.append(el(doc, 'p', 'History', 'lead'));
  section.append(el(doc, 'p', 'Reads the MRs merged in the last 90 days through this browser, for the baseline.', 'muted'));
  const list = el(doc, 'ul', undefined, 'history');
  for (const projectPath of status.connection?.projectPaths ?? []) {
    const item = el(doc, 'li');
    const progress = status.history?.find((h) => h.projectPath === projectPath);
    item.append(el(doc, 'span', projectPath));
    if (progress?.done && !progress.stopped) {
      item.append(el(doc, 'span', ` · imported ${progress.read} ${progress.read === 1 ? 'MR' : 'MRs'}`, 'muted'));
    } else if (progress?.done && progress.stopped) {
      item.append(el(doc, 'p', progress.stopped, 'muted'));
    } else if (progress) {
      const count = progress.total === null ? `${progress.read} read` : `${progress.read} of ${progress.total}`;
      const bar = el(doc, 'progress');
      bar.max = progress.total ?? 0;
      if (progress.total !== null) bar.value = progress.read;
      bar.setAttribute('aria-label', `History of ${projectPath}: ${count}`);
      item.append(el(doc, 'span', ` · importing, ${count}`, 'muted'), bar);
      if (progress.stopped) item.append(el(doc, 'p', progress.stopped, 'muted'));
    } else {
      const start = el(doc, 'button', 'Import history', 'link');
      start.type = 'button';
      start.addEventListener('click', () => {
        start.disabled = true;
        void actions.importHistory(projectPath).then(rerender);
      });
      item.append(el(doc, 'span', ' · '), start);
    }
    list.append(item);
  }
  section.append(list);
  return section;
}

/** UC-24 A5: the ten-minute re-read, on unless the member switched it off. */
function refreshSwitch(doc: Document, status: Status, actions: PopupActions, rerender: (s: Status) => void): HTMLElement {
  const section = el(doc, 'section', undefined, 'block');
  const label = el(doc, 'label', undefined, 'switch');
  const box = el(doc, 'input');
  box.type = 'checkbox';
  box.setAttribute('role', 'switch');
  box.checked = status.backgroundRefresh !== false;
  box.addEventListener('change', () => void actions.setBackgroundRefresh(box.checked).then(rerender));
  label.append(box, el(doc, 'span', ' Refresh in the background'));
  section.append(label, el(doc, 'p', 'Every ten minutes while Chrome runs, Balto re-reads the open MRs of your tracked projects, even with no GitLab tab open.', 'muted'));
  return section;
}
