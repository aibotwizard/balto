import { cx } from './cx';
import { formatWorkingMinutes, formatWorkingMinutesSpoken } from './format';
import { ClockIcon, type ClockIconState } from './icons';
import { VisuallyHidden } from './VisuallyHidden';
import styles from './Chip.module.css';

export type ClockState = ClockIconState;

export type ClockChipProps = {
  /**
   * Working minutes left on the target, as the API returned them. Negative when the
   * target has passed. Null when the MR has no clock ("Draft", "Checks running").
   */
  minutesLeft: number | null;
  /** The target in working minutes. With it the chip can show "half used". */
  targetMinutes?: number;
  /** The clock is paused, for example for time off. */
  paused?: boolean;
  /**
   * The words to show in place of the default: "Ana: by 15:00", "Paused: Ana is back Mon",
   * "Reminder held: last seen 2 h ago", or the plain text of an MR without a clock.
   */
  label?: string;
  /** The state as the API named it. When given it wins over what the numbers suggest. */
  state?: ClockState;
};

const TONE: Readonly<Record<ClockState, string | undefined>> = {
  on_track: styles.plain,
  half_used: styles.warn,
  past_target: styles.danger,
  committed: styles.info,
  paused: styles.dashed,
  held: styles.dashed,
};

function shownState(props: ClockChipProps): ClockState {
  if (props.state) return props.state;
  if (props.paused) return 'paused';
  const { minutesLeft, targetMinutes } = props;
  if (minutesLeft !== null && minutesLeft < 0) return 'past_target';
  if (minutesLeft !== null && targetMinutes !== undefined && targetMinutes > 0 && minutesLeft <= targetMinutes / 2) {
    return 'half_used';
  }
  return 'on_track';
}

/**
 * Time left on a target, or its state (foundations 7.3). The chip shows the value the
 * API returned and does not count down: only the server knows working hours, time off
 * and holidays. A clock is text, never only a ring, and it has a full spoken label.
 */
export function ClockChip(props: ClockChipProps) {
  const { minutesLeft, label } = props;
  const state = shownState(props);

  // No clock: plain text, or nothing.
  if (minutesLeft === null && state !== 'paused' && state !== 'held' && state !== 'committed') {
    return label ? <span className={styles.statusText}>{label}</span> : null;
  }

  let text: string;
  let spoken: string;
  if (label) {
    text = label;
    spoken = label;
  } else if (state === 'paused') {
    text = 'Paused';
    spoken = 'The clock is paused';
  } else if (state === 'held') {
    text = 'Reminder held';
    spoken = 'The reminder is held';
  } else if (minutesLeft === null) {
    text = 'Committed';
    spoken = 'Committed to a time';
  } else if (minutesLeft < 0) {
    text = `${formatWorkingMinutes(minutesLeft)} past target`;
    spoken = `${formatWorkingMinutesSpoken(minutesLeft)} of working time past the response target`;
  } else {
    text = `${formatWorkingMinutes(minutesLeft)} left`;
    spoken = `${formatWorkingMinutesSpoken(minutesLeft)} of working time left on the response target`;
  }

  return (
    <span className={cx(styles.chip, styles.withIcon, TONE[state])} data-state={state}>
      <ClockIcon state={state} />
      {spoken === text ? (
        text
      ) : (
        <>
          <span aria-hidden="true">{text}</span>
          <VisuallyHidden>{spoken}</VisuallyHidden>
        </>
      )}
    </span>
  );
}
