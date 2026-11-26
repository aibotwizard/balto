import { Avatar, HolderMark } from './Avatar';
import { cx } from './cx';
import { VisuallyHidden } from './VisuallyHidden';
import styles from './Chip.module.css';

export type Holder = {
  /** Who holds the MR, as the API decided it. */
  kind: 'author' | 'reviewers' | 'automation' | 'nobody' | 'none';
  /** First names of the people holding it, in the API's order. */
  names: string[];
  /** Member IDs in the same order as `names`. They keep each person's avatar tint stable. */
  ids?: string[];
};

export type HolderChipProps = {
  holder: Holder;
  /** The viewer is the holder: the chip reads "You". */
  you?: boolean | undefined;
};

/**
 * Whose move it is (foundations 7.4): an avatar and a first name, or one of the fixed
 * holders Pipeline, Nobody and You. With several holders it shows the first and "+1".
 */
export function HolderChip({ holder, you = false }: HolderChipProps) {
  if (holder.kind === 'automation') {
    return (
      <span className={styles.holder} data-holder="automation">
        <HolderMark kind="automation" />
        Pipeline
      </span>
    );
  }
  if (holder.kind === 'nobody') {
    return (
      <span className={cx(styles.holder, styles.holderNobody)} data-holder="nobody">
        <HolderMark kind="nobody" />
        Nobody
      </span>
    );
  }
  const first = holder.names[0];
  if (holder.kind === 'none' || first === undefined) {
    return (
      <span className={cx(styles.holder, styles.holderNone)} data-holder="none">
        <span aria-hidden="true">—</span>
        <VisuallyHidden>No holder</VisuallyHidden>
      </span>
    );
  }
  const others = holder.names.slice(1);
  return (
    <span className={styles.holder} data-holder={holder.kind}>
      <Avatar name={first} id={holder.ids?.[0] ?? first} />
      <span className={styles.holderName}>{you ? 'You' : first}</span>
      {others.length > 0 && (
        <span className={styles.holderMore}>
          <span aria-hidden="true">+{others.length}</span>
          <VisuallyHidden>and {others.join(', ')}</VisuallyHidden>
        </span>
      )}
    </span>
  );
}
