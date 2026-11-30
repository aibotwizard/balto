export const NOT_CONNECTED = { connection: null, problem: null, lastSync: null };
const KEY = 'balto.status';
export function createStatusStore(area) {
    return {
        async get() {
            const value = (await area.get(KEY))[KEY];
            return value && typeof value === 'object' ? value : NOT_CONNECTED;
        },
        async set(status) {
            await area.set({ [KEY]: status });
        },
    };
}
/** The toolbar icon (X1): no mark when synced, "!" when the member is needed, grey when off. */
export function badgeOf(status) {
    if (!status.connection && !status.problem)
        return { text: '', color: '#8a8f98', title: 'Balto: not connected' };
    if (status.problem?.kind === 'token_refused')
        return { text: '!', color: '#b45309', title: 'Balto: your token expired or was revoked' };
    if (status.problem?.kind === 'unreachable')
        return { text: '!', color: '#b45309', title: 'Balto cannot be reached' };
    if (status.problem?.kind === 'slowed_down')
        return { text: '', color: '#8a8f98', title: 'Balto asked this browser to slow down' };
    if (status.connection && !status.connection.gitlabUrl)
        return { text: '!', color: '#b45309', title: 'Your team has not set its GitLab address yet' };
    if (status.gitlab?.kind === 'not_signed_in')
        return { text: '!', color: '#b45309', title: 'You are not signed in to GitLab. Balto sends nothing.' };
    if (status.gitlab?.kind === 'reader_out_of_date')
        return { text: '!', color: '#b45309', title: 'Balto cannot read this GitLab version yet' };
    const count = status.lastSync?.count;
    return { text: '', color: '#8a8f98', title: count === undefined ? 'Balto: connected' : `Balto: synced ${count} ${count === 1 ? 'MR' : 'MRs'}` };
}
