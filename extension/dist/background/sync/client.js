import { EXTENSION_VERSION } from '../../config.js';
export function createBaltoClient(fetchFn) {
    async function call(auth, method, path, body) {
        let response;
        try {
            response = await fetchFn(`${auth.server}${path}`, {
                method,
                headers: {
                    Authorization: `Bearer ${auth.token}`,
                    Accept: 'application/json',
                    ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
                },
                ...(body === undefined ? {} : { body: JSON.stringify(body) }),
            });
        }
        catch {
            return { ok: false, kind: 'unreachable' };
        }
        let payload = null;
        try {
            payload = await response.json();
        }
        catch {
            payload = null;
        }
        if (response.status >= 200 && response.status < 300)
            return { ok: true, value: payload };
        const refusal = (payload ?? {});
        if (response.status === 401)
            return { ok: false, kind: 'token_refused' };
        if (response.status === 429)
            return { ok: false, kind: 'slowed_down', retryAfterSeconds: refusal.retryAfterSeconds ?? 60 };
        if (response.status >= 500)
            return { ok: false, kind: 'unreachable' };
        return { ok: false, kind: 'refused', error: refusal.error ?? 'refused', message: refusal.message ?? 'Balto refused the request.' };
    }
    return {
        me: (auth) => call(auth, 'GET', '/api/v1/me'),
        postObservations: (auth, batch) => call(auth, 'POST', '/api/v1/observations', { ...batch, extensionVersion: EXTENSION_VERSION }),
        putAddresses: (auth, input) => call(auth, 'PUT', '/api/v1/team/addresses', input),
        freshLooks: (auth) => call(auth, 'GET', '/api/v1/fresh-looks'),
        readerReport: (auth, report) => call(auth, 'POST', '/api/v1/reader-reports', report),
        panel: (auth, mergeRequestUrl) => call(auth, 'GET', `/api/v1/panel?url=${encodeURIComponent(mergeRequestUrl)}`),
        putReviewPlan: (auth, input) => call(auth, 'PUT', '/api/v1/review-plans', input),
        panelAction: (auth, mergeRequestId, action) => call(auth, 'POST', `/api/v1/merge-requests/${encodeURIComponent(mergeRequestId)}/actions`, action),
    };
}
