// Sessions: one per browser a member signed in with. Only the hash of the token is stored.
import { C, type MemberDoc, type SessionDoc } from '../core/model';
import type { Deps, Stored } from '../core/ports';
import { hashSecret, randomToken } from '../core/secrets';

const DAY = 24 * 60 * 60 * 1000;
export const SESSION_DAYS = 30; // of use; proposed in open decision 13
const VERIFIED_ONLY_HOURS = 24; // UC-18 E6: a verified address with no team is forgotten after 24 hours
const TOUCH_EVERY_MS = 60 * 60 * 1000; // at most one write an hour per session

export type SessionContext =
  | { kind: 'member'; sessionId: string; member: Stored<MemberDoc> }
  | { kind: 'verified'; sessionId: string; verified: NonNullable<SessionDoc['verified']> };

function sessionId(deps: Deps, token: string): string {
  return hashSecret(deps.config.pepper, 'session', token);
}

export async function startMemberSession(deps: Deps, member: Stored<MemberDoc>): Promise<string> {
  const token = randomToken();
  const now = deps.now();
  const doc: SessionDoc = {
    memberId: member.id,
    teamId: member.teamId,
    verified: null,
    createdAt: now.toISOString(),
    lastUsedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + SESSION_DAYS * DAY).toISOString(),
  };
  await deps.store.create(C.sessions, sessionId(deps, token), doc);
  return token;
}

export async function startVerifiedSession(deps: Deps, verified: NonNullable<SessionDoc['verified']>): Promise<string> {
  const token = randomToken();
  const now = deps.now();
  const doc: SessionDoc = {
    memberId: null,
    teamId: null,
    verified,
    createdAt: now.toISOString(),
    lastUsedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + VERIFIED_ONLY_HOURS * 60 * 60 * 1000).toISOString(),
  };
  await deps.store.create(C.sessions, sessionId(deps, token), doc);
  return token;
}

/** Who a session token belongs to, or null when it is unknown, expired or its member was removed. */
export async function resolveSession(deps: Deps, token: string | undefined): Promise<SessionContext | null> {
  if (!token) return null;
  const id = sessionId(deps, token);
  const session = await deps.store.get<SessionDoc>(C.sessions, id);
  const now = deps.now();
  if (!session || session.expiresAt <= now.toISOString()) return null;

  if (session.memberId === null) {
    return session.verified ? { kind: 'verified', sessionId: id, verified: session.verified } : null;
  }
  const member = await deps.store.get<MemberDoc>(C.members, session.memberId);
  if (!member || member.status === 'removed') return null;

  if (now.getTime() - Date.parse(session.lastUsedAt) > TOUCH_EVERY_MS) {
    await deps.store.update(C.sessions, id, {
      lastUsedAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + SESSION_DAYS * DAY).toISOString(),
    });
  }
  return { kind: 'member', sessionId: id, member };
}

export async function endSession(deps: Deps, id: string): Promise<void> {
  await deps.store.delete(C.sessions, id);
}

/** UC-02 A4: sign out everywhere. */
export async function endAllSessions(deps: Deps, memberId: string): Promise<number> {
  const sessions = await deps.store.query<SessionDoc>(C.sessions, [['memberId', '==', memberId]]);
  await Promise.all(sessions.map((s) => deps.store.delete(C.sessions, s.id)));
  return sessions.length;
}

const teamCache = new Map<string, { teamId: string; until: number }>();

/**
 * The team of a session, for the "changes since" poll only. The answer is kept for a minute per
 * function instance, so that a poll costs one document read (decision D8). It returns nothing
 * but a version number, so a session ended a moment ago learns nothing from it.
 */
export async function teamOfSession(deps: Deps, token: string | undefined): Promise<string | null> {
  if (!token) return null;
  const id = sessionId(deps, token);
  const now = deps.now().getTime();
  const cached = teamCache.get(id);
  if (cached && cached.until > now) return cached.teamId;
  const context = await resolveSession(deps, token);
  if (!context || context.kind !== 'member' || context.member.status !== 'active') return null;
  if (teamCache.size > 5000) teamCache.clear();
  teamCache.set(id, { teamId: context.member.teamId, until: now + 60_000 });
  return context.member.teamId;
}
