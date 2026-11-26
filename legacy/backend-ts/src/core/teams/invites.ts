// Invite links (UC-19). The token is in the link and nowhere else: only its hash is stored.
import { C, type InviteLinkDoc } from '../model';
import type { Deps, Stored, Tx } from '../ports';
import { hashSecret, randomToken } from '../secrets';

const DAY = 24 * 60 * 60 * 1000;
export const DEFAULT_INVITE_DAYS = 14;

export function inviteId(deps: Deps, token: string): string {
  return hashSecret(deps.config.pepper, 'invite', token);
}

export async function findActiveInvite(deps: Deps, token: string): Promise<Stored<InviteLinkDoc> | null> {
  const invite = await deps.store.get<InviteLinkDoc>(C.inviteLinks, inviteId(deps, token));
  if (!invite || invite.revokedAt !== null || invite.expiresAt <= deps.now().toISOString()) return null;
  return invite;
}

export async function activeInviteOfTeam(deps: Deps, teamId: string): Promise<Stored<InviteLinkDoc> | null> {
  const links = await deps.store.query<InviteLinkDoc>(C.inviteLinks, [['teamId', '==', teamId], ['revokedAt', '==', null]]);
  const now = deps.now().toISOString();
  return links.find((l) => l.expiresAt > now) ?? null;
}

/** Writes a new link inside a transaction and returns the address to share. Shown once. */
export function createInviteInTx(
  tx: Tx,
  deps: Deps,
  input: { teamId: string; createdBy: string; expiresInDays?: number; defaultProjectIds?: string[] | null },
): { url: string; expiresAt: string } {
  const token = randomToken(24);
  const now = deps.now();
  const expiresAt = new Date(now.getTime() + (input.expiresInDays ?? DEFAULT_INVITE_DAYS) * DAY).toISOString();
  const doc: InviteLinkDoc = {
    teamId: input.teamId,
    defaultProjectIds: input.defaultProjectIds ?? null,
    createdBy: input.createdBy,
    createdAt: now.toISOString(),
    expiresAt,
    revokedAt: null,
  };
  tx.create(C.inviteLinks, inviteId(deps, token), doc);
  return { url: `${deps.config.baseUrl}/join/${token}`, expiresAt };
}
