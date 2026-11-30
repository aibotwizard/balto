import { checkAgainstSchema } from './schema_check.js';
const sameAddress = (a, b) => a.replace(/\/+$/, '').toLowerCase() === b.replace(/\/+$/, '').toLowerCase();
/** Whether a link lies under the base address: the address itself, or a path below it. */
export function isUnder(base, link) {
    const root = base.replace(/\/+$/, '').toLowerCase();
    const target = link.toLowerCase();
    return target === root || target.startsWith(`${root}/`);
}
export function guardObservation(candidate, scope) {
    if (!scope.gitlabUrl)
        return { ok: false, reason: 'no_address', detail: 'The team has not set its GitLab address.' };
    const problem = checkAgainstSchema('MrObservation', candidate);
    if (problem)
        return { ok: false, reason: 'outside_schema', detail: problem };
    const observation = candidate;
    if (!sameAddress(observation.gitlabUrl, scope.gitlabUrl) || !isUnder(scope.gitlabUrl, observation.webUrl)) {
        return { ok: false, reason: 'other_address', detail: 'This MR is not on the team\'s GitLab address.' };
    }
    const tracked = scope.projectPaths.some((path) => path.toLowerCase() === observation.projectPath.toLowerCase());
    if (!tracked)
        return { ok: false, reason: 'untracked_project', detail: `${observation.projectPath} is not tracked by the team.` };
    return { ok: true, observation };
}
/** Splits candidates into the observations that may be sent and the ones dropped, with why. */
export function guardAll(candidates, scope) {
    const send = [];
    const dropped = [];
    for (const candidate of candidates) {
        const result = guardObservation(candidate, scope);
        if (result.ok)
            send.push(result.observation);
        else
            dropped.push(result);
    }
    return { send, dropped };
}
