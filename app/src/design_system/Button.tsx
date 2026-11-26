import type { ButtonHTMLAttributes, MouseEvent, ReactNode, Ref } from 'react';
import { Link, type LinkProps } from 'react-router-dom';
import { cx } from './cx';
import { Spinner } from './Spinner';
import styles from './Button.module.css';

export type ButtonVariant = 'primary' | 'secondary' | 'quiet' | 'danger';
export type ButtonSize = 'md' | 'sm';

export type ButtonProps = {
  /** primary: filled. secondary: tonal, the default. quiet: text only. danger: for a destructive action. */
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** A request is running: the button shows progress, keeps focus and ignores presses. */
  busy?: boolean;
  fullWidth?: boolean;
  ref?: Ref<HTMLButtonElement>;
} & ButtonHTMLAttributes<HTMLButtonElement>;

function classes(variant: ButtonVariant, size: ButtonSize, fullWidth: boolean | undefined, extra?: string): string {
  return cx(styles.button, styles[variant], size === 'sm' && styles.sm, fullWidth && styles.fullWidth, extra);
}

export function Button({
  variant = 'secondary',
  size = 'md',
  busy = false,
  fullWidth,
  className,
  children,
  onClick,
  ...rest
}: ButtonProps) {
  function handleClick(event: MouseEvent<HTMLButtonElement>) {
    if (busy) {
      // Also stops a submit button from sending its form a second time.
      event.preventDefault();
      return;
    }
    onClick?.(event);
  }
  return (
    <button
      {...rest}
      className={classes(variant, size, fullWidth, className)}
      onClick={handleClick}
      aria-busy={busy || undefined}
      aria-disabled={busy || rest['aria-disabled'] || undefined}
      data-busy={busy || undefined}
    >
      {busy && <Spinner size={16} label="In progress" />}
      {children}
    </button>
  );
}

export type ButtonLinkProps = {
  to: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  children?: ReactNode;
} & Omit<LinkProps, 'to'>;

/** A router link with the look of a button. */
export function ButtonLink({ variant = 'secondary', size = 'md', fullWidth, className, ...rest }: ButtonLinkProps) {
  return <Link {...rest} className={classes(variant, size, fullWidth, className)} />;
}

export type ButtonAnchorProps = {
  /** An address outside Balto, for example the MR in GitLab. It opens in a new tab, unless it is a download. */
  href: string;
  /** The address is a file to save: the browser downloads it and the tab stays where it is. */
  download?: boolean;
  /** The accessible name, when it says more than the visible words. It must start with them. */
  label?: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  children?: ReactNode;
};

/** A link out of Balto with the look of a button: "Review in GitLab", or a file to download. */
export function ButtonAnchor({ href, download, label, variant = 'secondary', size = 'md', fullWidth, children }: ButtonAnchorProps) {
  return (
    <a
      href={href}
      {...(download ? { download: true } : { target: '_blank', rel: 'noreferrer' })}
      {...(label ? { 'aria-label': label } : {})}
      className={classes(variant, size, fullWidth)}
    >
      {children}
    </a>
  );
}
