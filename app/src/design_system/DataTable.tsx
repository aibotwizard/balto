import type { ReactNode, TableHTMLAttributes } from 'react';
import { cx } from './cx';
import { VisuallyHidden } from './VisuallyHidden';
import styles from './DataTable.module.css';

export type DataTableProps = {
  /** What the table holds, for a screen reader. Not shown. */
  caption: string;
  children: ReactNode;
} & TableHTMLAttributes<HTMLTableElement>;

/**
 * A table of numbers (foundations 3.2 and 5): dense rows, tabular figures, and its own frame
 * that scrolls sideways when the pane is too narrow, so the page never does.
 */
export function DataTable({ caption, className, children, ...rest }: DataTableProps) {
  return (
    <div className={styles.frame} tabIndex={0} role="group" aria-label={caption}>
      <table {...rest} className={cx(styles.table, className)}>
        <caption>
          <VisuallyHidden>{caption}</VisuallyHidden>
        </caption>
        {children}
      </table>
    </div>
  );
}
