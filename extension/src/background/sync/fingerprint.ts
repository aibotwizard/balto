// The fingerprint of an observation, for "still the same" (UC-24 A8). It must equal the one the
// backend computes in backend/src/intake/intake.ts: the same canonical text, the same hash.
// api/fixtures/fingerprint-vector.json holds one observation and its value; both sides test it.
import type { MrObservation } from '../guard/guard.js';

/** Keys in code-point order, so that the same observation always gives the same text. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

/** The first 32 hex digits of the SHA-256 of what was observed. How it was read does not count. */
export async function fingerprintOf(observation: MrObservation): Promise<string> {
  const { trigger: _t, readerVersion: _r, gitlabVersion: _g, ...observed } = observation;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical(observed)));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
}

/** One MR, whatever its link's spelling. */
export const mrKey = (o: { projectPath: string; iid: number }) => `${o.projectPath.toLowerCase()}!${o.iid}`;
