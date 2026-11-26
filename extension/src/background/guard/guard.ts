// The scope guard (C3, AGENTS.md rule 19). Everything the extension sends passes here.
// It drops an observation for another GitLab address, for a project the team does not track,
// or with a field the contract does not name (UC-24 E5, constitution article 12).
import type { components } from '../../api/api.js';
import { checkAgainstSchema } from './schema_check.js';

export type MrObservation = components['schemas']['MrObservation'];

/** What the guard knows of the team, from GET /api/v1/me. */
export type Scope = { gitlabUrl: string | null; projectPaths: readonly string[] };

export type GuardResult =
  | { ok: true; observation: MrObservation }
  | { ok: false; reason: 'no_address' | 'other_address' | 'untracked_project' | 'outside_schema'; detail: string };

const sameAddress = (a: string, b: string) => a.replace(/\/+$/, '').toLowerCase() === b.replace(/\/+$/, '').toLowerCase();

/** Whether a link lies under the base address: the address itself, or a path below it. */
export function isUnder(base: string, link: string): boolean {
  const root = base.replace(/\/+$/, '').toLowerCase();
  const target = link.toLowerCase();
  return target === root || target.startsWith(`${root}/`);
}

export function guardObservation(candidate: unknown, scope: Scope): GuardResult {
  if (!scope.gitlabUrl) return { ok: false, reason: 'no_address', detail: 'The team has not set its GitLab address.' };
  const problem = checkAgainstSchema('MrObservation', candidate);
  if (problem) return { ok: false, reason: 'outside_schema', detail: problem };
  const observation = candidate as MrObservation;
  if (!sameAddress(observation.gitlabUrl, scope.gitlabUrl) || !isUnder(scope.gitlabUrl, observation.webUrl)) {
    return { ok: false, reason: 'other_address', detail: 'This MR is not on the team\'s GitLab address.' };
  }
  const tracked = scope.projectPaths.some((path) => path.toLowerCase() === observation.projectPath.toLowerCase());
  if (!tracked) return { ok: false, reason: 'untracked_project', detail: `${observation.projectPath} is not tracked by the team.` };
  return { ok: true, observation };
}

/** Splits candidates into the observations that may be sent and the ones dropped, with why. */
export function guardAll(candidates: readonly unknown[], scope: Scope): { send: MrObservation[]; dropped: Exclude<GuardResult, { ok: true }>[] } {
  const send: MrObservation[] = [];
  const dropped: Exclude<GuardResult, { ok: true }>[] = [];
  for (const candidate of candidates) {
    const result = guardObservation(candidate, scope);
    if (result.ok) send.push(result.observation);
    else dropped.push(result);
  }
  return { send, dropped };
}
