// Which installation a page belongs to (UC-01, C4 section 4). It decides from what the page
// states about itself, never from the host name, because a self-hosted address can be anything.
//
// Chrome runs this function inside the page with scripting.executeScript, which sends only its
// source text. So it imports nothing and keeps every helper inside itself.

export type Detected = {
  kind: 'gitlab' | 'jira';
  /** Scheme, host, optional port and sub-path. No trailing slash, no page path. */
  base: string;
  version: string | null;
  /** GitLab only: the project the page belongs to, for example "payments/api". */
  projectPath: string | null;
  /** GitLab only: what kind of page this is, for example "projects:merge_requests:show". */
  pageType: string | null;
};

export function detectInstallation(page: Document = document, location: URL = new URL(window.location.href)): Detected | null {
  const meta = (selector: string, attribute = 'content'): string | null => page.querySelector(selector)?.getAttribute(attribute)?.trim() || null;
  const tidy = (address: string): string | null => {
    try {
      const url = new URL(address);
      if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
      return `${url.protocol}//${url.host}${url.pathname.replace(/\/+$/, '')}`;
    } catch {
      return null;
    }
  };
  if (location.protocol !== 'https:' && location.protocol !== 'http:') return null;

  // Jira states its name, version and base address in meta elements.
  const application = page.querySelector('meta[name="application-name"]');
  if (application && (application.getAttribute('data-name') === 'jira' || application.getAttribute('content') === 'JIRA')) {
    const stated = meta('meta[name="ajs-base-url"]');
    const contextPath = meta('meta[name="ajs-context-path"]') ?? '';
    const base = tidy(stated ?? `${location.origin}${contextPath}`);
    if (!base) return null;
    const version = application.getAttribute('data-version') || meta('meta[name="ajs-version-number"]');
    return { kind: 'jira', base, version: version || null, projectPath: null, pageType: null };
  }

  // GitLab states its name in og:site_name and the page's kind in body[data-page].
  const body = page.body;
  if (meta('meta[property="og:site_name"]') !== 'GitLab' || !body?.hasAttribute('data-page')) return null;
  const projectPath = body.getAttribute('data-project-full-path') || null;
  let root: string | null = null;
  // Its own assets live under <root>/assets/: the most direct statement of the sub-path.
  for (const link of Array.from(page.querySelectorAll('link[rel="stylesheet"][href], script[src]'))) {
    const ref = link.getAttribute('href') ?? link.getAttribute('src') ?? '';
    const match = /^(\/[^?#]*?)?\/assets\//.exec(ref);
    if (match) {
      root = match[1] ?? '';
      break;
    }
  }
  // Otherwise the path before the project's full path, as in <root>/<group>/<project>/-/merge_requests.
  if (root === null && projectPath) {
    const at = location.pathname.indexOf(`/${projectPath}/`);
    if (at >= 0) root = location.pathname.slice(0, at);
  }
  if (root === null) return null;
  const base = tidy(`${location.origin}${root}`);
  if (!base) return null;
  return { kind: 'gitlab', base, version: null, projectPath, pageType: body.getAttribute('data-page') || null };
}
