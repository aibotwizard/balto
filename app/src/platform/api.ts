// Calls to Balto's app API. The types come from the contract (api/openapi.yaml);
// the session travels in a cookie the page cannot read.
import type { components } from '../api/api';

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

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/app${path}`, {
      method,
      credentials: 'same-origin',
      headers: { 'X-Balto-Client': 'web', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch {
    throw new ApiError(0, 'offline', OFFLINE);
  }
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const refusal = (data ?? {}) as Partial<Schemas['Refusal']>;
    throw new ApiError(response.status, refusal.error ?? 'unknown', refusal.message ?? 'Something went wrong. Try again.', refusal.field, refusal.retryAfterSeconds);
  }
  return data as T;
}

export const api = {
  get: <T>(path: string) => call<T>('GET', path),
  post: <T>(path: string, body: unknown = {}) => call<T>('POST', path, body),
  put: <T>(path: string, body: unknown) => call<T>('PUT', path, body),
  patch: <T>(path: string, body: unknown) => call<T>('PATCH', path, body),
  delete: <T>(path: string) => call<T>('DELETE', path),
};

/** The words to show for a failed call. */
export function messageOf(error: unknown): string {
  return error instanceof ApiError ? error.message : 'Something went wrong. Try again.';
}
