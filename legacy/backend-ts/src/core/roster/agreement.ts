// The working agreement (UC-03): the team's published versions and the one draft of the next.
// Each published version is kept for good; a review is governed by the version that was in force
// when it was requested. The rules themselves are in agreement_rules.ts and are pure.
import { auditInTx } from '../audit/audit';
import { C, type AgreementVersionDoc, type MemberDoc, type MergeRequestDoc, type ProjectDoc, type TeamDoc, type TeamHolidayDoc } from '../model';
import { Refused, type Deps, type Stored } from '../ports';
import { requireAdmin } from '../teams/teams';
import {
  AGREEMENT_RANGES,
  DEFAULT_AGREEMENT,
  agreementChanges,
  invalidValue,
  nobodyEligible,
  normalised,
  previewAgreement,
  type AgreementChange,
  type AgreementPreview,
  type AgreementValues,
  type PastReview,
  type PublishedAgreement,
} from './agreement_rules';

const draftId = (teamId: string) => `${teamId}_draft`;
const versionId = (teamId: string, version: number) => `${teamId}_v${version}`;
const fullName = (member: MemberDoc | undefined) => (member ? `${member.firstName} ${member.lastName}` : 'A former member');

export type ChangeView = { field: AgreementChange['field']; projectName: string | null; from: string | null; to: string | null };
export type VersionView = { version: number; publishedAt: string; publishedBy: string; values: AgreementValues; changes: ChangeView[] };
export type AgreementView = {
  current: VersionView | null;
  draft: { by: string; since: string; mine: boolean } | null;
  values: AgreementValues;
  defaults: AgreementValues;
  ranges: typeof AGREEMENT_RANGES;
  canEdit: boolean;
  memberCount: number;
  projects: { id: string; name: string }[];
  changes: ChangeView[];
  preview: AgreementPreview;
};

type Published = Stored<AgreementVersionDoc> & { version: number; publishedAt: string };
type Loaded = { versions: Published[]; draft: Stored<AgreementVersionDoc> | null };

function split(docs: Stored<AgreementVersionDoc>[]): Loaded {
  const versions = docs.filter((d): d is Published => d.version !== null && d.publishedAt !== null).sort((a, b) => b.version - a.version);
  return { versions, draft: docs.find((d) => d.version === null) ?? null };
}

async function load(deps: Deps, teamId: string): Promise<Loaded> {
  return split(await deps.store.query<AgreementVersionDoc>(C.agreementVersions, [['teamId', '==', teamId]]));
}

/** The team's published versions, newest first, for whoever needs the version that governs a review. */
export async function publishedAgreements(deps: Deps, teamId: string): Promise<PublishedAgreement[]> {
  return (await load(deps, teamId)).versions.map((v) => ({ version: v.version, publishedAt: v.publishedAt, values: v.values }));
}

/** When the review of an MR was first asked for: the start of its first interval that waits for a reviewer. */
export function reviewRequestedAt(mr: Pick<MergeRequestDoc, 'timeline'>): string | null {
  return mr.timeline.find((i) => i.state === 'needs_reviewer' || i.state === 'waiting_for_review')?.startedAt ?? null;
}

function changeViews(changes: AgreementChange[], projects: Stored<ProjectDoc>[]): ChangeView[] {
  return changes.map((c) => ({
    field: c.field,
    projectName: c.projectId === null ? null : (projects.find((p) => p.id === c.projectId)?.name ?? 'A removed project'),
    from: c.from,
    to: c.to,
  }));
}

function versionView(doc: Published, members: Stored<MemberDoc>[], projects: Stored<ProjectDoc>[]): VersionView {
  return {
    version: doc.version,
    publishedAt: doc.publishedAt,
    publishedBy: fullName(members.find((m) => m.id === doc.publishedBy)),
    values: doc.values,
    changes: changeViews(doc.changes, projects),
  };
}

async function teamData(deps: Deps, teamId: string) {
  const [members, projects, holidays, mrs] = await Promise.all([
    deps.store.query<MemberDoc>(C.members, [['teamId', '==', teamId]]),
    deps.store.query<ProjectDoc>(C.projects, [['teamId', '==', teamId]]),
    deps.store.query<TeamHolidayDoc>(C.teamHolidays, [['teamId', '==', teamId]]),
    deps.store.query<MergeRequestDoc>(C.mergeRequests, [['teamId', '==', teamId]]),
  ]);
  return { members, projects, holidays, mrs };
}

/** UC-03 steps 1 and 2: what the agreement screen shows to this member. */
export async function agreementView(deps: Deps, viewer: Stored<MemberDoc>): Promise<AgreementView> {
  const [{ versions, draft }, data] = await Promise.all([load(deps, viewer.teamId), teamData(deps, viewer.teamId)]);
  const current = versions[0] ?? null;
  const mine = draft !== null && draft.draftBy === viewer.id;
  // A draft is its admin's own until it is published: everyone else sees the version in force.
  const values = (mine ? draft.values : null) ?? current?.values ?? DEFAULT_AGREEMENT;
  const active = data.members.filter((m) => m.status === 'active');
  const history: PastReview[] = data.mrs.flatMap((mr) => {
    const requestedAt = reviewRequestedAt(mr);
    return requestedAt !== null && mr.firstResponseMinutes !== null ? [{ projectId: mr.projectId, requestedAt, firstResponseMinutes: mr.firstResponseMinutes }] : [];
  });
  return {
    current: current ? versionView(current, data.members, data.projects) : null,
    draft: draft ? { by: fullName(data.members.find((m) => m.id === draft.draftBy)), since: draft.draftSince ?? '', mine } : null,
    values,
    defaults: DEFAULT_AGREEMENT,
    ranges: AGREEMENT_RANGES,
    canEdit: viewer.role === 'admin' && (draft === null || mine),
    memberCount: active.length,
    projects: data.projects.filter((p) => p.archivedAt === null).map((p) => ({ id: p.id, name: p.name })).sort((a, b) => a.name.localeCompare(b.name, 'en')),
    changes: mine && current ? changeViews(agreementChanges(current.values, draft.values), data.projects) : [],
    preview: previewAgreement(values, current?.values ?? null, history, { now: deps.now(), holidays: data.holidays.map((h) => h.day), activeMembers: active.length }),
  };
}

function mustOwn(draft: Stored<AgreementVersionDoc> | null, admin: Stored<MemberDoc>, members: Stored<MemberDoc>[]): void {
  if (draft && draft.draftBy !== admin.id) {
    const owner = fullName(members.find((m) => m.id === draft.draftBy));
    throw new Refused(409, 'draft_by_another_admin', `${owner} is editing a draft. It is read only until it is published or discarded.`);
  }
}

/** UC-03 step 1: keep the admin's draft of the next version. An invalid value is refused with its range (E1). */
export async function saveDraft(deps: Deps, admin: Stored<MemberDoc>, input: AgreementValues): Promise<void> {
  requireAdmin(admin);
  const values = normalised(input);
  const invalid = invalidValue(values);
  if (invalid) throw new Refused(400, invalid.code, invalid.message, { field: invalid.field });
  const projects = await deps.store.query<ProjectDoc>(C.projects, [['teamId', '==', admin.teamId]]);
  for (const target of values.projectResponseTargets) {
    if (!projects.some((p) => p.id === target.projectId && p.archivedAt === null)) {
      throw new Refused(400, 'unknown_project', 'A response target names a project this team does not track.', { field: 'projectResponseTargets' });
    }
  }
  await deps.store.transaction(async (tx) => {
    const draft = await tx.get<AgreementVersionDoc>(C.agreementVersions, draftId(admin.teamId));
    const members = draft && draft.draftBy !== admin.id ? await tx.query<MemberDoc>(C.members, [['teamId', '==', admin.teamId]]) : [];
    mustOwn(draft, admin, members);
    const doc: AgreementVersionDoc = {
      teamId: admin.teamId,
      version: null,
      values,
      changes: [],
      publishedAt: null,
      publishedBy: null,
      draftBy: admin.id,
      draftSince: draft?.draftSince ?? deps.now().toISOString(),
    };
    tx.set(C.agreementVersions, draftId(admin.teamId), doc);
  });
}

export async function discardDraft(deps: Deps, admin: Stored<MemberDoc>): Promise<void> {
  requireAdmin(admin);
  await deps.store.transaction(async (tx) => {
    const draft = await tx.get<AgreementVersionDoc>(C.agreementVersions, draftId(admin.teamId));
    const members = draft && draft.draftBy !== admin.id ? await tx.query<MemberDoc>(C.members, [['teamId', '==', admin.teamId]]) : [];
    mustOwn(draft, admin, members);
    if (draft) tx.delete(C.agreementVersions, draftId(admin.teamId));
  });
}

/**
 * UC-03 step 3: the draft becomes the next version. It governs the reviews requested from now on
 * (step 4); the versions before it stay as they are. Rules that leave nobody eligible are not
 * published (E2).
 */
export async function publishDraft(deps: Deps, admin: Stored<MemberDoc>): Promise<number> {
  requireAdmin(admin);
  return deps.store.transaction(async (tx) => {
    const [docs, team, members] = await Promise.all([
      tx.query<AgreementVersionDoc>(C.agreementVersions, [['teamId', '==', admin.teamId]]),
      tx.get<TeamDoc>(C.teams, admin.teamId),
      tx.query<MemberDoc>(C.members, [['teamId', '==', admin.teamId]]),
    ]);
    const { versions, draft } = split(docs);
    mustOwn(draft, admin, members);
    if (!draft) throw new Refused(409, 'no_draft', 'There is no draft to publish.');
    const blocked = nobodyEligible(draft.values);
    if (blocked) throw new Refused(409, 'nobody_eligible', blocked.message, { field: blocked.field });
    const current = versions[0] ?? null;
    const changes = current ? agreementChanges(current.values, draft.values) : [];
    if (current && changes.length === 0) throw new Refused(409, 'nothing_changed', 'This draft changes nothing. Change a value, or discard the draft.');

    const version = (current?.version ?? 0) + 1;
    const now = deps.now().toISOString();
    const doc: AgreementVersionDoc = { teamId: admin.teamId, version, values: draft.values, changes, publishedAt: now, publishedBy: admin.id, draftBy: null, draftSince: null };
    tx.create(C.agreementVersions, versionId(admin.teamId, version), doc);
    tx.delete(C.agreementVersions, draft.id);
    auditInTx(tx, deps, {
      teamId: admin.teamId,
      target: `team:${admin.teamId}`,
      action: 'agreement_published',
      cause: `member:${admin.id}`,
      detail: { version, changed: changes.map((c) => c.field) },
    });
    // Open screens pick the new version up.
    if (team) tx.update(C.teams, admin.teamId, { version: team.version + 1 });
    return version;
  });
}

/** UC-03 step 4: every published version, newest first. */
export async function agreementHistory(deps: Deps, viewer: Stored<MemberDoc>): Promise<VersionView[]> {
  const [{ versions }, members, projects] = await Promise.all([
    load(deps, viewer.teamId),
    deps.store.query<MemberDoc>(C.members, [['teamId', '==', viewer.teamId]]),
    deps.store.query<ProjectDoc>(C.projects, [['teamId', '==', viewer.teamId]]),
  ]);
  return versions.map((v) => versionView(v, members, projects));
}
