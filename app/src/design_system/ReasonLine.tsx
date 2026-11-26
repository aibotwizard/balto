import type { ReactNode } from 'react';
import { IconInfo } from './icons';
import styles from './ReasonLine.module.css';

export type ReasonLineProps = { children: ReactNode };

/**
 * Why Balto did something (foundations 6): one sentence from the API, for example
 * "Ben: 0 reviews today, 3 this week". Shown wherever Balto picked a person or refused an
 * action. The icon is decoration; the sentence says everything.
 */
export function ReasonLine({ children }: ReasonLineProps) {
  return (
    <p className={styles.reason}>
      <IconInfo aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}
