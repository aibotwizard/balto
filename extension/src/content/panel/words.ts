// The panel's words (UX foundations, sections 7.3 to 7.5 and 8). They put what the API returned
// into a sentence; they work nothing out about an MR. Every moment is shown in Bern time.
import type { PanelAction, PanelView } from '../../background/sync/client.js';

const BERN = 'Europe/Zurich';

export const firstName = (name: string): string => name.trim().split(/\s+/)[0] ?? name;

/** "10:02", in Bern time whatever the device's zone. */
export function timeInBern(at: string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: BERN, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(at));
}

const weekdayInBern = (at: string): string => new Intl.DateTimeFormat('en-GB', { timeZone: BERN, weekday: 'short' }).format(new Date(at));

/** "35 min", "2 h 10 min", "4 h": working time, minutes rounded to 5 above 2 hours. */
export function durationWords(minutes: number): string {
  const whole = Math.abs(Math.round(minutes));
  if (whole < 60) return `${whole} min`;
  const rounded = whole >= 120 ? Math.round(whole / 5) * 5 : whole;
  const rest = rounded % 60;
  return rest === 0 ? `${rounded / 60} h` : `${Math.floor(rounded / 60)} h ${rest} min`;
}

/** "just now", "4 min ago", "2 h ago". */
export function agoWords(at: string, now: string): string {
  const mins = Math.max(0, Math.floor((Date.parse(now) - Date.parse(at)) / 60_000));
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  if (mins < 24 * 60) return `${Math.floor(mins / 60)} h ago`;
  return `${Math.floor(mins / (24 * 60))} days ago`;
}

/** Reviews assigned, never a speed. */
export const loadWords = (today: number, week: number): string => `${today} ${today === 1 ? 'review' : 'reviews'} today, ${week} this week`;

const COMMIT: Record<NonNullable<PanelAction['choice']>, string> = { within_1_hour: 'Within 1 hour', end_of_day: 'By end of day', tomorrow_morning: 'Tomorrow morning' };
export const commitLabel = (choice: NonNullable<PanelAction['choice']>): string => COMMIT[choice];

function names(list: string[]): string {
  const first = list.map(firstName);
  return first.length <= 1 ? (first[0] ?? 'A reviewer') : `${first[0]} +${first.length - 1}`;
}

/** The holder as the collapsed pill names it: a first name, You, Pipeline or Nobody. */
export function shortHolder(view: PanelView): string {
  const s = view.mergeRequest.summary;
  if (s.state === 'merged') return 'Merged';
  if (s.state === 'closed') return 'Closed';
  if (s.holder.kind === 'automation') return 'Pipeline';
  if (s.holder.kind === 'nobody') return 'Nobody';
  if (s.holder.kind === 'author') return s.mine ? 'You' : firstName(s.holder.names[0] ?? s.authorName);
  if (s.holder.kind === 'reviewers') return view.reviewOptions ? 'You' : names(s.holder.names);
  return 'Balto';
}

/** The first line: whose move it is, and for the author what moves the MR. */
export function holderWords(view: PanelView): string {
  const s = view.mergeRequest.summary;
  if (s.state === 'merged') return 'Merged';
  if (s.state === 'closed') return 'Closed';
  if (s.holder.kind === 'automation') return 'Pipeline holds it · Checks running';
  if (s.holder.kind === 'nobody') return 'Nobody holds it · Needs reviewer';
  if (s.holder.kind === 'reviewers') {
    if (view.reviewOptions) return 'Waiting on you';
    return `${names(s.holder.names)} ${s.holder.names.length > 1 ? 'hold' : 'holds'} it`;
  }
  const who = s.mine ? 'You hold it' : `${shortHolder(view)} holds it`;
  const open = view.mergeRequest.aiFindings?.open ?? 0;
  const next = s.draft
    ? 'Draft'
    : s.mine && open > 0
      ? `Answer ${open} AI ${open === 1 ? 'finding' : 'findings'}`
      : s.mine && s.nextAction === 'fix_pipeline'
        ? 'Fix the pipeline'
        : s.mine && s.nextAction === 'merge_in_gitlab'
          ? 'Ready to land in GitLab'
          : null;
  return next ? `${who} · ${next}` : who;
}

/** The clock chip's text, or null when no clock runs and there is nothing to say. */
export function clockWords(view: PanelView): string | null {
  const s = view.mergeRequest.summary;
  if (s.state === 'merged' || s.state === 'closed') return null;
  if (s.draft) return 'No clock while it is a draft';
  if (s.commitment) return `${s.commitment.mine ? 'You' : s.commitment.by}: by ${timeInBern(s.commitment.promisedFor)}`;
  if (s.responseMinutesLeft !== null) return s.responseMinutesLeft >= 0 ? `${durationWords(s.responseMinutesLeft)} left` : `${durationWords(s.responseMinutesLeft)} past target`;
  if (s.nobodyEligible?.backFirstName && s.nobodyEligible.backAt) return `${s.nobodyEligible.backFirstName} is back ${weekdayInBern(s.nobodyEligible.backAt)}`;
  return null;
}

const MODE = { sparring: 'Sparring', pool: 'Pool', anyone: 'Anyone' } as const;

/** "Plan: Sparring · Ana". */
export function planWords(plan: NonNullable<PanelView['plan']>): string {
  const people = plan.people.join(', ');
  return `Plan: ${MODE[plan.mode]}${people ? ` · ${people}` : ''}${plan.general ? ' (general sparring partner)' : ''}`;
}
