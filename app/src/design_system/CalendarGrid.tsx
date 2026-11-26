/* Calendar grid (foundations 7.1): days with working time, time off and holidays.
   A list of days in Compact, a grid of weeks from Medium on. Each day is a button with a
   full spoken label. It shows what it is given: the kind of each day comes from the API. */
import { cx } from './cx';
import styles from './CalendarGrid.module.css';

export type CalendarDayKind = 'working' | 'part_time_off' | 'time_off' | 'holiday' | 'not_working';

export type CalendarGridDay = {
  /** "YYYY-MM-DD" in Bern time. */
  day: string;
  kind: CalendarDayKind;
  /** The day as shown in the list: "Tue 25". */
  dayLabel: string;
  /** What the day is: "9:00 to 17:00", "Time off", "Team holiday: Company day". */
  text: string;
  /** The whole day in words, read by a screen reader: "Tuesday 25 November, time off". */
  spoken: string;
  selected?: boolean;
};

export type CalendarGridProps = {
  days: CalendarGridDay[];
  /** Names the grid for screen readers, for example "November 2026". */
  label: string;
  /** Without it the days are plain text, not buttons. */
  onSelect?(day: string): void;
};

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** Monday is column 1. The date is read as a calendar day, so no time zone moves it. */
function column(day: string): number {
  const [y, m, d] = day.split('-').map(Number);
  const weekday = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1)).getUTCDay();
  return weekday === 0 ? 7 : weekday;
}

export function CalendarGrid({ days, label, onSelect }: CalendarGridProps) {
  return (
    <div className={styles.calendar}>
      <div className={styles.weekdays} aria-hidden="true">
        {WEEKDAYS.map((name) => (
          <span key={name}>{name}</span>
        ))}
      </div>
      <ol className={styles.days} aria-label={label}>
        {days.map((day, index) => {
          const content = (
            <>
              <span className={styles.dayLabel} aria-hidden="true">{day.dayLabel}</span>
              <span className={styles.text} aria-hidden="true">{day.text}</span>
            </>
          );
          return (
            <li
              key={day.day}
              className={cx(styles.day, styles[day.kind], day.selected && styles.selected)}
              style={index === 0 ? { gridColumnStart: column(day.day) } : undefined}
            >
              {onSelect ? (
                <button type="button" className={styles.button} aria-label={day.spoken} aria-pressed={day.selected ?? false} onClick={() => onSelect(day.day)}>
                  {content}
                </button>
              ) : (
                <span className={styles.button} aria-label={day.spoken} role="img">
                  {content}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
