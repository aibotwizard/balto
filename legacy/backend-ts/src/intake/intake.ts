// Observation intake (UC-04, UC-24): checks the scope, drops duplicates and stores each
// observation unchanged with the member and token that sent it.
import { createHash } from 'node:crypto';
import { audit } from '../core/audit/audit';
import { C, type MemberDoc, type MergeRequestDoc, type ProjectDoc, type RawEventDoc, type TeamDoc } from '../core/model';
import { AlreadyExists, type Deps, type Stored } from '../core/ports';
import { isUnder, normaliseBaseAddress } from '../core/teams/addresses';
import { touchTeam } from '../core/teams/teams';
import type { MrObservation } from '../core/timeline';
import { answerFreshLook, wantFreshLook, type FreshLookView } from '../freshness/freshness';
import { processMergeRequest } from './process';

const LAST_SEEN_EVERY_MS = 5 * 60 * 1000; // an unchanged MR costs at most one write per five minutes

/** UC-24 A8: an MR that looks exactly as the sending browser last sent it in full. */
export type StillTheSame = { gitlabUrl: string; projectPath: string; iid: number; webUrl: string; fingerprint: string; trigger: MrObservation['trigger'] };
export type HistoryImportProgress = { projectPath: string; read: number; total: number | null; done: boolean };

export type Batch = {
  observations: MrObservation[];
  stillTheSame?: StillTheSame[];
  complete?: boolean;
  projectPath?: string;
  gitlabUser?: { username: string; name: string; isBot: boolean };
  historyImport?: HistoryImportProgress;
};
export type Outcome = { webUrl: string; outcome: 'stored' | 'unchanged' | 'refused' | 'send_in_full'; reason?: string; mergeRequestId?: string };
export type Sender = { member: Stored<MemberDoc>; tokenId: string | null; source: 'extension' | 'api_client' | 'by_hand' };

/**
 * Keys in code-point order, so that the same observation always gives the same text, here and in
 * the extension (extension/src/background/sync/fingerprint.ts). A locale must not change it.
 */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

/** GitLab's update time and the observed fields. How it was read does not count. */
export function fingerprintOf(observation: MrObservation): string {
  const { trigger: _t, readerVersion: _r, gitlabVersion: _g, ...observed } = observation;
  return createHash('sha256').update(canonical(observed)).digest('hex').slice(0, 32);
}

/** The MR's identity and the fingerprint of what was observed. */
export function dedupeKey(mergeRequestId: string, observation: MrObservation): string {
  return `${mergeRequestId}_${fingerprintOf(observation)}`;
}

export function mergeRequestId(projectId: string, iid: number): string {
  return `${projectId}_${iid}`;
}

export async function receiveObservations(deps: Deps, sender: Sender, batch: Batch): Promise<{ results: Outcome[]; freshLooks: FreshLookView[] }> {
  const { member } = sender;
  const now = deps.now();
  const team = await deps.store.get<TeamDoc>(C.teams, member.teamId);
  const projects = (await deps.store.query<ProjectDoc>(C.projects, [['teamId', '==', member.teamId]])).filter((p) => p.archivedAt === null);
  const byPath = new Map(projects.map((p) => [p.gitlabPath.toLowerCase(), p]));
  const results: Outcome[] = [];
  let changed = false;

  // The extension reported: note when, and learn the member's GitLab username from it (UC-19 step 6).
  // This comes first, so that the timelines built below already know who the member is in GitLab.
  const memberPatch: Partial<MemberDoc> = {};
  if (!member.extensionLastReportAt || now.getTime() - Date.parse(member.extensionLastReportAt) > LAST_SEEN_EVERY_MS) memberPatch.extensionLastReportAt = now.toISOString();
  if (batch.gitlabUser && !batch.gitlabUser.isBot && member.gitlabUsername === null) memberPatch.gitlabUsername = batch.gitlabUser.username;
  if (Object.keys(memberPatch).length > 0) {
    await deps.store.update(C.members, member.id, memberPatch);
    changed = true;
  }
  const learnedUsername = memberPatch.gitlabUsername !== undefined;

  /** UC-04 E6: only the team's GitLab address and its tracked projects. Gives the reason when not. */
  const scopeOf = (item: { gitlabUrl: string; webUrl: string; projectPath: string }): Stored<ProjectDoc> | string => {
    const base = normaliseBaseAddress(item.gitlabUrl);
    if (!team?.gitlabUrl || typeof base !== 'string' || base !== team.gitlabUrl || !isUnder(team.gitlabUrl, item.webUrl)) return "This is not the team's GitLab address.";
    return byPath.get(item.projectPath.toLowerCase()) ?? 'This project is not tracked, or is archived.';
  };
  /** "Last seen" costs at most one write per MR in five minutes. */
  const touchLastSeen = async (id: string, existing: Stored<MergeRequestDoc> | null) => {
    if (existing && now.getTime() - Date.parse(existing.lastSeenAt) <= LAST_SEEN_EVERY_MS) return;
    await deps.store.update(C.mergeRequests, id, { lastSeenAt: now.toISOString(), lastSeenBy: member.id });
    changed = true;
  };
  const seenInSnapshot: { projectPath: string; iid: number }[] = [];

  for (const observation of batch.observations) {
    const refuse = (reason: string) => results.push({ webUrl: observation.webUrl, outcome: 'refused', reason });
    // UC-26: only the app records an MR by hand. A token sends what a reader saw.
    if ((observation.trigger === 'by_hand') !== (sender.source === 'by_hand')) {
      refuse(sender.source === 'by_hand' ? 'Not entered by hand.' : 'Only the Balto app records steps by hand.');
      continue;
    }
    const project = scopeOf(observation);
    if (typeof project === 'string') {
      refuse(project);
      continue;
    }
    seenInSnapshot.push(observation);

    const id = mergeRequestId(project.id, observation.iid);
    const eventId = dedupeKey(id, observation);
    const existing = await deps.store.get<MergeRequestDoc>(C.mergeRequests, id);
    if (!existing) {
      const mr: MergeRequestDoc = {
        teamId: member.teamId,
        projectId: project.id,
        gitlabIid: observation.iid,
        title: observation.title,
        webUrl: observation.webUrl,
        open: observation.state === 'opened',
        state: null,
        holder: null,
        round: 1,
        timeline: [],
        accountable: null,
        authorName: observation.author.name,
        agentAuthored: observation.author.isBot,
        authorOutsideTeam: false,
        needsOwner: false,
        draft: observation.draft,
        pipeline: observation.pipeline,
        changedLines: observation.changedLines,
        jiraKey: observation.jiraKeys[0] ?? null,
        aiFindings: null,
        firstResponseMinutes: null,
        timeInReviewMinutes: 0,
        health: { approvedWithoutComments: false, approvedWithinAMinute: false },
        readyAt: null,
        mergedAt: null,
        lastSeenAt: now.toISOString(),
        lastSeenBy: member.id,
        gitlabUpdatedAt: observation.gitlabUpdatedAt,
        enteredBy: sender.source === 'by_hand' ? member.id : null,
      };
      // Two browsers may report a new MR at the same moment: the second create is not an error.
      await deps.store.create(C.mergeRequests, id, mr).catch((error) => {
        if (!(error instanceof AlreadyExists)) throw error;
      });
    }

    const event: RawEventDoc = {
      teamId: member.teamId,
      mergeRequestId: id,
      source: sender.source,
      reportedBy: member.id,
      apiTokenId: sender.tokenId,
      receivedAt: now.toISOString(),
      gitlabUpdatedAt: observation.gitlabUpdatedAt,
      observation,
    };
    let stored = true;
    try {
      await deps.store.create(C.rawEvents, eventId, event); // append-only: never updated, never deleted
    } catch (error) {
      if (!(error instanceof AlreadyExists)) throw error;
      stored = false; // UC-04 step 3, E2, UC-24 E8: nothing differs, only "last seen" moves
    }

    if (stored) {
      await deps.store.update(C.mergeRequests, id, { lastSeenAt: now.toISOString(), lastSeenBy: member.id });
      if (deps.config.processInline) await processMergeRequest(deps, id);
      changed = true;
    } else {
      await touchLastSeen(id, existing);
    }
    await answerFreshLook(deps, id);
    results.push({ webUrl: observation.webUrl, outcome: stored ? 'stored' : 'unchanged', mergeRequestId: id });
  }

  // UC-24 A8: "still the same" counts only when Balto holds exactly that observation. Otherwise the
  // extension is asked to send it in full, so nothing is ever inferred from a fingerprint alone.
  for (const same of batch.stillTheSame ?? []) {
    const project = scopeOf(same);
    if (typeof project === 'string') {
      results.push({ webUrl: same.webUrl, outcome: 'refused', reason: project });
      continue;
    }
    const id = mergeRequestId(project.id, same.iid);
    const [existing, event] = await Promise.all([
      deps.store.get<MergeRequestDoc>(C.mergeRequests, id),
      deps.store.get<RawEventDoc>(C.rawEvents, `${id}_${same.fingerprint}`),
    ]);
    if (!existing || !event || event.teamId !== member.teamId) {
      results.push({ webUrl: same.webUrl, outcome: 'send_in_full' });
      continue;
    }
    seenInSnapshot.push(same);
    await touchLastSeen(id, existing);
    await answerFreshLook(deps, id);
    results.push({ webUrl: same.webUrl, outcome: 'unchanged', mergeRequestId: id });
  }

  // UC-01 step 8, E7: how far this browser's history import of a project has come.
  if (batch.historyImport) {
    const project = byPath.get(batch.historyImport.projectPath.toLowerCase());
    if (project) {
      const { read, total, done } = batch.historyImport;
      await deps.store.update(C.projects, project.id, { historyImport: { read, total, done, by: member.id, updatedAt: now.toISOString() } });
      changed = true;
    }
  }

  // UC-24 step 4: MRs Balto holds as open that a complete snapshot did not contain.
  const freshLooks: FreshLookView[] = [];
  const snapshotProject = batch.complete && batch.projectPath ? byPath.get(batch.projectPath.toLowerCase()) : undefined;
  if (snapshotProject) {
    const seen = new Set(seenInSnapshot.filter((o) => o.projectPath.toLowerCase() === snapshotProject.gitlabPath.toLowerCase()).map((o) => o.iid));
    const open = await deps.store.query<MergeRequestDoc>(C.mergeRequests, [['projectId', '==', snapshotProject.id], ['open', '==', true]]);
    for (const mr of open) {
      if (mr.teamId !== member.teamId || seen.has(mr.gitlabIid)) continue;
      freshLooks.push(
        await wantFreshLook(deps, { teamId: member.teamId, projectId: snapshotProject.id, mergeRequestId: mr.id, webUrl: mr.webUrl, projectPath: snapshotProject.gitlabPath, iid: mr.gitlabIid, reason: 'missing_from_snapshot' }),
      );
    }
  }

  const refused = results.filter((r) => r.outcome === 'refused').length;
  if (refused > 0) {
    await audit(deps, { teamId: member.teamId, target: `token:${sender.tokenId ?? 'session'}`, action: 'observations_refused', cause: `member:${member.id}`, detail: { count: refused } });
  }

  // A member who was unknown in GitLab until now may be the author or reviewer of MRs seen earlier.
  if (learnedUsername && deps.config.processInline) await reprocessOpenMergeRequests(deps, member.teamId);
  if (changed) await touchTeam(deps, member.teamId);
  return { results, freshLooks };
}

/**
 * UC-12 A6, A5, step 2: a calendar change reaching into the past recomputes the clocks of every MR
 * whose timeline runs on or after that moment. Reminders already sent are not withdrawn.
 */
export async function recomputeClocks(deps: Deps, teamId: string, since: string | null): Promise<void> {
  if (since === null || since >= deps.now().toISOString()) return;
  const mrs = await deps.store.query<MergeRequestDoc>(C.mergeRequests, [['teamId', '==', teamId]]);
  const affected = mrs.filter((mr) => mr.open || mr.timeline.some((i) => (i.endedAt ?? mr.lastSeenAt) >= since));
  for (const mr of affected.slice(0, 500)) await processMergeRequest(deps, mr.id);
}

/** Rebuilds the open MRs of a team, after something changed that the timelines depend on. */
export async function reprocessOpenMergeRequests(deps: Deps, teamId: string): Promise<void> {
  const open = await deps.store.query<MergeRequestDoc>(C.mergeRequests, [['teamId', '==', teamId], ['open', '==', true]]);
  for (const mr of open.slice(0, 200)) await processMergeRequest(deps, mr.id);
}
