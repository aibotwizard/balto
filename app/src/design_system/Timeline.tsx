import { formatMoment, formatWorkingMinutes, stateLabel } from './format';
import { VisuallyHidden } from './VisuallyHidden';
import styles from './Timeline.module.css';

export type TimelineInterval = {
  /** The MR state of the interval, for example "waiting_for_review". */
  state: string;
  /** Who held it, already worded by the API: "Ana", "Pipeline", "Nobody". */
  holderLabel: string;
  startedAt: string;
  /** Null while the interval is still open. */
  endedAt: string | null;
  /** The interval's duration in working minutes, from the API. */
  workingMinutes: number;
  /** The round of review. 0 or less when the interval belongs to no round. */
  round: number;
};

export type TimelineProps = {
  /** In the order they happened. */
  intervals: TimelineInterval[];
  /** The current time, for wording the wall-clock spans. */
  now?: Date;
};

const SEGMENT: Readonly<Record<string, string | undefined>> = {
  automated_checks: styles.automation,
  needs_reviewer: styles.nobody,
  waiting_for_review: styles.reviewer,
  awaiting_verification: styles.reviewer,
};

function segmentClass(state: string): string {
  return SEGMENT[state] ?? styles.author ?? '';
}

function duration(interval: TimelineInterval): string {
  const text = formatWorkingMinutes(interval.workingMinutes);
  return interval.endedAt === null ? `${text} so far` : text;
}

function span(interval: TimelineInterval, now: Date | undefined): string {
  const start = formatMoment(interval.startedAt, now);
  return interval.endedAt === null ? `${start} – now` : `${start} – ${formatMoment(interval.endedAt, now)}`;
}

/**
 * Who held the MR when (foundations 7.7): a bar of intervals where there is room, and a
 * table with the same rows, newest first, which is also what a screen reader gets.
 * Durations are working time. The component draws what the timeline engine derived.
 */
export function Timeline({ intervals, now }: TimelineProps) {
  if (intervals.length === 0) return null;
  const newestFirst = intervals.map((interval, index) => ({ interval, index })).reverse();

  return (
    <div className={styles.timeline}>
      <div className={styles.bar} aria-hidden="true">
        {intervals.map((interval, index) => (
          <span
            key={index}
            className={segmentClass(interval.state)}
            style={{ flexGrow: Math.max(interval.workingMinutes, 1) }}
            title={`${interval.holderLabel}: ${duration(interval)}`}
          />
        ))}
      </div>
      {/* The rows are laid out as a list, so the table roles are stated: some browsers drop
          them when a table element changes its display. */}
      <table className={styles.table} role="table">
        <caption>
          <VisuallyHidden>Who held the merge request, newest first. Durations are working time.</VisuallyHidden>
        </caption>
        <thead role="rowgroup">
          <tr role="row">
            <th scope="col" role="columnheader">Holder</th>
            <th scope="col" role="columnheader">State</th>
            <th scope="col" role="columnheader">Working time</th>
            <th scope="col" role="columnheader">From and to</th>
          </tr>
        </thead>
        <tbody role="rowgroup">
          {newestFirst.map(({ interval, index }) => (
            <tr key={index} role="row">
              <th scope="row" role="rowheader">
                <span className={`${styles.swatch ?? ''} ${segmentClass(interval.state)}`} aria-hidden="true" />
                {interval.holderLabel}
              </th>
              <td role="cell">
                {interval.round > 0 ? `Round ${interval.round} · ` : ''}
                {stateLabel(interval.state)}
              </td>
              <td role="cell" className={styles.duration}>{duration(interval)}</td>
              <td role="cell" className={styles.span}>{span(interval, now)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
