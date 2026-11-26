// Base addresses of the team's self-hosted GitLab and Jira (UC-01, C4 section 4). Pure.

/** Scheme, host, optional port, optional sub-path. No trailing slash, no page path. */
export type BaseAddress = string;
export type AddressError = { error: 'malformed' | 'no_scheme' | 'has_page_path' };

// First path segments that belong to a page of GitLab or Jira, not to an installation's sub-path.
const PAGE_SEGMENTS = new Set([
  'dashboard', 'users', 'explore', 'projects', 'groups', 'admin', 'help', 'search', 'profile',
  'browse', 'secure', 'issues', 'login', 'login.jsp', 'plugins', 'rest', 'api', '-',
]);

/** One normal form, so that two spellings of one address compare equal. */
export function normaliseBaseAddress(input: string): BaseAddress | AddressError {
  const text = input.trim();
  if (text === '') return { error: 'malformed' };
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) return { error: 'no_scheme' };
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return { error: 'malformed' };
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return { error: 'malformed' };
  if (url.username !== '' || url.password !== '' || url.hostname === '') return { error: 'malformed' };
  if (url.search !== '' || url.hash !== '') return { error: 'has_page_path' };

  const segments = url.pathname.split('/').filter((s) => s !== '');
  const looksLikeAPage =
    segments.length > 2 ||
    segments.some((s) => PAGE_SEGMENTS.has(s.toLowerCase())) ||
    /\.[a-z]{2,5}$/i.test(segments[segments.length - 1] ?? '');
  if (looksLikeAPage) return { error: 'has_page_path' };

  // URL already lower-cases the host and drops a default port.
  const path = segments.length > 0 ? `/${segments.join('/')}` : '';
  return `${url.protocol}//${url.host}${path}`;
}

export function isUnprotected(address: BaseAddress): boolean {
  return address.startsWith('http://');
}

/** True when the link lies under the base address: same origin, and the path at or below the sub-path. */
export function isUnder(base: BaseAddress, link: string): boolean {
  return link === base || link.startsWith(`${base}/`);
}

/** The project path out of a pasted GitLab address, for example "payments/api". */
export function projectPathFromUrl(base: BaseAddress, link: string): string | null {
  if (!isUnder(base, link.trim())) return null;
  const rest = link.trim().slice(base.length + 1).split(/[?#]/)[0] ?? '';
  const path = rest.split('/-/')[0]?.replace(/\/+$/, '') ?? '';
  return normaliseProjectPath(path);
}

export function normaliseProjectPath(input: string): string | null {
  const path = input.trim().replace(/^\/+|\/+$/g, '');
  return /^[\w.-]+(\/[\w.-]+)+$/.test(path) ? path : null;
}
