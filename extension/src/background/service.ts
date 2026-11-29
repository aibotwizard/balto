// The background service: connects with a token, answers the popup, and sends observations
// through the scope guard. It is the only code that holds the token (AGENTS.md rule 20).
import type { MessageSender } from '../chrome.js';
import { guardAll, type MrObservation } from './guard/guard.js';
import type { BaltoClient, CallResult, FreshLook, Me, ObservationBatch, StillTheSame } from './sync/client.js';
import { fingerprintOf, mrKey } from './sync/fingerprint.js';
import type { Outbox } from './sync/outbox.js';
import { NOT_CONNECTED, type Connection, type GitLabProblem, type Status, type StatusStore } from './status.js';
import { REST_READER_VERSION } from '../content/readers/rest_reader.js';
import { normaliseServerAddress, UNPROTECTED_SERVER } from '../server_address.js';
import { looksLikeToken, type TokenStore } from './token/token_store.js';

/** Messages the popup and the options page may send. A content script may send none of them. */
export type PopupMessage =
  | { type: 'status' }
  /** UC-23 steps 3 and 4, ROADMAP R13: the Balto server's address and a token for it. */
  | { type: 'connect'; server: string; token: string; acceptUnprotected?: boolean }
  | { type: 'disconnect' }
  | { type: 'set_address'; kind: 'gitlab' | 'jira'; base: string; acceptUnprotected?: boolean }
  | { type: 'set_background_refresh'; on: boolean }
  | { type: 'import_history'; projectPath: string };

/** UC-01 steps 4 to 6, A3: what became of an address taken from a page. */
export type AddressAnswer =
  | { ok: true; outcome: 'saved' | 'proposed'; status: Status }
  | { ok: false; message: string; needs?: 'accept_unprotected' };

export type ConnectAnswer = { ok: true; status: Status } | { ok: false; message: string; needs?: 'accept_unprotected' };

export type SendOutcome =
  | { sent: number; same: number; dropped: number; freshLooks: FreshLook[] }
  | { sent: 0; same: 0; dropped: number; freshLooks: []; blocked: 'not_connected' | 'token_refused' | 'slowed_down' | 'unreachable' | 'refused' };

export type SendOptions = {
  complete?: boolean;
  projectPath?: string;
  gitlabUser?: ObservationBatch['gitlabUser'];
  historyImport?: ObservationBatch['historyImport'];
};

const PER_BATCH = 200;
const READER_VERSION = REST_READER_VERSION; // the contract's limit per list

export type Deps = {
  tokens: TokenStore;
  status: StatusStore;
  client: BaltoClient;
  outbox: Outbox;
  /** Called with the project path when the member asks to import its history. */
  onImportRequested?: (projectPath: string) => Promise<void>;
  now: () => Date;
  onStatus: (status: Status) => Promise<void>;
};

/** The same words for a wrong and an unknown token (UC-23 E2). */
export const TOKEN_NOT_ACCEPTED = 'Balto does not accept this token.';

function connectionOf(me: Me): Connection {
  return {
    memberFirstName: me.member.firstName,
    teamName: me.team.name,
    isAdmin: me.member.role === 'admin',
    gitlabUrl: me.team.gitlabUrl,
    jiraUrl: me.team.jiraUrl,
    projectPaths: me.projects.map((p) => p.gitlabPath),
  };
}

/**
 * Only the extension's own pages (popup, options) may talk to the background. A content script
 * shares the extension's id but reports the web page's address, so the address decides.
 */
export function isTrustedSender(sender: MessageSender, extensionId: string): boolean {
  return sender.id === extensionId && typeof sender.url === 'string' && sender.url.startsWith(`chrome-extension://${extensionId}/`);
}

export function createService(deps: Deps) {
  /** UC-24 E3: keeps the latest observation of each MR, and shows how many are waiting. */
  async function keep(observations: MrObservation[]) {
    if (observations.length === 0) return;
    await deps.outbox.keep(observations, deps.now());
    const queued = (await deps.outbox.pending(deps.now())).length;
    await save({ ...(await deps.status.get()), queued });
  }

  /** Every status names the Balto server this browser talks to, as the token store holds it. */
  async function save(status: Status): Promise<Status> {
    const full = { ...status, baltoUrl: await deps.tokens.server() };
    await deps.status.set(full);
    await deps.onStatus(full);
    return full;
  }

  /** Records a failed call. Returns the kind for the caller. */
  async function recordFailure(result: Exclude<CallResult<unknown>, { ok: true }>, current: Status) {
    const now = deps.now();
    if (result.kind === 'token_refused') await save({ ...current, problem: { kind: 'token_refused' } });
    else if (result.kind === 'unreachable') await save({ ...current, problem: { kind: 'unreachable', since: current.problem?.kind === 'unreachable' ? current.problem.since : now.toISOString() } });
    else if (result.kind === 'slowed_down') await save({ ...current, problem: { kind: 'slowed_down', until: new Date(now.getTime() + result.retryAfterSeconds * 1000).toISOString() } });
    return result.kind;
  }

  return {
    async status(): Promise<Status> {
      return { ...(await deps.status.get()), baltoUrl: await deps.tokens.server() };
    },

    /**
     * UC-23 steps 3 and 4, ROADMAP R13: the member gives Balto's address and pastes a token; Balto
     * answers who it belongs to. The address is checked here again, whatever the popup did. An
     * http:// address off this computer needs the member to accept that it is unprotected.
     */
    async connect(server: string, token: string, acceptUnprotected = false): Promise<ConnectAnswer> {
      const address = normaliseServerAddress(server);
      if (!address.ok) return { ok: false, message: address.message };
      if (address.unprotected && !acceptUnprotected) return { ok: false, message: UNPROTECTED_SERVER, needs: 'accept_unprotected' };
      const text = token.trim();
      if (!looksLikeToken(text)) return { ok: false, message: TOKEN_NOT_ACCEPTED };
      const me = await deps.client.me({ server: address.base, token: text });
      if (!me.ok) {
        if (me.kind === 'token_refused' || me.kind === 'refused') return { ok: false, message: TOKEN_NOT_ACCEPTED };
        if (me.kind === 'slowed_down') return { ok: false, message: `Balto asked this browser to slow down. Try again in ${me.retryAfterSeconds} seconds.` };
        return { ok: false, message: 'Balto cannot be reached at this address. Check it, and try again in a moment.' };
      }
      const before = await deps.tokens.server();
      await deps.tokens.set(address.base, text);
      const previous = await deps.status.get();
      if (before !== address.base) {
        // Another Balto: nothing this browser sent or kept for the last one carries over.
        await deps.outbox.clear();
        return { ok: true, status: await save({ connection: connectionOf(me.value), problem: null, lastSync: null }) };
      }
      return { ok: true, status: await save({ connection: connectionOf(me.value), problem: null, lastSync: previous.lastSync }) };
    },

    /** The popup's "Change server": clears the token. The address stays in the field for the next connect. */
    async disconnect(): Promise<Status> {
      await deps.tokens.clear();
      return save(NOT_CONNECTED);
    },

    /** Re-reads the team, its address and its tracked projects with the stored token. */
    async refreshScope(): Promise<Status> {
      const auth = await deps.tokens.get();
      const current = await deps.status.get();
      if (!auth) return current;
      const me = await deps.client.me(auth);
      if (!me.ok) {
        await recordFailure(me, current);
        return deps.status.get();
      }
      return save({ ...current, connection: connectionOf(me.value), problem: null });
    },

    /**
     * Sends observations to Balto. Each passes the scope guard first; what it drops is never sent.
     * An MR that looks exactly as last sent goes as "still the same" (UC-24 A8). While Balto
     * cannot be reached, the latest observation of each MR is kept for 24 hours (E3). After a
     * refused token nothing more is sent until the member reconnects (UC-23 E1).
     */
    async sendObservations(candidates: readonly unknown[], options: SendOptions = {}): Promise<SendOutcome> {
      const blocked = (kind: Extract<SendOutcome, { blocked: string }>['blocked'], dropped = candidates.length): SendOutcome => ({ sent: 0, same: 0, dropped, freshLooks: [], blocked: kind });
      const current = await deps.status.get();
      const auth = await deps.tokens.get();
      if (!auth || !current.connection) return blocked('not_connected');
      if (current.problem?.kind === 'token_refused') return blocked('token_refused');
      const scope = { gitlabUrl: current.connection.gitlabUrl, projectPaths: current.connection.projectPaths };
      const { send, dropped } = guardAll(candidates, scope);
      const now = deps.now();
      if (current.problem?.kind === 'slowed_down' && current.problem.until > now.toISOString()) {
        await keep(send);
        return blocked('slowed_down');
      }
      if (send.length === 0 && !options.historyImport) return { sent: 0, same: 0, dropped: dropped.length, freshLooks: [] };

      const known = await deps.outbox.sentFingerprints();
      const full: { observation: MrObservation; fingerprint: string }[] = [];
      const same: { observation: MrObservation; item: StillTheSame }[] = [];
      for (const observation of send) {
        const fingerprint = await fingerprintOf(observation);
        if (known.get(mrKey(observation)) === fingerprint) {
          const { gitlabUrl, projectPath, iid, webUrl, trigger } = observation;
          same.push({ observation, item: { gitlabUrl, projectPath, iid, webUrl, fingerprint, trigger } });
        } else full.push({ observation, fingerprint });
      }

      // A snapshot is complete only when nothing was dropped and it fits in one batch (UC-24 E6).
      const portions = Math.max(1, Math.ceil(full.length / PER_BATCH), Math.ceil(same.length / PER_BATCH));
      const completeProject = options.complete && options.projectPath && scope.projectPaths.includes(options.projectPath) && dropped.length === 0 && portions === 1 ? options.projectPath : undefined;
      const freshLooks: FreshLook[] = [];
      const resend: { observation: MrObservation; fingerprint: string }[] = [];
      let sent = 0;
      let unchanged = 0;
      let failed = false;

      for (let i = 0; i < portions; i += 1) {
        const fullPart = full.slice(i * PER_BATCH, (i + 1) * PER_BATCH);
        const samePart = same.slice(i * PER_BATCH, (i + 1) * PER_BATCH);
        const last = i === portions - 1;
        const result = await deps.client.postObservations(auth, {
          observations: fullPart.map((f) => f.observation),
          ...(samePart.length > 0 ? { stillTheSame: samePart.map((s) => s.item) } : {}),
          ...(completeProject ? { complete: true, projectPath: completeProject } : {}),
          ...(options.gitlabUser ? { gitlabUser: options.gitlabUser } : {}),
          ...(last && options.historyImport ? { historyImport: options.historyImport } : {}),
        });
        if (!result.ok) {
          const kind = await recordFailure(result, current);
          const unsent = [...full.slice(i * PER_BATCH), ...same.slice(i * PER_BATCH)].map((x) => x.observation);
          if (kind === 'unreachable' || kind === 'slowed_down') await keep(unsent);
          if (i === 0) return blocked(kind);
          failed = true;
          break;
        }
        const outcomes = new Map(result.value.results.map((r) => [r.webUrl, r.outcome]));
        const accepted = fullPart.filter((f) => ['stored', 'unchanged'].includes(outcomes.get(f.observation.webUrl) ?? ''));
        await deps.outbox.remember(accepted, now);
        await deps.outbox.forget(fullPart.filter((f) => outcomes.get(f.observation.webUrl) === 'refused').map((f) => f.observation));
        await deps.outbox.release(fullPart.map((f) => f.observation));
        for (const s of samePart) {
          const outcome = outcomes.get(s.item.webUrl);
          if (outcome === 'send_in_full') resend.push({ observation: s.observation, fingerprint: s.item.fingerprint });
          else if (outcome === 'refused') await deps.outbox.forget([s.observation]);
          else if (outcome === 'unchanged') unchanged += 1;
        }
        await deps.outbox.release(samePart.map((s) => s.observation));
        sent += accepted.length;
        freshLooks.push(...result.value.freshLooks);
      }

      // Balto did not hold what this browser last sent: send those in full, once.
      if (resend.length > 0) {
        await deps.outbox.forget(resend.map((r) => r.observation));
        const again = await deps.client.postObservations(auth, { observations: resend.map((r) => r.observation) });
        if (again.ok) {
          const outcomes = new Map(again.value.results.map((r) => [r.webUrl, r.outcome]));
          const accepted = resend.filter((r) => ['stored', 'unchanged'].includes(outcomes.get(r.observation.webUrl) ?? ''));
          await deps.outbox.remember(accepted, now);
          sent += accepted.length;
          freshLooks.push(...again.value.freshLooks);
        } else {
          failed = true;
          const kind = await recordFailure(again, current);
          if (kind === 'unreachable' || kind === 'slowed_down') await keep(resend.map((r) => r.observation));
        }
      }

      // A call that went through clears an earlier problem; one that failed has just recorded its own.
      const latest = await deps.status.get();
      const queued = (await deps.outbox.pending(now)).length;
      // "Synced 12 MRs" names what was last read; a portion with only import progress does not replace it.
      const lastSync = send.length > 0 ? { at: now.toISOString(), count: send.length } : latest.lastSync;
      await save(failed ? { ...latest, queued } : { ...latest, problem: null, queued, lastSync });
      return { sent, same: unchanged, dropped: dropped.length, freshLooks };
    },

    /** UC-24 E3: sends what was kept while Balto could not be reached. */
    async flushQueue(): Promise<SendOutcome | null> {
      const pending = await deps.outbox.pending(deps.now());
      if (pending.length === 0) return null;
      return this.sendObservations(pending);
    },

    /** UC-24 A4: the MRs Balto wants seen again. */
    async freshLooksWanted(): Promise<FreshLook[]> {
      const auth = await deps.tokens.get();
      const current = await deps.status.get();
      if (!auth || !current.connection || current.problem) return [];
      const result = await deps.client.freshLooks(auth);
      if (!result.ok) {
        await recordFailure(result, current);
        return [];
      }
      return result.value.freshLooks;
    },

    /**
     * UC-24 E1, E2: what the reader ran into. "Reader out of date" is reported to Balto once per
     * GitLab version and detail, so the admins learn of it (the backend keeps one per version).
     */
    async gitlabProblem(problem: GitLabProblem | null): Promise<void> {
      const current = await deps.status.get();
      const before = current.gitlab ?? null;
      if (JSON.stringify(before) === JSON.stringify(problem)) return;
      await save({ ...current, gitlab: problem });
      if (problem?.kind !== 'reader_out_of_date') return;
      const auth = await deps.tokens.get();
      if (auth && current.connection) {
        await deps.client.readerReport(auth, { gitlabVersion: problem.gitlabVersion, readerVersion: READER_VERSION, detail: problem.detail.slice(0, 200) });
      }
    },

    /** UC-24 E6: "Reading 240 of 610 open MRs". */
    async reading(progress: Status['reading']): Promise<void> {
      await save({ ...(await deps.status.get()), reading: progress ?? null });
    },

    async history(progress: NonNullable<Status['history']>): Promise<void> {
      await save({ ...(await deps.status.get()), history: progress });
    },

    /** UC-24 A5: the member switches the ten-minute refresh on or off for this browser. */
    async setBackgroundRefresh(on: boolean): Promise<Status> {
      return save({ ...(await deps.status.get()), backgroundRefresh: on });
    },

    /**
     * UC-01 steps 4 to 6: saves the address the member took from a page. Balto stores it for the
     * team when the member is an admin, and as a proposal otherwise (A3).
     */
    async setAddress(kind: 'gitlab' | 'jira', base: string, acceptUnprotected = false): Promise<AddressAnswer> {
      const auth = await deps.tokens.get();
      const current = await deps.status.get();
      if (!auth || !current.connection) return { ok: false, message: 'Connect to Balto first.' };
      const result = await deps.client.putAddresses(auth, {
        ...(kind === 'gitlab' ? { gitlabUrl: base } : { jiraUrl: base }),
        ...(acceptUnprotected ? { acceptUnprotected: true } : {}),
      });
      if (!result.ok) {
        if (result.kind === 'refused') {
          if (result.error === 'unprotected_address') return { ok: false, message: 'This address is not protected. Tokens and MR titles would travel unprotected.', needs: 'accept_unprotected' };
          return { ok: false, message: result.message };
        }
        await recordFailure(result, current);
        if (result.kind === 'token_refused') return { ok: false, message: 'Your token expired or was revoked.' };
        return { ok: false, message: result.kind === 'slowed_down' ? 'Balto asked this browser to slow down. Try again shortly.' : 'Balto cannot be reached. Try again in a moment.' };
      }
      const status = await this.refreshScope();
      return { ok: true, outcome: result.value.outcome, status };
    },

    /** Answers a message from the popup. Nothing it returns contains the token. */
    async handle(message: PopupMessage): Promise<Status | ConnectAnswer | AddressAnswer> {
      if (message.type === 'connect') return this.connect(message.server, message.token, message.acceptUnprotected === true);
      if (message.type === 'set_address') return this.setAddress(message.kind, message.base, message.acceptUnprotected === true);
      if (message.type === 'disconnect') return this.disconnect();
      if (message.type === 'set_background_refresh') return this.setBackgroundRefresh(message.on);
      if (message.type === 'import_history') {
        const current = await deps.status.get();
        if (current.connection?.projectPaths.includes(message.projectPath)) await deps.onImportRequested?.(message.projectPath);
        return deps.status.get();
      }
      return this.status();
    },
  };
}

export type Service = ReturnType<typeof createService>;

export function isPopupMessage(message: unknown): message is PopupMessage {
  if (!message || typeof message !== 'object') return false;
  const m = message as { type?: unknown; token?: unknown };
  if (m.type === 'status' || m.type === 'disconnect') return true;
  if (m.type === 'set_background_refresh') return typeof (message as { on?: unknown }).on === 'boolean';
  if (m.type === 'import_history') return typeof (message as { projectPath?: unknown }).projectPath === 'string';
  if (m.type === 'set_address') {
    const a = message as { kind?: unknown; base?: unknown };
    return (a.kind === 'gitlab' || a.kind === 'jira') && typeof a.base === 'string';
  }
  if (m.type === 'connect') {
    const c = message as { server?: unknown; acceptUnprotected?: unknown };
    return typeof m.token === 'string' && typeof c.server === 'string' && (c.acceptUnprotected === undefined || typeof c.acceptUnprotected === 'boolean');
  }
  return false;
}
