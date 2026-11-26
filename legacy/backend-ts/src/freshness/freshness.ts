// Knows when each MR was last seen and which MRs Balto wants looked at again (UC-04 E3, UC-24 A4).
import { C, type FreshLookDoc, type MemberDoc, type ReaderReportDoc } from '../core/model';
import type { Deps, Stored } from '../core/ports';
import { randomId } from '../core/secrets';

export const FRESH_FOR_MINUTES = 30;
/** After "I reviewed it" or "Check now" the MR reads "Checking" this long, unless a browser answers sooner (UC-06 E3). */
export const CHECKING_FOR_MINUTES = 2;

/** No reminder is sent on an observation older than this (constitution article 10). */
export function isFreshEnough(lastSeenAt: string, now: Date): boolean {
  return now.getTime() - Date.parse(lastSeenAt) <= FRESH_FOR_MINUTES * 60 * 1000;
}

export type FreshLookView = { webUrl: string; projectPath: string; iid: number; reason: FreshLookDoc['reason'] };

export type FreshLookWanted = { teamId: string; projectId: string; mergeRequestId: string; webUrl: string; projectPath: string; iid: number; reason: FreshLookDoc['reason'] };

export async function wantFreshLook(deps: Deps, look: FreshLookWanted): Promise<FreshLookView> {
  // One open request per MR: its ID is the MR's.
  await deps.store.set(C.freshLooks, look.mergeRequestId, { ...look, wantedAt: deps.now().toISOString(), answeredAt: null });
  return { webUrl: look.webUrl, projectPath: look.projectPath, iid: look.iid, reason: look.reason };
}

/**
 * UC-06 E3, UC-04 E3: a member asks for a fresh look, with "I reviewed it" or "Check now". Nothing
 * about the MR is recorded: it changes when a browser has seen it.
 */
export async function askFreshLook(deps: Deps, mr: { id: string; teamId: string; projectId: string; webUrl: string; gitlabIid: number }, reason: FreshLookDoc['reason'] = 'member_asked'): Promise<void> {
  const project = await deps.store.get<{ gitlabPath: string }>(C.projects, mr.projectId);
  if (!project) return;
  await wantFreshLook(deps, { teamId: mr.teamId, projectId: mr.projectId, mergeRequestId: mr.id, webUrl: mr.webUrl, projectPath: project.gitlabPath, iid: mr.gitlabIid, reason });
}

/** A new observation of the MR answers the request. */
export async function answerFreshLook(deps: Deps, mergeRequestId: string): Promise<void> {
  const look = await deps.store.get<FreshLookDoc>(C.freshLooks, mergeRequestId);
  if (look && look.answeredAt === null) await deps.store.update(C.freshLooks, mergeRequestId, { answeredAt: deps.now().toISOString() });
}

/** UC-06 E3: the MRs of a team that a member asked to have looked at again, not answered yet and asked no longer than two minutes ago. */
export async function mergeRequestsBeingChecked(deps: Deps, teamId: string): Promise<Set<string>> {
  const looks = await deps.store.query<FreshLookDoc>(C.freshLooks, [['teamId', '==', teamId], ['answeredAt', '==', null]]);
  const since = new Date(deps.now().getTime() - CHECKING_FOR_MINUTES * 60_000).toISOString();
  return new Set(looks.filter((l) => l.reason === 'member_asked' && l.wantedAt >= since).map((l) => l.mergeRequestId));
}

/** The fresh looks wanted in the projects this member is allocated to. */
export async function freshLooksFor(deps: Deps, member: Stored<MemberDoc>): Promise<FreshLookView[]> {
  const looks = await deps.store.query<FreshLookDoc>(C.freshLooks, [['teamId', '==', member.teamId], ['answeredAt', '==', null]]);
  return looks
    .filter((l) => member.projectIds.includes(l.projectId))
    .map((l) => ({ webUrl: l.webUrl, projectPath: l.projectPath, iid: l.iid, reason: l.reason }));
}

/** UC-24 E2: a reader could not find a field. Kept once per GitLab version and reader version. */
export async function reportReaderOutOfDate(deps: Deps, member: Stored<MemberDoc>, input: { gitlabVersion: string | null; readerVersion: string; detail: string }): Promise<void> {
  const existing = await deps.store.query<ReaderReportDoc>(C.readerReports, [['teamId', '==', member.teamId]]);
  if (existing.some((r) => r.gitlabVersion === input.gitlabVersion && r.readerVersion === input.readerVersion)) return;
  const doc: ReaderReportDoc = { teamId: member.teamId, ...input, reportedBy: member.id, reportedAt: deps.now().toISOString() };
  await deps.store.create(C.readerReports, randomId(), doc);
}
