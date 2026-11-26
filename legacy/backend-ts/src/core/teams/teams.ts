// Team creation, joining, approval, team settings and base addresses (UC-18, UC-19, UC-01).
import { audit, auditInTx } from '../audit/audit';
import { C, type InviteLinkDoc, type MemberDoc, type ProjectDoc, type SessionDoc, type TeamDoc } from '../model';
import { AlreadyExists, Refused, type Deps, type Stored } from '../ports';
import { hashSecret, randomId } from '../secrets';
import { isUnprotected, normaliseBaseAddress, type AddressError } from './addresses';
import { checkAllowedDomains, domainOf, isPublicMailProvider, matchesAllowedDomains } from './domains';
import { activeInviteOfTeam, createInviteInTx } from './invites';

type Verified = NonNullable<SessionDoc['verified']>;

/** A verified address has a 24-hour session. Once it is a member's, it lasts 30 days of use. */
function memberSession(deps: Deps, memberId: string, teamId: string) {
  const expiresAt = new Date(deps.now().getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();
  return { memberId, teamId, verified: null, expiresAt };
}

function domainsOrRefuse(input: string[], ownEmail: string): string[] {
  const checked = checkAllowedDomains(input, ownEmail);
  if ('domains' in checked) return checked.domains;
  if (checked.error === 'public_provider') {
    throw new Refused(400, 'public_mail_domain', `${checked.domain} would let anyone in.`, { field: 'allowedEmailDomains' });
  }
  if (checked.error === 'excludes_own_address') {
    throw new Refused(400, 'domain_excludes_you', 'Your own address would not match.', { field: 'allowedEmailDomains' });
  }
  throw new Refused(400, 'invalid_domain', `"${checked.domain}" is not a domain. Enter one like company.com.`, { field: 'allowedEmailDomains' });
}

export function suggestedDomain(email: string): string | undefined {
  const domain = domainOf(email);
  return isPublicMailProvider(domain) ? undefined : domain;
}

/** Raises the team's version so that open screens fetch again. */
export async function touchTeam(deps: Deps, teamId: string): Promise<void> {
  await deps.store.transaction(async (tx) => {
    const team = await tx.get<TeamDoc>(C.teams, teamId);
    if (team) tx.update(C.teams, teamId, { version: team.version + 1 });
  });
}

/** UC-18: a verified address names its team and becomes the team's first admin. */
export async function createTeam(
  deps: Deps,
  sessionId: string,
  verified: Verified,
  input: { name: string; allowedEmailDomains: string[]; firstName?: string; lastName?: string },
): Promise<{ team: Stored<TeamDoc>; member: Stored<MemberDoc>; inviteLink: { url: string; expiresAt: string } }> {
  if (verified.purpose !== 'create_team') throw new Refused(400, 'not_creating_a_team', 'Start again from "Create a team".');
  const name = input.name.trim();
  if (name === '') throw new Refused(400, 'name_missing', 'Give the team a name.', { field: 'name' });
  const firstName = (input.firstName ?? verified.firstName ?? '').trim();
  const lastName = (input.lastName ?? verified.lastName ?? '').trim();
  if (firstName === '' || lastName === '') throw new Refused(400, 'name_missing', 'Enter your name and surname.', { field: 'firstName' });
  const domains = domainsOrRefuse(input.allowedEmailDomains, verified.email);

  const now = deps.now().toISOString();
  const teamId = randomId();
  const memberId = randomId();
  const team: TeamDoc = {
    name,
    allowedEmailDomains: domains,
    gitlabUrl: null,
    jiraUrl: null,
    aiReviewerUsername: null,
    whoMayAddProjects: 'any_member',
    addressProposal: null,
    version: 1,
    createdAt: now,
  };
  const member: MemberDoc = {
    teamId,
    firstName,
    lastName,
    email: verified.email,
    emailVerifiedAt: now,
    role: 'admin',
    status: 'active',
    gitlabUsername: null,
    projectIds: [],
    extensionLastReportAt: null,
    createdAt: now,
  };
  try {
    const inviteLink = await deps.store.transaction(async (tx) => {
      tx.create(C.memberEmails, verified.email, { memberId, teamId });
      tx.create(C.teams, teamId, team);
      tx.create(C.members, memberId, member);
      tx.update(C.sessions, sessionId, memberSession(deps, memberId, teamId));
      auditInTx(tx, deps, { teamId, target: `team:${teamId}`, action: 'team_created', cause: `member:${memberId}` });
      return createInviteInTx(tx, deps, { teamId, createdBy: memberId });
    });
    return { team: { ...team, id: teamId }, member: { ...member, id: memberId }, inviteLink };
  } catch (error) {
    if (error instanceof AlreadyExists) throw new Refused(409, 'address_in_use', 'This address already belongs to a team. Sign in instead.');
    throw error;
  }
}

/** UC-19: a verified address joins through the invite link, or waits for approval when the team has no domain. */
export async function joinTeam(
  deps: Deps,
  sessionId: string,
  verified: Verified,
  input: { firstName: string; lastName: string },
): Promise<Stored<MemberDoc>> {
  if (verified.purpose !== 'join' || !verified.inviteLinkId) throw new Refused(400, 'not_joining', 'Open your invite link again.');
  const firstName = input.firstName.trim();
  const lastName = input.lastName.trim();
  if (firstName === '' || lastName === '') throw new Refused(400, 'name_missing', 'Enter your name and surname.', { field: 'firstName' });

  const invite = await deps.store.get<InviteLinkDoc>(C.inviteLinks, verified.inviteLinkId);
  const now = deps.now().toISOString();
  if (!invite || invite.revokedAt !== null || invite.expiresAt <= now) {
    throw new Refused(404, 'invite_invalid', 'This invite link has expired or was revoked. Ask your team admin for a new one.');
  }
  const team = await deps.store.get<TeamDoc>(C.teams, invite.teamId);
  if (!team) throw new Refused(404, 'invite_invalid', 'This invite link has expired or was revoked. Ask your team admin for a new one.');
  if (!matchesAllowedDomains(verified.email, team.allowedEmailDomains)) {
    throw new Refused(400, 'domain_not_allowed', `This team accepts only ${team.allowedEmailDomains.map((d) => `@${d}`).join(', ')} addresses.`);
  }

  let projectIds = invite.defaultProjectIds;
  if (projectIds === null) {
    const projects = await deps.store.query<ProjectDoc>(C.projects, [['teamId', '==', team.id]]);
    projectIds = projects.filter((p) => p.archivedAt === null).map((p) => p.id);
  }
  const memberId = randomId();
  const member: MemberDoc = {
    teamId: team.id,
    firstName,
    lastName,
    email: verified.email,
    emailVerifiedAt: now,
    role: 'member',
    // UC-19 A1: with no allowed domain an admin approves each request.
    status: team.allowedEmailDomains.length > 0 ? 'active' : 'waiting_for_approval',
    gitlabUsername: null,
    projectIds,
    extensionLastReportAt: null,
    createdAt: now,
  };
  try {
    await deps.store.transaction(async (tx) => {
      tx.create(C.memberEmails, verified.email, { memberId, teamId: team.id });
      tx.create(C.members, memberId, member);
      tx.update(C.sessions, sessionId, memberSession(deps, memberId, team.id));
      auditInTx(tx, deps, { teamId: team.id, target: `member:${memberId}`, action: 'joined', cause: `invite:${invite.id.slice(0, 8)}` });
    });
  } catch (error) {
    if (error instanceof AlreadyExists) throw new Refused(409, 'address_in_use', 'This address already belongs to a team. Sign in instead.');
    throw error;
  }
  await touchTeam(deps, team.id);
  return { ...member, id: memberId };
}

/** UC-19 A1, UC-20 A1: an admin approves or rejects a request to join. The result is emailed. */
export async function decideJoinRequest(deps: Deps, admin: Stored<MemberDoc>, memberId: string, approve: boolean): Promise<void> {
  requireAdmin(admin);
  const member = await deps.store.get<MemberDoc>(C.members, memberId);
  if (!member || member.teamId !== admin.teamId || member.status !== 'waiting_for_approval') {
    throw new Refused(404, 'not_found', 'There is no such request to join.');
  }
  const team = await deps.store.get<TeamDoc>(C.teams, admin.teamId);
  if (approve) {
    await deps.store.update(C.members, memberId, { status: 'active' });
  } else {
    // A rejected request leaves nothing behind: the address is free again.
    const sessions = await deps.store.query<SessionDoc>(C.sessions, [['memberId', '==', memberId]]);
    await deps.store.transaction(async (tx) => {
      tx.delete(C.members, memberId);
      tx.delete(C.memberEmails, member.email);
      for (const s of sessions) tx.delete(C.sessions, s.id);
    });
  }
  await audit(deps, { teamId: admin.teamId, target: `member:${memberId}`, action: approve ? 'join_approved' : 'join_rejected', cause: `member:${admin.id}` });
  await deps.email.sendJoinResult(member.email, team?.name ?? 'your team', approve);
  await touchTeam(deps, admin.teamId);
}

export function requireAdmin(member: Stored<MemberDoc>): void {
  if (member.role !== 'admin') throw new Refused(403, 'admins_only', 'Only a team admin can do this.');
}

export async function patchTeam(
  deps: Deps,
  admin: Stored<MemberDoc>,
  patch: { name?: string; allowedEmailDomains?: string[]; aiReviewerUsername?: string | null; whoMayAddProjects?: 'any_member' | 'admins_only' },
): Promise<void> {
  requireAdmin(admin);
  const change: Partial<TeamDoc> = {};
  if (patch.name !== undefined) {
    if (patch.name.trim() === '') throw new Refused(400, 'name_missing', 'Give the team a name.', { field: 'name' });
    change.name = patch.name.trim();
  }
  if (patch.allowedEmailDomains !== undefined) change.allowedEmailDomains = domainsOrRefuse(patch.allowedEmailDomains, admin.email);
  if (patch.aiReviewerUsername !== undefined) change.aiReviewerUsername = patch.aiReviewerUsername?.trim().replace(/^@/, '') || null;
  if (patch.whoMayAddProjects !== undefined) change.whoMayAddProjects = patch.whoMayAddProjects;
  if (Object.keys(change).length === 0) return;
  await deps.store.update(C.teams, admin.teamId, change);
  await audit(deps, { teamId: admin.teamId, target: `team:${admin.teamId}`, action: 'team_settings_changed', cause: `member:${admin.id}`, detail: { fields: Object.keys(change) } });
  await touchTeam(deps, admin.teamId);
}

/** UC-19 A3: revokes the active link and creates a new one. The link is returned once. */
export async function replaceInviteLink(
  deps: Deps,
  admin: Stored<MemberDoc>,
  input: { expiresInDays?: number; defaultProjectIds?: string[] | null },
): Promise<{ url: string; expiresAt: string }> {
  requireAdmin(admin);
  const active = await activeInviteOfTeam(deps, admin.teamId);
  const now = deps.now().toISOString();
  const link = await deps.store.transaction(async (tx) => {
    if (active) tx.update(C.inviteLinks, active.id, { revokedAt: now });
    auditInTx(tx, deps, { teamId: admin.teamId, target: `team:${admin.teamId}`, action: 'invite_link_created', cause: `member:${admin.id}` });
    return createInviteInTx(tx, deps, { teamId: admin.teamId, createdBy: admin.id, ...input });
  });
  await touchTeam(deps, admin.teamId);
  return link;
}

export async function revokeInviteLink(deps: Deps, admin: Stored<MemberDoc>): Promise<void> {
  requireAdmin(admin);
  const active = await activeInviteOfTeam(deps, admin.teamId);
  if (!active) return;
  await deps.store.update(C.inviteLinks, active.id, { revokedAt: deps.now().toISOString() });
  await audit(deps, { teamId: admin.teamId, target: `team:${admin.teamId}`, action: 'invite_link_revoked', cause: `member:${admin.id}` });
  await touchTeam(deps, admin.teamId);
}

// ------------------------------------------------------------------ base addresses

const ADDRESS_MESSAGE = 'Enter an address that starts with https://, without a page path.';

function normaliseOrRefuse(input: string, field: string): string {
  const result = normaliseBaseAddress(input);
  if (typeof result === 'string') return result;
  throw new Refused(400, `address_${(result as AddressError).error}`, ADDRESS_MESSAGE, { field });
}

export function projectKeyId(deps: Deps, gitlabUrl: string, gitlabPath: string): string {
  return hashSecret(deps.config.pepper, 'project', `${gitlabUrl}|${gitlabPath.toLowerCase()}`);
}

export type AddressesInput = { gitlabUrl?: string | null; jiraUrl?: string | null; acceptUnprotected?: boolean; sameInstallation?: boolean };
export type AddressesResult = { outcome: 'saved' | 'proposed'; gitlabUrl: string | null; jiraUrl: string | null };

/**
 * UC-01. An admin's address is saved. A member's is kept as a proposal until an admin confirms it (A3).
 * Balto never opens the address: it is data for the extensions.
 */
export async function setAddresses(deps: Deps, member: Stored<MemberDoc>, input: AddressesInput): Promise<AddressesResult> {
  const team = await deps.store.get<TeamDoc>(C.teams, member.teamId);
  if (!team) throw new Refused(404, 'not_found', 'The team no longer exists.');

  const gitlabUrl = input.gitlabUrl === undefined ? undefined : input.gitlabUrl === null || input.gitlabUrl.trim() === '' ? null : normaliseOrRefuse(input.gitlabUrl, 'gitlabUrl');
  const jiraUrl = input.jiraUrl === undefined ? undefined : input.jiraUrl === null || input.jiraUrl.trim() === '' ? null : normaliseOrRefuse(input.jiraUrl, 'jiraUrl');

  for (const [field, value] of [['gitlabUrl', gitlabUrl], ['jiraUrl', jiraUrl]] as const) {
    if (value && isUnprotected(value) && !input.acceptUnprotected) {
      throw new Refused(409, 'unprotected_address', 'Tokens and MR titles would travel unprotected on this address.', { field });
    }
  }

  if (member.role !== 'admin') {
    const kind = gitlabUrl ? 'gitlab' : jiraUrl ? 'jira' : null;
    const address = gitlabUrl ?? jiraUrl;
    if (!kind || !address) throw new Refused(400, 'address_missing', ADDRESS_MESSAGE);
    await deps.store.update(C.teams, team.id, { addressProposal: { kind, address, proposedBy: member.id } });
    await audit(deps, { teamId: team.id, target: `team:${team.id}`, action: 'address_proposed', cause: `member:${member.id}`, detail: { kind, address } });
    await touchTeam(deps, team.id);
    return { outcome: 'proposed', gitlabUrl: team.gitlabUrl, jiraUrl: team.jiraUrl };
  }

  const next = { gitlabUrl: gitlabUrl === undefined ? team.gitlabUrl : gitlabUrl, jiraUrl: jiraUrl === undefined ? team.jiraUrl : jiraUrl };
  const gitlabChanges = next.gitlabUrl !== team.gitlabUrl;
  const projects = gitlabChanges ? await deps.store.query<ProjectDoc>(C.projects, [['teamId', '==', team.id]]) : [];

  if (gitlabChanges && team.gitlabUrl !== null && projects.length > 0) {
    // UC-01 A6: is it the same installation at a new address?
    if (input.sameInstallation === undefined) {
      throw new Refused(409, 'confirm_same_installation', 'Is this the same GitLab at a new address?', { field: 'gitlabUrl' });
    }
    if (input.sameInstallation === false || next.gitlabUrl === null) {
      // What happens to the projects of another installation is not specified yet (UX question 7).
      throw new Refused(409, 'other_installation_not_supported', 'Moving the team to another GitLab installation is not supported yet. Archive the projects first.', { field: 'gitlabUrl' });
    }
  }

  try {
    await deps.store.transaction(async (tx) => {
      if (gitlabChanges && team.gitlabUrl && next.gitlabUrl) {
        for (const project of projects) {
          tx.delete(C.projectKeys, projectKeyId(deps, team.gitlabUrl, project.gitlabPath));
          tx.create(C.projectKeys, projectKeyId(deps, next.gitlabUrl, project.gitlabPath), { teamId: team.id, projectId: project.id });
        }
      }
      tx.update(C.teams, team.id, { ...next, addressProposal: null, version: team.version + 1 });
      auditInTx(tx, deps, { teamId: team.id, target: `team:${team.id}`, action: 'addresses_set', cause: `member:${member.id}`, detail: next });
    });
  } catch (error) {
    if (error instanceof AlreadyExists) throw new Refused(409, 'project_tracked_elsewhere', 'A project at the new address is already tracked by another team.');
    throw error;
  }
  return { outcome: 'saved', ...next };
}

/** UC-01 A3: an admin confirms or rejects a member's proposed address. */
export async function decideAddressProposal(deps: Deps, admin: Stored<MemberDoc>, confirm: boolean): Promise<void> {
  requireAdmin(admin);
  const team = await deps.store.get<TeamDoc>(C.teams, admin.teamId);
  const proposal = team?.addressProposal;
  if (!team || !proposal) throw new Refused(404, 'not_found', 'There is no proposed address.');
  if (!confirm) {
    await deps.store.update(C.teams, team.id, { addressProposal: null });
    await audit(deps, { teamId: team.id, target: `team:${team.id}`, action: 'address_proposal_rejected', cause: `member:${admin.id}` });
    await touchTeam(deps, team.id);
    return;
  }
  await setAddresses(deps, admin, proposal.kind === 'gitlab' ? { gitlabUrl: proposal.address, acceptUnprotected: true, sameInstallation: true } : { jiraUrl: proposal.address, acceptUnprotected: true });
}
