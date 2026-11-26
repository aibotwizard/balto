import { cx } from './cx';
import { useState } from 'react';
import styles from './Avatar.module.css';

export type AvatarProps = {
  name: string;
  /** The member's ID. It picks the tint, so a member keeps one tint everywhere. */
  id: string;
  size?: 'sm' | 'md' | 'lg';
  /** The member's own picture, served by Balto (`Member.avatarUrl`). Initials stand in until it loads, and when it fails. */
  src?: string | null | undefined;
};

const TINTS = 5;

/** One of the five tints, always the same for the same ID. A tint never means a state. */
export function avatarTint(id: string): 1 | 2 | 3 | 4 | 5 {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) {
    hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  }
  return ((hash % TINTS) + 1) as 1 | 2 | 3 | 4 | 5;
}

export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const first = words[0];
  if (!first) return '?';
  const last = words.length > 1 ? words[words.length - 1] : undefined;
  const letters = [...first][0] ?? '';
  const second = last ? ([...last][0] ?? '') : '';
  return (letters + second).toUpperCase();
}

/**
 * Initials on a tint, or the picture the member gave Balto. Decorative: the name always stands
 * next to it, so the avatar is hidden from screen readers. Balto does not fetch pictures from GitLab.
 */
export function Avatar({ name, id, size = 'sm', src }: AvatarProps) {
  const [failed, setFailed] = useState<string | null>(null);
  const picture = src && failed !== src ? src : null;
  return (
    <span className={cx(styles.avatar, size === 'md' && styles.md, size === 'lg' && styles.lg)} data-tint={avatarTint(id)} aria-hidden="true">
      {picture ? <img className={styles.picture} src={picture} alt="" loading="lazy" decoding="async" onError={() => setFailed(picture)} /> : initials(name)}
    </span>
  );
}

export type HolderMarkProps = { kind: 'automation' | 'nobody'; size?: 'sm' | 'md' };

/** The marks of the two holders that are not people: the pipeline and "Nobody". */
export function HolderMark({ kind, size = 'sm' }: HolderMarkProps) {
  return (
    <span className={cx(styles.avatar, size === 'md' && styles.md, kind === 'nobody' && styles.nobody)} aria-hidden="true">
      {kind === 'nobody' ? (
        '?'
      ) : (
        <svg viewBox="0 0 24 24" width="60%" height="60%" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M6 8.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM18 20.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM6 8.5V14a4 4 0 0 0 4 4h5.5" />
        </svg>
      )}
    </span>
  );
}
