import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Avatar, HolderMark } from './Avatar';
import { Chip } from './Chip';
import { formatChangedLines, formatWorkingMinutes } from './format';
import { HolderChip, type HolderChipProps } from './HolderChip';
import { IconCheck, IconClose, IconProgress } from './icons';
import { LastSeen, lastSeenAge } from './LastSeen';
import { VisuallyHidden } from './VisuallyHidden';
import styles from './MrRow.module.css';

export type MrRowProps = {
  /** Where the row leads: the MR card. */
  to: string;
  title: string;
  /** The GitLab reference, for example "!124". */
  reference: string;
  project: string;
  /** The author's first name. */
  author: string;
  holder: HolderChipProps['holder'];
  /** The viewer is the holder. */
  you?: boolean;
  /** Working minutes the current holder has held the MR, from the API. */
  heldMinutes: number | null;
  /** Required, so a row can never hide how old its data is. Null when never observed. */
  lastSeenAt: string | null;
  pipeline: 'none' | 'running' | 'success' | 'failed';
  changedLines: number | null;
  draft?: boolean;
  agentAuthored?: boolean;
  jiraKey?: string | null;
  /** The state name or another short status after the holder, already worded. */
  status?: string;
  /** The one next action of the row, or a clock chip. It sits outside the link. */
  trailing?: ReactNode;
  /** The current time, for the last-seen stamp. */
  now?: Date;
};

const PIPELINE = {
  running: { text: 'pipeline running', Icon: IconProgress, className: styles.pipeRunning },
  success: { text: 'pipeline passed', Icon: IconCheck, className: styles.pipePassed },
  failed: { text: 'pipeline failed', Icon: IconClose, className: styles.pipeFailed },
} as const;

/**
 * One MR in a list (foundations 7.2). The whole row opens the MR card; the next action
 * is a separate control beside the link. Renders an `<li>`: put rows inside `<List>`.
 * The row shows what the API returned and decides nothing.
 */
export function MrRow({
  to,
  title,
  reference,
  project,
  author,
  holder,
  you,
  heldMinutes,
  lastSeenAt,
  pipeline,
  changedLines,
  draft,
  agentAuthored,
  jiraKey,
  status,
  trailing,
  now,
}: MrRowProps) {
  const firstHolder = holder.names[0];
  const pipe = pipeline === 'none' ? null : PIPELINE[pipeline];
  // Under 30 minutes a row shows no stamp (foundations 7.5).
  const showSeen = lastSeenAge(lastSeenAt, now) !== 'fresh';

  return (
    <li className={styles.row}>
      <span className={styles.lead}>
        {holder.kind === 'automation' || holder.kind === 'nobody' ? (
          <HolderMark kind={holder.kind} size="md" />
        ) : firstHolder !== undefined && holder.kind !== 'none' ? (
          <Avatar name={firstHolder} id={holder.ids?.[0] ?? firstHolder} size="md" />
        ) : (
          <Avatar name={author} id={author} size="md" />
        )}
      </span>

      <div className={styles.body}>
        <Link to={to} className={styles.link}>
          <span className={styles.title}>
            <span className={styles.reference}>
              <VisuallyHidden>Merge request </VisuallyHidden>
              {reference}
            </span>{' '}
            {title}
          </span>
        </Link>
        {(draft || agentAuthored) && (
          <span className={styles.flags}>
            {draft && <Chip>Draft</Chip>}
            {agentAuthored && <Chip>Agent</Chip>}
          </span>
        )}
        <span className={styles.meta}>
          <span>{author}</span>
          <span>{project}</span>
          {jiraKey && <span>{jiraKey}</span>}
          {changedLines !== null && <span>{formatChangedLines(changedLines)}</span>}
          {pipe && (
            <span className={pipe.className}>
              <pipe.Icon size={14} />
              {pipe.text}
            </span>
          )}
        </span>
      </div>

      <div className={styles.foot}>
        <HolderChip holder={holder} you={you} />
        {status && <span className={styles.status}>{status}</span>}
        {heldMinutes !== null && (
          <span className={styles.held} title="Working time">
            held {formatWorkingMinutes(heldMinutes)}
            <VisuallyHidden> of working time</VisuallyHidden>
          </span>
        )}
        {showSeen && <LastSeen at={lastSeenAt} now={now} />}
      </div>

      {trailing && <div className={styles.trailing}>{trailing}</div>}
    </li>
  );
}
