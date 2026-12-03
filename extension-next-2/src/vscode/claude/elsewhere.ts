// The Claude Code sessions open on the workspace's machine that were not started from the tab
// (UC-37 A11): in a terminal or in the Claude Code extension, in any folder. Claude Code keeps a
// file for each process that runs, in "sessions" of its folder, and a record of each conversation,
// in "projects". Both are only read, never written; a session is never written to from here: a
// prompt for it starts a copy (conversation.ts, `from`).
// What is passed on is what the tab passes on for its own conversations (stream.ts): the prompts,
// Claude's words and the tools it used. Never what Claude thought, never what a tool returned.
import { join } from 'node:path';
import type { BridgeEvent, EventBody, OpenSession, Project, Where } from '../../claude/protocol';
import { aboutOf } from './stream';

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/** A session id Claude Code gives, and the only shape that is looked for on disk. */
export const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** How much of the end of a record is read: what the tab shows of a session open elsewhere. */
export const TAIL_BYTES = 1_000_000;
/** How much of the end of a record is read for its title. */
export const TITLE_BYTES = 64_000;
/** How many events of a session open elsewhere are shown. */
export const SHOWN_MAX = 300;
const TITLE_MAX = 60;

/** What Claude Code says, in its file in "sessions", about a process that runs. */
export type Running = { pid: number; id: string; cwd: string; name: string; named: boolean; where: Where; busy: boolean; at: number };

/** One file of Claude Code's "sessions" folder, or null when it is not one this Balto knows. Never guessed: a missing field is no session. */
export function runningOf(raw: string): Running | null {
  let o: unknown;
  try {
    o = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isObject(o) || typeof o.pid !== 'number' || !SESSION_ID.test(text(o.sessionId)) || !text(o.cwd)) return null;
  // A process of "claude -p" answers one prompt and ends: it is not a session that is open.
  if (o.kind !== 'interactive') return null;
  const entry = text(o.entrypoint);
  const at = typeof o.updatedAt === 'number' ? o.updatedAt : typeof o.startedAt === 'number' ? o.startedAt : 0;
  return {
    pid: o.pid,
    id: text(o.sessionId),
    cwd: text(o.cwd),
    name: text(o.name),
    named: text(o.nameSource) !== '' && text(o.nameSource) !== 'derived',
    where: entry === 'claude-vscode' ? 'vscode' : entry === 'cli' ? 'terminal' : 'other',
    busy: o.status === 'busy',
    at,
  };
}

/** The folder of "projects" that holds the record of a conversation in `cwd`, as Claude Code names it. */
export const recordFolder = (cwd: string): string => cwd.replace(/[^a-zA-Z0-9]/g, '-');

const cut = (line: string): string => (line.length > TITLE_MAX ? `${line.slice(0, TITLE_MAX - 1)}…` : line);

/** The lines of the end of a record. The first is left out when the read began within it. */
export const linesOf = (tail: string, whole: boolean): string[] => {
  const lines = tail.split('\n');
  if (!whole) lines.shift();
  return lines.filter((line) => line.trim());
};

/** Claude Code's latest title for the conversation in these lines, or ''. */
export function titleOf(lines: string[]): string {
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const line = lines[i] ?? '';
    if (!line.includes('"ai-title"') && !line.includes('"summary"')) continue;
    try {
      const o: unknown = JSON.parse(line);
      if (isObject(o) && o.type === 'ai-title' && text(o.aiTitle).trim()) return cut(text(o.aiTitle).trim());
      if (isObject(o) && o.type === 'summary' && text(o.summary).trim()) return cut(text(o.summary).trim());
    } catch {
      // A line cut short is no title.
    }
  }
  return '';
}

/**
 * What Claude Code adds to a prompt for itself: a block named with a dash or an underscore, such as
 * a reminder, the selection in the editor, or a command's output. The member's own words are left.
 */
const ADDED = /<([a-z]+[-_][\w-]*)(\s[^>]*)?>[\s\S]*?<\/\1>/g;
const promptText = (content: unknown): string => {
  const parts = typeof content === 'string' ? [content] : Array.isArray(content) ? content.filter(isObject).filter((b) => b.type === 'text').map((b) => text(b.text)) : [];
  return parts
    .map((part) => part.replace(ADDED, '').trim())
    .filter(Boolean)
    .join('\n\n');
};

/** The events of a record's lines, the last `max` of them. Pure. */
export function eventsOf(lines: string[], cwd: string, max = SHOWN_MAX): BridgeEvent[] {
  const out: BridgeEvent[] = [];
  const add = (body: EventBody) => {
    const last = out[out.length - 1];
    if (body.kind === 'text' && last?.kind === 'text') last.text += `\n\n${body.text}`;
    else out.push({ n: out.length, ...body });
  };
  for (const line of lines) {
    let o: unknown;
    try {
      o = JSON.parse(line);
    } catch {
      continue;
    }
    // What a subagent did is inside a tool of the conversation; a summary of what was compacted is Claude Code's, not the member's.
    if (!isObject(o) || o.isSidechain === true || o.isMeta === true || o.isCompactSummary === true || !isObject(o.message)) continue;
    if (o.type === 'user') {
      const said = promptText(o.message.content);
      if (said) add({ kind: 'prompt', text: said });
    } else if (o.type === 'assistant' && Array.isArray(o.message.content)) {
      for (const block of o.message.content) {
        if (!isObject(block)) continue;
        if (block.type === 'text' && text(block.text).trim()) add({ kind: 'text', text: text(block.text).trim() });
        if (block.type === 'tool_use') add({ kind: 'tool', name: text(block.name), about: aboutOf(block.input, cwd) });
      }
    }
  }
  const shown = out.slice(-max);
  return shown.map((event, n) => ({ ...event, n }));
}

/** What reading Claude Code's files needs. extension.ts hands Node's; the tests hand theirs. */
export type ElsewhereFiles = {
  /** Claude Code's folder: CLAUDE_CONFIG_DIR, or ".claude" in the home folder. */
  root: string;
  /** The names in a folder, or [] when it is not there. */
  list(folder: string): Promise<string[]>;
  /** A file's text, or null. */
  read(path: string): Promise<string | null>;
  /** The last `bytes` of a file, whether that is the whole of it, and its size and time: null when it is not there. */
  tail(path: string, bytes: number): Promise<{ text: string; whole: boolean; stamp: string } | null>;
  /** Whether the process runs. */
  alive(pid: number): boolean;
};

export type ElsewhereOptions = {
  files: ElsewhereFiles;
  projectOf(folder: string): Promise<Project | null>;
  /** The Claude Code sessions of the tab's own conversations: they are listed as those, not here. */
  ours(): Set<string>;
  /** The workspace's folder: its sessions come first. */
  workspace(): string;
};

export function createElsewhere(o: ElsewhereOptions) {
  const { files } = o;
  const sessions = join(files.root, 'sessions');
  /** The record of a session, found where Claude Code puts it, or, failing that, in any folder of "projects". */
  async function recordOf(running: Running): Promise<string | null> {
    const projects = join(files.root, 'projects');
    const named = join(projects, recordFolder(running.cwd), `${running.id}.jsonl`);
    if ((await files.tail(named, 0)) !== null) return named;
    for (const folder of await files.list(projects)) {
      const path = join(projects, folder, `${running.id}.jsonl`);
      if ((await files.tail(path, 0)) !== null) return path;
    }
    return null;
  }
  /** The title of a record, remembered while the record does not change. */
  const titles = new Map<string, { stamp: string; title: string }>();
  async function titleFor(running: Running): Promise<string> {
    if (running.named && running.name) return cut(running.name);
    const path = await recordOf(running);
    const tail = path ? await files.tail(path, TITLE_BYTES) : null;
    if (!path || !tail) return running.name;
    const hit = titles.get(path);
    if (hit?.stamp === tail.stamp) return hit.title || running.name;
    const title = titleOf(linesOf(tail.text, tail.whole));
    titles.set(path, { stamp: tail.stamp, title });
    return title || running.name;
  }

  /** The processes that run now, one for each session; of two for one session, the one heard from last. */
  async function runningNow(): Promise<Running[]> {
    const found = new Map<string, Running>();
    const ours = o.ours();
    for (const name of await files.list(sessions)) {
      if (!/^\d+\.json$/.test(name)) continue;
      const raw = await files.read(join(sessions, name));
      const running = raw === null ? null : runningOf(raw);
      if (!running || ours.has(running.id) || !files.alive(running.pid)) continue;
      const before = found.get(running.id);
      if (!before || before.at < running.at) found.set(running.id, running);
    }
    return [...found.values()];
  }

  return {
    /** UC-37 A11: the sessions open elsewhere. Those of the workspace's folder first, then by project, each project's most recent first. */
    async list(): Promise<OpenSession[]> {
      const workspace = o.workspace();
      const all = await Promise.all(
        (await runningNow()).map(async (r) => ({ r, open: { id: r.id, title: await titleFor(r), project: await o.projectOf(r.cwd), where: r.where, running: r.busy, lastAt: new Date(r.at).toISOString() } satisfies OpenSession })),
      );
      const key = (s: { r: Running; open: OpenSession }) => `${s.open.project?.name ?? ''}\u0000${s.open.project?.branch ?? ''}`;
      const newest = new Map<string, number>();
      for (const s of all) newest.set(key(s), Math.max(newest.get(key(s)) ?? 0, s.r.at));
      return all
        .sort((a, b) => Number(b.r.cwd === workspace) - Number(a.r.cwd === workspace) || (newest.get(key(b)) ?? 0) - (newest.get(key(a)) ?? 0) || key(a).localeCompare(key(b)) || b.r.at - a.r.at)
        .map((s) => s.open);
    },

    /** Where a session open now works, so a copy of it can work there too. Null when it is not open. */
    async find(id: string): Promise<{ id: string; cwd: string; title: string } | null> {
      const running = (await runningNow()).find((r) => r.id === id);
      return running ? { id, cwd: running.cwd, title: await titleFor(running) } : null;
    },

    /** What the session open elsewhere said lately, or null when it is not open. */
    async transcript(id: string): Promise<{ events: BridgeEvent[]; running: boolean } | null> {
      const running = (await runningNow()).find((r) => r.id === id);
      if (!running) return null;
      const path = await recordOf(running);
      const tail = path ? await files.tail(path, TAIL_BYTES) : null;
      return { events: tail ? eventsOf(linesOf(tail.text, tail.whole), running.cwd) : [], running: running.busy };
    },
  };
}

export type Elsewhere = ReturnType<typeof createElsewhere>;
