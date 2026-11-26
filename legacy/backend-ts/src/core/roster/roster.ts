// Members, projects and who is allocated where (UC-20, UC-21).
import { audit } from '../audit/audit';
import { C, type MemberDoc, type MergeRequestDoc, type ProjectDoc, type TeamDoc } from '../model';
import { AlreadyExists, Refused, type Deps, type Stored } from '../ports';
import { randomId } from '../secrets';
import { normaliseProjectPath, projectPathFromUrl } from '../teams/addresses';
import { projectKeyId, requireAdmin, touchTeam } from '../teams/teams';

const DAY = 24 * 60 * 60 * 1000;

export type MemberView = {
  id: string;
  firstName: string;
  lastName: string;
  role: 'admin' | 'member';
  status: 'waiting_for_approval' | 'active' | 'removed';
  email: string;
  gitlabUsername: string | null;
  projectIds: string[];
  extensionConnected: boolean;
  extensionLastReportAt: string | null;
  problems: ('gitlab_user_unknown' | 'no_extension' | 'no_project')[];
};

/**
 * A member as teammates may see them. It carries no speed number and no reason for time off
 * (constitution article 5). The problem markers are for admins.
 */
export function memberView(member: Stored<MemberDoc>, now: Date, forAdmin: boolean): MemberView {
  const connected = member.extensionLastReportAt !== null && now.getTime() - Date.parse(member.extensionLastReportAt) < DAY;
  const problems: MemberView['problems'] = [];
  if (forAdmin && member.status === 'active') {
    if (member.gitlabUsername === null) problems.push('gitlab_user_unknown');
    if (member.extensionLastReportAt === null) problems.push('no_extension');
    if (member.projectIds.length === 0) problems.push('no_project');
  }
  return {
    id: member.id,
    firstName: member.firstName,
    lastName: member.lastName,
    role: member.role,
    status: member.status,
    email: member.email,
    gitlabUsername: member.gitlabUsername,
    projectIds: member.projectIds,
    extensionConnected: connected,
    extensionLastReportAt: member.extensionLastReportAt,
    problems,
  };
}

export async function teamMembers(deps: Deps, teamId: string): Promise<Stored<MemberDoc>[]> {
  const members = await deps.store.query<MemberDoc>(C.members, [['teamId', '==', teamId]]);
  return members.filter((m) => m.status !== 'removed').sort((a, b) => `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`));
}

export async function listMembers(deps: Deps, viewer: Stored<MemberDoc>): Promise<MemberView[]> {
  const admin = viewer.role === 'admin';
  const members = await teamMembers(deps, viewer.teamId);
  return members
    // Requests to join are the admins' business, and come first in their list (UC-20 step 3).
    .filter((m) => admin || m.status === 'active')
    .sort((a, b) => Number(b.status === 'waiting_for_approval') - Number(a.status === 'waiting_for_approval'))
    .map((m) => memberView(m, deps.now(), admin));
}

export type MemberPatch = { gitlabUsername?: string | null; firstName?: string; lastName?: string; projectIds?: string[]; role?: 'admin' | 'member' };

export async function patchMember(deps: Deps, actor: Stored<MemberDoc>, memberId: string, patch: MemberPatch): Promise<MemberView> {
  const target = await deps.store.get<MemberDoc>(C.members, memberId);
  if (!target || target.teamId !== actor.teamId || target.status === 'removed') throw new Refused(404, 'not_found', 'There is no such member.');
  const self = actor.id === target.id;
  const admin = actor.role === 'admin';
  const change: Partial<MemberDoc> = {};

  if (patch.firstName !== undefined || patch.lastName !== undefined) {
    if (!self && !admin) throw new Refused(403, 'admins_only', 'Only a team admin can do this.');
    if (patch.firstName !== undefined) change.firstName = patch.firstName.trim();
    if (patch.lastName !== undefined) change.lastName = patch.lastName.trim();
    if (change.firstName === '' || change.lastName === '') throw new Refused(400, 'name_missing', 'Enter a name and a surname.', { field: 'firstName' });
  }
  if (patch.gitlabUsername !== undefined) {
    // UC-19 E4: the member types it, or the admin enters it.
    if (!self && !admin) throw new Refused(403, 'admins_only', 'Only a team admin can do this.');
    change.gitlabUsername = patch.gitlabUsername?.trim().replace(/^@/, '') || null;
  }
  if (patch.projectIds !== undefined) {
    requireAdmin(actor);
    const projects = await deps.store.query<ProjectDoc>(C.projects, [['teamId', '==', actor.teamId]]);
    const known = new Set(projects.map((p) => p.id));
    if (patch.projectIds.some((id) => !known.has(id))) throw new Refused(400, 'unknown_project', 'One of the projects does not belong to this team.', { field: 'projectIds' });
    change.projectIds = [...new Set(patch.projectIds)];
  }
  if (patch.role !== undefined && patch.role !== target.role) {
    requireAdmin(actor);
    if (target.role === 'admin') {
      // UC-20 E1: the last admin cannot be demoted.
      const members = await teamMembers(deps, actor.teamId);
      if (members.filter((m) => m.role === 'admin' && m.status === 'active').length <= 1) {
        throw new Refused(409, 'last_admin', 'Name another admin first: a team needs at least one.');
      }
    }
    change.role = patch.role;
  }
  if (Object.keys(change).length > 0) {
    await deps.store.update(C.members, memberId, change);
    await audit(deps, { teamId: actor.teamId, target: `member:${memberId}`, action: 'member_changed', cause: `member:${actor.id}`, detail: { fields: Object.keys(change) } });
    await touchTeam(deps, actor.teamId);
  }
  return memberView({ ...target, ...change }, deps.now(), admin);
}

// ------------------------------------------------------------------------ projects

export type ProjectView = {
  id: string;
  gitlabPath: string;
  name: string;
  archived: boolean;
  memberIds: string[];
  openMrCount: number;
  warnings: 'fewer_than_two_members'[];
};

function projectView(project: Stored<ProjectDoc>, members: Stored<MemberDoc>[], openMrCount: number): ProjectView {
  const memberIds = members.filter((m) => m.status === 'active' && m.projectIds.includes(project.id)).map((m) => m.id);
  return {
    id: project.id,
    gitlabPath: project.gitlabPath,
    name: project.name,
    archived: project.archivedAt !== null,
    memberIds,
    openMrCount,
    // UC-21 E3: allowed, with a warning.
    warnings: project.archivedAt === null && memberIds.length < 2 ? ['fewer_than_two_members'] : [],
  };
}

export async function teamProjects(deps: Deps, teamId: string): Promise<Stored<ProjectDoc>[]> {
  const projects = await deps.store.query<ProjectDoc>(C.projects, [['teamId', '==', teamId]]);
  return projects.sort((a, b) => a.name.localeCompare(b.name));
}

export async function listProjects(deps: Deps, viewer: Stored<MemberDoc>): Promise<ProjectView[]> {
  const [projects, members, open] = await Promise.all([
    teamProjects(deps, viewer.teamId),
    teamMembers(deps, viewer.teamId),
    deps.store.query<MergeRequestDoc>(C.mergeRequests, [['teamId', '==', viewer.teamId], ['open', '==', true]]),
  ]);
  return projects.map((p) => projectView(p, members, open.filter((mr) => mr.projectId === p.id).length));
}

/**
 * UC-21: track a GitLab project. Asked for by the extension (main flow) or pasted in Balto (A5).
 * Tracking the same project twice returns the project that exists.
 */
export async function addProject(deps: Deps, member: Stored<MemberDoc>, input: { gitlabPath?: string; url?: string; name?: string }): Promise<ProjectView> {
  const team = await deps.store.get<TeamDoc>(C.teams, member.teamId);
  if (!team) throw new Refused(404, 'not_found', 'The team no longer exists.');
  if (team.whoMayAddProjects === 'admins_only') requireAdmin(member); // UC-21 A6
  if (!team.gitlabUrl) throw new Refused(409, 'no_gitlab_address', "Set the team's GitLab address first, in Team setup.");

  const path = input.gitlabPath ? normaliseProjectPath(input.gitlabPath) : input.url ? projectPathFromUrl(team.gitlabUrl, input.url) : null;
  if (!path) {
    throw new Refused(400, 'invalid_project', `Enter the project's address under ${team.gitlabUrl}, for example ${team.gitlabUrl}/group/project.`, { field: input.url ? 'url' : 'gitlabPath' });
  }
  const keyId = projectKeyId(deps, team.gitlabUrl, path);
  const projectId = randomId();
  const now = deps.now().toISOString();
  const project: ProjectDoc = { teamId: team.id, gitlabPath: path, name: input.name?.trim() || path.split('/').pop() || path, addedBy: member.id, archivedAt: null, createdAt: now };
  const members = await teamMembers(deps, team.id);

  try {
    await deps.store.transaction(async (tx) => {
      tx.create(C.projectKeys, keyId, { teamId: team.id, projectId });
      tx.create(C.projects, projectId, project);
      // Every active member is allocated to a new project; an admin narrows it afterwards.
      for (const m of members) {
        if (m.status === 'active') tx.update(C.members, m.id, { projectIds: [...m.projectIds, projectId] });
      }
    });
  } catch (error) {
    if (!(error instanceof AlreadyExists)) throw error;
    const key = await deps.store.get<{ teamId: string; projectId: string }>(C.projectKeys, keyId);
    if (key && key.teamId === team.id) {
      const existing = await deps.store.get<ProjectDoc>(C.projects, key.projectId);
      if (existing) return projectView(existing, members, 0);
    }
    // UC-21 E1. The other team is not named: a team's data is visible only to its members.
    throw new Refused(409, 'project_tracked_elsewhere', 'This project is already tracked by another team.');
  }
  await audit(deps, { teamId: team.id, target: `project:${projectId}`, action: 'project_tracked', cause: `member:${member.id}`, detail: { gitlabPath: path } });
  await touchTeam(deps, team.id);
  const allocated = members.map((m) => (m.status === 'active' ? { ...m, projectIds: [...m.projectIds, projectId] } : m));
  return projectView({ ...project, id: projectId }, allocated, 0);
}

export async function patchProject(deps: Deps, admin: Stored<MemberDoc>, projectId: string, patch: { name?: string; archived?: boolean; memberIds?: string[] }): Promise<ProjectView> {
  requireAdmin(admin);
  const project = await deps.store.get<ProjectDoc>(C.projects, projectId);
  if (!project || project.teamId !== admin.teamId) throw new Refused(404, 'not_found', 'There is no such project.');
  const members = await teamMembers(deps, admin.teamId);
  const change: Partial<ProjectDoc> = {};
  if (patch.name !== undefined && patch.name.trim() !== '') change.name = patch.name.trim();
  if (patch.archived !== undefined) change.archivedAt = patch.archived ? (project.archivedAt ?? deps.now().toISOString()) : null;

  const wanted = patch.memberIds ? new Set(patch.memberIds) : null;
  if (wanted && [...wanted].some((id) => !members.some((m) => m.id === id))) {
    throw new Refused(400, 'unknown_member', 'One of the members does not belong to this team.', { field: 'memberIds' });
  }
  await deps.store.transaction(async (tx) => {
    if (Object.keys(change).length > 0) tx.update(C.projects, projectId, change);
    if (wanted) {
      for (const m of members) {
        const has = m.projectIds.includes(projectId);
        if (wanted.has(m.id) && !has) tx.update(C.members, m.id, { projectIds: [...m.projectIds, projectId] });
        if (!wanted.has(m.id) && has) tx.update(C.members, m.id, { projectIds: m.projectIds.filter((id) => id !== projectId) });
      }
    }
  });
  await audit(deps, { teamId: admin.teamId, target: `project:${projectId}`, action: 'project_changed', cause: `member:${admin.id}`, detail: { fields: Object.keys(patch) } });
  await touchTeam(deps, admin.teamId);

  const after = wanted
    ? members.map((m) => ({ ...m, projectIds: wanted.has(m.id) ? [...new Set([...m.projectIds, projectId])] : m.projectIds.filter((id) => id !== projectId) }))
    : members;
  const open = await deps.store.query<MergeRequestDoc>(C.mergeRequests, [['teamId', '==', admin.teamId], ['open', '==', true]]);
  return projectView({ ...project, ...change }, after, open.filter((mr) => mr.projectId === projectId).length);
}
