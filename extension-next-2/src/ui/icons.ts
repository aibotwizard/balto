// Drawn icons (plan E4b.3): small inline drawings in the current colour, instead of text characters
// that every system draws differently. An icon beside a label is hidden from screen readers; an
// icon that stands alone sits in a button that carries the name.
const NS = 'http://www.w3.org/2000/svg';

const PATHS = {
  home: 'M3 11l9-8 9 8M5 10v10h14V10',
  inbox: 'M4 13l2-8h12l2 8M4 13v6h16v-6M4 13h5l1 2h4l1-2h5',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  chat: 'M4 5h16v11H10l-5 4v-4H4zM8 9h8M8 12h5',
  external: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
  panel: 'M3 5h18v14H3zM15 5v14',
  expand: 'M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7',
  down: 'M6 9l6 6 6-6',
  up: 'M6 15l6-6 6 6',
  right: 'M9 6l6 6-6 6',
  left: 'M15 6l-6 6 6 6',
  hide: 'M3 3l18 18M10 6.200A9 9 0 0 1 12 6c5 0 8.5 4 9.5 6a13 13 0 0 1-2.5 3.300M6.5 7.600A13 13 0 0 0 2.5 12c1 2 4.5 6 9.5 6 1.5 0 3-.4 4.2-1M10 10a3 3 0 0 0 4 4',
  eye: 'M2.5 12c1-2 4.5-6 9.5-6s8.5 4 9.5 6c-1 2-4.5 6-9.5 6s-8.5-4-9.5-6zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2',
  alarm: 'M12 5a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 9v4l2.5 2M4 5l3-3M20 5l-3-3',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  merge: 'M6 6v12M6 8c0 5 4 6 9 6M17 12a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM6 2a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM6 18a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  nobody: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21c0-4 3-6 7-6 1.5 0 2.8.3 4 .8M17 10.500a2.5 2.5 0 1 1 3.5 2.300c-.7.4-1 .9-1 1.700M19.5 18.500h.01',
  pencil: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
  half: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 3v18M12 7l5 2M12 12h8M12 17l5-2',
  draft: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
  tray: 'M12 3v9M8 8l4 4 4-4M4 14v6h16v-6M4 14h5l1 2h4l1-2h5',
  flag: 'M5 21V4M5 4h12l-2 4 2 4H5',
  swap: 'M4 8h14M14 4l4 4-4 4M20 16H6M10 12l-4 4 4 4',
  check: 'M5 12l5 5 9-10',
  list: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01',
  cross: 'M6 6l12 12M18 6L6 18',
  people: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21c0-4 3-6 7-6s7 2 7 6M16 3.500a4 4 0 0 1 0 7.500M18 15c2.5.5 4 2.3 4 6',
  folder: 'M3 6h6l2 2h10v11H3z',
  doc: 'M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h7',
  gear: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l5 5',
  undo: 'M4 9h10a6 6 0 0 1 0 12h-4M4 9l4-4M4 9l4 4',
  wheel: 'M12 3a9 9 0 1 0 9 9',
  bell: 'M6 16V11a6 6 0 1 1 12 0v5l2 2H4zM10 21h4',
  plus: 'M12 5v14M5 12h14',
  stop: 'M7 7h10v10H7z',
  branch: 'M6 3v12M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 9a9 9 0 0 1-9 9',
  send: 'M12 19V5M5 12l7-7 7 7',
} as const;

export type IconName = keyof typeof PATHS;

/** An icon of 16 px, or `size`. With a `label` it is announced; without one it is decoration. */
export function icon(name: IconName, options: { size?: number; label?: string } = {}): SVGSVGElement {
  const size = options.size ?? 16;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', name === 'more' || name === 'list' ? '2.6' : '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('class', `ic ic-${name}`);
  if (name === 'draft') svg.setAttribute('stroke-dasharray', '3 3.5');
  if (options.label) {
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', options.label);
  } else svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', PATHS[name]);
  svg.append(path);
  return svg;
}
