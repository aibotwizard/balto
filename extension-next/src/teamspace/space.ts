// Reading and writing a team space (plan E4.1 to E4.3, UC-29). A team space is a GitLab project with
// the topic `balto-team`: team.json on its default branch, written by admins, and one file per
// member on the branch `members`, written only by that member.
import { ACCESS, isFailure, type GitLabPort, type ProjectMember, type ReaderFailure, type SpaceRef, type WriteFailure } from '../gitlab/port';
import { defaultAgreement, emptyMemberFile, memberSchema, parseFile, serialise, teamSchema, type MemberFile, type TeamFile } from './schemas';

export const MEMBERS_BRANCH = 'members';
export const TEAM_FILE = 'team.json';
export const memberPath = (username: string): string => `members/${username}.json`;

export type StoredFile<T> = { value: T | null; error: string | null; blobId: string | null; lastCommitId: string | null };

export type SpaceMember = {
  username: string;
  name: string;
  id: number;
  avatarUrl: string | null;
  accessLevel: number;
  file: StoredFile<MemberFile>;
};

export type SpaceState = {
  ref: SpaceRef;
  team: StoredFile<TeamFile>;
  members: SpaceMember[];
  readAt: string;
};

export const isAdmin = (member: Pick<SpaceMember, 'accessLevel'> | undefined): boolean => (member?.accessLevel ?? 0) >= ACCESS.maintainer;
/** Developer or more: may review, and is the team (specification, section 3). */
export const isDeveloper = (member: Pick<SpaceMember, 'accessLevel'>): boolean => member.accessLevel >= ACCESS.developer;

async function readFile<T>(gitlab: GitLabPort, project: string, path: string, ref: string, blobId: string | null, previous: StoredFile<T> | undefined, parse: (text: string) => { ok: true; value: T } | { ok: false; error: string }): Promise<StoredFile<T> | ReaderFailure> {
  // E4.1 AC3: a file whose blob did not change is not read again.
  if (previous && blobId !== null && previous.blobId === blobId) return previous;
  const file = await gitlab.file(project, path, ref);
  if (isFailure(file)) return file;
  if (file === null) return { value: null, error: null, blobId: null, lastCommitId: null };
  const parsed = parse(file.content);
  return parsed.ok ? { value: parsed.value, error: null, blobId: file.blobId, lastCommitId: file.lastCommitId } : { value: null, error: parsed.error, blobId: file.blobId, lastCommitId: file.lastCommitId };
}

/** Reads the space, reusing every file whose blob is unchanged since `previous`. */
export async function readSpace(gitlab: GitLabPort, ref: SpaceRef, previous: SpaceState | null, now: string): Promise<SpaceState | ReaderFailure> {
  const same = previous && previous.ref.id === ref.id ? previous : null;
  const [rootTree, memberTree, people] = await Promise.all([gitlab.tree(ref.path, '', ref.defaultBranch), gitlab.tree(ref.path, 'members', MEMBERS_BRANCH), gitlab.projectMembers(ref.path)]);
  if (isFailure(rootTree)) return rootTree;
  if (isFailure(memberTree)) return memberTree;
  if (isFailure(people)) return people;

  const teamBlob = rootTree?.find((e) => e.path === TEAM_FILE)?.blobId ?? null;
  const team = teamBlob === null ? { value: null, error: 'team.json is missing', blobId: null, lastCommitId: null } : await readFile(gitlab, ref.path, TEAM_FILE, ref.defaultBranch, teamBlob, same?.team, (t) => parseFile(teamSchema, t));
  if (isFailure(team)) return team;

  const blobs = new Map((memberTree ?? []).map((e) => [e.path, e.blobId]));
  const members: SpaceMember[] = [];
  for (const person of [...people].sort((a, b) => (a.username < b.username ? -1 : 1))) {
    const path = memberPath(person.username);
    const blobId = blobs.get(path) ?? null;
    const before = same?.members.find((m) => m.username === person.username)?.file;
    const file: StoredFile<MemberFile> | ReaderFailure = blobId === null ? { value: null, error: null, blobId: null, lastCommitId: null } : await readFile(gitlab, ref.path, path, MEMBERS_BRANCH, blobId, before, (t) => parseFile(memberSchema, t));
    if (isFailure(file)) return file;
    members.push({ username: person.username, name: person.name, id: person.id, avatarUrl: person.avatarUrl, accessLevel: person.accessLevel, file });
  }
  return { ref, team, members, readAt: now };
}

/**
 * Changes the member's own file (E4.3). Only `members/<me>.json` on the branch `members` is ever
 * written: the path is built here from the signed-in username and nothing else.
 * A conflict (the member's other browser saved meanwhile) reads the file again and applies the change once more.
 */
export async function updateMyFile(gitlab: GitLabPort, ref: SpaceRef, me: string, change: (file: MemberFile) => MemberFile, now: string): Promise<{ file: MemberFile } | WriteFailure | ReaderFailure> {
  const path = memberPath(me);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const current = await gitlab.file(ref.path, path, MEMBERS_BRANCH);
    if (isFailure(current)) return current;
    let base = emptyMemberFile();
    if (current) {
      const parsed = parseFile(memberSchema, current.content);
      if (parsed.ok) base = parsed.value;
    }
    // E4.3 AC3: past entries are dropped at each write.
    const next = prune(change(base), now);
    const failure = await gitlab.commitFile(ref.path, MEMBERS_BRANCH, path, serialise(next), current?.lastCommitId ?? null, `Balto: ${me} updates their hours and reviews`);
    if (failure === null) return { file: next };
    if (failure.kind !== 'conflict') return failure.kind === 'refused' ? { kind: 'refused', detail: `${failure.detail} Ask an admin for the Developer role in ${ref.name}.` } : failure;
  }
  return { kind: 'conflict', detail: 'Your file changed twice while saving. Try again.' };
}

/** Removes time off, commitments and declines that lie in the past. */
export function prune(file: MemberFile, now: string): MemberFile {
  const weekAgo = new Date(Date.parse(now) - 7 * 24 * 3600 * 1000).toISOString();
  return {
    ...file,
    timeOff: file.timeOff.filter((t) => t.to > now),
    commitments: file.commitments.filter((c) => c.by > weekAgo),
    declined: file.declined.filter((d) => d.at > new Date(Date.parse(now) - 30 * 24 * 3600 * 1000).toISOString()),
    availability: file.availability.state === 'away' && file.availability.until !== null && file.availability.until <= now ? { state: 'available', until: null } : file.availability,
  };
}

/** Changes team.json. Admins only; GitLab refuses a push to the protected branch otherwise. */
export async function updateTeamFile(gitlab: GitLabPort, ref: SpaceRef, change: (file: TeamFile) => TeamFile, message: string): Promise<{ file: TeamFile } | WriteFailure | ReaderFailure> {
  const current = await gitlab.file(ref.path, TEAM_FILE, ref.defaultBranch);
  if (isFailure(current)) return current;
  if (!current) return { kind: 'refused', detail: 'team.json is missing from the team space.' };
  const parsed = parseFile(teamSchema, current.content);
  if (!parsed.ok) return { kind: 'refused', detail: `team.json cannot be read: ${parsed.error}` };
  const next = change(parsed.value);
  const failure = await gitlab.commitFile(ref.path, ref.defaultBranch, TEAM_FILE, serialise(next), current.lastCommitId, message);
  return failure ?? { file: next };
}

/** UC-29 steps 1 and 2: creates `balto-team` in a group, with team.json, the branch and the topic. */
export async function createSpace(gitlab: GitLabPort, input: { groupId: number; name: string; me: string; projects: string[]; now: string }): Promise<{ ref: SpaceRef; created: string[] } | WriteFailure | ReaderFailure> {
  const project = await gitlab.createProject(input.groupId, input.name, 'balto-team');
  if ('kind' in project) {
    if (project.kind === 'refused') return { kind: 'refused', detail: `GitLab did not let you create a project in this group: ${project.detail} Use an existing project, or ask an Owner of the group.` };
    return project;
  }
  const team: TeamFile = { schema: 1, name: input.name, projects: input.projects.map((path) => ({ path })), agreement: defaultAgreement(input.me, input.now), holidays: [], jiraUrl: null };
  const steps: [string, () => Promise<WriteFailure | null>][] = [
    ['team.json', () => gitlab.commitFile(project.path, project.defaultBranch, TEAM_FILE, serialise(team), null, 'Balto: the team space')],
    [`the branch ${MEMBERS_BRANCH}`, () => gitlab.createBranch(project.path, MEMBERS_BRANCH, project.defaultBranch)],
    [`members/${input.me}.json`, () => gitlab.commitFile(project.path, MEMBERS_BRANCH, memberPath(input.me), serialise(emptyMemberFile()), null, `Balto: ${input.me} joins`)],
  ];
  const created = [`the project ${project.path} with the topic balto-team`];
  for (const [what, step] of steps) {
    const failure = await step();
    if (failure) return { kind: failure.kind, detail: `Created ${created.join(', ')}, but not ${what}: ${failure.detail}` };
    created.push(what);
  }
  return { ref: project, created };
}

export const memberOf = (space: SpaceState | null, username: string): SpaceMember | undefined => space?.members.find((m) => m.username === username);
export type { ProjectMember };
