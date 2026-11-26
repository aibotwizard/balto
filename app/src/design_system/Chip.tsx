import type { ReactNode } from 'react';
import { cx } from './cx';
import styles from './Chip.module.css';

export type ChipTone = 'neutral' | 'info' | 'ok' | 'warn' | 'danger';

export type ChipProps = {
  tone?: ChipTone;
  /** Sits before the text. The text carries the meaning; the colour never does alone. */
  icon?: ReactNode;
  children: ReactNode;
};

/** A small label with text: a flag on an MR ("Draft", "Agent"), a state, a count. */
export function Chip({ tone = 'neutral', icon, children }: ChipProps) {
  return (
    <span className={cx(styles.chip, styles[tone], icon ? styles.withIcon : undefined)}>
      {icon}
      {children}
    </span>
  );
}
