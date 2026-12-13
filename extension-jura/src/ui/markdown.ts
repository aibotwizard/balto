// Claude's text, drawn safely (JA-03.6, JR-10): headings, lists, tables, code and emphasis are built
// as elements, and every piece of text goes in as text, never as markup. A link is a link only when it
// points to your Jira; an issue key of a project in scope links to the issue.
import { h, outLink } from './dom';

export type Links = {
  /** The address of your Jira, or null. */
  jira: string | null;
  /** The address of an issue whose project is in scope, or null. */
  issue(key: string): string | null;
};

const KEY = /\b([A-Z][A-Z0-9_]{0,49}-[1-9][0-9]{0,9})\b/g;

/** A link only to your Jira (JR-10). */
export function safeHref(href: string, links: Links): string | null {
  if (!links.jira) return null;
  let u: URL;
  try {
    u = new URL(href);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  return u.href === links.jira || u.href.startsWith(`${links.jira}/`) ? u.href : null;
}

/** Plain text with issue keys and Jira addresses as links. */
function linked(text: string, links: Links): Node[] {
  const out: Node[] = [];
  const parts = text.split(/(https?:\/\/[^\s<>()]+)/g);
  parts.forEach((part, i) => {
    if (i % 2 === 1) {
      const href = safeHref(part, links);
      out.push(href ? outLink(href, {}, part) : document.createTextNode(part));
      return;
    }
    let last = 0;
    for (const m of part.matchAll(KEY)) {
      const key = m[1] ?? '';
      const href = links.issue(key);
      if (!href) continue;
      if (m.index > last) out.push(document.createTextNode(part.slice(last, m.index)));
      out.push(outLink(href, { class: 'key' }, key));
      last = m.index + key.length;
    }
    if (last < part.length) out.push(document.createTextNode(part.slice(last)));
  });
  return out;
}

/** Inline: `code`, **strong**, *em* or _em_, [text](url). */
export function inline(text: string, links: Links): Node[] {
  const out: Node[] = [];
  const re = /`([^`]+)`|\*\*([^*]+)\*\*|(?<![\w*])\*([^*\s][^*]*)\*(?!\*)|(?<!\w)_([^_\s][^_]*)_(?!\w)|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > last) out.push(...linked(text.slice(last, m.index), links));
    if (m[1] !== undefined) out.push(h('code', {}, m[1]));
    else if (m[2] !== undefined) out.push(h('strong', {}, ...inline(m[2], links)));
    else if (m[3] !== undefined || m[4] !== undefined) out.push(h('em', {}, ...inline(m[3] ?? m[4] ?? '', links)));
    else {
      const href = safeHref(m[6] ?? '', links);
      out.push(href ? outLink(href, {}, m[5] ?? '') : document.createTextNode(`${m[5] ?? ''} (${m[6] ?? ''})`));
    }
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(...linked(text.slice(last), links));
  return out;
}

const cells = (row: string): string[] => row.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
const isRule = (row: string): boolean => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(row);

export function markdown(text: string, links: Links): HTMLElement {
  const root = h('div', { class: 'md' });
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  let i = 0;
  let para: string[] = [];
  const flush = () => {
    if (para.length) root.append(h('p', {}, ...inline(para.join('\n'), links)));
    para = [];
  };
  while (i < lines.length) {
    const line = lines[i] ?? '';
    const fence = /^\s*```/.exec(line);
    if (fence) {
      flush();
      const code: string[] = [];
      i += 1;
      while (i < lines.length && !/^\s*```/.test(lines[i] ?? '')) code.push(lines[i++] ?? '');
      i += 1;
      root.append(h('pre', {}, h('code', {}, code.join('\n'))));
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      flush();
      root.append(h((heading[1] ?? '').length <= 2 ? 'h4' : 'h5', {}, ...inline(heading[2] ?? '', links)));
      i += 1;
      continue;
    }
    if (/^\s*\|/.test(line) && isRule(lines[i + 1] ?? '')) {
      flush();
      const head = cells(line);
      i += 2;
      const body: string[][] = [];
      while (i < lines.length && /^\s*\|/.test(lines[i] ?? '')) body.push(cells(lines[i++] ?? ''));
      root.append(h('div', { class: 'md-table' }, h('table', {}, h('thead', {}, h('tr', {}, ...head.map((c) => h('th', {}, ...inline(c, links))))), h('tbody', {}, ...body.map((r) => h('tr', {}, ...r.map((c) => h('td', {}, ...inline(c, links)))))))));
      continue;
    }
    const bullet = /^\s*([-*+]|\d+[.)])\s+/.exec(line);
    if (bullet) {
      flush();
      const ordered = /\d/.test(bullet[1] ?? '');
      const items: string[] = [];
      while (i < lines.length) {
        const m = /^\s*([-*+]|\d+[.)])\s+(.*)$/.exec(lines[i] ?? '');
        if (m && /\d/.test(m[1] ?? '') === ordered) items.push(m[2] ?? '');
        else if (items.length && /^\s{2,}\S/.test(lines[i] ?? '')) items[items.length - 1] += `\n${(lines[i] ?? '').trim()}`;
        else break;
        i += 1;
      }
      root.append(h(ordered ? 'ol' : 'ul', {}, ...items.map((t) => h('li', {}, ...inline(t, links)))));
      continue;
    }
    if (!line.trim()) flush();
    else para.push(line);
    i += 1;
  }
  flush();
  return root;
}
