// API tokens (UC-23). A token acts as its member, is shown once and is stored as a hash.
import { audit } from '../core/audit/audit';
import { C, type ApiTokenDoc, type MemberDoc, type RawEventDoc, type TokenExclusionDoc, type TokenRight } from '../core/model';
import { Refused, type Deps, type Stored } from '../core/ports';
import { API_TOKEN_PREFIX, hashSecret, randomId, randomToken } from '../core/secrets';
import { requireAdmin } from '../core/teams/teams';

const DAY = 24 * 60 * 60 * 1000;
export const DEFAULT_TOKEN_DAYS = 90; // proposed in open decision 23
export const MAX_TOKEN_DAYS = 365;
export const MAX_ACTIVE_TOKENS = 10;
const EXPIRING_WITHIN_DAYS = 7;
const TOUCH_EVERY_MS = 60 * 60 * 1000;
const REQUESTS_PER_MINUTE = 300;

export type TokenView = {
  id: string;
  name: string;
  rights: TokenRight[];
  createdAt: string;
  expiresAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  state: 'active' | 'expiring' | 'expired' | 'revoked';
  memberName: string;
  mine: boolean;
};

function stateOf(token: ApiTokenDoc, now: Date): TokenView['state'] {
  if (token.revokedAt !== null) return 'revoked';
  const left = Date.parse(token.expiresAt) - now.getTime();
  if (left <= 0) return 'expired';
  return left < EXPIRING_WITHIN_DAYS * DAY ? 'expiring' : 'active';
}

function isActive(token: ApiTokenDoc, now: Date): boolean {
  const state = stateOf(token, now);
  return state === 'active' || state === 'expiring';
}

/** Never returns the token or its hash. */
function view(token: Stored<ApiTokenDoc>, viewer: Stored<MemberDoc>, names: Map<string, string>, now: Date): TokenView {
  return {
    id: token.id,
    name: token.name,
    rights: token.rights,
    createdAt: token.createdAt,
    expiresAt: token.expiresAt,
    lastUsedAt: token.lastUsedAt,
    revokedAt: token.revokedAt,
    state: stateOf(token, now),
    memberName: names.get(token.memberId) ?? 'A former member',
    mine: token.memberId === viewer.id,
  };
}

export async function createToken(
  deps: Deps,
  member: Stored<MemberDoc>,
  input: { name: string; rights: TokenRight[]; expiresInDays?: number },
): Promise<{ token: TokenView; secret: string }> {
  const name = input.name.trim();
  if (name === '') throw new Refused(400, 'name_missing', 'Give the token a name, for example "Chrome on my laptop".', { field: 'name' });
  const rights = [...new Set(input.rights)];
  if (rights.length === 0) throw new Refused(400, 'rights_missing', 'Choose at least one thing the token may do.', { field: 'rights' });
  const days = Math.min(input.expiresInDays ?? DEFAULT_TOKEN_DAYS, MAX_TOKEN_DAYS);
  const now = deps.now();

  const existing = await deps.store.query<ApiTokenDoc>(C.apiTokens, [['memberId', '==', member.id]]);
  if (existing.filter((t) => isActive(t, now)).length >= MAX_ACTIVE_TOKENS) {
    throw new Refused(409, 'too_many_tokens', `You have ${MAX_ACTIVE_TOKENS} active tokens. Revoke one first.`); // UC-23 E6
  }

  const secret = API_TOKEN_PREFIX + randomToken(32);
  const id = randomId();
  const doc: ApiTokenDoc & { tokenHash: string } = {
    teamId: member.teamId,
    memberId: member.id,
    name,
    rights,
    tokenHash: hashSecret(deps.config.pepper, 'api_token', secret),
    createdAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + days * DAY).toISOString(),
    lastUsedAt: null,
    revokedAt: null,
  };
  await deps.store.create(C.apiTokens, id, doc);
  await audit(deps, { teamId: member.teamId, target: `token:${id}`, action: 'token_created', cause: `member:${member.id}`, detail: { rights } });
  const names = new Map([[member.id, `${member.firstName} ${member.lastName}`]]);
  return { token: view({ ...doc, id }, member, names, now), secret };
}

export async function listTokens(deps: Deps, viewer: Stored<MemberDoc>, scope: 'mine' | 'team'): Promise<{ tokens: TokenView[]; activeCount: number; limit: number }> {
  const now = deps.now();
  const filter: [string, '==', string] = scope === 'team' ? ['teamId', '==', viewer.teamId] : ['memberId', '==', viewer.id];
  if (scope === 'team') requireAdmin(viewer); // UC-23 A4
  const [tokens, members] = await Promise.all([
    deps.store.query<ApiTokenDoc>(C.apiTokens, [filter]),
    deps.store.query<MemberDoc>(C.members, [['teamId', '==', viewer.teamId]]),
  ]);
  const names = new Map(members.map((m) => [m.id, `${m.firstName} ${m.lastName}`]));
  const monthAgo = new Date(now.getTime() - 30 * DAY).toISOString();
  const shown = tokens
    // An expired or revoked token stays listed for 30 days.
    .filter((t) => isActive(t, now) || (t.revokedAt ?? t.expiresAt) > monthAgo)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((t) => view(t, viewer, names, now));
  return { tokens: shown, activeCount: tokens.filter((t) => t.memberId === viewer.id && isActive(t, now)).length, limit: MAX_ACTIVE_TOKENS };
}

/** A member revokes their own token; an admin any token of the team. */
export async function revokeToken(deps: Deps, actor: Stored<MemberDoc>, tokenId: string): Promise<void> {
  const token = await deps.store.get<ApiTokenDoc>(C.apiTokens, tokenId);
  if (!token || token.teamId !== actor.teamId || (token.memberId !== actor.id && actor.role !== 'admin')) {
    throw new Refused(404, 'not_found', 'There is no such token.');
  }
  if (token.revokedAt === null) {
    await deps.store.update(C.apiTokens, tokenId, { revokedAt: deps.now().toISOString() });
    await audit(deps, { teamId: actor.teamId, target: `token:${tokenId}`, action: 'token_revoked', cause: `member:${actor.id}` });
  }
}

export type TokenContext = { token: Stored<ApiTokenDoc>; member: Stored<MemberDoc> };

const REFUSED = new Refused(401, 'token_refused', 'This token is not valid. Reconnect the application to Balto.');
const buckets = new Map<string, { windowStart: number; count: number }>();

/** Slows one token down (UC-23 E3). Kept per function instance, which is enough to stop a loop. */
function rateLimit(tokenId: string, now: Date): void {
  const minute = Math.floor(now.getTime() / 60_000);
  const bucket = buckets.get(tokenId);
  if (!bucket || bucket.windowStart !== minute) {
    buckets.set(tokenId, { windowStart: minute, count: 1 });
    if (buckets.size > 5000) buckets.clear();
    return;
  }
  bucket.count += 1;
  if (bucket.count > REQUESTS_PER_MINUTE) {
    const wait = 60 - Math.floor((now.getTime() % 60_000) / 1000);
    throw new Refused(429, 'too_many_requests', `Too many requests. Try again in ${wait} seconds.`, { retryAfterSeconds: wait });
  }
}

/**
 * Checks the Authorization header. An unknown, wrong, expired or revoked token and a removed
 * member all get the same refusal (UC-23 E1, E2, E4).
 */
export async function authenticateToken(deps: Deps, header: string | undefined, right: TokenRight | null): Promise<TokenContext> {
  const secret = header?.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!secret.startsWith(API_TOKEN_PREFIX)) throw REFUSED;
  const [token] = await deps.store.query<ApiTokenDoc>(C.apiTokens, [['tokenHash', '==', hashSecret(deps.config.pepper, 'api_token', secret)]]);
  const now = deps.now();
  if (!token || !isActive(token, now)) throw REFUSED;
  const member = await deps.store.get<MemberDoc>(C.members, token.memberId);
  if (!member || member.status !== 'active') throw REFUSED;
  if (right !== null && !token.rights.includes(right)) {
    throw new Refused(403, 'right_missing', `This token may not do this. It needs the right "${right === 'sync' ? 'Sync' : 'Read'}".`);
  }
  rateLimit(token.id, now);

  if (token.lastUsedAt === null) {
    await audit(deps, { teamId: token.teamId, target: `token:${token.id}`, action: 'token_first_used', cause: `member:${member.id}` });
  }
  if (token.lastUsedAt === null || now.getTime() - Date.parse(token.lastUsedAt) > TOUCH_EVERY_MS) {
    await deps.store.update(C.apiTokens, token.id, { lastUsedAt: now.toISOString() });
  }
  return { token, member };
}

/**
 * UC-23 E5: an admin sets aside everything a token sent from a moment on. The events stay stored;
 * the timeline engine skips them. Returns the MRs whose timelines must be rebuilt.
 */
export async function excludeTokenObservations(deps: Deps, admin: Stored<MemberDoc>, tokenId: string, excludedFrom: string): Promise<string[]> {
  requireAdmin(admin);
  const token = await deps.store.get<ApiTokenDoc>(C.apiTokens, tokenId);
  if (!token || token.teamId !== admin.teamId) throw new Refused(404, 'not_found', 'There is no such token.');
  const from = new Date(excludedFrom);
  if (Number.isNaN(from.getTime())) throw new Refused(400, 'invalid_moment', 'Enter a date and time.', { field: 'excludedFrom' });

  const exclusion: TokenExclusionDoc = { teamId: admin.teamId, apiTokenId: tokenId, excludedFrom: from.toISOString(), decidedBy: admin.id, decidedAt: deps.now().toISOString() };
  await deps.store.create(C.tokenExclusions, randomId(), exclusion);
  await audit(deps, { teamId: admin.teamId, target: `token:${tokenId}`, action: 'observations_excluded', cause: `member:${admin.id}`, detail: { excludedFrom: exclusion.excludedFrom } });

  const events = await deps.store.query<RawEventDoc>(C.rawEvents, [['apiTokenId', '==', tokenId]]);
  return [...new Set(events.filter((e) => e.receivedAt >= exclusion.excludedFrom).map((e) => e.mergeRequestId))];
}
