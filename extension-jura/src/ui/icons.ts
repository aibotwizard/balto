// Drawn icons: small inline drawings in the current colour. An icon beside a label is hidden from
// screen readers; an icon that stands alone sits in a button that carries the name.
const NS = 'http://www.w3.org/2000/svg';

const PATHS = {
  agent: 'M4 5h16v11H10l-5 4v-4H4zM8 9h8M8 12h5',
  activity: 'M4 6h16M4 12h10M4 18h13',
  shield: 'M12 3l8 3v6c0 4.5-3.400 8-8 9-4.600-1-8-4.500-8-9V6z',
  gear: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  down: 'M6 9l6 6 6-6',
  right: 'M9 6l6 6-6 6',
  check: 'M5 12l5 5 9-10',
  cross: 'M6 6l12 12M18 6L6 18',
  plus: 'M12 5v14M5 12h14',
  stop: 'M7 7h10v10H7z',
  send: 'M12 19V5M5 12l7-7 7 7',
  wheel: 'M12 3a9 9 0 1 0 9 9',
  external: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
  issue: 'M5 4h14v16H5zM9 9h6M9 13h6',
  board: 'M4 5h16v14H4zM9.5 5v14M14.5 5v14',
  hand: 'M8 13V6a1.500 1.500 0 0 1 3 0v5M11 11V4.500a1.500 1.500 0 0 1 3 0V11M14 11V6a1.500 1.500 0 0 1 3 0v8a6 6 0 0 1-6 6h-1a6 6 0 0 1-5-2.700L3.500 15a1.500 1.500 0 0 1 2.500-1.700L8 15',
  mountain: 'M3 19l6-10 4 6 3-4 5 8z',
  download: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  key: 'M8 14a4 4 0 1 1 3.500-6H21v3h-2v3h-3v-3h-4.500A4 4 0 0 1 8 14z',
  back: 'M15 6l-6 6 6 6',
  lock: 'M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3',
  find: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  peaks: 'M2.500 19l6.500-11 4 6.500 3-4.500 5.500 9z',
  up: 'M12 19V5M5 12l7-7 7 7',
} as const;

export type IconName = keyof typeof PATHS;

export function icon(name: IconName, options: { size?: number; label?: string } = {}): SVGSVGElement {
  const size = options.size ?? 16;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', name === 'more' ? '2.6' : '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('class', `ic ic-${name}`);
  if (options.label) {
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', options.label);
  } else svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', PATHS[name]);
  svg.append(path);
  return svg;
}
