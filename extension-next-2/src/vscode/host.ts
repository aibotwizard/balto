// Balto's host in VS Code: what engine/index.ts, the service worker, is in Chrome. It owns the
// engine's dependencies, runs the timers, answers the view, handles a click on a notification and
// draws the status bar. It never imports `vscode`: extension.ts hands it the shell.
import { applyBadge, badgeOf } from '../engine/badge';
import { boardOf } from '../engine/board';
import type { Instant } from '../core/clock';
import { pillText } from '../content/pill';
import { allViews, type MrView, type Stored } from '../engine/model';
import { noteClicked, type NoteSurface } from '../engine/note_click';
import { handle, refreshSurfaces, setupOf, snapshotOf, type Answer, type Message } from '../engine/service';
import { load } from '../engine/store';
import { syncMine, syncTeam, type Deps } from '../engine/sync';
import { createGitLab } from '../gitlab/api';
import { isFailure } from '../gitlab/port';
import { checkoutOf } from './branch';
import { addressOf, candidates, projectOfRemote, remotesOf, type Candidate } from './detect';
import { createFileStore } from './file_store';
import { createDirectHttp } from './http';
import { createLock } from './lock';
import { createPlatform } from './platform';
import { isRoute, type FromView, type ToView } from './protocol';
import type { Shell, StatusItem } from './shell';
import { hostOf } from '../words';

export type HostOptions = {
  shell: Shell;
  /** The folder Balto keeps its files in. */
  dir: string;
  fetch: typeof fetch;
  now?: () => Instant;
  /** The setting balto.gitlabUrl, or null. */
  setting(): string | null;
  env: Record<string, string | undefined>;
  /** The folders of the workspace, on disk. */
  folders(): string[];
};

/** The engine's timers, in minutes (engine/index.ts has the same). */
export const PERIODS = { mine: 2, team: 5, dispatch: 1 } as const;
type Alarm = keyof typeof PERIODS;
type Ran = Partial<Record<Alarm, Instant>>;

/** Which timers are due, given when each last ran in any window. */
export function dueOf(ran: Ran, now: Instant): Alarm[] {
  return (Object.keys(PERIODS) as Alarm[]).filter((name) => {
    const last = ran[name];
    return !last || Date.parse(now) - Date.parse(last) >= PERIODS[name] * 60_000 - 1000;
  });
}

/** One line of the quick pick (X1): a merge request, the most pressing decision first. */
export type QueueItem = { key: string; label: string; description: string; detail: string; url: string };

/**
 * UC-36 A5: the access token as VS Code's secret storage keeps it, with the origin it was given for.
 * It is sent to that origin alone, so a workspace's setting, environment or remote that names
 * another address never receives it (rule 20).
 */
type KeptToken = { origin: string; token: string };

const originOf = (base: string): string | null => {
  try {
    return new URL(base).origin.toLowerCase();
  } catch {
    return null;
  }
};

function keptToken(raw: string | undefined): KeptToken | null {
  try {
    const kept = JSON.parse(raw ?? '') as Partial<KeptToken>;
    return typeof kept.origin === 'string' && typeof kept.token === 'string' && kept.token ? { origin: kept.origin, token: kept.token } : null;
  } catch {
    return null;
  }
}

const SEARCH_AGAIN_MS = 10 * 60_000;
const TICK_MS = 30_000;
const BRANCH_MS = 10_000;

export function createHost(o: HostOptions) {
  const now = o.now ?? (() => new Date().toISOString());
  const store = createFileStore(o.dir);
  const platform = createPlatform({ shell: o.shell, store });
  const exclusive = createLock(o.dir);
  /** The token kept for this address's origin, or null: never one given for another address. */
  async function tokenFor(base: string): Promise<string | null> {
    const kept = keptToken(await o.shell.secret().catch(() => undefined));
    return kept && kept.origin === originOf(base) ? kept.token : null;
  }
  const gitlabAt = (base: string, token: () => Promise<string | null> = () => tokenFor(base)) => createGitLab({ base, http: createDirectHttp({ base, fetch: o.fetch, token }), jiraBase: null });
  const deps: Deps = { chrome: platform, host: 'vscode', now, gitlab: (settings) => gitlabAt(settings.base ?? '') };
  const timers: ReturnType<typeof setInterval>[] = [];
  let searchedAt = 0;
  let branchUrl: string | null = null;

  /** The git configs of the workspace's folders: where a remote, and so an address, can be found. */
  const checkouts = async () => (await Promise.all(o.folders().map((folder) => checkoutOf(folder)))).filter((c) => c !== null);

  /**
   * UC-36 steps 1 and 2: finds the address and asks GitLab who the member is. The member's own
   * setting is used as it is. An address from the environment or a git remote is used after GitLab
   * named a user there, so a remote that is not the team's GitLab is passed over. When none names a
   * user, the first that answers as a GitLab asking for a sign-in (401) is used, and Setup asks for
   * an access token there (UC-36 A5): a workspace cloned from GitLab.com is found this way.
   */
  async function findGitLab(force = false): Promise<void> {
    const stored = await load(platform);
    const setting = addressOf(o.setting());
    if (setting && setting !== stored.settings.base) {
      await handle(deps, { type: 'setup:use', base: setting });
      return;
    }
    if (stored.settings.base) return;
    if (!force && Date.now() - searchedAt < SEARCH_AGAIN_MS) return;
    searchedAt = Date.now();
    const found: Candidate[] = candidates({ setting: null, env: o.env, gitConfigs: (await checkouts()).map((c) => c.config) });
    let asksSignIn: string | null = null;
    for (const candidate of found) {
      const me = await gitlabAt(candidate.base).me().catch(() => undefined);
      if (me === null) asksSignIn ??= candidate.base;
      if (me === null || me === undefined || isFailure(me)) continue;
      await handle(deps, { type: 'setup:use', base: candidate.base });
      return;
    }
    if (asksSignIn) await handle(deps, { type: 'setup:use', base: asksSignIn });
  }

  /**
   * UC-36 A5: "Use an access token…" asks for it in VS Code's own box, checks it with GitLab, and
   * keeps it in VS Code's secret storage for this address alone. "Remove" deletes it. The token
   * never passes through a view and is never written to Balto's files (rule 20).
   */
  async function token(action: 'set' | 'remove'): Promise<Answer | null> {
    if (action === 'remove') {
      return exclusive(async () => {
        await o.shell.keepSecret(undefined);
        const stored = await load(platform);
        return handle(deps, { type: stored.settings.base && setupOf(stored) !== 'ready' ? 'setup:signin' : 'refresh' });
      });
    }
    const base = (await load(platform)).settings.base;
    const origin = base ? originOf(base) : null;
    if (!base || !origin) return exclusive(() => refused('Balto needs the GitLab address before a token.'));
    // Asked outside the lock: the member may take longer than another window waits for it.
    const typed = (await o.shell.askSecret(`A personal access token for ${hostOf(base)}, with the scope api. VS Code keeps it in its secret storage.`))?.trim();
    if (!typed) return null;
    return exclusive(() => keepToken(base, origin, typed));
  }

  async function keepToken(base: string, origin: string, typed: string): Promise<Answer> {
    if ((await load(platform)).settings.base !== base) return refused('The GitLab address changed meanwhile. Try again.');
    const me = await gitlabAt(base, async () => typed).me().catch(() => ({ kind: 'gitlab_unavailable' as const, detail: '' }));
    if (me === null) return refused(`${hostOf(base)} did not accept this token. Check that it is active and has the scope api.`);
    if (isFailure(me)) return refused(me.kind === 'gitlab_unavailable' ? 'GitLab cannot be reached at this address.' : me.detail);
    await o.shell.keepSecret(JSON.stringify({ origin, token: typed } satisfies KeptToken));
    const stored = await load(platform);
    return handle(deps, { type: setupOf(stored) === 'ready' ? 'refresh' : 'setup:signin' });
  }

  /** The snapshot says whether a token is kept for its address: the engine's settings never hold one in VS Code. */
  async function withToken(answer: Answer): Promise<Answer> {
    const tokenSet = answer.snapshot.base ? (await tokenFor(answer.snapshot.base)) !== null : false;
    return { ...answer, snapshot: { ...answer.snapshot, tokenSet } };
  }

  /** The MR of the branch that is checked out, among those Balto shows the member (UC-36 A3). */
  async function branchMr(stored: Stored, views: MrView[]): Promise<MrView | null> {
    const base = stored.settings.base;
    if (!base || views.length === 0) return null;
    for (const checkout of await checkouts()) {
      if (!checkout.branch) continue;
      const onBranch = views.filter((v) => v.sourceBranch === checkout.branch);
      const projects = remotesOf(checkout.config).map((remote) => projectOfRemote(remote, base));
      const inProject = onBranch.find((v) => projects.includes(v.projectPath));
      // A branch name alone is enough only when one MR has it.
      const found = inProject ?? (onBranch.length === 1 ? onBranch[0] : undefined);
      if (found) return found;
    }
    return null;
  }

  /** Draws the status bar from what is kept. It reads and writes nothing in GitLab and keeps nothing. */
  async function redraw(): Promise<void> {
    const stored = await load(platform);
    const board = boardOf(stored, now());
    await applyBadge(platform, badgeOf(stored, board));
    const view = await branchMr(stored, allViews(board));
    const words = view ? pillText({ view, me: stored.settings.me?.username ?? '', mode: stored.settings.mode, tracked: true }) : null;
    const item: StatusItem | null = view && words ? { text: `!${view.iid} ${words.text}`, tooltip: `${view.title} · ${view.projectPath}`, tone: words.late || view.level === 'late' ? 'late' : view.level === 'soon' ? 'soon' : 'calm' } : null;
    o.shell.branchStatus(item);
    const url = view && words ? view.links.overview : null;
    if (url !== branchUrl) {
      branchUrl = url;
      o.shell.post({ kind: 'branch' });
    }
  }

  /** Every half minute in every window: runs what is due and has not run in another window. */
  async function tick(): Promise<void> {
    await exclusive(async () => {
      await findGitLab();
      const ran = ((await store.get('alarms')).alarms as Ran | undefined) ?? {};
      const at = now();
      const due = dueOf(ran, at);
      if (due.length === 0) return;
      await store.set({ alarms: { ...ran, ...Object.fromEntries(due.map((name) => [name, at])) } });
      if (due.includes('mine')) await syncMine(deps);
      if (due.includes('team')) await syncTeam(deps);
      await refreshSurfaces(deps);
    }).catch(() => undefined);
    await redraw().catch(() => undefined);
  }

  const refused = async (error: string): Promise<Answer> => ({ ok: false, error, snapshot: await snapshotOf(deps) });

  /** What the view asked through `send`: the engine's own messages, with what VS Code adds before them. */
  async function call(message: Message): Promise<Answer> {
    // Rule 20: a token is taken only from VS Code's own box (UC-36 A5), never from a view, and never put into Balto's files.
    if (message.type === 'settings' && 'token' in message) return refused('Balto in VS Code takes a token only from VS Code\'s own box: use "Use an access token…".');
    if (message.type === 'setup:use') {
      // UC-36 E1: an address is kept only when GitLab answers there.
      const base = addressOf(message.base);
      if (!base) return refused('A GitLab address starts with https:// or http://.');
      const me = await gitlabAt(base).me().catch(() => ({ kind: 'gitlab_unavailable' as const, detail: '' }));
      if (isFailure(me) && me.kind === 'gitlab_unavailable') return refused('GitLab cannot be reached at this address.');
      // A 401 is GitLab asking for a sign-in (GitLab.com does): the address is kept, and Setup asks for a token (A5).
      if (isFailure(me) && me.kind !== 'not_signed_in') return refused('This address did not answer as GitLab.');
      return handle(deps, { type: 'setup:use', base });
    }
    const answer = await handle(deps, message);
    if (message.type !== 'forget') return answer;
    // Forgotten: the token too. Setup starts again, and finds the address as it did the first time.
    await o.shell.keepSecret(undefined);
    await findGitLab(true);
    return { ...answer, snapshot: await snapshotOf(deps) };
  }

  async function receive(message: FromView): Promise<ToView | null> {
    switch (message.kind) {
      case 'call': {
        const answer = await exclusive(() => call(message.message));
        void redraw().catch(() => undefined);
        return { kind: 'answer', id: message.id, answer: await withToken(answer) };
      }
      case 'token': {
        const answer = await token(message.action === 'remove' ? 'remove' : 'set');
        void redraw().catch(() => undefined);
        return answer ? { kind: 'answer', id: message.id, answer: await withToken(answer) } : { kind: 'done', id: message.id, value: null };
      }
      case 'open':
        // Only a web address is handed to the system: never a file or a command.
        if (/^https?:\/\//i.test(message.url)) await o.shell.openExternal(message.url);
        return null;
      case 'full':
        await o.shell.openFull(isRoute(message.route) ? message.route : 'home');
        return null;
      case 'panel':
        await o.shell.revealView();
        return { kind: 'done', id: message.id, value: true };
      case 'copy':
        return { kind: 'done', id: message.id, value: await o.shell.copy(message.text).then(() => true, () => false) };
      case 'confirm':
        return { kind: 'done', id: message.id, value: await o.shell.confirm(message.question) };
      case 'branch':
        return { kind: 'done', id: message.id, value: branchUrl };
    }
  }

  // X4: "Open" shows the MR in the browser and its row in the view. A button that needs a choice
  // opens its sheet in the view and leaves the browser alone, so the sheet is what the member sees.
  const surface: NoteSurface = {
    async openMr(url, forSheet) {
      if (!forSheet) await o.shell.openExternal(url);
      return 1;
    },
    openPanel: () => o.shell.revealView(),
    async openHome() {
      await o.shell.revealView();
      o.shell.post({ kind: 'go', route: 'home' });
    },
  };
  platform.notifications.onClicked.addListener((id) => void exclusive(() => noteClicked(deps, surface, id, null)).catch(() => undefined));
  platform.notifications.onButtonClicked.addListener((id, button) => void exclusive(() => noteClicked(deps, surface, id, button)).catch(() => undefined));

  // This window or another changed what Balto keeps: the views read again, and so does the status bar.
  store.onChanged(() => {
    o.shell.post({ kind: 'changed' });
    void redraw().catch(() => undefined);
  });

  return {
    deps,
    /** Balto's files: the sharing of Claude Code keeps its port and the hash of its code there (claude/share.ts). */
    store,
    receive,
    tick,
    redraw,
    async start(): Promise<void> {
      await exclusive(() => findGitLab(true)).catch(() => undefined);
      await tick();
      timers.push(setInterval(() => void tick(), TICK_MS), setInterval(() => void redraw().catch(() => undefined), BRANCH_MS));
    },
    /** The setting balto.gitlabUrl changed. */
    async settingChanged(): Promise<void> {
      await exclusive(() => findGitLab(true)).catch(() => undefined);
      await redraw().catch(() => undefined);
    },
    /** "Balto: Read GitLab Now". */
    async refresh(): Promise<void> {
      await exclusive(async () => {
        await findGitLab(true);
        await handle(deps, { type: 'refresh' });
      });
      await redraw();
    },
    /** X1 as a quick pick: what waits on the member first, then their own MRs. */
    async queue(): Promise<QueueItem[]> {
      const s = await snapshotOf(deps);
      const seen = new Set<string>();
      const item = (v: MrView): QueueItem => ({ key: v.key, label: `!${v.iid} ${v.title}`, description: pillText({ view: v, me: s.me?.username ?? '', mode: s.mode, tracked: true })?.text ?? '', detail: [v.projectPath, v.ticket].filter(Boolean).join(' · '), url: v.links.overview });
      return [...s.queue.decisions, ...s.waiting, ...s.mine].filter((v) => !seen.has(v.key) && Boolean(seen.add(v.key))).map(item);
    },
    /** Shows an MR's row in the view, as a notification does. */
    async show(key: string): Promise<void> {
      await exclusive(() => platform.storage.local.set({ focus: { key, sheet: null } }));
      await o.shell.revealView();
    },
    /** The MR of the branch that is checked out, for "Balto: Show the Merge Request of My Branch". */
    async branchKey(): Promise<string | null> {
      const stored = await load(platform);
      return (await branchMr(stored, allViews(boardOf(stored, now()))))?.key ?? null;
    },
    /** GitLab's own list of the member's merge requests. */
    async myMrsUrl(): Promise<string | null> {
      return (await snapshotOf(deps)).links?.myMrs ?? null;
    },
    dispose(): void {
      timers.forEach((t) => clearInterval(t));
      store.dispose();
    },
  };
}

export type Host = ReturnType<typeof createHost>;
