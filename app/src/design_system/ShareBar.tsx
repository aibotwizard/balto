import type { ReactNode } from 'react';
import { cx } from './cx';
import styles from './ShareBar.module.css';

/** The kinds of holder, drawn with the same fills as the timeline (foundations 7.7). */
export type ShareKind = 'reviewer' | 'author' | 'automation' | 'nobody';

export type ShareSegment = {
  kind: ShareKind;
  label: string;
  /** The part of the whole, 0 to 1, as the API's numbers give it. */
  share: number;
  /** What stands beside the percentage: the working time behind it. */
  detail?: ReactNode;
};

export type ShareBarProps = {
  /** What the whole is, for a screen reader: "Where the time went". */
  label: string;
  segments: ShareSegment[];
};

const percent = (share: number): string => `${Math.round(share * 100)}%`;

/**
 * How a whole splits between the holders: one bar, and under it every part with its
 * name and number. The bar is decoration; the list carries the meaning, so colour is
 * never the only signal and "Nobody" is hatched.
 */
export function ShareBar({ label, segments }: ShareBarProps) {
  return (
    <div className={styles.share}>
      <div className={styles.bar} aria-hidden="true">
        {segments.filter((s) => s.share > 0).map((s) => (
          <span key={s.kind} className={styles[s.kind]} style={{ flexGrow: s.share }} />
        ))}
      </div>
      <ul className={styles.legend} role="list" aria-label={label}>
        {segments.map((s) => (
          <li key={s.kind} className={styles.part}>
            <span className={cx(styles.swatch, styles[s.kind])} aria-hidden="true" />
            <span className={styles.partLabel}>{s.label}</span>
            <span className={styles.partValue}>{percent(s.share)}</span>
            {s.detail !== undefined && <span className={styles.partDetail}>{s.detail}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
