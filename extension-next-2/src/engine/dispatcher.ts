// The notification dispatcher (plan E2.2, constitution rule 4). The only module that calls
// chrome.notifications. Before it shows a reminder it reads the MR again; it holds reminders
// outside working hours, on time off, during a review session and while that read fails; over the
// daily cap a reminder goes to the Inbox only; a newer notification about an MR replaces the older,
// and one about an MR that no longer waits is withdrawn.
import { localDateOfInstant } from '../core/calendar/days';
import { BALTO_ZONE, createWorkingClock, type Instant } from '../core/clock';
import { localDateOf, localToUtcMs, parseLocalTime } from '../core/clock/zone';
import { dayAndTime, duration, firstName, timeOfDay } from '../words';
import type { NotificationOptions } from './chrome';
import { commentEvent, newComments, openComments } from './comments';
import { hoursOfFile } from './evaluate';
import { boardOf, myFileOf, valuesOf } from './board';
import { DEFAULT_PREFS, type Board, type Host, type InboxEntry, type Log, type MrView, type NotificationPrefs, type Planned, type Stored } from './model';
import { load, save } from './store';
import { isReady, readOne, type Deps } from './sync';

export type NoteButton = 'review' | 'commit' | 'cant_review' | 'set_reviewer' | 'choose' | 'reassign' | 'wait' | 'open' | 'queue';

/** A notification: its words and the meaning of its buttons. */
export type Note = { id: string; mr: string | null; title: string; context: string; buttons: { label: string; does: NoteButton }[]; urgent: boolean; kind: string; event: string; mrTitle?: string };

export const NOTE_PREFIX = 'balto|';
const STALE_MS = 2 * 24 * 3600 * 1000;
const FRESH_MS = 60 * 1000;
const INBOX_DAYS = 14;

const meta = (v: MrView) => `!${v.iid} · ${firstName(v.author.name)} · ${v.projectPath}`;

/** The sentence of each moment without the MR's title (UX sections 7 and 12.13), and its buttons. Pure, so the table is tested. */
function momentOf(step: string, v: MrView): { event: string; tail?: string; buttons: Note['buttons']; urgent?: boolean } | null {
  const review = [{ label: 'Review in GitLab', does: 'review' as const }, { label: 'Commit to a time', does: 'commit' as const }];
  const open = [{ label: 'Open in GitLab', does: 'open' as const }];
  const holder = v.holders[0] ? firstName(v.holders[0].name) : 'The reviewer';
  switch (step) {
    case 'assigned':
      return { event: `${firstName(v.author.name)} asks for your review`, buttons: review };
    case 'urgent':
      return { urgent: true, event: `Urgent: ${firstName(v.author.name)} asks for your review`, buttons: review };
    case 'due_soon':
      return { event: v.clock.kind === 'left' ? `Review due in ${duration(v.clock.minutes)}` : 'Review due now', buttons: review };
    case 'target_missed':
    case 'nudged':
      return { event: `Review waiting ${duration(v.heldMinutes)}`, buttons: review };
    case 'commitment_missed':
      return { event: `You said by ${v.commitment ? timeOfDay(v.commitment) : 'now'}`, buttons: [{ label: 'Review in GitLab', does: 'review' }, { label: 'Can\'t review', does: 'cant_review' }] };
    case 'needs_reviewer':
      return v.suggestion
        ? { event: 'No reviewer yet', tail: `${firstName(v.suggestion.name)} is next.`, buttons: [{ label: `Set ${firstName(v.suggestion.name)} as reviewer`, does: 'set_reviewer' }, { label: 'Choose', does: 'choose' }] }
        : { event: 'No reviewer yet', buttons: open };
    case 'reassign_offer':
      return v.suggestion
        ? { event: `${holder} has not answered in ${duration(v.heldMinutes)}`, buttons: [{ label: `Reassign to ${firstName(v.suggestion.name)}`, does: 'reassign' }, { label: 'Choose someone', does: 'choose' }] }
        : { event: `${holder} has not answered yet`, buttons: open };
    case 'changes_requested': {
      // UC-09: the MR is with its author now, so its holder is the author. The one who asked is the reviewer who answered.
      const asked = v.answeredBy[0];
      return { event: `${asked ? firstName(asked.name) : 'A reviewer'} asked for changes`, buttons: open };
    }
    case 'approved':
      return { event: 'Approved', buttons: open };
    case 'author_idle':
      return { event: 'Waiting on you for a working day', buttons: open };
    case 'unmerged':
      return { event: 'Approved a working day ago, not merged', buttons: open };
    default:
      return null;
  }
}

/** The notification of a moment: "{what happened}: {the MR's title}". */
export function noteFor(step: string, v: MrView, now: Instant): Note | null {
  void now;
  const moment = momentOf(step, v);
  if (!moment) return null;
  return {
    id: `${NOTE_PREFIX}${v.key}`,
    mr: v.key,
    kind: step,
    event: moment.tail ? `${moment.event}. ${moment.tail}` : moment.event,
    mrTitle: v.title,
    title: `${moment.event}: ${v.title}${moment.tail ? `. ${moment.tail}` : ''}`,
    context: meta(v),
    buttons: moment.buttons,
    urgent: moment.urgent ?? false,
  };
}

/** Whether a notification on screen still describes the MR (else it is withdrawn). */
function stillTrue(step: string, v: MrView | undefined): boolean {
  if (!v) return false;
  switch (step) {
    case 'assigned':
    case 'urgent':
    case 'due_soon':
    case 'target_missed':
    case 'nudged':
    case 'commitment_missed':
      return v.onMe && v.state === 'waiting_for_review';
    case 'needs_reviewer':
      return v.state === 'needs_reviewer';
    case 'reassign_offer':
      return v.state === 'waiting_for_review' && v.actions.includes('reassign');
    case 'changes_requested':
    case 'author_idle':
      return v.state === 'with_author';
    case 'approved':
    case 'unmerged':
      return v.state === 'ready_to_merge';
    default:
      return false;
  }
}

/** The moments that are about a review waiting on the member; every other moment is about the member's own MR. */
const REVIEW_STEPS = new Set(['assigned', 'urgent', 'due_soon', 'target_missed', 'nudged', 'commitment_missed']);

/** Settings, Notifications: whether the member wants this kind of moment shown on the desktop. */
export function wanted(prefs: NotificationPrefs, step: string): boolean {
  if (step === 'digest') return prefs.digest;
  if (step === 'weekend') return prefs.weekend;
  return REVIEW_STEPS.has(step) ? prefs.reviews : prefs.myMrs;
}

// Only what the member's lists show: a snoozed or dismissed MR has no notification on screen.
const listed = (b: Board): MrView[] => [...b.waiting, ...b.mine, ...b.needsReviewer, ...b.team];
const findView = (b: Board, key: string): MrView | undefined => listed(b).find((v) => v.key === key);

function inboxed(log: Log, note: Note, now: Instant): Log {
  const entry: InboxEntry = { id: `${note.id}|${now}`, at: now, mr: note.mr, title: note.title, message: note.context, read: false, kind: note.kind, event: note.event, ...(note.mrTitle !== undefined ? { mrTitle: note.mrTitle } : {}) };
  const since = new Date(Date.parse(now) - INBOX_DAYS * 24 * 3600 * 1000).toISOString();
  return { ...log, inbox: [entry, ...log.inbox].filter((e) => e.at >= since).slice(0, 200) };
}

/** The kind of an Inbox entry about comments (UC-09 A6). It is never a notification on the desktop. */
export const COMMENTS = 'comments';

/**
 * UC-09 A6: an Inbox entry for each of the member's MRs that has open comments the Inbox has not told
 * yet, saying how many are new. Never on the desktop, and never counted against the daily cap. When
 * every comment of an MR is resolved, or the MR leaves the member's lists, its comment entries are read.
 */
function commentsInboxed(stored: Stored, board: Board, log: Log, now: Instant): Log {
  const open = openComments(board, stored.cache.threads);
  let next: Log = { ...log, comments: { ...log.comments } };
  for (const [key, fresh] of Object.entries(newComments(open, log.comments))) {
    const view = findView(board, key);
    if (!view) continue;
    const event = commentEvent(fresh.length);
    next = inboxed(next, { id: `${NOTE_PREFIX}${COMMENTS}|${key}`, mr: key, kind: COMMENTS, event, mrTitle: view.title, title: `${event}: ${view.title}`, context: meta(view), buttons: [], urgent: false }, now);
  }
  const quiet = new Set<string>();
  for (const [key, ids] of Object.entries(open)) {
    next.comments[key] = ids;
    if (ids.length === 0) quiet.add(key);
  }
  // An MR no longer open is forgotten. One that is dismissed, or whose threads were not read yet, keeps what was told.
  for (const key of Object.keys(next.comments)) {
    if (stored.cache.mine.includes(key)) continue;
    delete next.comments[key];
    quiet.add(key);
  }
  if (quiet.size > 0) next = { ...next, inbox: next.inbox.map((e) => (e.kind === COMMENTS && e.mr && quiet.has(e.mr) && !e.read ? { ...e, read: true } : e)) };
  return next;
}

/**
 * Shows a notification through Chrome, which hands it to the operating system: the desktop's own
 * notifications. Returns Chrome's refusal in its words, so one refused notification does not stop the others.
 */
async function show(deps: Deps, note: Note, prefs: NotificationPrefs = DEFAULT_PREFS): Promise<string | null> {
  const options: NotificationOptions = {
    type: 'basic',
    iconUrl: deps.chrome.runtime.getURL('icons/icon-128.png'),
    title: note.title,
    message: note.context,
    ...(note.buttons.length > 0 ? { buttons: note.buttons.slice(0, 2).map((b) => ({ title: b.label })) } : {}),
    priority: note.urgent ? 2 : 1,
    silent: !prefs.sound,
    requireInteraction: prefs.keep,
  };
  try {
    await deps.chrome.notifications.clear(note.id);
    await deps.chrome.notifications.create(note.id, options);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

/** A note shown, or refused by Chrome: either way it is in the inbox; a refusal is kept for Settings. */
function shownOrFailed(log: Log, failure: string | null, now: Instant): Log {
  return { ...log, lastFailure: failure ? { at: now, detail: failure } : log.lastFailure };
}

/** Bern date and whether it is the last working day of the member's week. */
function lastWorkingDay(stored: Stored, now: Instant): boolean {
  const me = stored.settings.me?.username ?? 'me';
  const hours = hoursOfFile(myFileOf(stored), stored.cache.space?.team.value?.holidays ?? []);
  const clock = createWorkingClock(() => hours);
  const today = localDateOfInstant(now);
  const next = clock.nextDeliveryMoment(me, new Date(Date.parse(now) + 3600_000).toISOString(), true);
  const nextDay = localDateOfInstant(next);
  const tomorrow = localDateOfInstant(new Date(Date.parse(now) + 24 * 3600_000).toISOString());
  return nextDay !== today && nextDay !== tomorrow;
}

const bernTime = (now: Instant) => timeOfDay(now);

/**
 * A moment that is not told any more: more than two days late, or due before Balto first read an MR
 * that was already waiting when Balto began to watch (UC-04 A4). An MR that appeared later, for
 * example a review asked for while Chrome was closed, is told when Balto first sees it.
 */
export function staleMoment(stored: Stored, p: Planned, now: Instant): boolean {
  if (Date.parse(now) - Date.parse(p.dueAt) > STALE_MS) return true;
  const firstSeen = stored.cache.firstSeen[p.mr];
  if (!firstSeen || p.dueAt >= firstSeen) return false;
  return firstSeen === stored.cache.watchingSince || firstSeen === stored.cache.teamWatchingSince;
}

/** Today's moment at a Bern wall-clock time ("09:00"). */
function momentToday(now: Instant, time: string): Instant {
  const minutes = parseLocalTime(time) ?? 0;
  return new Date(localToUtcMs(BALTO_ZONE, localDateOf(BALTO_ZONE, Date.parse(now)), minutes)).toISOString();
}

type Outcome = Log['done'][string]['outcome'];

/**
 * How many notifications count against today's cap: those shown on the desktop today that were not
 * urgent. One notification is one entry, however many due moments of its MR it settled.
 */
function shownToday(log: Log, now: Instant): number {
  const today = localDateOfInstant(now);
  return Object.values(log.done).filter((d) => d.outcome === 'shown' && localDateOfInstant(d.at) === today).length;
}

/** One pass of the dispatcher: withdraw, then show what is due. Runs every minute. */
export async function dispatch(deps: Deps): Promise<void> {
  let stored = await load(deps.chrome);
  if (!isReady(stored)) return;
  const now = deps.now();
  let board = boardOf(stored, now);
  let log: Log = { ...stored.log, done: { ...stored.log.done }, onScreen: { ...stored.log.onScreen } };

  // E2.2 AC3: a notification about an MR that no longer waits is withdrawn.
  for (const [mr, shown] of Object.entries(log.onScreen)) {
    if (mr === 'digest' || mr === 'weekend') {
      if (Date.parse(now) - Date.parse(shown.at) > 12 * 3600_000) {
        await deps.chrome.notifications.clear(`${NOTE_PREFIX}${mr}`);
        delete log.onScreen[mr];
      }
      continue;
    }
    if (!stillTrue(shown.step, findView(board, mr))) {
      await deps.chrome.notifications.clear(`${NOTE_PREFIX}${mr}`);
      delete log.onScreen[mr];
    }
  }

  // Turned off in Settings, or blocked by the host: nothing is shown on the desktop. Everything else goes
  // on as for a kind that is turned off, so the Inbox and the icon still say it, and nothing is replayed later.
  const desktop = stored.settings.notifications && (await deps.chrome.notifications.getPermissionLevel()) === 'granted';

  const me = stored.settings.me?.username ?? '';
  const hours = hoursOfFile(myFileOf(stored), stored.cache.space?.team.value?.holidays ?? []);
  const clock = createWorkingClock(() => hours);
  const working = clock.isWorkingAt(me, now);
  const inSession = log.session !== null && log.session.until > now;
  const values = valuesOf(stored);
  const prefs = stored.settings.prefs;
  const today = localDateOfInstant(now);
  const unreachable = stored.cache.unreachableSince !== null;

  const due = board.planned.filter((p) => p.dueAt <= now && !log.done[p.key]);
  // Replaced, not stacked: per MR only its latest moment is shown; earlier ones are settled with it.
  const latest = new Map<string, Planned>();
  for (const p of due) {
    if (staleMoment(stored, p, now)) {
      log.done[p.key] = { at: now, outcome: 'stale' };
      continue;
    }
    const before = latest.get(p.mr);
    if (!before || before.dueAt <= p.dueAt) latest.set(p.mr, p);
  }

  let count = shownToday(log, now);
  for (const p of latest.values()) {
    // Held, not dropped: outside working hours, on time off or away, during a session, while GitLab cannot be read.
    if (!working || unreachable) continue;
    if (inSession && !p.urgent) continue;
    if (log.snoozes[p.mr] && log.snoozes[p.mr]! > now) continue;
    // E2.2 AC1: fresh before speaking.
    const cached = stored.cache.mrs[p.mr];
    if (!cached || Date.parse(now) - Date.parse(cached.readAt) > FRESH_MS) {
      const [projectPath, iid] = [p.mr.slice(0, p.mr.lastIndexOf('!')), Number(p.mr.slice(p.mr.lastIndexOf('!') + 1))];
      await save(deps.chrome, { log });
      const read = await readOne(deps, projectPath, iid);
      stored = await load(deps.chrome);
      board = boardOf(stored, now);
      if (!board.planned.some((x) => x.key === p.key)) {
        log.done[p.key] = { at: now, outcome: 'stale' };
        continue;
      }
      // Silent is better than wrong: while GitLab does not give the MR (unreachable, not signed in,
      // reader out of date) the reminder is held, not settled, and shown at a later pass once a read works.
      if (!read) continue;
    }
    const view = findView(board, p.mr);
    const note = view ? noteFor(p.step, view, now) : null;
    // Every due moment of the MR is settled with its latest one. Only the latest carries what became of
    // the notification, so one notification counts once against the daily cap, and an urgent one not at all.
    const settle = (outcome: Outcome) => {
      for (const d of due.filter((x) => x.mr === p.mr)) log.done[d.key] = { at: now, outcome: d.key === p.key ? outcome : 'earlier' };
    };
    if (!view || !note) {
      settle('stale');
      continue;
    }
    // Not on the desktop, but in the Inbox and the icon's number: notifications turned off or blocked, a kind
    // the member turned off in Settings, and a reminder that is not urgent and would pass the daily cap.
    const on = desktop && wanted(prefs, p.step);
    const overCap = !p.urgent && count >= values.dailyReminderCap;
    if (!on || overCap) {
      settle(on ? 'held_cap' : 'off');
      log = inboxed(log, note, now);
      continue;
    }
    const failure = await show(deps, note, prefs);
    settle(failure ? 'failed' : p.urgent ? 'urgent' : 'shown');
    if (!failure) log.onScreen[p.mr] = { step: p.step, at: now };
    log = shownOrFailed(inboxed(log, note, now), failure, now);
    if (!p.urgent && !failure) count += 1;
  }

  // UC-09 A6: comments on the member's MRs go to the Inbox only, at once: no desktop, no working hours, no cap.
  log = commentsInboxed(stored, board, log, now);

  // E2.4: the digest, once a day at the set time, only when something waits.
  // Only about reviews that were already waiting at the digest's moment: one asked for later was told on its own.
  const digestAt = momentToday(now, values.digestTime);
  const waitedBefore = board.waiting.filter((v) => (stored.cache.firstSeen[v.key] ?? now) < digestAt);
  if (working && !inSession && log.digestDay !== today && now >= digestAt && waitedBefore.length > 0) {
    const oldest = Math.max(...board.waiting.map((v) => (v.clock.kind === 'late' ? values.responseTargetMinutes + v.clock.minutes : v.clock.kind === 'left' ? values.responseTargetMinutes - v.clock.minutes : 0)));
    const n = board.waiting.length;
    const note: Note = { id: `${NOTE_PREFIX}digest`, mr: null, title: `${n === 1 ? '1 review waits' : `${n} reviews wait`} on you, the oldest for ${duration(oldest)}`, context: 'Balto · today', buttons: [{ label: 'Open the queue', does: 'queue' }], urgent: false, kind: 'digest', event: `${n === 1 ? '1 review waits' : `${n} reviews wait`} on you, the oldest for ${duration(oldest)}` };
    if (desktop && prefs.digest) {
      const failure = await show(deps, note, prefs);
      if (!failure) log.onScreen.digest = { step: 'digest', at: now };
      log = shownOrFailed(log, failure, now);
    }
    log = { ...inboxed(log, note, now), digestDay: today };
  }

  // E2.4: the list before the weekend, on the last working day of the member's week.
  const waitingOver = [...board.waiting, ...board.mine.filter((v) => v.onMe || v.state === 'needs_reviewer')];
  if (working && log.weekendDay !== today && bernTime(now) >= values.preWeekendCheckTime && waitingOver.length > 0 && lastWorkingDay(stored, now)) {
    const n = waitingOver.length;
    const note: Note = { id: `${NOTE_PREFIX}weekend`, mr: null, title: `${n === 1 ? '1 MR would' : `${n} MRs would`} wait over the weekend`, context: waitingOver.slice(0, 3).map((v) => `!${v.iid}`).join(' · '), buttons: [{ label: 'Open the queue', does: 'queue' }], urgent: false, kind: 'weekend', event: `${n === 1 ? '1 MR would' : `${n} MRs would`} wait over the weekend` };
    if (desktop && prefs.weekend) {
      const failure = await show(deps, note, prefs);
      if (!failure) log.onScreen.weekend = { step: 'weekend', at: now };
      log = shownOrFailed(log, failure, now);
    }
    log = { ...inboxed(log, note, now), weekendDay: today };
  }

  // Keep the log small: settled reminders older than two weeks are forgotten.
  const horizon = new Date(Date.parse(now) - INBOX_DAYS * 24 * 3600_000).toISOString();
  log.done = Object.fromEntries(Object.entries(log.done).filter(([, d]) => d.at >= horizon));
  await save(deps.chrome, { log });
}

/** Withdraws every notification on screen: they were for the member this browser had before (UC-28 E6). */
export async function withdrawAll(deps: Deps): Promise<void> {
  const { log } = await load(deps.chrome);
  for (const key of Object.keys(log.onScreen)) await deps.chrome.notifications.clear(`${NOTE_PREFIX}${key}`);
  await save(deps.chrome, { log: { ...log, onScreen: {} } });
}

/** What a button of a notification on screen does, worked out again from the current board. */
export async function noteButtons(deps: Deps, id: string): Promise<{ mr: string | null; buttons: NoteButton[] }> {
  const stored = await load(deps.chrome);
  const key = id.slice(NOTE_PREFIX.length);
  if (key === 'digest' || key === 'weekend') return { mr: null, buttons: ['queue'] };
  const shown = stored.log.onScreen[key];
  const view = findView(boardOf(stored, deps.now()), key);
  const note = shown && view ? noteFor(shown.step, view, deps.now()) : null;
  return { mr: key, buttons: note ? note.buttons.map((b) => b.does) : ['open'] };
}

/** Settings, "Send a test": through the dispatcher, like every notification. */
export async function testNotification(deps: Deps): Promise<{ permission: 'granted' | 'denied'; failure: string | null }> {
  const permission = await deps.chrome.notifications.getPermissionLevel();
  const { settings } = await load(deps.chrome);
  if (permission !== 'granted') return { permission, failure: null };
  const failure = await show(deps, { id: `${NOTE_PREFIX}test`, mr: null, title: 'Balto can remind you here', context: 'This is a test. Nothing is waiting.', buttons: [], urgent: false, kind: 'test', event: 'Balto can remind you here' }, settings.prefs);
  return { permission, failure };
}

export type DeliveryStatus = { going: boolean; words: string; shownToday: number; cap: number; lastFailure: Log['lastFailure'] };

/** Settings: whether reminders reach the desktop right now, and if not, why and until when. */
export function deliveryStatus(stored: Stored, now: Instant, permission: 'granted' | 'denied', host: Host = 'chrome'): DeliveryStatus {
  // VS Code shows them in its own window, not on the desktop.
  const desktop = host === 'chrome';
  const cap = valuesOf(stored).dailyReminderCap;
  const shown = shownToday(stored.log, now);
  const base = { shownToday: shown, cap, lastFailure: stored.log.lastFailure };
  if (!stored.settings.notifications) return { ...base, going: false, words: desktop ? 'Off: you turned reminders on the desktop off.' : 'Off: you turned the reminders off.' };
  if (permission !== 'granted') return { ...base, going: false, words: 'Blocked: Chrome does not let Balto show notifications.' };
  if (stored.cache.unreachableSince) return { ...base, going: false, words: 'Held: GitLab cannot be reached, so Balto cannot check that a reminder is still true.' };
  const me = stored.settings.me?.username ?? '';
  const clock = createWorkingClock(() => hoursOfFile(myFileOf(stored), stored.cache.space?.team.value?.holidays ?? []));
  if (!clock.isWorkingAt(me, now)) return { ...base, going: false, words: `Held until ${dayAndTime(clock.nextDeliveryMoment(me, now, true))}: outside your working hours, on time off or away. Even urgent ones wait.` };
  if (stored.log.session && stored.log.session.until > now) return { ...base, going: false, words: `Held until ${timeOfDay(stored.log.session.until)}: you are in a review session. Urgent ones still come.` };
  if (shown >= cap) return { ...base, going: false, words: `Today's ${cap} reminders are used. Urgent ones still come.` };
  return { ...base, going: true, words: desktop ? `Reminders reach your desktop now: ${shown} of ${cap} today.` : `Reminders reach you now: ${shown} of ${cap} today.` };
}
