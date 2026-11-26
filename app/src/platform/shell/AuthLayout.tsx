/* The layout of the flows before Home: sign in, create a team, join (docs/ux/screens-access.md).
   No bottom bar and no sidebar: one centred column of 480 px with the logo above it. */
import type { ReactNode } from 'react';
import styles from './AuthLayout.module.css';

export type AuthLayoutProps = {
  /** The screen's one `<h1>`. */
  title: string;
  subtitle?: ReactNode;
  children: ReactNode;
  /** Links under the form, for example "Create a team". */
  footer?: ReactNode;
};

export function AuthLayout({ title, subtitle, children, footer }: AuthLayoutProps) {
  return (
    <div className={styles.page}>
      <main id="main" className={styles.column}>
        <div className={styles.brand}>
          <img className={styles.logo} src="/balto-logo.svg" alt="" width="56" height="56" />
          <span className={styles.wordmark}>Balto</span>
        </div>
        <div className={styles.card}>
          <header className={styles.header}>
            <h1 className={styles.title}>{title}</h1>
            {subtitle && <p className={styles.subtitle}>{subtitle}</p>}
          </header>
          {children}
        </div>
        {footer && <footer className={styles.footer}>{footer}</footer>}
      </main>
    </div>
  );
}
