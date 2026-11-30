import { mrKey } from './fingerprint.js';
const SENT = 'balto.sent';
const PENDING = 'balto.pending';
export const KEEP_PENDING_MS = 24 * 60 * 60 * 1000; // UC-24 E3
const KEEP_SENT = 2000; // fingerprints of the most recently sent MRs
export function createOutbox(area) {
    async function read(key) {
        const value = (await area.get(key))[key];
        return (value && typeof value === 'object' ? value : {});
    }
    return {
        async sentFingerprints() {
            return new Map(Object.entries(await read(SENT)).map(([key, value]) => [key, value.fingerprint]));
        },
        async remember(entries, now) {
            if (entries.length === 0)
                return;
            const sent = await read(SENT);
            for (const { observation, fingerprint } of entries)
                sent[mrKey(observation)] = { fingerprint, at: now.toISOString() };
            const kept = Object.entries(sent).sort(([, a], [, b]) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0)).slice(0, KEEP_SENT);
            await area.set({ [SENT]: Object.fromEntries(kept) });
        },
        async forget(observations) {
            if (observations.length === 0)
                return;
            const sent = await read(SENT);
            for (const o of observations)
                delete sent[mrKey(o)];
            await area.set({ [SENT]: sent });
        },
        async keep(observations, now) {
            if (observations.length === 0)
                return;
            const pending = await read(PENDING);
            for (const observation of observations) {
                const held = pending[mrKey(observation)];
                if (held && held.observation.gitlabUpdatedAt > observation.gitlabUpdatedAt)
                    continue;
                // The 24 hours run from when this state was first kept, not from the last failed try.
                const since = held && held.observation.gitlabUpdatedAt === observation.gitlabUpdatedAt ? held.at : now.toISOString();
                pending[mrKey(observation)] = { observation, at: since };
            }
            await area.set({ [PENDING]: pending });
        },
        async pending(now) {
            const pending = await read(PENDING);
            const cutoff = now.getTime() - KEEP_PENDING_MS;
            const fresh = Object.entries(pending).filter(([, p]) => Date.parse(p.at) >= cutoff);
            if (fresh.length !== Object.keys(pending).length)
                await area.set({ [PENDING]: Object.fromEntries(fresh) });
            return fresh.map(([, p]) => p.observation);
        },
        async release(observations) {
            if (observations.length === 0)
                return;
            const pending = await read(PENDING);
            for (const o of observations) {
                const held = pending[mrKey(o)];
                // Only what was sent: a newer observation kept meanwhile stays.
                if (held && held.observation.gitlabUpdatedAt <= o.gitlabUpdatedAt)
                    delete pending[mrKey(o)];
            }
            await area.set({ [PENDING]: pending });
        },
        async clear() {
            await area.remove([SENT, PENDING]);
        },
    };
}
