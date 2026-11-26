import { NavLink } from 'react-router-dom';
import styles from './Tabs.module.css';

export type TabItem = {
  to: string;
  label: string;
  count?: number;
  /** Match the address exactly (the default) or also the addresses under it. */
  end?: boolean;
};

export type TabsProps = {
  tabs: TabItem[];
  /** Names the group for screen readers. */
  label?: string;
};

/**
 * Two to four views of one screen, each with its own address. They are links, so Back,
 * Reload and a shared link keep the selected view; the current one carries aria-current.
 */
export function Tabs({ tabs, label = 'Views' }: TabsProps) {
  return (
    <nav className={styles.tabs} aria-label={label}>
      {tabs.map((tab) => (
        <NavLink key={tab.to} to={tab.to} end={tab.end ?? true} className={styles.tab}>
          {tab.label}
          {tab.count !== undefined && <span className={styles.count}>{tab.count}</span>}
        </NavLink>
      ))}
    </nav>
  );
}
