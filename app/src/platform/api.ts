// Calls to Balto's app API. The types come from the contract (api/openapi.yaml).
// A member call carries the member token of the team this tab has open (teams_store.ts).
// When the server refuses that token, the team is forgotten on this device and whoever
// listens (the session) is told, so the person lands on /start. No React here.
import type { components } from '../api/api';
import { activeTeam, findTeam, forgetTeam } from './teams_store';

export type Schemas = components['schemas'];

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly field?: string,
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
  }
}

const OFFLINE = 'You are offline, or Balto cannot be reached. Try again in a moment.';

type TokenRefused = (teamId: string) => void;
const refusedListeners = new Set<TokenRefused>();

/** Called with the team's ID after the server refused its member token and the team was forgotten. */
export function onTokenRefused(listener: TokenRefused): () => void {
  refusedListeners.add(listener);
  return () => {
    refusedListeners.delete(listener);
  };
}

type Auth = { kind: 'member'; teamId?: string } | { kind: 'anonymous' };

async function call<T>(auth: Auth, method: string, path: string, body?: unknown): Promise<T> {
  // Read at each call: the tab may have opened another team since the last one.
  const team = auth.kind === 'anonymous' ? undefined : auth.teamId ? findTeam(auth.teamId) : activeTeam();
  if (auth.kind === 'member' && !team) throw new ApiError(401, 'no_team', 'Open a team first.');
  const token = team?.memberToken;
  const teamId = team?.teamId;
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let response: Response;
  try {
    response = await fetch(`/api/app${path}`, {
      method,
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch {
    throw new ApiError(0, 'offline', OFFLINE);
  }
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const refusal = (data ?? {}) as Partial<Schemas['Refusal']>;
    if (response.status === 401 && token && teamId) {
      // Unless the device got a new token for the team meanwhile. Another tab may have forgotten it already.
      const saved = findTeam(teamId);
      if (!saved || saved.memberToken === token) {
        if (saved) forgetTeam(teamId);
        for (const listener of [...refusedListeners]) listener(teamId);
      }
    }
    throw new ApiError(response.status, refusal.error ?? 'unknown', refusal.message ?? 'Something went wrong. Try again.', refusal.field, refusal.retryAfterSeconds);
  }
  return data as T;
}

function client(auth: Auth) {
  return {
    get: <T>(path: string) => call<T>(auth, 'GET', path),
    post: <T>(path: string, body: unknown = {}) => call<T>(auth, 'POST', path, body),
    put: <T>(path: string, body: unknown) => call<T>(auth, 'PUT', path, body),
    patch: <T>(path: string, body: unknown) => call<T>(auth, 'PATCH', path, body),
    delete: <T>(path: string) => call<T>(auth, 'DELETE', path),
  };
}

/** Calls as the member of the team this tab has open. */
export const api = client({ kind: 'member' });

/** Calls as the member of a named team on this device, whichever team the tab has open. */
export const apiFor = (teamId: string) => client({ kind: 'member', teamId });

/** Calls without a token: creating a team, the join preview, joining and a device link. */
export const anonymous = client({ kind: 'anonymous' });

/** The words to show for a failed call. */
export function messageOf(error: unknown): string {
  return error instanceof ApiError ? error.message : 'Something went wrong. Try again.';
}
