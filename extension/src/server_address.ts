// The address of the Balto server this browser talks to (ROADMAP R13). Balto is self-hosted, so
// nothing is built in (AGENTS.md rule 21): the member types the address in the popup, and it is
// tidied like the GitLab address (detect.ts): scheme, host, optional port and sub-path, no
// trailing slash. The popup and the background both check it; the background never trusts the
// popup's word.

export type ServerAddress =
  | {
      ok: true;
      /** For example "https://balto.company.internal" or "https://tools.company.internal/balto". */
      base: string;
      /** http:// to a host other than this computer: the token would travel unprotected. */
      unprotected: boolean;
    }
  | { ok: false; message: string };

export const SERVER_ADDRESS_EXAMPLE = 'https://balto.company.internal';

/** The same words as for an unprotected GitLab address (UC-01 E4), naming the token. */
export const UNPROTECTED_SERVER = 'This address is not protected. Your token and MR titles would travel unprotected.';

const MALFORMED = `Type Balto's address, for example ${SERVER_ADDRESS_EXAMPLE}.`;
const HAS_PAGE = `Type Balto's address without a page, for example ${SERVER_ADDRESS_EXAMPLE}.`;

/** This computer: what goes there does not cross a network. */
function isLoopback(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '[::1]' || /^127(\.\d{1,3}){3}$/.test(hostname);
}

export function normaliseServerAddress(input: string): ServerAddress {
  const text = input.trim();
  if (text === '') return { ok: false, message: MALFORMED };
  // "balto.company.internal" means https; http has to be typed.
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return { ok: false, message: MALFORMED };
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return { ok: false, message: MALFORMED };
  if (url.username !== '' || url.password !== '' || url.hostname === '') return { ok: false, message: MALFORMED };
  if (url.search !== '' || url.hash !== '') return { ok: false, message: HAS_PAGE };
  // URL already lower-cases the host and drops a default port.
  const path = url.pathname.split('/').filter((s) => s !== '');
  const base = `${url.protocol}//${url.host}${path.length > 0 ? `/${path.join('/')}` : ''}`;
  return { ok: true, base, unprotected: url.protocol === 'http:' && !isLoopback(url.hostname) };
}

/** What Chrome is asked for, and what the background checks it holds: exactly `base + "/*"`. */
export function serverPattern(base: string): string {
  return `${base}/*`;
}
