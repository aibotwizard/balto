import { cx } from './cx';
import { ageInMinutes, formatRelative } from './format';
import styles from './Chip.module.css';

export type LastSeenProps = {
  /** When the MR was last observed, as an ISO date and time. Null when it never was. */
  at: string | null;
  /** Whose browser saw it. First name only: "Sam" gives "by Sam's browser". */
  by?: string | null;
  /** The current time. Passed in by tests and by a screen that refreshes all stamps at once. */
  now?: Date | undefined;
  /** True for an MR entered by hand (UC-26): a member recorded it, no browser read it. */
  byHand?: boolean;
};

/** From this age on, Balto's picture of the MR counts as old and reminders are held. */
export const STALE_AFTER_MINUTES = 30;
const OLD_AFTER_MINUTES = 24 * 60;

export type LastSeenAge = 'never' | 'fresh' | 'stale' | 'old';

export function lastSeenAge(at: string | null, now: Date = new Date()): LastSeenAge {
  if (at === null) return 'never';
  const mins = ageInMinutes(at, now);
  if (mins === null) return 'never';
  if (mins < STALE_AFTER_MINUTES) return 'fresh';
  return mins <= OLD_AFTER_MINUTES ? 'stale' : 'old';
}

/**
 * How old Balto's picture of the MR is (foundations 7.5): "seen 40 min ago". Past
 * 30 minutes it is marked stale with its own icon, and past 24 hours it gets the dashed
 * outline. Old data is never styled as current.
 */
export function LastSeen({ at, by, now, byHand = false }: LastSeenProps) {
  const age = lastSeenAge(at, now);
  if (at === null || age === 'never') {
    return (
      <span className={cx(styles.seen, styles.seenOld)} data-age="never">
        not seen yet
      </span>
    );
  }
  const relative = formatRelative(at, now);
  const text = byHand ? (by ? `Recorded ${relative} by ${by}` : `recorded ${relative}`) : by ? `Seen ${relative} by ${by}'s browser` : `seen ${relative}`;
  return (
    <span className={cx(styles.seen, age === 'old' && styles.seenOld)} data-age={age}>
      {age !== 'fresh' && (
        <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
          <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <path d="M8 4.8V8l2 1.4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          {age === 'old' && <path d="M3 13 13 3" stroke="currentColor" strokeWidth="1.5" />}
        </svg>
      )}
      <time dateTime={at}>{text}</time>
    </span>
  );
}
