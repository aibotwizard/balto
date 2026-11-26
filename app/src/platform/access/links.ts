// The team's links: a join link `<address>/join/<teamId>#<secret>` and a device link
// `<address>/device/<teamId>#<secret>`. The secret travels in the fragment, which the browser
// never sends to a server; the page reads it once and takes it out of the address bar.
import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

export type TeamLink = { kind: 'join' | 'device'; teamId: string; secret: string };

/** The parts of a pasted link, or why it is not one Balto can open here. */
export function parseTeamLink(text: string, origin: string): TeamLink | { problem: 'not_a_link' | 'other_address' } {
  let url: URL;
  try {
    url = new URL(text.trim(), origin);
  } catch {
    return { problem: 'not_a_link' };
  }
  const match = /^\/(join|device)\/([^/]+)\/?$/.exec(url.pathname);
  const secret = url.hash.slice(1);
  if (!match || !match[2] || secret === '') return { problem: 'not_a_link' };
  if (url.origin !== origin) return { problem: 'other_address' };
  let teamId: string;
  try {
    teamId = decodeURIComponent(match[2]);
  } catch {
    return { problem: 'not_a_link' };
  }
  return { kind: match[1] === 'device' ? 'device' : 'join', teamId, secret };
}

/** The path, with the secret in its fragment, of a link inside this app. */
export function linkPath({ kind, teamId, secret }: TeamLink): string {
  return `/${kind}/${encodeURIComponent(teamId)}#${secret}`;
}

/** The join link as this device saves it. */
export function joinLinkFor(origin: string, teamId: string, secret: string): string {
  return `${origin}/join/${encodeURIComponent(teamId)}#${secret}`;
}

// Read once per page load: after the fragment is taken out of the address bar, a screen that is
// drawn again still has its secret. A reload loses it on purpose.
const secrets = new Map<string, string>();

/** The secret in the address's fragment. The fragment leaves the address bar at once. */
export function useLinkSecret(): string | null {
  const location = useLocation();
  const navigate = useNavigate();
  const fragment = location.hash.startsWith('#') ? location.hash.slice(1).trim() : '';
  if (fragment !== '') secrets.set(location.pathname, fragment);
  useEffect(() => {
    if (location.hash === '') return;
    navigate({ pathname: location.pathname, search: location.search }, { replace: true, state: location.state as unknown });
  }, [location.hash, location.pathname, location.search, location.state, navigate]);
  return secrets.get(location.pathname) ?? null;
}

/** For tests: forget the secrets read so far. */
export function resetLinkSecrets(): void {
  secrets.clear();
}
