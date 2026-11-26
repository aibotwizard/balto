// Limits per network address (UC-02 E9): code requests, wrong codes, and requests made without a
// session or a token. Kept in the memory of each instance of the `api` function, which has at most
// two, so a refusal costs no database read and nothing is stored. It stops a script, not a person.
import type { Request } from 'express';
import { Refused } from '../core/ports';

export type ThrottleKind = 'code_request' | 'wrong_code' | 'anonymous';

const LIMITS: Record<ThrottleKind, { max: number; windowMs: number }> = {
  code_request: { max: 10, windowMs: 60 * 60_000 },
  wrong_code: { max: 20, windowMs: 60 * 60_000 },
  anonymous: { max: 60, windowMs: 60_000 },
};
/** Enough for any real day; past it the counts start over rather than use up the instance's memory. */
const MAX_KEYS = 20_000;

export const TOO_MANY_TRIES_MESSAGE = 'Too many tries. Wait a few minutes, or sign in another way.';

export class Throttle {
  private readonly windows = new Map<string, { startedAt: number; count: number }>();

  /** `enabled` false: nothing is ever refused (the dev server, where every test comes from 127.0.0.1). */
  constructor(private readonly now: () => Date, private readonly enabled: boolean) {}

  /** Refuses when the network address has used up this kind of request. Counts nothing. */
  check(kind: ThrottleKind, network: string): void {
    if (!this.enabled) return;
    const window = this.current(kind, network);
    if (window && window.count >= LIMITS[kind].max) {
      const wait = Math.max(1, Math.ceil((window.startedAt + LIMITS[kind].windowMs - this.now().getTime()) / 1000));
      throw new Refused(429, 'too_many_tries', TOO_MANY_TRIES_MESSAGE, { retryAfterSeconds: wait });
    }
  }

  /** Counts one request of this kind. */
  count(kind: ThrottleKind, network: string): void {
    if (!this.enabled) return;
    const window = this.current(kind, network);
    if (window) {
      window.count += 1;
      return;
    }
    if (this.windows.size >= MAX_KEYS) this.windows.clear();
    this.windows.set(`${kind} ${network}`, { startedAt: this.now().getTime(), count: 1 });
  }

  /** Refuses when used up, otherwise counts. */
  take(kind: ThrottleKind, network: string): void {
    this.check(kind, network);
    this.count(kind, network);
  }

  private current(kind: ThrottleKind, network: string) {
    const window = this.windows.get(`${kind} ${network}`);
    return window && this.now().getTime() - window.startedAt < LIMITS[kind].windowMs ? window : undefined;
  }
}

/**
 * The client's network address. Behind Firebase Hosting its CDN hands it on in `Fastly-Client-IP`.
 * Without it, the last entry of X-Forwarded-For, which Google's front end adds; the entries before
 * it are the client's own word and are never used. A caller who skips Hosting and calls the
 * function's own address can set `Fastly-Client-IP` itself: the limits per address and per day
 * (UC-02 E3, E8), which are kept in the database, still hold for it.
 * An IPv6 address counts by its /64, the block one connection is usually given.
 */
export function networkOf(req: Request): string {
  const fastly = header(req, 'fastly-client-ip');
  const forwarded = header(req, 'x-forwarded-for')?.split(',').pop();
  const address = (fastly ?? forwarded ?? req.socket.remoteAddress ?? 'unknown').trim().toLowerCase().replace(/^::ffff:/, '');
  if (!address.includes(':')) return address;
  return `${ipv6Groups(address).slice(0, 4).join(':')}::/64`;
}

/** The eight groups of an IPv6 address, with `::` written out. */
function ipv6Groups(address: string): string[] {
  const [head = '', tail = ''] = address.split('::');
  const first = head.split(':').filter(Boolean);
  if (!address.includes('::')) return first;
  const last = tail.split(':').filter(Boolean);
  return [...first, ...Array<string>(Math.max(0, 8 - first.length - last.length)).fill('0'), ...last];
}

function header(req: Request, name: string): string | undefined {
  const value = req.headers[name];
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}
