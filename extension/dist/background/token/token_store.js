const SERVER = 'balto.server';
const TOKENS = 'balto.tokens';
const TOKEN_SHAPE = /^balto_[A-Za-z0-9_-]{16,200}$/;
/** Whether a pasted text looks like a Balto token: it starts with `balto_` (UC-23 rules). */
export function looksLikeToken(text) {
    return TOKEN_SHAPE.test(text.trim());
}
export function createTokenStore(area) {
    let locked = false;
    const lockDown = async () => {
        if (locked)
            return;
        await area.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
        locked = true;
    };
    const read = async () => {
        await lockDown();
        const stored = await area.get([SERVER, TOKENS]);
        const server = typeof stored[SERVER] === 'string' && stored[SERVER] !== '' ? stored[SERVER] : null;
        const tokens = stored[TOKENS] && typeof stored[TOKENS] === 'object' ? stored[TOKENS] : {};
        return { server, tokens };
    };
    return {
        lockDown,
        async get() {
            const { server, tokens } = await read();
            const token = server ? tokens[server] : undefined;
            return server && typeof token === 'string' && token !== '' ? { server, token } : null;
        },
        async server() {
            return (await read()).server;
        },
        async set(server, token) {
            const { tokens } = await read();
            await area.set({ [SERVER]: server, [TOKENS]: { ...tokens, [server]: token.trim() } });
        },
        async clear() {
            const { server, tokens } = await read();
            if (!server)
                return;
            const { [server]: _gone, ...rest } = tokens;
            void _gone;
            await area.set({ [TOKENS]: rest });
        },
    };
}
