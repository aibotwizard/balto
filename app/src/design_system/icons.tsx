/* One outline set on a 24 px grid with a 1.5 px stroke (foundations, section 10).
   An icon that repeats a visible label is hidden from screen readers, which is the default.
   An icon that stands alone gets a `title`, which becomes its text alternative. */
import type { ReactElement, SVGProps } from 'react';

export type IconProps = Omit<SVGProps<SVGSVGElement>, 'children'> & {
  /** Rendered width and height in px. 20 in rows, 24 in navigation. */
  size?: number;
  /** Text alternative. Without it the icon is decorative. */
  title?: string;
};

export type IconComponent = (props: IconProps) => ReactElement;

function icon(path: string, strokeWidth = 1.5): IconComponent {
  return function Icon({ size = 20, title, ...rest }: IconProps) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        focusable="false"
        {...(title ? { role: 'img', 'aria-label': title } : { 'aria-hidden': true })}
        {...rest}
      >
        <path d={path} />
      </svg>
    );
  };
}

export const IconHome = icon('M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z');
export const IconMembers = icon(
  'M9 11a3.25 3.25 0 1 0 0-6.5A3.25 3.25 0 0 0 9 11zM3 19.5c0-3 2.7-5 6-5s6 2 6 5M16 11a3.25 3.25 0 0 0 0-6.5M21 19.5c0-2.3-1.4-4-3.8-4.7',
);
export const IconProjects = icon('M4 7a1 1 0 0 1 1-1h4.3l2 2.2H19a1 1 0 0 1 1 1V18a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z');
export const IconInsights = icon('M4 20h16M7 20v-6M12 20V5M17 20v-9');
export const IconTeam = icon(
  'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1',
);
export const IconSettings = icon('M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4');
export const IconMore = icon('M5 12h.01M12 12h.01M19 12h.01', 2.6);
export const IconBack = icon('M15 5l-7 7 7 7');
export const IconChevron = icon('M9 6l6 6-6 6');
export const IconChevronDown = icon('M6 9l6 6 6-6');
export const IconClose = icon('M6 6l12 12M18 6L6 18');
export const IconCheck = icon('M5 12.5l4.5 4.5L19 7.5');
export const IconExternal = icon('M14 5h5v5M19 5l-8 8M17 14v4a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1h4');
export const IconPipeline = icon(
  'M6 8.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM18 20.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM6 8.5V14a4 4 0 0 0 4 4h5.5',
);
export const IconProgress = icon('M12 4a8 8 0 1 0 8 8');
export const IconPerson = icon('M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM5 20c0-3.3 3-5.5 7-5.5s7 2.2 7 5.5');
export const IconSignOut = icon('M14 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 8l-4 4 4 4M6 12h9');
export const IconInfo = icon('M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5.5M12 7.6v.2');
export const IconWarning = icon('M12 4 2.8 19.5h18.4zM12 10v4.5M12 17v.2');
export const IconError = icon('M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7.5v5.5M12 16.2v.2');
export const IconOk = icon('M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8 12.3l2.8 2.8L16 9.5');
export const IconLock = icon('M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3');
export const IconSearch = icon('M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4');
export const IconFilter = icon('M4 6.5h16M7 12h10M10 17.5h4');
export const IconFlag = icon('M6 21V4M6 4.5h11l-2.3 3.5L17 11.5H6');
export const IconPause = icon('M9 5.5v13M15 5.5v13', 2);
export const IconCopy = icon('M9 9h10v11H9zM5 15V4h10');
export const IconPlus = icon('M12 5v14M5 12h14');
export const IconCalendar = icon('M5 6.5a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1V19a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1zM5 10h14M9 3.5v4M15 3.5v4');

/* The clock states of foundations 7.3. Each state has its own shape, so colour never
   carries the meaning alone. Drawn on a 16 px grid like the chips they sit in. */
export type ClockIconState = 'on_track' | 'half_used' | 'past_target' | 'committed' | 'paused' | 'held';

export function ClockIcon({ state, size = 16 }: { state: ClockIconState; size?: number }) {
  const ring = <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="1.6" />;
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      {state === 'on_track' && ring}
      {state === 'half_used' && (
        <>
          {ring}
          <path d="M8 2a6 6 0 0 1 0 12z" fill="currentColor" />
        </>
      )}
      {state === 'past_target' && (
        <>
          <circle cx="8" cy="8" r="7" fill="currentColor" />
          <path d="M8 4.2v4.6M8 11.4v.4" stroke="var(--color-late-bg)" strokeWidth="1.8" strokeLinecap="round" />
        </>
      )}
      {state === 'committed' && (
        <path d="M4 14V2.5h8l-1.6 3 1.6 3H4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      )}
      {state === 'paused' && (
        <path d="M5.5 3.5v9M10.5 3.5v9" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      )}
      {state === 'held' && (
        <>
          {ring}
          <path d="M3.5 12.5l9-9" stroke="currentColor" strokeWidth="1.6" />
        </>
      )}
    </svg>
  );
}
export const IconDownload = icon('M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14');
