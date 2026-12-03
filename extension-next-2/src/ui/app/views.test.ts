// @vitest-environment jsdom
// The side panel and the full view of phase E4b: the row, "More", the details, "Snoozed" and
// "Dismissed", the sheets with the people to choose, the Inbox, the Overview, and Settings.
import { describe, expect, it, vi } from 'vitest';
import { harness, setUp } from '../../../test/harness';
import { scenario } from '../../../test/scenario';
import { dispatch } from '../../engine/dispatcher';
import type { Snapshot } from '../../engine/service';
import { syncMine } from '../../engine/sync';
import { EMPTY_AGREEMENT_FORM } from './agreement';
import { EMPTY_CLAUDE } from './claude';
import { renderApp, type AppActions, type UiState } from './screens';

const at = (time: string, day = 23) => `2026-11-${day}T${time}:00.000Z`;
const KEY = 'payments/api!131';
const MR = 'https://gitlab.company.test/payments/api/-/merge_requests/131';

const uiOf = (over: Partial<UiState> = {}): UiState => ({ view: 'panel', route: 'home', tab: 'waiting', stage: null, later: [], more: [], openTickets: [], openKey: null, menu: null, sheet: null, sheetKey: null, showSnoozed: false, showDismissed: false, filter: '', undo: null, keysHelp: false, inboxOnlyMine: false, inboxEarlier: null, busy: null, error: null, toast: null, onTabKey: null, space: { groups: null, groupId: null, projects: null, chosen: [], name: '', created: null }, trackForm: { groups: null, groupId: null, projects: null, chosen: null }, agreement: EMPTY_AGREEMENT_FORM, note: null, claude: EMPTY_CLAUDE, ...over });

// Every action is a spy. `inSidePanel` is left out: only the popup, which has no sheets, has it.
const actionsOf = (): AppActions => new Proxy({}, { get: (target: Record<string, unknown>, name: string) => (name === 'inSidePanel' ? undefined : (target[name] ??= vi.fn())) }) as unknown as AppActions;

function render(s: Snapshot, ui = uiOf(), a = actionsOf(), root = document.createElement('div')) {
  if (!root.isConnected) document.body.append(root);
  renderApp(root, s, ui, a);
  const button = (name: string | RegExp) => Array.from(root.querySelectorAll<HTMLElement>('button, a')).find((b) => (typeof name === 'string' ? (b.getAttribute('aria-label') ?? b.textContent) === name : name.test(b.getAttribute('aria-label') ?? b.textContent ?? '')));
  return { root, a, ui, button, text: () => root.textContent ?? '' };
}

function teamSpace(h: ReturnType<typeof harness>, projects: string[]) {
  const space = h.s.model.project('payments/balto-team', [], { topics: ['balto-team'] });
  h.s.model.putFile(space, 'main', 'team.json', JSON.stringify({ schema: 1, name: 'Payments', projects: projects.map((path) => ({ path })), agreement: { version: 1, publishedAt: at('07:00'), publishedBy: 'teo', responseTargetHours: 4, escalationBufferHours: 2, reminderCapPerDay: 3, openReviewLimit: 5, sparringLimit: 2, hintSizeLines: 400, digestTime: '09:00', preWeekendTime: '15:00', urgentLabel: 'urgent' }, holidays: [], jiraUrl: null }));
  space.branches.members = {};
}

/** A review of !131 asked of Teo at 08:05. */
async function waiting() {
  const h = harness(scenario(at('08:00')));
  const { teo, sam } = h.s.people;
  const mr = h.s.model.mr(h.s.api, 131, sam, { title: 'Retry failed webhooks', createdAt: at('07:00') });
  await setUp(h);
  h.s.clock.set(at('08:05'));
  h.s.model.requestReview(mr, sam, teo, at('08:05'));
  const { snapshot } = await h.send({ type: 'refresh' });
  return { h, mr, snapshot };
}

describe('The MR row (plan E4b.5, UX section 12.3)', () => {
  it('UC-06 A6: the title of a row is a link to the MR in GitLab', async () => {
    const { snapshot } = await waiting();
    const { root, a } = render(snapshot);
    const title = root.querySelector('[role="listitem"] a.rowlink') as HTMLAnchorElement;
    expect(title.href).toBe(MR);
    expect(title.textContent).toBe('!131 Retry failed webhooks');
    title.click();
    expect(a.open).toHaveBeenCalledWith(MR);
    // Ctrl or Cmd with a click is the browser's own: Balto does not take it.
    title.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, metaKey: true }));
    expect(a.open).toHaveBeenCalledTimes(1);
  });

  it('UC-08: a row carries one next action, the rest is in More', async () => {
    const { snapshot } = await waiting();
    const { root, a, button } = render(snapshot);
    const row = root.querySelector('[role="listitem"]') as HTMLElement;
    expect(Array.from(row.querySelectorAll('.btn')).map((b) => b.textContent)).toEqual(['Review']);
    // "Review" opens the changes, where a review is written.
    expect((row.querySelector('.btn') as HTMLAnchorElement).href).toBe(`${MR}/diffs`);
    button('More for !131')?.click();
    expect(a.menu).toHaveBeenCalledWith(`Your next decision|${KEY}`);
  });

  it('UC-06 A6: a failed pipeline on the row is itself the link to the pipeline', async () => {
    const h = harness(scenario(at('08:00')));
    h.s.model.mr(h.s.web, 140, h.s.people.teo, { title: 'Idempotency keys', createdAt: at('07:00'), pipeline: 'failed' });
    const { snapshot } = await setUp(h);
    const { root, a } = render(snapshot, uiOf({ tab: 'mine' }));
    const link = root.querySelector('[role="listitem"] a.pillx.late') as HTMLAnchorElement;
    expect(link.textContent).toBe('Pipeline');
    expect(link.href).toBe('https://gitlab.company.test/payments/web/-/merge_requests/140/pipelines');
    link.click();
    expect(a.open).toHaveBeenCalledWith('https://gitlab.company.test/payments/web/-/merge_requests/140/pipelines');
  });

  it('UC-06 A6: More lists the shortcuts to GitLab, copying, and only the actions the engine allows', async () => {
    const { snapshot } = await waiting();
    const { root, a } = render(snapshot, uiOf({ menu: `Your next decision|${KEY}` }));
    const menu = root.querySelector('[role="menu"]') as HTMLElement;
    const items = Array.from(menu.querySelectorAll<HTMLElement>('[role="menuitem"]'));
    expect(items.map((i) => i.textContent)).toEqual(['Overview', 'Changes', 'Pipeline', 'payments/api: all MRs', 'Copy link', 'Copy reference', 'Commit to a time…', 'Can\'t review…', expect.stringMatching(/^Snooze until /), 'Dismiss']);
    expect(items.slice(0, 4).map((i) => (i as HTMLAnchorElement).href)).toEqual([MR, `${MR}/diffs`, `${MR}/pipelines`, 'https://gitlab.company.test/payments/api/-/merge_requests']);
    items[5]?.click();
    expect(a.copy).toHaveBeenCalledWith('payments/api!131', 'Copied the reference');
    items[9]?.click();
    expect(a.dismiss).toHaveBeenCalledWith(expect.objectContaining({ key: KEY }));
    // By the rules for a menu: the arrows move, Esc closes.
    items[0]?.focus();
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(document.activeElement).toBe(items[1]);
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    expect(document.activeElement).toBe(items[9]);
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(a.menu).toHaveBeenCalledWith(null);
  });

  it('the details open under the row, in place, with what the card held', async () => {
    const { snapshot } = await waiting();
    const closed = render(snapshot);
    closed.button('Details of !131')?.click();
    expect(closed.a.toggle).toHaveBeenCalledWith(KEY);
    const { root, a, button, text } = render(snapshot, uiOf({ openKey: KEY }));
    expect(root.querySelector('[role="group"][aria-label="Details of !131"]')).not.toBeNull();
    expect(text()).toContain('You hold it · Waiting for review');
    expect(text()).toContain('Round 1');
    button('Commit to a time')?.click();
    expect(a.sheet).toHaveBeenCalledWith(KEY, 'commit');
    expect(Array.from(root.querySelectorAll<HTMLAnchorElement>('.shortcuts a')).map((l) => [l.textContent, l.href])).toEqual([['Overview', MR], ['Changes', `${MR}/diffs`], ['Pipeline', `${MR}/pipelines`]]);
    // There is no card screen and no "Back".
    expect(text()).not.toContain('Back');
  });

  it('plan E4b.3: a redraw keeps the focused control and the scroll position', async () => {
    const { h, snapshot } = await waiting();
    const first = render(snapshot);
    const scroll = first.root.querySelector('[data-scroll="main"]') as HTMLElement;
    scroll.scrollTop = 140;
    (first.button('More for !131') as HTMLElement).focus();
    h.s.clock.set(at('08:45'));
    const later = (await h.send({ type: 'snapshot' })).snapshot;
    render(later, first.ui, first.a, first.root);
    expect(first.root.textContent).toContain('3 h 20 min left');
    expect(document.activeElement?.getAttribute('aria-label')).toBe('More for !131');
    expect((first.root.querySelector('[data-scroll="main"]') as HTMLElement).scrollTop).toBe(140);
  });

  it('plan E4b.3: no text character stands in for an icon', async () => {
    const { snapshot } = await waiting();
    expect(render(snapshot).text()).not.toMatch(/[⌂✉▦⋯⤢▣☺▤⚙§]/);
    expect(render(snapshot, uiOf({ view: 'full' })).text()).not.toMatch(/[⌂✉▦⋯⤢▣☺▤⚙§]/);
  });
});

describe('"Snoozed" and "Dismissed" (plan E4b.6, UC-31)', () => {
  it('UC-31: a dismissed MR is under Dismissed, closed until opened, with Restore', async () => {
    const { h } = await waiting();
    const { snapshot } = await h.send({ type: 'act', act: 'dismiss', key: KEY });
    const closed = render(snapshot);
    expect(closed.text()).toContain('Needs me 0');
    expect(closed.text()).toContain('Dismissed1');
    expect(closed.text()).not.toContain('Retry failed webhooks');
    closed.button(/^Dismissed/)?.click();
    expect(closed.a.section).toHaveBeenCalledWith('dismissed', true);
    const open = render(snapshot, uiOf({ showDismissed: true }));
    // Dimmed, and still whose move it is (P1); its title is still a link.
    expect(open.root.querySelector('.row.dimrow')).not.toBeNull();
    expect(open.text()).toContain('You hold it · Waiting for review · payments/api');
    expect(open.text()).toContain('Dismissed just now');
    expect((open.root.querySelector('.dimrow a.rowlink') as HTMLAnchorElement).href).toBe(MR);
    open.button('Restore')?.click();
    expect(open.a.restore).toHaveBeenCalledWith(expect.objectContaining({ key: KEY }));
  });

  it('UC-31 E1: after dismissing a review I hold, the line says I am still its reviewer and offers to hand off', async () => {
    const { snapshot } = await waiting();
    const undo = { text: '!131 is dismissed. You are still its reviewer in GitLab.', undo: { type: 'act', act: 'restore', key: KEY } as const, said: 'Back in your list', handOffKey: KEY };
    const { root, a, button } = render(snapshot, uiOf({ undo }));
    expect(root.querySelector('.undo[role="status"]')?.textContent).toContain('You are still its reviewer in GitLab.');
    button('Hand off instead')?.click();
    expect(a.handOffInstead).toHaveBeenCalled();
    button('Undo')?.click();
    expect(a.undo).toHaveBeenCalled();
  });

  it('UC-07 A2: a snoozed MR is under Snoozed with the moment it returns and "Wake now"', async () => {
    const { h } = await waiting();
    const { snapshot } = await h.send({ type: 'act', act: 'snooze', key: KEY, until: at('14:00') });
    const { a, button, text } = render(snapshot, uiOf({ showSnoozed: true }));
    expect(text()).toContain('Snoozed1');
    expect(text()).toContain('until Mon 15:00');
    button('Wake now')?.click();
    expect(a.snooze).toHaveBeenCalledWith(expect.objectContaining({ key: KEY }), null);
  });
});

describe('Reassigning when the time has passed', () => {
  it('UC-09: the sheet lists the people who can take the review; someone off cannot be chosen', async () => {
    const h = harness(scenario(at('08:00')));
    const { teo, sam } = h.s.people;
    const mr = h.s.model.mr(h.s.web, 140, teo, { title: 'Idempotency keys', createdAt: at('07:00') });
    teamSpace(h, ['payments/api', 'payments/web']);
    h.s.model.requestReview(mr, teo, sam, at('08:00'));
    await setUp(h, 'payments/balto-team');
    h.s.clock.set(at('15:30'));
    const { snapshot } = await h.send({ type: 'refresh' });
    const key = 'payments/web!140';
    // The row's next action leads to the list.
    const row = render(snapshot, uiOf({ tab: 'mine' }));
    row.button(/^Reassign to \w+…$/)?.click();
    expect(row.a.sheet).toHaveBeenCalledWith(key, 'reassign');
    const off = { ...snapshot, people: snapshot.people.map((p) => (p.username === 'ana' ? { ...p, off: true } : p)) };
    const { root, a } = render(off, uiOf({ tab: 'mine', sheet: 'reassign', sheetKey: key }));
    const options = Array.from(root.querySelectorAll<HTMLButtonElement>('[role="dialog"] .opt'));
    // Never the author, never who holds it now; the next developer first.
    expect(options.map((o) => o.querySelector('b')?.textContent).sort()).toEqual(['Ana Rossi', 'Ben Weber', 'Lea Meier']);
    expect(options[0]?.textContent).toContain('next:');
    expect(options.find((o) => o.textContent?.includes('Ana'))?.disabled).toBe(true);
    const ben = options.find((o) => o.textContent?.includes('Ben')) as HTMLButtonElement;
    ben.click();
    expect(a.act).toHaveBeenCalledWith({ type: 'act', act: 'reassign', key, username: 'ben' }, 'Ben is the reviewer of !140 in GitLab now');
  });
});

describe('The Inbox (plan E4b.11, UX section 12.13)', () => {
  it('X4 Inbox: an entry shows what happened, the MR as a link, the state now as pills, and fast actions', async () => {
    const { h } = await waiting();
    h.s.clock.set(at('12:10'));
    await syncMine(h.deps);
    await dispatch(h.deps);
    const { snapshot } = await h.send({ type: 'snapshot' });
    const { root, a, button, text } = render(snapshot, uiOf({ route: 'inbox' }));
    const entry = root.querySelector('.inbox [role="listitem"]') as HTMLElement;
    expect(entry.querySelector('.evline b')?.textContent).toBe('Review waiting 4 h 5 min');
    expect((entry.querySelector('a.rowlink') as HTMLAnchorElement).href).toBe(MR);
    expect(Array.from(entry.querySelectorAll('.rowfoot > .pillx')).map((p) => p.textContent)).toEqual(['Waiting for review', 'Your move', '5 min late']);
    // Every pill has an icon beside its words, except "Your move", which is filled.
    expect(entry.querySelectorAll('.rowfoot > .pillx svg').length).toBe(2);
    expect(Array.from(entry.querySelectorAll('.rowbar .btn')).map((b) => b.textContent)).toEqual(['Review']);
    expect(text()).toContain('1 earlier');
    button(/^1 earlier/)?.click();
    expect(a.inboxEarlier).toHaveBeenCalledWith(KEY);
    button('More for !131')?.click();
    expect(a.menu).toHaveBeenCalledWith(`inbox|${KEY}`);
  });

  it('X4 Inbox: a merged MR\'s entry is dimmed and offers nothing', async () => {
    const { h, mr } = await waiting();
    mr.state = 'merged';
    const { snapshot } = await h.send({ type: 'refresh' });
    const { root } = render(snapshot, uiOf({ route: 'inbox' }));
    const entry = root.querySelector('.inbox [role="listitem"]') as HTMLElement;
    expect(entry.classList.contains('dimrow')).toBe(true);
    expect(entry.textContent).toContain('no longer open');
    expect(entry.querySelectorAll('button, a')).toHaveLength(0);
  });

  it('rule 1: no entry, row or menu offers to merge or approve', async () => {
    const h = harness(scenario(at('08:00')));
    const { teo, sam } = h.s.people;
    const mr = h.s.model.mr(h.s.web, 140, teo, { title: 'Idempotency keys', createdAt: at('07:00') });
    h.s.model.requestReview(mr, teo, sam, at('07:05'));
    await setUp(h);
    h.s.model.approve(mr, sam, at('08:10'));
    h.s.clock.set(at('08:11'));
    const { snapshot } = await h.send({ type: 'refresh' });
    expect(snapshot.inbox[0]?.view?.state).toBe('ready_to_merge');
    for (const ui of [uiOf({ route: 'inbox', menu: 'inbox|payments/web!140' }), uiOf({ tab: 'mine', openKey: 'payments/web!140', menu: 'My MRs|payments/web!140' })]) {
      const { root, text } = render(snapshot, ui);
      expect(text()).toContain('Ready to merge');
      for (const control of root.querySelectorAll('button, a')) expect(`${control.textContent} ${control.getAttribute('aria-label') ?? ''}`).not.toMatch(/\b(merge it|merge now|approve)\b|^Merge\b/i);
    }
  });

  it('"Only what needs me" keeps the entries that are my move', async () => {
    const { h, mr } = await waiting();
    const { snapshot } = await h.send({ type: 'snapshot' });
    expect(render(snapshot, uiOf({ route: 'inbox', inboxOnlyMine: true })).text()).toContain('Sam asks for your review');
    h.s.model.approve(mr, h.s.people.teo, at('08:20'));
    h.s.clock.set(at('08:21'));
    const after = (await h.send({ type: 'refresh' })).snapshot;
    expect(render(after, uiOf({ route: 'inbox', inboxOnlyMine: true })).text()).toContain('Nothing in the Inbox needs you now.');
  });
});

describe('The Inbox\'s comments (UC-09 A6)', () => {
  /** Teo's !140 with a comment Sam started, and a review asked of Teo. */
  async function commented() {
    const { h } = await waiting();
    const mr = h.s.model.mr(h.s.web, 140, h.s.people.teo, { title: 'Idempotency keys', createdAt: at('07:00') });
    h.s.model.requestReview(mr, h.s.people.teo, h.s.people.sam, at('07:05'));
    h.s.clock.set(at('08:10'));
    h.s.model.thread(mr, h.s.people.sam, 'SECRET why?', at('08:10'));
    h.s.model.thread(mr, h.s.people.ana, 'SECRET nit', at('08:10'));
    const { snapshot } = await h.send({ type: 'refresh' });
    return { h, mr, snapshot };
  }

  it('UC-09 A6: the filter "Comments" has the chat icon, the number of unresolved comments and a dot; the comments are not shown by default', async () => {
    const { snapshot } = await commented();
    const { root, a, button, text } = render(snapshot, uiOf({ route: 'inbox' }));
    const filter = button(/^Comments, 2 unresolved, new$/) as HTMLElement;
    expect(filter.getAttribute('aria-pressed')).toBe('false');
    expect(filter.querySelector('svg')).not.toBeNull();
    expect(filter.querySelector('.tag')?.textContent).toBe('2');
    expect(filter.querySelector('.dot')).not.toBeNull();
    // By default: the review asked of Teo, not the comments on his MR.
    expect(text()).toContain('Sam asks for your review');
    expect(text()).not.toContain('unresolved comment');
    expect(root.querySelector('[role="list"][aria-label="Inbox"]')?.textContent).not.toContain('!140');
    filter.click();
    expect(a.inboxComments).toHaveBeenCalledWith(true);
  });

  it('UC-09 A6: under "Comments" only the comments show, one entry per MR, with how many are unresolved now', async () => {
    const { snapshot } = await commented();
    const { root, text } = render(snapshot, uiOf({ route: 'inbox', inboxComments: true }));
    expect(root.querySelector('[data-fid="inbox-comments"]')?.getAttribute('aria-pressed')).toBe('true');
    const entries = root.querySelectorAll('[role="list"][aria-label="Comments"] [role="listitem"]');
    expect(entries).toHaveLength(1);
    const entry = entries[0] as HTMLElement;
    expect(entry.querySelector('.evline b')?.textContent).toBe('2 new unresolved comments');
    expect(entry.querySelector('.evline .tag')?.textContent).toBe('2 unresolved');
    expect(entry.querySelector('a.rowlink')?.textContent).toBe('!140 Idempotency keys');
    expect(text()).not.toContain('Sam asks for your review');
    expect(text()).not.toContain('SECRET');
  });

  it('UC-09 A6: when every comment is resolved the entry says so and is dimmed', async () => {
    const { h, mr } = await commented();
    for (const id of new Set(mr.notes.flatMap((n) => (n.discussionId ? [n.discussionId] : [])))) h.s.model.resolve(mr, id, true, at('08:20'));
    h.s.clock.set(at('08:21'));
    const { snapshot } = await h.send({ type: 'refresh' });
    const { root } = render(snapshot, uiOf({ route: 'inbox', inboxComments: true }));
    const entry = root.querySelector('[role="list"][aria-label="Comments"] [role="listitem"]') as HTMLElement;
    expect(entry.querySelector('.evline .tag')?.textContent).toBe('All resolved');
    expect(entry.classList.contains('dimrow')).toBe(true);
    expect(root.querySelector('[data-fid="inbox-comments"] .dot')).toBeNull();
  });

  it('UC-09 A6: the Inbox\'s dot in the bar does not light up for comments', async () => {
    const { h } = await commented();
    const { snapshot } = await h.send({ type: 'inbox:read' });
    expect(snapshot.comments.unread).toBe(true);
    const { root } = render(snapshot, uiOf({ route: 'home' }));
    expect(root.querySelector('[data-fid="nav-inbox"] .dot')).toBeNull();
  });
});

describe('Home, the human in the loop (UX section 13)', () => {
  const key = (iid: number) => `payments/api!${iid}`;
  /** Eleven reviews wait on Teo: !10 since 08:00, !11 and !12 of the same ticket, and !20 to !27. Teo's !30 waits on Sam; !31 is Teo's draft. */
  async function busy() {
    const h = harness(scenario(at('08:00')));
    const { teo, sam } = h.s.people;
    const m = h.s.model;
    const late = m.mr(h.s.api, 10, sam, { title: 'Retry', sourceBranch: 'feat/ATK-102-retry', createdAt: at('07:00') });
    const asked = [m.mr(h.s.api, 11, sam, { title: 'Retry, the tests', sourceBranch: 'feat/ATK-102-tests', createdAt: at('07:00') }), m.mr(h.s.api, 12, sam, { title: 'Retry, the docs', sourceBranch: 'docs/ATK-102-docs', createdAt: at('07:00') })];
    for (let iid = 20; iid <= 27; iid += 1) asked.push(m.mr(h.s.api, iid, sam, { title: `Change ${iid}`, createdAt: at('07:00') }));
    m.requestReview(m.mr(h.s.api, 30, teo, { title: 'Headers', createdAt: at('07:00') }), teo, sam, at('08:00'));
    m.mr(h.s.api, 31, teo, { title: 'Sketch', createdAt: at('07:00'), draft: true });
    await setUp(h);
    m.requestReview(late, sam, teo, at('08:00'));
    for (const mr of asked) m.requestReview(mr, sam, teo, at('13:30'));
    h.s.clock.set(at('14:00'));
    const { snapshot } = await h.send({ type: 'refresh' });
    return { h, snapshot };
  }
  const rowsOf = (root: ParentNode, name: string) => Array.from(root.querySelectorAll(`[role="list"][aria-label="${name}"] > [role="listitem"]`));
  const idOf = (item: Element) => item.getAttribute('data-row') ?? `ticket ${item.getAttribute('data-ticket')}`;

  it('UC-33: the most pressing decision stands alone, with its one action; the others follow by ticket', async () => {
    const { snapshot } = await busy();
    const { root, a } = render(snapshot);
    const next = root.querySelector('.nextcard') as HTMLElement;
    expect(next.querySelector('h2')?.textContent).toBe('Your next decision');
    expect(next.querySelector('.count')?.textContent).toBe('1 of 11');
    expect(rowsOf(next, 'Your next decision').map(idOf)).toEqual([key(10)]);
    expect(next.querySelector<HTMLAnchorElement>('a.btn.primary')?.textContent).toBe('Review');
    expect(next.className).toContain('lvl-late');
    // L3 and L5: the two other MRs of ATK-102 are one item; seven items, and the rest is counted.
    expect(rowsOf(root, 'Then').map(idOf)).toEqual(['ticket ATK-102', key(20), key(21), key(22), key(23), key(24), key(25)]);
    const more = root.querySelector('[data-fid="more-Then"]') as HTMLElement;
    expect(more.textContent).toBe('Show 2 more');
    more.click();
    expect(a.showMore).toHaveBeenCalledWith('Then');
    expect(rowsOf(render(snapshot, uiOf({ more: ['Then'] })).root, 'Then')).toHaveLength(9);
  });

  it('UC-33 A2: "Later" puts the decision at the end and shows the next one', async () => {
    const { snapshot } = await busy();
    const { root, a } = render(snapshot);
    (root.querySelector('[data-fid="later"]') as HTMLElement).click();
    expect(a.later).toHaveBeenCalledWith(key(10));
    const after = render(snapshot, uiOf({ later: [key(10)], more: ['Then'] }));
    expect(rowsOf(after.root, 'Your next decision').map(idOf)).toEqual([key(11)]);
    expect(after.root.querySelector('.nextcard .count')?.textContent).toBe('1 of 11');
    // It is last in the order: after !11 and !12 comes !20, not !10. In "Then" the three are one ticket, now the last item.
    const third = render(snapshot, uiOf({ later: [key(10), key(11), key(12)], openTickets: ['Then|ATK-102'], more: ['Then'] }));
    expect(rowsOf(third.root, 'Your next decision').map(idOf)).toEqual([key(20)]);
    expect(rowsOf(third.root, 'Then: ATK-102').map(idOf)).toEqual([key(10), key(11), key(12)]);
    // Said to all of them, the first one said is the next again.
    const round = render(snapshot, uiOf({ later: snapshot.queue.decisions.map((v) => v.key) }));
    expect(rowsOf(round.root, 'Your next decision').map(idOf)).toEqual([key(10)]);
  });

  it('UC-33 A1: when nothing is my move, Home says so and counts the rest', async () => {
    const h = harness(scenario(at('08:00')));
    const { teo, sam } = h.s.people;
    h.s.model.requestReview(h.s.model.mr(h.s.api, 30, teo, { title: 'Headers', createdAt: at('07:00') }), teo, sam, at('08:00'));
    const { snapshot } = await setUp(h);
    const { root, text } = render(snapshot);
    expect(text()).toContain('Nothing is your move.');
    expect(root.querySelector('.nextcard')).toBeNull();
    expect(Array.from(root.querySelectorAll('.elsewhere .pillx')).map((p) => p.textContent)).toEqual(['1 in review']);
  });

  it('UC-31 A4: several MRs of one ticket are one item, closed until opened, and can be dismissed and snoozed as one', async () => {
    const { snapshot } = await busy();
    const { root, a } = render(snapshot);
    const ticket = root.querySelector('.tix[data-ticket="ATK-102"]') as HTMLElement;
    expect(ticket.querySelector('.tixbtn')?.textContent).toBe('ATK-1022 MRs');
    expect(ticket.querySelector('.tixbtn')?.getAttribute('aria-expanded')).toBe('false');
    expect(ticket.querySelector('[data-row]')).toBeNull();
    expect(ticket.querySelector('.tixhint')?.textContent).toBe('!11 Retry, the tests · !12 Retry, the docs');
    (ticket.querySelector('.tixbtn') as HTMLElement).click();
    expect(a.ticket).toHaveBeenCalledWith('Then|ATK-102');
    (ticket.querySelector('[aria-label^="Dismiss ATK-102"]') as HTMLElement).click();
    (ticket.querySelector('[aria-label^="Snooze ATK-102"]') as HTMLElement).click();
    expect(vi.mocked(a.ticketAct).mock.calls.map(([item, act]) => [item.ticket, item.views.map((v) => v.iid), act])).toEqual([['ATK-102', [11, 12], 'dismiss'], ['ATK-102', [11, 12], 'snooze']]);
    // Open: its MRs as rows, each with every action a row has.
    const open = render(snapshot, uiOf({ openTickets: ['Then|ATK-102'] })).root.querySelector('.tix[data-ticket="ATK-102"]') as HTMLElement;
    expect(rowsOf(open, 'Then: ATK-102').map(idOf)).toEqual([key(11), key(12)]);
    expect(open.querySelector('.tixhint')).toBeNull();
    // An MR shown from a notification opens its ticket.
    expect(render(snapshot, uiOf({ openKey: key(12) })).root.querySelector('.tix[data-ticket="ATK-102"] [data-row]')).not.toBeNull();
  });

  it('UC-34: the line of stages counts the scope; a click on a stage lists it', async () => {
    const { snapshot } = await busy();
    const { root, a } = render(snapshot);
    const line = root.querySelector('.life.pickable') as HTMLElement;
    expect(line.getAttribute('aria-label')).toBe('Needs me: 11 in Review');
    expect(Array.from(root.querySelectorAll('[role="tab"]')).map((t) => t.textContent)).toEqual(['Needs me 11', 'Mine 2']);
    const stage = (name: string) => line.querySelector(`[data-fid="stage-${name}"]`) as HTMLButtonElement;
    expect(stage('review').getAttribute('aria-label')).toBe('Review: 11 MRs');
    expect(stage('draft').disabled).toBe(true);
    // The most pressing clock of the stage colours its wheel: never colour alone, the count and the label are there.
    expect(stage('review').querySelector('.stepdot')?.className).toContain('lvl-late');
    stage('review').click();
    expect(a.stage).toHaveBeenCalledWith('review');
    const mine = render(snapshot, uiOf({ tab: 'mine', stage: 'draft' }));
    expect(mine.root.querySelector('.life.pickable')?.getAttribute('aria-label')).toBe('Mine: 1 in Draft, 1 in Review');
    expect(mine.root.querySelector('[data-fid="stage-draft"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(rowsOf(mine.root, 'Draft').map(idOf)).toEqual([key(31)]);
    expect(mine.root.querySelector('[role="list"][aria-label="My MRs"]')).toBeNull();
    (mine.root.querySelector('[data-fid="stage-all"]') as HTMLElement).click();
    expect(mine.a.stage).toHaveBeenCalledWith(null);
    // A second click on the picked stage shows every stage again.
    (mine.root.querySelector('[data-fid="stage-draft"]') as HTMLElement).click();
    expect(mine.a.stage).toHaveBeenLastCalledWith(null);
  });

  it('UC-34: what is not my move is numbers, and a number lists its stage', async () => {
    const { snapshot } = await busy();
    const { root, a } = render(snapshot);
    const pills = Array.from(root.querySelectorAll<HTMLElement>('.elsewhere .pillx'));
    expect(pills.map((p) => p.textContent)).toEqual(['1 draft', '1 in review']);
    expect(root.querySelector(`[data-row="${key(30)}"]`)).toBeNull();
    pills[0]!.click();
    expect(a.stage).toHaveBeenCalledWith('draft', 'team');
  });

  it('UC-34: an MR I reviewed and no longer hold is counted under "Not your move" and can be listed', async () => {
    /** Sam's !50, where Teo asked for changes; Sam's !51, which needs two approvals: Teo approved, Ana has not answered. */
    async function reviewed(team: boolean) {
      const h = harness(scenario(at('08:00')));
      const { teo, sam, ana } = h.s.people;
      const m = h.s.model;
      const changes = m.mr(h.s.api, 50, sam, { title: 'Retry', createdAt: at('07:00') });
      const half = m.mr(h.s.api, 51, sam, { title: 'Headers', createdAt: at('07:00'), approvalsLeft: 2 });
      m.requestReview(changes, sam, teo, at('08:00'));
      m.requestReview(half, sam, teo, at('08:00'));
      m.requestReview(half, sam, ana, at('08:00'));
      if (team) teamSpace(h, ['payments/api']);
      await setUp(h, team ? 'payments/balto-team' : undefined);
      m.requestChanges(changes, teo, at('08:30'));
      m.approve(half, teo, at('08:30'));
      h.s.clock.set(at('08:31'));
      return { h, snapshot: (await h.send({ type: 'refresh' })).snapshot };
    }
    for (const team of [true, false]) {
      const { h, snapshot } = await reviewed(team);
      // The engine: neither waits on Teo any more, and both are still listed and counted, once.
      expect(snapshot.waiting).toEqual([]);
      expect(snapshot.team.map((v) => [v.iid, v.role, v.onMe, v.state, v.actions]).sort()).toEqual([
        [50, 'reviewer', false, 'with_author', ['dismiss']],
        [51, 'reviewer', false, 'waiting_for_review', ['dismiss']],
      ]);
      expect(snapshot.queue.decisions).toEqual([]);
      expect(snapshot.queue.elsewhere.filter((step) => step.count > 0).map((step) => [step.stage, step.count])).toEqual([['review', 1], ['author', 1]]);
      // Home: two numbers under "Not your move", and a click on a number lists the MR it counts.
      const { root, a } = render(snapshot);
      const pills = Array.from(root.querySelectorAll<HTMLElement>('.elsewhere .pillx'));
      expect(pills.map((p) => p.textContent)).toEqual(['1 in review', '1 with its author']);
      pills[1]!.click();
      expect(a.stage).toHaveBeenCalledWith('author', 'team');
      const listed = render(snapshot, uiOf({ tab: 'team', stage: 'author' })).root;
      expect(rowsOf(listed, 'Author').map(idOf)).toEqual([key(50)]);
      expect(rowsOf(render(snapshot, uiOf({ tab: 'team', stage: 'review' })).root, 'Review').map(idOf)).toEqual([key(51)]);
      const tabs = Array.from(root.querySelectorAll('[role="tab"]')).map((t) => t.textContent);
      if (team) {
        // In a team it is in the scope "Team", under "Everything else".
        expect(tabs).toEqual(['Needs me 0', 'Mine 0', 'Team 2']);
        expect(listed.querySelector('.sect h2')?.textContent).toBe('Author · Team');
        expect(rowsOf(render(snapshot, uiOf({ tab: 'team' })).root, 'Everything else').map(idOf).sort()).toEqual([key(50), key(51)]);
        // UC-06 A5: past the target, a take-over is not offered to someone who is a reviewer of the MR already.
        h.s.clock.set(at('13:00'));
        const late = (await h.send({ type: 'refresh' })).snapshot.team.find((v) => v.iid === 51);
        expect(late).toMatchObject({ clock: { kind: 'late' }, holders: [{ username: 'ana' }], actions: ['dismiss'] });
      } else {
        // Alone there is no scope "Team": the number lists its stage among every open MR Balto shows the member.
        expect(tabs).toEqual(['Needs me 0', 'Mine 0']);
        expect(listed.querySelector('.sect h2')?.textContent).toBe('Author · Open MRs');
        expect(listed.querySelector('.life.pickable')?.getAttribute('aria-label')).toBe('Open MRs: 1 in Review, 1 in Author');
      }
    }
  });

  it('UC-35: an MR opened by an agent carries the tag "agent" beside the accountable person', async () => {
    const h = harness(scenario(at('08:00')));
    const { teo, sam } = h.s.people;
    const agent = h.s.model.user('coder-bot', 'Coder', { bot: true });
    h.s.model.requestReview(h.s.model.mr(h.s.api, 40, agent, { title: 'By the agent', assigneeIds: [sam.id], createdAt: at('07:00') }), sam, teo, at('08:00'));
    h.s.model.requestReview(h.s.model.mr(h.s.api, 41, sam, { title: 'By Sam', createdAt: at('07:00') }), sam, teo, at('08:00'));
    const { snapshot } = await setUp(h);
    const { root } = render(snapshot);
    const tags = (iid: number) => Array.from(root.querySelectorAll(`[data-row="${key(iid)}"] .flag.agent`)).map((t) => t.textContent);
    expect(tags(40)).toEqual(['agent']);
    expect(tags(41)).toEqual([]);
    expect(root.querySelector(`[data-row="${key(40)}"]`)?.textContent).toContain('Sam');
  });

  it('rule 1: nothing on Home offers to merge or approve, also not for a whole ticket', async () => {
    const { snapshot } = await busy();
    const { root } = render(snapshot, uiOf({ openTickets: ['Then|ATK-102'], more: ['Then'] }));
    const names = Array.from(root.querySelectorAll('button, a')).map((b) => `${b.getAttribute('aria-label') ?? ''} ${b.textContent ?? ''}`.toLowerCase());
    expect(names.filter((n) => /\bmerge\b(?! request)|approve/.test(n) && !/my merge requests|ready to merge/.test(n))).toEqual([]);
  });
});

describe('The Overview and Settings', () => {
  it('the Overview draws a branch that follows another under it, under the Jira ticket, which is a link once the address is set', async () => {
    const h = harness(scenario(at('08:00')));
    const { teo } = h.s.people;
    h.s.model.mr(h.s.api, 1, teo, { title: 'Retry', sourceBranch: 'feat/ATK-102-retry', createdAt: at('07:00') });
    h.s.model.mr(h.s.api, 2, teo, { title: 'Retry, the tests', sourceBranch: 'feat/ATK-102-tests', targetBranch: 'feat/ATK-102-retry', createdAt: at('07:00') });
    h.s.model.mr(h.s.api, 3, teo, { title: 'Typo', sourceBranch: 'fix/ATK-102-typo', createdAt: at('07:00') });
    await setUp(h);
    h.s.clock.set(at('09:00'));
    const plain = render((await h.send({ type: 'refresh' })).snapshot, uiOf({ route: 'tree' }));
    expect(plain.root.querySelector('.tgroup a.ticket')).toBeNull();
    expect(plain.text()).toContain('Tickets become links once a Jira address is set.');
    const { snapshot } = await h.send({ type: 'settings', jiraUrl: 'https://jira.company.test' });
    const { root, a } = render(snapshot, uiOf({ route: 'tree' }));
    const group = root.querySelector('.tgroup') as HTMLElement;
    const ticket = group.querySelector('a.ticket') as HTMLAnchorElement;
    expect(ticket.href).toBe('https://jira.company.test/browse/ATK-102');
    ticket.click();
    expect(a.openUrl).toHaveBeenCalledWith('https://jira.company.test/browse/ATK-102');
    expect(group.textContent).toContain('3 MRs');
    // !1 and !3 are roots; !2 hangs under !1.
    const roots = Array.from(group.querySelectorAll(':scope > .tree > .tnode'));
    expect(roots.map((n) => n.querySelector('.rowlink b')?.textContent?.trim())).toEqual(['!1', '!3']);
    expect(roots[0]?.querySelector('.tbranch .rowlink b')?.textContent?.trim()).toBe('!2');
    // Each says its state and for how long.
    expect(roots[0]?.querySelector('.tcard')?.textContent).toContain('Needs reviewer');
    expect(roots[0]?.querySelector('.tcard')?.textContent).toContain('for 2 h');
    expect(roots[0]?.querySelector('.tcard code')?.textContent).toBe('feat/ATK-102-retry');
  });

  it('UC-32 A1: the ticket shows its lifecycle, and the state of an MR opens that MR\'s own', async () => {
    const h = harness(scenario(at('08:00')));
    const { teo, sam } = h.s.people;
    h.s.model.mr(h.s.api, 1, teo, { title: 'Retry', sourceBranch: 'feat/ATK-102-retry', createdAt: at('07:00'), pipeline: 'running' });
    h.s.model.requestReview(h.s.model.mr(h.s.api, 3, teo, { title: 'Typo', sourceBranch: 'fix/ATK-102-typo', createdAt: at('07:00') }), teo, sam, at('07:40'));
    // Sam's MR waits on Teo: it is on Home, never in the Overview.
    h.s.model.requestReview(h.s.model.mr(h.s.api, 9, sam, { title: 'Not mine', sourceBranch: 'feat/ATK-102-other', createdAt: at('07:00') }), sam, teo, at('07:40'));
    const { snapshot } = await setUp(h);
    const { root, a, text } = render(snapshot, uiOf({ route: 'tree' }));
    expect(text()).not.toContain('Not mine');
    expect(text()).toContain('Your own open MRs');
    const group = root.querySelector('.tgroup') as HTMLElement;
    // The ticket's own line of stages: where its MRs are, with a wheel in each stage that holds one.
    const ticket = group.querySelector(':scope > .life') as HTMLElement;
    expect(ticket.getAttribute('aria-label')).toBe('ATK-102: 1 in Pipeline, 1 in Review');
    expect(Array.from(ticket.querySelectorAll('.step')).map((s) => [s.querySelector('.steplabel')?.textContent, s.className.replace('step ', ''), s.querySelector('.stepcount')?.textContent ?? ''])).toEqual([
      ['Draft', 'behind', ''],
      ['Pipeline', 'now', '1'],
      ['Review', 'now', '1'],
      ['Author', 'ahead', ''],
      ['Ready', 'ahead', ''],
    ]);
    expect(ticket.querySelectorAll('.step.now .wheel')).toHaveLength(2);
    expect(ticket.querySelectorAll('.step.behind .ic-check')).toHaveLength(1);
    // An MR's card shows its state as a button; closed, the card has no line of stages.
    const card = group.querySelector('.tcard') as HTMLElement;
    const state = card.querySelector('button.statebtn') as HTMLButtonElement;
    expect(state.textContent).toBe('Checks running');
    expect(state.getAttribute('aria-expanded')).toBe('false');
    expect(card.querySelector('.life')).toBeNull();
    state.click();
    expect(a.toggle).toHaveBeenCalledWith('payments/api!1');
    // Open: the MR's own stages, the wheel in "Pipeline".
    const open = render(snapshot, uiOf({ route: 'tree', openKey: 'payments/api!1' }));
    const life = open.root.querySelector('.tcard .life') as HTMLElement;
    expect(open.root.querySelector('.tcard button.statebtn')?.getAttribute('aria-expanded')).toBe('true');
    expect(life.getAttribute('aria-label')).toBe('!1: stage 2 of 5, Pipeline');
    expect(life.querySelector('[aria-current="step"] .steplabel')?.textContent).toBe('Pipeline');
    expect(life.querySelectorAll('.wheel')).toHaveLength(1);
    expect(life.querySelector('.stepcount')).toBeNull();
    expect(open.root.querySelectorAll('.tcard .life')).toHaveLength(1);
  });

  it('UC-28 A1: Settings offers what the Balto icon opens, and says which side is Chrome\'s choice', async () => {
    const { snapshot } = await waiting();
    const { root, a, text } = render(snapshot, uiOf({ view: 'full', route: 'settings' }));
    const choices = Array.from(root.querySelectorAll<HTMLInputElement>('input[name="iconOpens"]'));
    expect(choices.map((c) => [c.value, c.checked])).toEqual([['panel', true], ['popup', false]]);
    expect(text()).toContain('Chrome shows its side panel on the right.');
    choices[1]!.checked = true;
    choices[1]!.dispatchEvent(new Event('change'));
    expect(a.act).toHaveBeenCalledWith({ type: 'settings', iconOpens: 'popup' }, 'Saved in this browser');
  });

  it('X2: the side panel draws no bar of its own under Chrome\'s, and Settings starts with its actions', async () => {
    const { snapshot } = await waiting();
    // Chrome's side panel names Balto and shows its logo above the page: Balto does not draw them a second time.
    const home = render(snapshot);
    expect(home.root.querySelector('.sidepanel > .head')).toBeNull();
    expect(home.root.querySelector('.sidepanel .mark')).toBeNull();
    expect(home.root.querySelector('.sidepanel > main')?.previousElementSibling).toBeNull();
    expect(home.root.querySelector('[data-fid="full"], [data-fid="my-mrs"]')).toBeNull();
    // What the bar held is the first thing in Settings, as icon buttons with their names.
    const { root, a } = render(snapshot, uiOf({ route: 'settings' }));
    const stack = root.querySelector('main .stack') as HTMLElement;
    const actions = stack.children[1] as HTMLElement;
    expect(stack.children[0]?.textContent).toBe('Settings');
    expect(actions.getAttribute('aria-label')).toBe('Actions');
    expect(actions.querySelector('h3')?.textContent).toBe('Actions');
    const buttons = Array.from(actions.querySelectorAll<HTMLElement>('[data-fid]'));
    expect(buttons.map((b) => [b.dataset.fid, b.getAttribute('aria-label'), b.title])).toEqual([
      ['my-mrs', 'My merge requests in GitLab', 'My merge requests in GitLab'],
      ['full', 'Open the full view', 'Open the full view'],
    ]);
    expect(buttons.every((b) => b.classList.contains('icon') && b.textContent === '')).toBe(true);
    buttons[0]!.click();
    expect(a.openUrl).toHaveBeenCalledWith(snapshot.links?.myMrs);
    buttons[1]!.click();
    expect(a.openFull).toHaveBeenCalledWith('home');
    // The full view has no host bar above it: it keeps Balto's name in its sidebar, which holds "My MRs in GitLab".
    const full = render(snapshot, uiOf({ view: 'full', route: 'settings' }));
    expect(full.root.querySelector('.fv-brand')?.textContent).toBe('Balto');
    expect(full.root.querySelector('[aria-label="Actions"]')).toBeNull();
    expect(full.root.querySelectorAll('[data-fid="my-mrs"]')).toHaveLength(1);
  });

  it('UC-21 A2: Projects says when a tracked project is archived in GitLab', async () => {
    const h = harness(scenario(at('08:00')));
    h.s.web.archived = true;
    teamSpace(h, ['payments/api', 'payments/web']);
    const { snapshot } = await setUp(h, 'payments/balto-team');
    const { text, button } = render(snapshot, uiOf({ view: 'full', route: 'projects' }));
    expect(text()).toContain('Archived in GitLab · not read');
    expect(button('Stop tracking')).toBeDefined();
  });
});
