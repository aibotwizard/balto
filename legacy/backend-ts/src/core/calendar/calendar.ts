// The calendar (UC-12): each member's working days and hours, time off, review windows and the
// team's holidays. It owns whether a person is working (C3 rule 8) and builds the working-hours
// data the pure clock receives (decision D16). The reason for time off goes to its owner only.
import { audit } from '../audit/audit';
import { createWorkingClock, DEFAULT_PATTERN, FAR_FUTURE, type LocalDate, type WorkingHours, type WorkingHoursLookup, type WorkingPattern } from '../clock';
import { parseLocalDate, parseLocalTime } from '../clock/zone';
import { C, type MemberDoc, type MergeRequestDoc, type ProjectDoc, type TeamHolidayDoc, type TimeOffDoc } from '../model';
import { Refused, type Deps, type Stored } from '../ports';
import { randomId } from '../secrets';
import { requireAdmin, touchTeam } from '../teams/teams';
import {
  canWorkOn,
  dayCell,
  describeTimeOff,
  earliestBackfillDay,
  entryInstants,
  isScheduledDay,
  localDateOfInstant,
  mergeTimeOff,
  nextDay,
  workingDaysCovered,
  workingDaysSince,
  type DayCell,
  type Range,
  type TimeOffDates,
} from './days';

export const MAX_REVIEW_WINDOWS = 6;
/** UC-12 E3: At capacity for longer than this many working days asks for a confirmation. */
const CAPACITY_CONFIRM_DAYS = 5;
/** An entry longer than a year is refused, so a typing mistake cannot take someone out for decades. */
const MAX_ENTRY_DAYS = 366;
/** Attention lists the days in this many calendar days ahead on which a project has nobody to review. */
const ATTENTION_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;

export type CalendarData = { members: Stored<MemberDoc>[]; timeOff: Stored<TimeOffDoc>[]; holidays: Stored<TeamHolidayDoc>[] };

export async function loadCalendar(deps: Deps, teamId: string, members?: Stored<MemberDoc>[]): Promise<CalendarData> {
  const [loadedMembers, timeOff, holidays] = await Promise.all([
    members ?? deps.store.query<MemberDoc>(C.members, [['teamId', '==', teamId]]),
    deps.store.query<TimeOffDoc>(C.timeOff, [['teamId', '==', teamId]]),
    deps.store.query<TeamHolidayDoc>(C.teamHolidays, [['teamId', '==', teamId]]),
  ]);
  return { members: loadedMembers, timeOff, holidays: holidays.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0)) };
}

/** One member's working hours as the clock reads them. */
export function workingHoursOf(member: MemberDoc | undefined, data: CalendarData, memberId?: string): WorkingHours {
  const id = memberId ?? (member as Stored<MemberDoc> | undefined)?.id;
  return {
    pattern: member?.workingPattern ?? DEFAULT_PATTERN,
    earlierPatterns: member?.earlierPatterns ?? [],
    timeOff: data.timeOff.filter((t) => t.memberId === id).map((t) => ({ startsAt: t.startsAt, endsAt: t.endsAt })),
    teamHolidays: data.holidays.map((h) => h.day),
    reviewWindows: member?.reviewWindows ?? [],
  };
}

/** The lookup the clock and the timeline engine receive. Someone Balto does not know works the default pattern. */
export function hoursLookup(data: CalendarData): WorkingHoursLookup {
  const byId = new Map(data.members.map((m) => [m.id, m]));
  return (memberId) => workingHoursOf(byId.get(memberId), data, memberId);
}

/** Can review on a day: active, allocated to the project, known in GitLab, and working at least part of it. */
function reviewersOn(project: Stored<ProjectDoc>, day: LocalDate, data: CalendarData, hoursFor: (m: Stored<MemberDoc>) => WorkingHours): number {
  return eligibleIn(project, data).filter((m) => canWorkOn(hoursFor(m), day)).length;
}

function eligibleIn(project: Stored<ProjectDoc>, data: CalendarData): Stored<MemberDoc>[] {
  return data.members.filter((m) => m.status === 'active' && m.gitlabUsername !== null && m.projectIds.includes(project.id));
}

function days(from: LocalDate, count: number): LocalDate[] {
  const out: LocalDate[] = [];
  for (let day = from, i = 0; i < count; i += 1, day = nextDay(day)) out.push(day);
  return out;
}

// --------------------------------------------------------------------------- views

export type DayCellView = DayCell & { day: LocalDate; holidayName?: string };

function cellView(hours: WorkingHours, day: LocalDate, data: CalendarData): DayCellView {
  const cell = dayCell(hours, day);
  const view: DayCellView = { day, ...cell };
  if (cell.kind === 'holiday') {
    const name = data.holidays.find((h) => h.day === day)?.name;
    if (name) view.holidayName = name;
  }
  return view;
}

export type TimeOffEntryView = {
  id: string;
  startsAt: string;
  endsAt: string;
  startDate: LocalDate;
  endDate: LocalDate;
  startTime: string | null;
  endTime: string | null;
  workingDays: number;
  privateNote: string | null;
};

/** The owner's view of an entry. The private note is in it, so it is never given to anyone else. */
function entryView(entry: Stored<TimeOffDoc>, hours: WorkingHours): TimeOffEntryView {
  return {
    id: entry.id,
    startsAt: entry.startsAt,
    endsAt: entry.endsAt,
    ...describeTimeOff(entry),
    workingDays: workingDaysCovered({ ...hours, timeOff: [] }, entry),
    privateNote: entry.privateNote,
  };
}

export type AvailabilityView = {
  kind: 'available' | 'at_capacity' | 'away';
  atCapacitySince: string | null;
  awayUntil: LocalDate | null;
  backAt: string | null;
  currentTimeOffId: string | null;
  today: DayCellView;
  nextTimeOff: { startDate: LocalDate; endDate: LocalDate } | null;
  confirmCapacity: boolean;
};

/** Available, At capacity, or Away. Away comes from the calendar: time off or a day not worked (C4, Availability). */
export function availabilityOf(member: Stored<MemberDoc>, data: CalendarData, now: Date): AvailabilityView {
  const at = now.toISOString();
  const hours = workingHoursOf(member, data);
  const clock = createWorkingClock(() => hours);
  const today = localDateOfInstant(at);
  const own = data.timeOff.filter((t) => t.memberId === member.id).sort((a, b) => (a.startsAt < b.startsAt ? -1 : 1));
  const current = own.find((t) => t.startsAt <= at && at < t.endsAt) ?? null;
  const next = own.find((t) => t.startsAt > at) ?? null;
  const since = member.atCapacitySince ?? null;
  const confirmedAt = member.atCapacityConfirmedAt ?? since;
  const base = {
    atCapacitySince: since,
    today: cellView(hours, today, data),
    nextTimeOff: next ? { startDate: describeTimeOff(next).startDate, endDate: describeTimeOff(next).endDate } : null,
    confirmCapacity: since !== null && confirmedAt !== null && workingDaysSince(hours, confirmedAt, at) > CAPACITY_CONFIRM_DAYS,
  };
  const working = clock.isWorkingAt('me', at);
  const todayCell = dayCell(hours, today);
  const offToday = todayCell.kind === 'time_off' || todayCell.kind === 'holiday' || todayCell.kind === 'not_working';
  if (current || (!working && offToday)) {
    const back = clock.nextDeliveryMoment('me', current?.endsAt ?? at, true);
    const backAt = back === FAR_FUTURE ? null : back;
    // The last day away is the day before the first day back.
    const awayUntil = current ? describeTimeOff(current).endDate : backAt ? nextDay(localDateOfInstant(backAt), -1) : null;
    return { ...base, kind: 'away', awayUntil, backAt, currentTimeOffId: current?.id ?? null };
  }
  return { ...base, kind: since ? 'at_capacity' : 'available', awayUntil: null, backAt: null, currentTimeOffId: null };
}

/** What the reviewer rule needs to know of one member's calendar at a moment (C4 section 3, `Candidate`). */
export type ReviewAvailability = {
  workingNow: boolean;
  /** Set while on time off or a day not worked: when they are back. FAR_FUTURE when never. */
  offUntil: string | null;
  /** Working minutes from now to the start of the next time off. Infinity when none is planned. */
  workingMinutesBeforeNextTimeOff: number;
  /** The first of the member's last five working days, today included, at most two weeks back. */
  fiveWorkingDaysFrom: LocalDate;
  today: LocalDate;
};

const LOAD_WINDOW_DAYS = 14;

export function reviewAvailability(member: Stored<MemberDoc>, data: CalendarData, now: Date): ReviewAvailability {
  const at = now.toISOString();
  const hours = workingHoursOf(member, data);
  const clock = createWorkingClock(() => hours);
  const state = availabilityOf(member, data, now);
  const next = data.timeOff.filter((t) => t.memberId === member.id && t.startsAt > at).sort((a, b) => (a.startsAt < b.startsAt ? -1 : 1))[0];
  const today = localDateOfInstant(at);
  let from = today;
  for (let day = today, found = 0, i = 0; i < LOAD_WINDOW_DAYS && found < 5; i += 1, day = nextDay(day, -1)) {
    from = day;
    if (isScheduledDay(hours, day)) found += 1;
  }
  return {
    workingNow: clock.isWorkingAt('me', at),
    offUntil: state.kind === 'away' ? (state.backAt ?? FAR_FUTURE) : null,
    workingMinutesBeforeNextTimeOff: next ? clock.workingMinutesBetween('me', at, next.startsAt) : Number.POSITIVE_INFINITY,
    fiveWorkingDaysFrom: from,
    today,
  };
}

export type MyCalendarView = {
  pattern: WorkingPattern;
  reviewWindows: string[];
  maxReviewWindows: number;
  timeOff: TimeOffEntryView[];
  holidays: { day: LocalDate; name: string }[];
  days: DayCellView[];
  earliestStart: LocalDate;
  availability: AvailabilityView;
};

export function parsePeriod(from: unknown, count: unknown, today: LocalDate, defaultDays: number, maxDays: number): { from: LocalDate; days: number } {
  const start = typeof from === 'string' && from !== '' ? from : today;
  if (!parseLocalDate(start)) throw new Refused(400, 'invalid_request', 'from must be a date, YYYY-MM-DD.', { field: 'from' });
  const n = count === undefined || count === '' ? defaultDays : Number(count);
  if (!Number.isInteger(n) || n < 1 || n > maxDays) throw new Refused(400, 'invalid_request', `days must be between 1 and ${maxDays}.`, { field: 'days' });
  return { from: start, days: n };
}

export async function myCalendar(deps: Deps, member: Stored<MemberDoc>, period: { from?: unknown; days?: unknown } = {}): Promise<MyCalendarView> {
  const data = await loadCalendar(deps, member.teamId);
  const now = deps.now();
  const today = localDateOfInstant(now.toISOString());
  const { from, days: count } = parsePeriod(period.from, period.days, today, 35, 62);
  const hours = workingHoursOf(member, data);
  const recent = new Date(now.getTime() - 30 * DAY_MS).toISOString();
  return {
    pattern: hours.pattern,
    reviewWindows: hours.reviewWindows,
    maxReviewWindows: MAX_REVIEW_WINDOWS,
    timeOff: data.timeOff
      .filter((t) => t.memberId === member.id && t.endsAt > recent)
      .sort((a, b) => (a.startsAt < b.startsAt ? -1 : 1))
      .map((t) => entryView(t, hours)),
    holidays: data.holidays.filter((h) => h.day >= nextDay(today, -31)).map((h) => ({ day: h.day, name: h.name })),
    days: days(from, count).map((day) => cellView(hours, day, data)),
    earliestStart: earliestBackfillDay({ ...hours, timeOff: [] }, today),
    availability: availabilityOf(member, data, now),
  };
}

// ------------------------------------------------------------------------ schedule

function samePattern(a: WorkingPattern, b: WorkingPattern): boolean {
  return WEEKDAYS.every((d) => a[d]?.from === b[d]?.from && a[d]?.to === b[d]?.to);
}

/** Changes are returned with the moment from which clocks must be recomputed, or null. */
export type Changed<T> = { result: T; recomputeFrom: string | null };

export async function setSchedule(deps: Deps, member: Stored<MemberDoc>, input: { pattern: WorkingPattern; reviewWindows: string[] }): Promise<Changed<null>> {
  const pattern: WorkingPattern = {};
  for (const day of WEEKDAYS) {
    const hours = input.pattern[day];
    if (!hours) continue;
    const from = parseLocalTime(hours.from);
    const to = parseLocalTime(hours.to);
    if (from === null || to === null) throw new Refused(400, 'invalid_time', 'Enter times as HH:MM.', { field: `pattern.${day}` });
    if (to <= from) throw new Refused(400, 'end_before_start', 'The end of the working day is before its start.', { field: `pattern.${day}` });
    pattern[day] = { from: hours.from, to: hours.to };
  }
  if (Object.keys(pattern).length === 0) throw new Refused(400, 'no_working_day', 'Choose at least one working day.', { field: 'pattern' });
  const windows = [...new Set(input.reviewWindows)].sort();
  if (windows.length > MAX_REVIEW_WINDOWS) throw new Refused(400, 'too_many_windows', `At most ${MAX_REVIEW_WINDOWS} review windows.`, { field: 'reviewWindows' });

  const now = deps.now();
  const today = localDateOfInstant(now.toISOString());
  const current = member.workingPattern ?? DEFAULT_PATTERN;
  const changed: Partial<MemberDoc> = { reviewWindows: windows };
  let recomputeFrom: string | null = null;
  if (!samePattern(current, pattern)) {
    const earlier = member.earlierPatterns ?? [];
    // The pattern applies from today. A second change on the same day keeps the entry that ends today.
    const last = earlier[earlier.length - 1];
    changed.earlierPatterns = last && last.until === today ? earlier : [...earlier, { until: today, pattern: current }];
    changed.workingPattern = pattern;
    recomputeFrom = entryInstants({ startDate: today, endDate: today }).startsAt;
  }
  await deps.store.update(C.members, member.id, changed);
  await audit(deps, { teamId: member.teamId, target: `member:${member.id}`, action: 'schedule_changed', cause: `member:${member.id}`, detail: { patternChanged: recomputeFrom !== null } });
  await touchTeam(deps, member.teamId);
  return { result: null, recomputeFrom };
}

// ------------------------------------------------------------------------ time off

export type TimeOffInput = TimeOffDates & { privateNote?: string | null };

function rangeOf(input: TimeOffDates): Range {
  for (const field of ['startDate', 'endDate'] as const) {
    if (!parseLocalDate(input[field])) throw new Refused(400, 'invalid_request', 'Enter dates as YYYY-MM-DD.', { field });
  }
  if ((input.startTime ?? null) !== null && parseLocalTime(input.startTime as string) === null) throw new Refused(400, 'invalid_time', 'Enter times as HH:MM.', { field: 'startTime' });
  if ((input.endTime ?? null) !== null && parseLocalTime(input.endTime as string) === null) throw new Refused(400, 'invalid_time', 'Enter times as HH:MM.', { field: 'endTime' });
  const range = entryInstants(input);
  // UC-12 E4.
  if (range.endsAt <= range.startsAt) throw new Refused(400, 'end_before_start', 'The end is before the start.', { field: input.endTime ? 'endTime' : 'endDate' });
  if (Date.parse(range.endsAt) - Date.parse(range.startsAt) > MAX_ENTRY_DAYS * DAY_MS) {
    throw new Refused(400, 'too_long', 'Time off can be entered for at most one year at a time.', { field: 'endDate' });
  }
  return range;
}

/** UC-12 A6: time off may reach back over the last two working days, no further. */
function checkNotTooFarBack(range: Range, member: Stored<MemberDoc>, data: CalendarData, now: Date): void {
  const hours = { ...workingHoursOf(member, data), timeOff: [] };
  const earliest = earliestBackfillDay(hours, localDateOfInstant(now.toISOString()));
  if (range.startsAt < entryInstants({ startDate: earliest, endDate: earliest }).startsAt) {
    throw new Refused(400, 'too_far_back', 'Time off can be added for the last two working days.', { field: 'startDate' });
  }
}

function cleanNote(note: string | null | undefined): string | null {
  const trimmed = note?.trim() ?? '';
  return trimmed === '' ? null : trimmed;
}

export type SavedTimeOff = { entry: TimeOffEntryView; mergedWith: LocalDate[]; recomputed: boolean };

/** Saves a range for a member, merging it with every entry it overlaps or touches (UC-12 E2). */
async function saveRange(
  deps: Deps,
  member: Stored<MemberDoc>,
  data: CalendarData,
  range: Range,
  note: string | null,
  replacing: Stored<TimeOffDoc> | null,
): Promise<Changed<SavedTimeOff>> {
  const at = deps.now().toISOString();
  const others = data.timeOff.filter((t) => t.memberId === member.id && t.id !== replacing?.id);
  const merged = mergeTimeOff(others, range);
  const absorbed = others.filter((t) => merged.absorbed.includes(t.id));
  const id = replacing?.id ?? randomId();
  const doc: TimeOffDoc = {
    teamId: member.teamId,
    memberId: member.id,
    startsAt: merged.range.startsAt,
    endsAt: merged.range.endsAt,
    privateNote: note ?? replacing?.privateNote ?? absorbed.find((t) => t.privateNote)?.privateNote ?? null,
    createdAt: replacing?.createdAt ?? at,
    updatedAt: at,
  };
  await deps.store.transaction(async (tx) => {
    tx.set(C.timeOff, id, doc);
    for (const t of absorbed) tx.delete(C.timeOff, t.id);
  });
  // The reason stays out of the audit log: it is the member's alone.
  await audit(deps, { teamId: member.teamId, target: `member:${member.id}`, action: replacing ? 'time_off_changed' : 'time_off_added', cause: `member:${member.id}`, detail: { timeOffId: id, startsAt: doc.startsAt, endsAt: doc.endsAt, merged: absorbed.length } });
  await touchTeam(deps, member.teamId);
  const earliestTouched = [range.startsAt, ...(replacing ? [replacing.startsAt] : [])].sort()[0] ?? range.startsAt;
  const recomputeFrom = earliestTouched < at ? earliestTouched : null;
  return {
    result: { entry: entryView({ ...doc, id }, workingHoursOf(member, data)), mergedWith: absorbed.map((t) => describeTimeOff(t).startDate).sort(), recomputed: recomputeFrom !== null },
    recomputeFrom,
  };
}

export async function addTimeOff(deps: Deps, member: Stored<MemberDoc>, input: TimeOffInput): Promise<Changed<SavedTimeOff>> {
  const range = rangeOf(input);
  const data = await loadCalendar(deps, member.teamId);
  checkNotTooFarBack(range, member, data, deps.now());
  return saveRange(deps, member, data, range, cleanNote(input.privateNote), null);
}

async function ownEntry(deps: Deps, member: Stored<MemberDoc>, id: string): Promise<Stored<TimeOffDoc>> {
  const entry = await deps.store.get<TimeOffDoc>(C.timeOff, id);
  // Someone else's entry, in this team or another, is answered as missing.
  if (!entry || entry.memberId !== member.id || entry.teamId !== member.teamId) throw new Refused(404, 'not_found', 'There is no such time off.');
  return entry;
}

/** UC-12 A8: the member can be assigned again from the moment the change is saved. */
export async function changeTimeOff(deps: Deps, member: Stored<MemberDoc>, id: string, input: TimeOffInput): Promise<Changed<SavedTimeOff>> {
  const entry = await ownEntry(deps, member, id);
  const range = rangeOf(input);
  const data = await loadCalendar(deps, member.teamId);
  // The part of an entry that already passed may stay; a new start further back is checked like a new entry.
  if (range.startsAt < entry.startsAt) checkNotTooFarBack(range, member, data, deps.now());
  return saveRange(deps, member, data, range, input.privateNote === undefined ? entry.privateNote : cleanNote(input.privateNote), entry);
}

export async function deleteTimeOff(deps: Deps, member: Stored<MemberDoc>, id: string): Promise<Changed<null>> {
  const entry = await ownEntry(deps, member, id);
  await deps.store.delete(C.timeOff, id);
  await audit(deps, { teamId: member.teamId, target: `member:${member.id}`, action: 'time_off_deleted', cause: `member:${member.id}`, detail: { timeOffId: id } });
  await touchTeam(deps, member.teamId);
  const at = deps.now().toISOString();
  return { result: null, recomputeFrom: entry.startsAt < at ? entry.startsAt : null };
}

/** UC-12 A2: "Away until" a date. Time off from now to the end of that day. */
export async function goAway(deps: Deps, member: Stored<MemberDoc>, input: { until: LocalDate; privateNote?: string | null }): Promise<Changed<SavedTimeOff>> {
  const now = deps.now().toISOString();
  if (!parseLocalDate(input.until)) throw new Refused(400, 'invalid_request', 'Enter the date as YYYY-MM-DD.', { field: 'until' });
  if (input.until < localDateOfInstant(now)) throw new Refused(400, 'end_before_start', 'The end is before the start.', { field: 'until' });
  const range = { startsAt: now, endsAt: entryInstants({ startDate: input.until, endDate: input.until }).endsAt };
  const data = await loadCalendar(deps, member.teamId);
  return saveRange(deps, member, data, range, cleanNote(input.privateNote), null);
}

/** "I am back": ends the time off running now, so the member can be assigned again from now (UC-12 A8). */
export async function comeBack(deps: Deps, member: Stored<MemberDoc>): Promise<AvailabilityView> {
  const now = deps.now().toISOString();
  const data = await loadCalendar(deps, member.teamId);
  const current = data.timeOff.find((t) => t.memberId === member.id && t.startsAt <= now && now < t.endsAt);
  if (current) {
    if (current.startsAt === now) await deps.store.delete(C.timeOff, current.id);
    else await deps.store.update(C.timeOff, current.id, { endsAt: now, updatedAt: now });
    await audit(deps, { teamId: member.teamId, target: `member:${member.id}`, action: 'time_off_ended_early', cause: `member:${member.id}`, detail: { timeOffId: current.id } });
    await touchTeam(deps, member.teamId);
  }
  const fresh = await loadCalendar(deps, member.teamId);
  return availabilityOf(member, fresh, deps.now());
}

/** UC-12 A3, E3. Setting At capacity again confirms it. */
export async function setCapacity(deps: Deps, member: Stored<MemberDoc>, atCapacity: boolean): Promise<AvailabilityView> {
  const now = deps.now().toISOString();
  const change: Partial<MemberDoc> = atCapacity ? { atCapacitySince: member.atCapacitySince ?? now, atCapacityConfirmedAt: now } : { atCapacitySince: null, atCapacityConfirmedAt: null };
  await deps.store.update(C.members, member.id, change);
  await audit(deps, { teamId: member.teamId, target: `member:${member.id}`, action: atCapacity ? 'at_capacity' : 'available', cause: `member:${member.id}` });
  await touchTeam(deps, member.teamId);
  const data = await loadCalendar(deps, member.teamId);
  return availabilityOf({ ...member, ...change }, data, deps.now());
}

export async function availability(deps: Deps, member: Stored<MemberDoc>): Promise<AvailabilityView> {
  return availabilityOf(member, await loadCalendar(deps, member.teamId), deps.now());
}

// ------------------------------------------------------------------------- effect

export type ThinCover = { projectId: string; projectName: string; day: LocalDate; reviewers: number };

export type TimeOffEffect = {
  workingDays: number;
  backAt: string | null;
  backfill: boolean;
  mergesWith: LocalDate[];
  heldReviews: Stored<MergeRequestDoc>[];
  sparringTickets: string[];
  thinCover: ThinCover[];
};

/** UC-12 step 4, E1: what an entry would affect. Saves nothing. */
export async function previewTimeOff(deps: Deps, member: Stored<MemberDoc>, input: TimeOffDates & { replacing?: string | null; fromNow?: boolean }): Promise<TimeOffEffect> {
  const whole = rangeOf(input);
  // Away now starts at this moment, as goAway saves it.
  const now = deps.now().toISOString();
  const range = input.fromNow && whole.startsAt < now && now < whole.endsAt ? { ...whole, startsAt: now } : whole;
  const [data, projects, open] = await Promise.all([
    loadCalendar(deps, member.teamId),
    deps.store.query<ProjectDoc>(C.projects, [['teamId', '==', member.teamId]]),
    deps.store.query<MergeRequestDoc>(C.mergeRequests, [['teamId', '==', member.teamId], ['open', '==', true]]),
  ]);
  const replacing = input.replacing ?? null;
  const others = data.timeOff.filter((t) => t.memberId === member.id && t.id !== replacing);
  // The calendar as it would be with this entry saved.
  const after: CalendarData = { ...data, timeOff: [...data.timeOff.filter((t) => t.id !== replacing), { ...range, id: '(preview)', teamId: member.teamId, memberId: member.id, privateNote: null, createdAt: '', updatedAt: '' }] };
  const hoursAfter = (m: Stored<MemberDoc>) => workingHoursOf(m, after);
  const scheduled = { ...workingHoursOf(member, data), timeOff: [] };

  const thinCover: ThinCover[] = [];
  // The days the member would otherwise work. On other days the entry changes nobody's cover.
  const touched: LocalDate[] = [];
  const lastDay = describeTimeOff(range).endDate;
  for (let day = describeTimeOff(range).startDate; day <= lastDay && touched.length < 62; day = nextDay(day)) {
    if (isScheduledDay(scheduled, day)) touched.push(day);
  }
  for (const project of projects) {
    if (project.archivedAt !== null || !member.projectIds.includes(project.id)) continue;
    for (const day of touched) {
      const reviewers = reviewersOn(project, day, after, hoursAfter);
      if (reviewers < 2) thinCover.push({ projectId: project.id, projectName: project.name, day, reviewers });
    }
  }
  const back = createWorkingClock(() => hoursAfter(member)).nextDeliveryMoment('me', range.endsAt, true);
  return {
    workingDays: workingDaysCovered(scheduled, range),
    backAt: back === FAR_FUTURE ? null : back,
    backfill: range.startsAt < now,
    mergesWith: others.filter((t) => mergeTimeOff([t], range).absorbed.length > 0).map((t) => describeTimeOff(t).startDate).sort(),
    heldReviews: open.filter((mr) => mr.state !== null && mr.holder?.kind === 'reviewers' && mr.holder.people.some((p) => p.memberId === member.id)),
    // Review plans arrive with UC-22; until then nobody is a sparring partner.
    sparringTickets: [],
    thinCover,
  };
}

// --------------------------------------------------------------------------- team

export type TeamCalendarView = {
  days: LocalDate[];
  people: { memberId: string; name: string; isMe: boolean; cells: DayCellView[] }[];
  projects: { projectId: string; name: string; reviewers: number[]; fewReviewers: boolean[] }[];
  holidays: { day: LocalDate; name: string }[];
};

/** UC-12 step 6: who is off on which day, per project, as dates only. Never a reason. */
export async function teamCalendar(deps: Deps, viewer: Stored<MemberDoc>, period: { from?: unknown; days?: unknown }, projectIds?: string[]): Promise<TeamCalendarView> {
  const [data, allProjects] = await Promise.all([loadCalendar(deps, viewer.teamId), deps.store.query<ProjectDoc>(C.projects, [['teamId', '==', viewer.teamId]])]);
  const today = localDateOfInstant(deps.now().toISOString());
  const { from, days: count } = parsePeriod(period.from, period.days, today, 14, 31);
  const projects = allProjects.filter((p) => p.archivedAt === null && (!projectIds || projectIds.includes(p.id))).sort((a, b) => a.name.localeCompare(b.name));
  const people = data.members
    .filter((m) => m.status === 'active' && (!projectIds || m.projectIds.some((id) => projectIds.includes(id))))
    .sort((a, b) => `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`));
  const hoursFor = (m: Stored<MemberDoc>) => workingHoursOf(m, data);
  // Days that nobody shown works by pattern (a weekend) are left out. Team holidays stay, marked.
  const shown = days(from, count).filter((day) => people.some((m) => isScheduledDay({ ...hoursFor(m), teamHolidays: [] }, day)));
  return {
    days: shown,
    people: people.map((m) => ({
      memberId: m.id,
      name: `${m.firstName} ${m.lastName}`,
      isMe: m.id === viewer.id,
      // Dates and hours only: the reason stays with its owner (constitution article 5).
      cells: shown.map((day) => cellView(hoursFor(m), day, data)),
    })),
    projects: projects.map((p) => {
      const reviewers = shown.map((day) => reviewersOn(p, day, data, hoursFor));
      const holidays = new Set(data.holidays.map((h) => h.day));
      return { projectId: p.id, name: p.name, reviewers, fewReviewers: shown.map((day, i) => !holidays.has(day) && (reviewers[i] ?? 0) < 2) };
    }),
    holidays: data.holidays.filter((h) => h.day >= nextDay(today, -31)).map((h) => ({ day: h.day, name: h.name })),
  };
}

/** UC-12 E1: days ahead on which a project has nobody who can review, though someone would normally work. */
export function nobodyToReview(data: CalendarData, projects: Stored<ProjectDoc>[], now: Date): ThinCover[] {
  const today = localDateOfInstant(now.toISOString());
  const out: ThinCover[] = [];
  for (const project of projects) {
    if (project.archivedAt !== null) continue;
    const eligible = eligibleIn(project, data);
    for (const day of days(today, ATTENTION_DAYS)) {
      const scheduled = eligible.some((m) => isScheduledDay({ ...workingHoursOf(m, data), timeOff: [] }, day));
      if (scheduled && !eligible.some((m) => canWorkOn(workingHoursOf(m, data), day))) out.push({ projectId: project.id, projectName: project.name, day, reviewers: 0 });
    }
  }
  return out;
}

// ------------------------------------------------------------------------ holidays

function holidayId(teamId: string, day: LocalDate): string {
  return `${teamId}_${day}`;
}

async function holidayList(deps: Deps, teamId: string): Promise<{ holidays: { day: LocalDate; name: string }[] }> {
  const data = await loadCalendar(deps, teamId, []);
  return { holidays: data.holidays.map((h) => ({ day: h.day, name: h.name })) };
}

/** UC-12 A5: clocks pause for everyone and nobody is assigned. */
export async function setHoliday(deps: Deps, admin: Stored<MemberDoc>, day: string, name: string): Promise<Changed<{ holidays: { day: LocalDate; name: string }[] }>> {
  requireAdmin(admin);
  if (!parseLocalDate(day)) throw new Refused(400, 'invalid_request', 'Enter the date as YYYY-MM-DD.', { field: 'day' });
  const trimmed = name.trim();
  if (trimmed === '') throw new Refused(400, 'name_missing', 'Name the holiday.', { field: 'name' });
  const id = holidayId(admin.teamId, day);
  const existing = await deps.store.get<TeamHolidayDoc>(C.teamHolidays, id);
  await deps.store.set(C.teamHolidays, id, { teamId: admin.teamId, day, name: trimmed, addedBy: existing?.addedBy ?? admin.id, createdAt: existing?.createdAt ?? deps.now().toISOString() } satisfies TeamHolidayDoc);
  await audit(deps, { teamId: admin.teamId, target: `team:${admin.teamId}`, action: 'holiday_set', cause: `member:${admin.id}`, detail: { day } });
  await touchTeam(deps, admin.teamId);
  const start = entryInstants({ startDate: day, endDate: day }).startsAt;
  return { result: await holidayList(deps, admin.teamId), recomputeFrom: !existing && start < deps.now().toISOString() ? start : null };
}

export async function deleteHoliday(deps: Deps, admin: Stored<MemberDoc>, day: string): Promise<Changed<{ holidays: { day: LocalDate; name: string }[] }>> {
  requireAdmin(admin);
  const id = holidayId(admin.teamId, day);
  const existing = await deps.store.get<TeamHolidayDoc>(C.teamHolidays, id);
  if (existing) {
    await deps.store.delete(C.teamHolidays, id);
    await audit(deps, { teamId: admin.teamId, target: `team:${admin.teamId}`, action: 'holiday_deleted', cause: `member:${admin.id}`, detail: { day } });
    await touchTeam(deps, admin.teamId);
  }
  const start = parseLocalDate(day) ? entryInstants({ startDate: day, endDate: day }).startsAt : null;
  return { result: await holidayList(deps, admin.teamId), recomputeFrom: existing && start && start < deps.now().toISOString() ? start : null };
}
