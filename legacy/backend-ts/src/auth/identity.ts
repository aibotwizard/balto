// Signing in (UC-02), creating a team (UC-18) and joining (UC-19) all start here: with proof of
// a verified address from the identity provider, or with a code Balto mailed to the address
// (auth/codes.ts). Balto stores no proof.
import { C, type AccessPurpose, type InviteLinkDoc, type MemberDoc, type TeamDoc } from '../core/model';
import { Refused, type Deps, type Stored } from '../core/ports';
import { matchesAllowedDomains, normaliseEmail } from '../core/teams/domains';
import { findActiveInvite } from '../core/teams/invites';
import { startMemberSession, startVerifiedSession } from './sessions';

/** A proof is good for this long after the person signed in with the provider, so a kept one is useless later. */
export const PROOF_MINUTES = 10;

export type EnterPurpose = { purpose: AccessPurpose; invite?: string; firstName?: string; lastName?: string };
export type EnterInput = EnterPurpose & { proof: string };

const NOT_CONFIRMED = new Refused(401, 'proof_invalid', 'That sign-in did not work or took too long. Try again.');

async function memberByEmail(deps: Deps, email: string): Promise<Stored<MemberDoc> | null> {
  const key = await deps.store.get<{ memberId: string }>(C.memberEmails, email);
  return key ? deps.store.get<MemberDoc>(C.members, key.memberId) : null;
}

/** Checks the proof and starts a session. Returns the session token. */
export async function enterWithProof(deps: Deps, input: EnterInput): Promise<string> {
  const identity = await deps.identity.verify(input.proof);
  if (!identity) throw NOT_CONFIRMED;
  const age = deps.now().getTime() - identity.signedInAt.getTime();
  if (age > PROOF_MINUTES * 60_000) throw NOT_CONFIRMED;
  // UC-02 E7: an address nobody has shown to be theirs opens nothing.
  // UC-02 A7: Firebase does not mark a Microsoft work address as verified. Where Microsoft sign-in is
  // set up, the company's own directory vouches for it: the app registered there is single-tenant.
  const vouchedFor = identity.emailVerified || (identity.provider === 'microsoft' && deps.identity.microsoftTenant !== null);
  if (!vouchedFor) throw new Refused(401, 'address_not_verified', 'This address is not verified yet. Sign in another way.');
  const email = normaliseEmail(identity.email);
  if (!email) throw NOT_CONFIRMED;
  return enterVerified(deps, email, input);
}

/** Starts the session of an address that was shown to be the person's own. `email` is normalised. */
export async function enterVerified(deps: Deps, email: string, input: EnterPurpose): Promise<string> {
  const member = await memberByEmail(deps, email);

  if (input.purpose === 'sign_in') {
    // UC-02 E1: only the owner of the address gets this far, so saying it has no team tells nobody else anything.
    if (!member) throw new Refused(404, 'no_team', `${email} belongs to no team. To join one, open the invite link your team's admin shared with you. Or create a team.`);
    return startMemberSession(deps, member);
  }
  if (input.purpose === 'create_team') {
    // UC-18 A3: the address already belongs to a team, so sign in there instead.
    if (member) return startMemberSession(deps, member);
    return startVerifiedSession(deps, { email, purpose: 'create_team', inviteLinkId: null, firstName: input.firstName?.trim() || null, lastName: input.lastName?.trim() || null });
  }

  // join
  const invite: Stored<InviteLinkDoc> | null = input.invite ? await findActiveInvite(deps, input.invite) : null;
  // UC-19 E2: nothing about the team is shown for a dead link.
  if (!invite) throw new Refused(404, 'invite_invalid', 'This invite link has expired or was revoked. Ask your team admin for a new one.');
  if (member) {
    // UC-19 A4: already a member of this team. UC-19 E3: one address, one team.
    if (member.teamId === invite.teamId) return startMemberSession(deps, member);
    throw new Refused(409, 'address_in_other_team', 'This address already belongs to another team. For now one address can be in one team only.');
  }
  const team = await deps.store.get<TeamDoc>(C.teams, invite.teamId);
  if (team && !matchesAllowedDomains(email, team.allowedEmailDomains)) {
    const domains = team.allowedEmailDomains.map((d) => `@${d}`).join(', ');
    throw new Refused(400, 'domain_not_allowed', `This team accepts only ${domains} addresses.`, { field: 'email' });
  }
  return startVerifiedSession(deps, { email, purpose: 'join', inviteLinkId: invite.id, firstName: null, lastName: null });
}
