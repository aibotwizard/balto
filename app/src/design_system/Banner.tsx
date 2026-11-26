import type { ReactNode } from 'react';
import { cx } from './cx';
import { IconError, IconInfo, IconOk, IconWarning } from './icons';
import styles from './Banner.module.css';

export type BannerTone = 'info' | 'warn' | 'danger' | 'ok';

export type BannerProps = {
  tone: BannerTone;
  title?: string;
  children: ReactNode;
  /** One action, for example a "Retry" button. */
  action?: ReactNode;
};

const ICON = { info: IconInfo, warn: IconWarning, danger: IconError, ok: IconOk } as const;

/**
 * A condition that affects the whole screen (foundations 7.9). Each tone has its own
 * icon, so the colour is not the only signal. The text is announced when the banner
 * appears: politely, and at once for `danger`.
 */
export function Banner({ tone, title, children, action }: BannerProps) {
  const Icon = ICON[tone];
  return (
    <div className={cx(styles.banner, styles[tone])} role={tone === 'danger' ? 'alert' : 'status'}>
      <Icon className={styles.icon} />
      <div className={styles.text}>
        {title && <strong className={styles.title}>{title}</strong>}
        <span>{children}</span>
      </div>
      {action && <div className={styles.action}>{action}</div>}
    </div>
  );
}
