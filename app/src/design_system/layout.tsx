/* Surfaces and layout helpers: card, grouped list, page header, empty state, skeleton,
   stat tile, and the Stack and Inline spacing helpers. */
import type { CSSProperties, HTMLAttributes, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { cx } from './cx';
import { IconBack, IconChevron } from './icons';
import { VisuallyHidden } from './VisuallyHidden';
import styles from './layout.module.css';

/** A step of the spacing scale: 1 is 4 px, 2 is 8 px, 3 is 12 px, 4 is 16 px, 6 is 24 px, 8 is 32 px, 12 is 48 px. */
export type SpaceStep = 0 | 1 | 2 | 3 | 4 | 6 | 8 | 12;

function space(step: SpaceStep): string {
  return step === 0 ? '0px' : `var(--space-${step})`;
}

export type StackProps = {
  gap?: SpaceStep;
  children?: ReactNode;
} & HTMLAttributes<HTMLDivElement>;

/** Children under each other. */
export function Stack({ gap = 4, className, style, ...rest }: StackProps) {
  return <div {...rest} className={cx(styles.stack, className)} style={{ ...style, gap: space(gap) }} />;
}

export type InlineProps = {
  gap?: SpaceStep;
  align?: 'start' | 'center' | 'end' | 'baseline';
  justify?: 'start' | 'between' | 'end';
  /** Wrap to further lines when the row is full. On by default. */
  wrap?: boolean;
  children?: ReactNode;
} & HTMLAttributes<HTMLDivElement>;

const ALIGN = { start: 'flex-start', center: 'center', end: 'flex-end', baseline: 'baseline' } as const;
const JUSTIFY = { start: 'flex-start', between: 'space-between', end: 'flex-end' } as const;

/** Children beside each other. */
export function Inline({ gap = 2, align = 'center', justify = 'start', wrap = true, className, style, ...rest }: InlineProps) {
  const layout: CSSProperties = {
    gap: space(gap),
    alignItems: ALIGN[align],
    justifyContent: JUSTIFY[justify],
    flexWrap: wrap ? 'wrap' : 'nowrap',
  };
  return <div {...rest} className={cx(styles.inline, className)} style={{ ...style, ...layout }} />;
}

export type CardProps = {
  /** Without padding, for a card that holds a list or a table edge to edge. */
  flush?: boolean;
  children?: ReactNode;
} & HTMLAttributes<HTMLElement>;

/** Elevation level 1: a surface lighter than the page, a hairline border and a soft shadow. */
export function Card({ flush = false, className, ...rest }: CardProps) {
  return <section {...rest} className={cx(styles.card, flush && styles.flush, className)} />;
}

export type CardHeaderProps = {
  title: string;
  /** How many rows the card holds, shown as a quiet count after the title. */
  count?: number;
  action?: ReactNode;
};

export function CardHeader({ title, count, action }: CardHeaderProps) {
  return (
    <div className={styles.cardHeader}>
      <h2 className={styles.cardTitle}>
        {title}
        {count !== undefined && (
          <>
            {' '}
            <span className={styles.cardCount}>{count}</span>
          </>
        )}
      </h2>
      {action && <div className={styles.cardAction}>{action}</div>}
    </div>
  );
}

export type ListProps = {
  /** Draw the list as a card of its own. Off when it already sits in a flush card. */
  card?: boolean;
  children?: ReactNode;
} & HTMLAttributes<HTMLUListElement>;

/** Rows of one section in one surface, divided by hairlines. Holds `ListItem` and `MrRow`. */
export function List({ card = true, className, ...rest }: ListProps) {
  // Safari drops the list role when list-style is none; the role puts it back.
  return <ul role="list" {...rest} className={cx(styles.list, card && styles.listCard, className)} />;
}

export type ListItemProps = {
  /** Makes the whole row a link, with a chevron. */
  to?: string;
  leading?: ReactNode;
  trailing?: ReactNode;
  children?: ReactNode;
};

export function ListItem({ to, leading, trailing, children }: ListItemProps) {
  const content = (
    <>
      {leading && <span className={styles.itemLeading}>{leading}</span>}
      <span className={styles.itemBody}>{children}</span>
      {trailing && <span className={styles.itemTrailing}>{trailing}</span>}
    </>
  );
  return (
    <li className={styles.item}>
      {to ? (
        <Link to={to} className={cx(styles.itemRow, styles.itemLink)}>
          {content}
          <IconChevron size={16} className={styles.itemChevron} />
        </Link>
      ) : (
        <div className={styles.itemRow}>{content}</div>
      )}
    </li>
  );
}

export type PageHeaderProps = {
  title: string;
  subtitle?: ReactNode;
  /** The route of the screen above this one. Shows a Back link. */
  back?: string;
  actions?: ReactNode;
};

/** The page title: the one `<h1>` of a screen. */
export function PageHeader({ title, subtitle, back, actions }: PageHeaderProps) {
  return (
    <header className={styles.pageHeader}>
      {back && (
        <Link to={back} className={styles.back} aria-label="Back">
          <IconBack />
        </Link>
      )}
      <div className={styles.pageTitles}>
        <h1 className={styles.pageTitle}>{title}</h1>
        {subtitle && <p className={styles.pageSubtitle}>{subtitle}</p>}
      </div>
      {actions && <div className={styles.pageActions}>{actions}</div>}
    </header>
  );
}

export type EmptyStateProps = {
  /** One sentence saying what the empty list means. */
  title: string;
  children?: ReactNode;
  /** One action, when there is one. */
  action?: ReactNode;
};

export function EmptyState({ title, children, action }: EmptyStateProps) {
  return (
    <div className={styles.empty}>
      <p className={styles.emptyTitle}>{title}</p>
      {children && <div className={styles.emptyBody}>{children}</div>}
      {action && <div className={styles.emptyAction}>{action}</div>}
    </div>
  );
}

export type SkeletonProps = {
  /** Number of placeholder lines. */
  lines?: number;
};

/**
 * Loading, in the shape of the content. It appears only after 300 ms, so a fast answer
 * shows no skeleton at all, and it does not shimmer with reduced motion.
 */
export function Skeleton({ lines = 3 }: SkeletonProps) {
  const count = Math.max(1, Math.floor(lines));
  return (
    <div className={styles.skeleton} role="status">
      <VisuallyHidden>Loading</VisuallyHidden>
      {Array.from({ length: count }, (_, index) => (
        <span key={index} className={styles.skeletonLine} aria-hidden="true" />
      ))}
    </div>
  );
}

export type StatTileProps = {
  label: string;
  value: ReactNode;
  /** A line under the value: the unit, the period, or the health check that belongs to it. */
  sub?: ReactNode;
};

/** A number with its label. Numbers use tabular figures. */
export function StatTile({ label, value, sub }: StatTileProps) {
  return (
    <div className={styles.stat}>
      <span className={styles.statLabel}>{label}</span>
      <span className={styles.statValue}>{value}</span>
      {sub && <span className={styles.statSub}>{sub}</span>}
    </div>
  );
}

export type StatGridProps = { children?: ReactNode } & HTMLAttributes<HTMLDivElement>;

/** Stat tiles in one row of equal tiles, wrapping to further rows of the same width when the pane is narrow. */
export function StatGrid({ className, ...rest }: StatGridProps) {
  return <div {...rest} className={cx(styles.statGrid, className)} />;
}

export type Fact = { label: string; value: ReactNode };
export type FactsProps = { items: Fact[] };

/** Facts about one thing, each a small label over its value: the project, the author, the size of an MR. */
export function Facts({ items }: FactsProps) {
  return (
    <dl className={styles.facts}>
      {items.map((item) => (
        <div key={item.label} className={styles.fact}>
          <dt>{item.label}</dt>
          <dd>{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}
