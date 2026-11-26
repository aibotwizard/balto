import { useEffect, useId, useRef } from 'react';
import type { KeyboardEvent, MouseEvent, ReactNode, SyntheticEvent } from 'react';
import styles from './Sheet.module.css';

export type SheetProps = {
  open: boolean;
  /** Asked for by Escape, by a press on the scrim, or by the browser's own dismissal. */
  onClose(): void;
  title: string;
  children: ReactNode;
  /** The buttons: the primary one and Cancel. Pinned at the bottom, above the safe area. */
  footer?: ReactNode;
};

/**
 * A short task over the current screen (foundations 7.8): a bottom sheet in Compact and
 * a centred dialog of at most 480 px from Medium on. It is a modal `<dialog>`, so the
 * browser moves focus inside, keeps it there and returns it to the control that opened
 * the sheet. A sheet never opens another sheet: replace its content for a second step.
 */
export function Sheet({ open, onClose, title, children, footer }: SheetProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
    } else if (!open && dialog.open) {
      if (typeof dialog.close === 'function') dialog.close();
      else dialog.removeAttribute('open');
    }
  }, [open]);

  // The parent owns `open`. Escape asks the parent to close; the dialog does not close itself.
  function handleCancel(event: SyntheticEvent<HTMLDialogElement>) {
    event.preventDefault();
    onClose();
  }
  function handleKeyDown(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.key === 'Escape' && !event.defaultPrevented) {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    }
  }
  // A press on the scrim lands on the dialog element itself, outside the panel.
  function handleClick(event: MouseEvent<HTMLDialogElement>) {
    if (event.target === event.currentTarget) onClose();
  }

  // The browser closed the dialog by itself, for example through a form with method="dialog".
  function handleNativeClose() {
    if (open) onClose();
  }

  return (
    <dialog
      ref={ref}
      className={styles.sheet}
      aria-labelledby={titleId}
      onCancel={handleCancel}
      onClose={handleNativeClose}
      onKeyDown={handleKeyDown}
      onClick={handleClick}
    >
      {open && (
        <div className={styles.panel}>
          <h2 className={styles.title} id={titleId}>
            {title}
          </h2>
          <div className={styles.content}>{children}</div>
          {footer && <div className={styles.footer}>{footer}</div>}
        </div>
      )}
    </dialog>
  );
}
