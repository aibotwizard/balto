import { describe, expect, it } from 'vitest';
import { createConversation, createSessions, PROMPT_MAX, SESSIONS_MAX, type Run } from './conversation';

const piece = (text: string) => JSON.stringify({ type: 'stream_event', parent_tool_use_id: null, event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } } });
const ended = (over: Record<string, unknown> = {}) => JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: '', permission_denials: [], ...over });
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

type Started = { prompt: string; session: string; resume: boolean; copyOf?: string; cwd: string; stopped: boolean; print(...lines: string[]): void; exit(code?: number | null, error?: string | null): void };

/** A Claude Code the test plays: it records how it was started and prints what the test tells it to. */
function fakeRun() {
  const runs: Started[] = [];
  const run: Run = (o) => {
    let exit: (value: { code: number | null; error: string | null }) => void = () => undefined;
    const done = new Promise<{ code: number | null; error: string | null }>((resolve) => (exit = resolve));
    const record = { prompt: o.prompt, session: o.session, resume: o.resume, copyOf: o.copyOf, cwd: o.cwd, stopped: false, print: (...lines: string[]) => lines.forEach((line) => o.onLine(line)), exit: (code: number | null = 0, error: string | null = null) => exit({ code, error }) };
    runs.push(record);
    return { done, stop: () => void (record.stopped = true) };
  };
  let ids = 0;
  /** A clock the test moves: every reading is one second later than the one before. */
  let seconds = 0;
  const options = { run, cwd: () => '/workspaces/app', newId: () => `id-${(ids += 1)}`, settleMs: 0, now: () => new Date(Date.UTC(2026, 11, 1, 9, 0, (seconds += 1))) };
  /** One whole turn: Claude answers and ends. The last turn started, or the one given. */
  const answer = async (words: string, turn = runs[runs.length - 1]) => {
    turn?.print(piece(words), ended());
    turn?.exit();
    await tick();
  };
  return { options, runs, answer };
}

function fakeClaude() {
  const { options, runs, answer } = fakeRun();
  return { conversation: createConversation(options), runs, answer };
}

function fakeSessions(max?: number) {
  const { options, runs, answer } = fakeRun();
  const sessions = createSessions({ ...options, ...(max === undefined ? {} : { max }) });
  /** A new conversation; the test fails when it is refused. */
  const add = (): string => {
    const id = sessions.add();
    if (id === null) throw new Error('refused');
    return id;
  };
  const prompt = (id: string, text: string) => sessions.get(id)?.prompt(text);
  return { sessions, runs, answer, add, prompt };
}

describe('The conversation VS Code keeps (UC-37)', () => {
  it('UC-37 steps 3 and 4: the first prompt starts a conversation in the workspace, the next one continues it', async () => {
    const { conversation, runs, answer } = fakeClaude();
    expect(conversation.prompt('What does this repository do?')).toBe('ok');
    expect(runs[0]).toMatchObject({ prompt: 'What does this repository do?', session: 'id-1', resume: false, cwd: '/workspaces/app' });
    expect(conversation.state()).toMatchObject({ running: true, session: 'id-1' });
    await answer('It tracks whose move it is.');
    expect(conversation.state()).toMatchObject({ running: false, next: 3 });
    expect((await conversation.since(0, 0)).events).toEqual([
      { n: 0, kind: 'prompt', text: 'What does this repository do?' },
      { n: 1, kind: 'text', text: 'It tracks whose move it is.' },
      { n: 2, kind: 'done', outcome: 'ok', error: null },
    ]);
    expect(conversation.prompt('And who uses it?')).toBe('ok');
    expect(runs[1]).toMatchObject({ prompt: 'And who uses it?', session: 'id-1', resume: true });
  });

  it('UC-37 A1: a reader waits for what comes next, and gets what it has not read yet', async () => {
    const { conversation, runs } = fakeClaude();
    conversation.prompt('Go');
    expect((await conversation.since(0, 0)).next).toBe(1);
    let got: Awaited<ReturnType<typeof conversation.since>> | null = null;
    void conversation.since(1, 5000).then((events) => (got = events));
    await tick();
    expect(got).toBeNull();
    runs[0]?.print(piece('One '));
    await tick();
    await tick();
    expect(got).toEqual({ events: [{ n: 1, kind: 'text', text: 'One ' }], first: 0, next: 2, running: true });
    // Nothing new within the wait: an empty answer, and the reader asks again.
    expect(await conversation.since(2, 5)).toEqual({ events: [], first: 0, next: 2, running: true });
  });

  it('UC-37: pieces nobody has read yet are joined, so a reader that was away gets an answer in few events', async () => {
    const { conversation, runs } = fakeClaude();
    conversation.prompt('Go');
    runs[0]?.print(piece('One '), piece('two '));
    expect((await conversation.since(0, 0)).events).toEqual([{ n: 0, kind: 'prompt', text: 'Go' }, { n: 1, kind: 'text', text: 'One two ' }]);
    // What was read stays as it was read: the next piece is a new event.
    runs[0]?.print(piece('three'));
    expect((await conversation.since(2, 0)).events).toEqual([{ n: 2, kind: 'text', text: 'three' }]);
  });

  it('UC-37 E5: one prompt at a time, and a prompt is neither empty nor endless', async () => {
    const { conversation, runs, answer } = fakeClaude();
    expect(conversation.prompt('   ')).toBe('empty');
    expect(conversation.prompt('x'.repeat(PROMPT_MAX + 1))).toBe('too_long');
    expect(runs).toHaveLength(0);
    conversation.prompt('First');
    expect(conversation.prompt('Second')).toBe('busy');
    await answer('Done.');
    expect(conversation.prompt('Second')).toBe('ok');
  });

  it('UC-37 A2: Stop ends the turn, and the conversation can go on', async () => {
    const { conversation, runs } = fakeClaude();
    conversation.prompt('A long task');
    runs[0]?.print(piece('Starting'));
    conversation.stop();
    expect(runs[0]?.stopped).toBe(true);
    // Claude Code may still print how it ended: the turn ends once, as stopped.
    runs[0]?.print(ended({ is_error: true, subtype: 'error_during_execution' }));
    runs[0]?.exit(130);
    await tick();
    expect((await conversation.since(2, 0)).events).toEqual([{ n: 2, kind: 'done', outcome: 'stopped', error: null }]);
    expect(conversation.state().running).toBe(false);
    conversation.prompt('Go on');
    expect(runs[1]).toMatchObject({ session: 'id-1', resume: true });
  });

  it('UC-37 E2: a Claude Code that ends without an answer says why, and the next prompt starts anew', async () => {
    const { conversation, runs } = fakeClaude();
    conversation.prompt('Hello');
    runs[0]?.exit(1, 'Could not load credentials from any providers');
    await tick();
    expect((await conversation.since(1, 0)).events).toEqual([{ n: 1, kind: 'done', outcome: 'failed', error: 'Could not load credentials from any providers' }]);
    conversation.prompt('Hello again');
    expect(runs[1]).toMatchObject({ session: 'id-2', resume: false });
    runs[1]?.exit(2);
    await tick();
    expect((await conversation.since(3, 0)).events).toEqual([{ n: 3, kind: 'done', outcome: 'failed', error: 'Claude Code ended with code 2.' }]);
  });

  it('UC-37: only the last events are kept, so a long conversation does not grow without end', async () => {
    let ids = 0;
    const printers: ((line: string) => void)[] = [];
    const conversation = createConversation({ run: (o) => (printers.push(o.onLine), { done: new Promise(() => undefined), stop() {} }), cwd: () => '/w', newId: () => `id-${(ids += 1)}`, settleMs: 0, keep: 3 });
    conversation.prompt('Go');
    for (const name of ['a.ts', 'b.ts', 'c.ts', 'd.ts']) printers[0]?.(JSON.stringify({ type: 'assistant', parent_tool_use_id: null, message: { content: [{ type: 'tool_use', name: 'Read', input: { file_path: `/w/${name}` } }] } }));
    const all = await conversation.since(0, 0);
    expect(all.first).toBe(2);
    expect(all.events.map((e) => e.n)).toEqual([2, 3, 4]);
  });
});

describe('The conversations VS Code keeps at once (UC-37 A8, A9, E6)', () => {
  it('UC-37 A8: several conversations are kept, each with its own Claude Code session and its own events, and their turns run at the same time', async () => {
    const { sessions, runs, answer, add, prompt } = fakeSessions();
    expect(sessions.list()).toEqual([]);
    const one = add();
    const two = add();
    expect(one).not.toBe(two);
    expect(prompt(one, 'Fix the build')).toBe('ok');
    // The first is still working: the second takes a prompt all the same.
    expect(prompt(two, 'Explain the bridge')).toBe('ok');
    expect(runs.map((r) => [r.prompt, r.session, r.resume])).toEqual([['Fix the build', one, false], ['Explain the bridge', two, false]]);
    expect(sessions.list().map((s) => s.running)).toEqual([true, true]);
    // One turn at a time in each of them.
    expect(prompt(one, 'And the tests')).toBe('busy');
    await answer('It explains itself.', runs[1]);
    expect(sessions.get(one)?.state().running).toBe(true);
    expect(sessions.get(two)?.state().running).toBe(false);
    expect((await sessions.since(two, 0, 0))?.events).toEqual([{ n: 0, kind: 'prompt', text: 'Explain the bridge' }, { n: 1, kind: 'text', text: 'It explains itself.' }, { n: 2, kind: 'done', outcome: 'ok', error: null }]);
    expect((await sessions.since(one, 0, 0))?.events).toEqual([{ n: 0, kind: 'prompt', text: 'Fix the build' }]);
    // The next prompt goes on in the session of its own conversation.
    prompt(two, 'Shorter');
    expect(runs[2]).toMatchObject({ session: two, resume: true });
    // What is not a conversation of Balto is not there.
    expect(sessions.get('another')).toBeNull();
    expect(await sessions.since('another', 0, 0)).toBeNull();
  });

  it('UC-37 A8: the list names each conversation by the first line of its first prompt, and says where Claude is working: those first, then the most recently active', async () => {
    const { sessions, answer, add, prompt, runs } = fakeSessions();
    const one = add();
    const two = add();
    const three = add();
    // Before a prompt there is no title, and the newest is the most recently active.
    expect(sessions.list()).toEqual([
      { id: three, title: '', running: false, next: 0, startedAt: '2026-12-01T09:00:03.000Z', lastAt: '2026-12-01T09:00:03.000Z', project: null },
      { id: two, title: '', running: false, next: 0, startedAt: '2026-12-01T09:00:02.000Z', lastAt: '2026-12-01T09:00:02.000Z', project: null },
      { id: one, title: '', running: false, next: 0, startedAt: '2026-12-01T09:00:01.000Z', lastAt: '2026-12-01T09:00:01.000Z', project: null },
    ]);
    prompt(one, '  Fix the build\nIt fails on main since this morning.');
    expect(sessions.list()[0]).toEqual({ id: one, title: 'Fix the build', running: true, next: 1, startedAt: '2026-12-01T09:00:01.000Z', lastAt: '2026-12-01T09:00:04.000Z', project: null });
    prompt(two, 'x'.repeat(200));
    const long = sessions.list().find((s) => s.id === two);
    expect(long?.title).toHaveLength(60);
    expect(long?.title).toBe(`${'x'.repeat(59)}…`);
    // Both work: the one that was active last is first. The one where nothing runs is last.
    expect(sessions.list().map((s) => [s.id, s.running])).toEqual([[two, true], [one, true], [three, false]]);
    await answer('Done.', runs[0]);
    expect(sessions.list().map((s) => [s.id, s.running])).toEqual([[two, true], [one, false], [three, false]]);
    await answer('Done.', runs[1]);
    expect(sessions.list().map((s) => [s.id, s.running])).toEqual([[two, false], [one, false], [three, false]]);
    // The title stays the first prompt's.
    prompt(one, 'And now the tests');
    expect(sessions.list()[0]).toMatchObject({ id: one, title: 'Fix the build', running: true });
  });

  it('UC-37 A8: a reader of one conversation gets the list with its events, and is told at once when another conversation starts or ends a turn', async () => {
    const { sessions, answer, add, prompt } = fakeSessions();
    const one = add();
    const two = add();
    expect((await sessions.since(one, 0, 0))?.sessions.map((s) => s.id)).toEqual([two, one]);
    let got: Awaited<ReturnType<typeof sessions.since>> | undefined;
    const read = () => {
      got = undefined;
      void sessions.since(one, 0, 5000).then((events) => (got = events));
    };
    read();
    await tick();
    expect(got).toBeUndefined();
    prompt(two, 'Go');
    await tick();
    await tick();
    expect(got).toMatchObject({ events: [], next: 0, running: false, sessions: [{ id: two, running: true }, { id: one, running: false }] });
    read();
    await tick();
    expect(got).toBeUndefined();
    await answer('Done.');
    await tick();
    expect(got).toMatchObject({ events: [], sessions: [{ id: two, running: false }, { id: one, running: false }] });
    // A conversation that was added or closed is told too.
    read();
    await tick();
    const three = add();
    await tick();
    await tick();
    expect(got?.sessions.map((s) => s.id)).toEqual([three, two, one]);
  });

  it('UC-37 A4: a new conversation is added and starts with no events; the one before it is kept as it was', async () => {
    const { sessions, runs, answer, add, prompt } = fakeSessions();
    const old = add();
    prompt(old, 'Old');
    await answer('Old answer');
    const fresh = add();
    expect(await sessions.since(fresh, 0, 0)).toMatchObject({ events: [], first: 0, next: 0, running: false });
    expect(sessions.get(fresh)?.state().session).toBeNull();
    prompt(fresh, 'New');
    expect(runs[1]).toMatchObject({ session: fresh, resume: false });
    expect((await sessions.since(fresh, 0, 0))?.events).toEqual([{ n: 0, kind: 'prompt', text: 'New' }]);
    expect((await sessions.since(old, 0, 0))?.events.map((e) => e.kind)).toEqual(['prompt', 'text', 'done']);
    expect(sessions.get(old)?.state().session).toBe(old);
  });

  it('UC-37 A9: closing a conversation forgets it; a turn that runs in it is stopped first, and the others go on', async () => {
    const { sessions, runs, add, prompt } = fakeSessions();
    const one = add();
    const two = add();
    prompt(one, 'A long task');
    prompt(two, 'Another long task');
    let got: Awaited<ReturnType<typeof sessions.since>> | undefined;
    void sessions.since(one, 1, 5000).then((events) => (got = events));
    expect(sessions.close(one)).toBe(true);
    expect(runs[0]?.stopped).toBe(true);
    expect(runs[1]?.stopped).toBe(false);
    expect(sessions.list().map((s) => [s.id, s.running])).toEqual([[two, true]]);
    expect(sessions.get(one)).toBeNull();
    // Whoever was reading it is told that it is gone.
    await tick();
    await tick();
    expect(got).toBeNull();
    // What Claude Code still prints for it goes nowhere.
    runs[0]?.print(piece('Too late'), ended());
    runs[0]?.exit(130);
    await tick();
    expect(sessions.list().map((s) => s.id)).toEqual([two]);
    expect(sessions.close(one)).toBe(false);
    expect(sessions.close('another')).toBe(false);
  });

  it(`UC-37 E6: a ninth conversation is refused, and there is room again after one was closed`, () => {
    const { sessions, add } = fakeSessions();
    expect(SESSIONS_MAX).toBe(8);
    const ids = Array.from({ length: 8 }, () => add());
    expect(new Set(ids).size).toBe(8);
    expect(sessions.add()).toBeNull();
    expect(sessions.list()).toHaveLength(8);
    sessions.close(ids[0] ?? '');
    expect(sessions.add()).not.toBeNull();
    expect(sessions.add()).toBeNull();
  });

  it('UC-37 A6: when the sharing ends, every turn is stopped and the conversations are kept', () => {
    const { sessions, runs, add, prompt } = fakeSessions();
    const one = add();
    const two = add();
    add();
    prompt(one, 'One');
    prompt(two, 'Two');
    sessions.stopAll();
    expect(runs.map((r) => r.stopped)).toEqual([true, true]);
    expect(sessions.list()).toHaveLength(3);
  });

  it('UC-37 A11: a conversation that continues a session open elsewhere is a copy, in that session\'s folder, under its title; once Claude answered, it goes on as its own', async () => {
    const { options, runs, answer } = fakeRun();
    const projects: string[] = [];
    const sessions = createSessions({ ...options, projectOf: async (cwd) => (projects.push(cwd), { name: cwd.split('/').pop() ?? '', branch: 'main' }) });
    const id = sessions.add({ id: 'open-1', cwd: '/w/other', title: 'Fix the build' }) ?? '';
    await tick();
    expect(sessions.list()[0]).toMatchObject({ id, title: 'Fix the build', project: { name: 'other', branch: 'main' } });
    // The open session's own id is never given to Claude Code to write to: only to copy from.
    expect(sessions.claudeSessions()).toEqual(new Set([id]));
    sessions.get(id)?.prompt('Go on');
    expect(runs[0]).toMatchObject({ prompt: 'Go on', session: id, resume: false, copyOf: 'open-1', cwd: '/w/other' });
    await answer('Going on.');
    sessions.get(id)?.prompt('And then?');
    expect(runs[1]).toMatchObject({ session: id, resume: true, copyOf: undefined, cwd: '/w/other' });
    expect(sessions.list()[0]?.title).toBe('Fix the build');
  });
});
