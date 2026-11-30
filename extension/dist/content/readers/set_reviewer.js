// The extension's one change to GitLab: the reviewer field of an MR, and only after its user
// clicked "Set as reviewer in GitLab" (UC-25 step 7; constitution article 4; AGENTS.md rule 1).
// It runs in the page, as the member, through GitLab's own REST interface: with the member's
// session and the CSRF token the page states, and without any token of Balto's.
// Deliberately absent, here and everywhere: approve, merge, close, comment, push.
//
// Not yet run against a signed-in GitLab (the same open point as the reader, T0.23).
const isUser = (value) => typeof value === 'object' && value !== null && typeof value.id === 'number' && typeof value.username === 'string';
/**
 * Adds the person to the reviewers GitLab already shows. True when GitLab shows them afterwards
 * as far as this call can tell; the panel then has GitLab read again and shows what it shows.
 * False on anything else (UC-25 E5): nothing is guessed and nothing is retried.
 */
export async function setReviewerInGitLab(fetchFn, csrfToken, target) {
    if (!csrfToken)
        return false;
    const api = `${target.base}/api/v4`;
    const mr = `${api}/projects/${encodeURIComponent(target.projectPath)}/merge_requests/${target.iid}`;
    const get = { method: 'GET', headers: { Accept: 'application/json' }, credentials: 'same-origin' };
    try {
        const found = await fetchFn(`${api}/users?username=${encodeURIComponent(target.username)}`, get);
        const users = found.status === 200 ? await found.json() : [];
        const user = (Array.isArray(users) ? users : []).filter(isUser).find((u) => u.username.toLowerCase() === target.username.toLowerCase());
        if (!user)
            return false;
        const read = await fetchFn(mr, get);
        if (read.status !== 200)
            return false;
        const reviewers = (await read.json()).reviewers;
        if (!Array.isArray(reviewers))
            return false;
        const ids = reviewers.filter(isUser).map((r) => r.id);
        if (ids.includes(user.id))
            return true;
        const written = await fetchFn(mr, {
            method: 'PUT',
            headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
            body: JSON.stringify({ reviewer_ids: [...ids, user.id] }),
            credentials: 'same-origin',
        });
        return written.status >= 200 && written.status < 300;
    }
    catch {
        return false;
    }
}
