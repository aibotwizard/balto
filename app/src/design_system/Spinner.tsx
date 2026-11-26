import styles from './Spinner.module.css';

export type SpinnerProps = {
  /** Width and height in px. */
  size?: number;
  /** Text alternative. */
  label?: string;
};

/** The progress indicator while a request is running. The only thing that animates in a loop. */
export function Spinner({ size = 20, label = 'Loading' }: SpinnerProps) {
  return (
    <svg
      className={styles.spinner}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      role="img"
      aria-label={label}
      focusable="false"
    >
      <circle cx="12" cy="12" r="8" opacity=".25" />
      <path d="M12 4a8 8 0 0 1 8 8" />
    </svg>
  );
}
