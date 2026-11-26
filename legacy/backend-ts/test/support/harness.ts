// Runs the real HTTP handlers with fake adapters: mail goes to an outbox, the identity provider is a stand-in and the clock is set by
// the test. The store is in memory, or Firestore in the emulator when BALTO_STORE=firestore.
import request from 'supertest';
import { createApp } from '../../src/api';
import type { Deps, IdentityVerifier, Store } from '../../src/core/ports';
import type { MrObservation } from '../../src/core/timeline';
import { MemoryStore } from '../../src/db/memory_store';
import { DevOutbox } from '../../src/gateways/email/dev_outbox';
import { NoRelay } from '../../src/gateways/email/smtp';
import { DevIdentity, devProof } from '../../src/gateways/identity/dev';
import { runWorker } from '../../src/worker';

export const CLIENT = { 'X-Balto-Client': 'test' };
export const GITLAB = 'https://gitlab.company.com';
const PROJECT_ID = 'demo-balto';

export type Agent = ReturnType<typeof request.agent>;

async function firestoreStore(): Promise<Store> {
  const { initializeApp, getApps } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  const { FirestoreStore } = await import('../../src/db/firestore_store');
  if (getApps().length === 0) initializeApp({ projectId: PROJECT_ID });
  // Every test starts from an empty database.
  await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`, { method: 'DELETE' });
  return new FirestoreStore(getFirestore());
}

export async function createHarness(options: { devMode?: boolean; /** The company's Microsoft tenant, where "Continue with Microsoft" is set up. */ microsoftTenant?: string; /** False: no mail relay is configured. */ relay?: boolean } = {}) {
  const outbox = new DevOutbox();
  const store: Store = process.env.BALTO_STORE === 'firestore' ? await firestoreStore() : new MemoryStore();
  // A Monday morning, inside everyone's working hours.
  let now = new Date('2026-11-23T09:00:00.000Z');
  const standIn = new DevIdentity(() => new Date(now));
  // Outside a local run the provider is Firebase: here a double of it that reads the same test proofs.
  const identity: IdentityVerifier =
    options.devMode === false
      ? { kind: 'firebase', webConfig: { apiKey: 'test-key', authDomain: 'balto.test', projectId: 'balto-test' }, microsoftTenant: options.microsoftTenant ?? null, verify: (proof) => standIn.verify(proof) }
      : standIn;
  const deps: Deps = {
    store,
    email: options.relay === false ? new NoRelay() : outbox,
    identity,
    now: () => new Date(now),
    config: { baseUrl: 'https://balto.test', pepper: 'test-pepper', version: 'test', devMode: options.devMode ?? true, processInline: true, networkLimits: true },
  };
  const app = createApp(deps);

  const h = {
    deps,
    app,
    store,
    outbox,
    setNow: (iso: string) => void (now = new Date(iso)),
    advance: (minutes: number) => void (now = new Date(now.getTime() + minutes * 60_000)),
    now: () => new Date(now),
    anonymous: () => request.agent(app),
    /** One run of the worker, as the scheduler starts it every minute. */
    runWorker: () => runWorker(deps),

    /** What Firebase Authentication hands the web app after Google or the emailed link: here a stand-in. */
    proof: (email: string, options: { verified?: boolean; at?: Date; microsoft?: boolean } = {}) =>
      devProof(email, { at: options.at ?? new Date(now), ...(options.verified === undefined ? {} : { verified: options.verified }), ...(options.microsoft ? { microsoft: true } : {}) }),

    /** The sign-in code Balto last mailed to the address (UC-02 A8). */
    codeFor: (email: string): string => {
      const mail = outbox.latestFor(email);
      if (mail?.kind !== 'sign_in_code' || !mail.code) throw new Error(`No sign-in code was mailed to ${email}`);
      return mail.code;
    },

    /** Creates a team through the API and returns its admin's signed-in agent. */
    async createTeam(input: { email?: string; name?: string; domains?: string[]; firstName?: string; lastName?: string } = {}) {
      const email = input.email ?? 'teo@company.com';
      const agent = request.agent(app);
      await agent.post('/api/app/auth/identity').set(CLIENT).send({ proof: h.proof(email), purpose: 'create_team', firstName: input.firstName ?? 'Teo', lastName: input.lastName ?? 'Admin' }).expect(200);
      const created = await agent.post('/api/app/teams').set(CLIENT).send({ name: input.name ?? 'Payments', allowedEmailDomains: input.domains ?? ['company.com'] }).expect(200);
      const inviteUrl: string = created.body.inviteLink.url;
      return { agent, email, teamId: created.body.team.id as string, inviteUrl, invite: inviteUrl.split('/join/')[1] as string };
    },

    /** Joins a team through its invite link and returns the new member's agent. */
    async join(invite: string, email: string, name: [string, string] = ['Ana', 'Member']) {
      const agent = request.agent(app);
      await agent.post('/api/app/auth/identity').set(CLIENT).send({ proof: h.proof(email), purpose: 'join', invite }).expect(200);
      const joined = await agent.post('/api/app/join').set(CLIENT).send({ firstName: name[0], lastName: name[1] }).expect(200);
      return { agent, email, memberId: joined.body.member.id as string, state: joined.body.state as string };
    },

    async signIn(email: string) {
      const agent = request.agent(app);
      await agent.post('/api/app/auth/identity').set(CLIENT).send({ proof: h.proof(email), purpose: 'sign_in' }).expect(200);
      return agent;
    },

    async token(agent: Agent, rights: ('sync' | 'read')[] = ['sync', 'read'], name = 'Chrome on my laptop') {
      const created = await agent.post('/api/app/tokens').set(CLIENT).send({ name, rights }).expect(200);
      return { secret: created.body.secret as string, id: created.body.token.id as string };
    },

    /** A team with a GitLab address, one tracked project and a token: ready to receive observations. */
    async teamWithProject(path = 'payments/api') {
      const team = await h.createTeam();
      await team.agent.put('/api/app/team/addresses').set(CLIENT).send({ gitlabUrl: GITLAB }).expect(200);
      const project = await team.agent.post('/api/app/projects').set(CLIENT).send({ gitlabPath: path }).expect(200);
      const token = await h.token(team.agent);
      return { ...team, projectId: project.body.id as string, path, token };
    },

    send(secret: string, observations: MrObservation[], extra: Record<string, unknown> = {}) {
      return request(app).post('/api/v1/observations').set('Authorization', `Bearer ${secret}`).send({ observations, ...extra });
    },
  };
  return h;
}

export const user = (username: string, name = username, isBot = false) => ({ username, name, isBot });

/** One observation of an MR, as an extension would send it. Override what the test is about. */
export function observation(overrides: Partial<MrObservation> = {}): MrObservation {
  const iid = overrides.iid ?? 7;
  const projectPath = overrides.projectPath ?? 'payments/api';
  return {
    gitlabUrl: GITLAB,
    projectPath,
    iid,
    webUrl: `${GITLAB}/${projectPath}/-/merge_requests/${iid}`,
    title: 'PAY-123 Retry failed payouts',
    state: 'opened',
    draft: false,
    author: user('teo', 'Teo Admin'),
    assignees: [],
    reviewers: [],
    approvedBy: [],
    approvalsStillRequired: 1,
    pipeline: 'success',
    hasConflicts: false,
    labels: [],
    sourceBranch: 'pay-123-retry',
    targetBranch: 'main',
    changedLines: 120,
    changedPaths: null,
    jiraKeys: ['PAY-123'],
    jiraUrl: null,
    aiFindings: null,
    hasEvidenceBlock: true,
    activity: [],
    gitlabUpdatedAt: '2026-11-23T08:55:00.000Z',
    trigger: 'page_open',
    readerVersion: '1.0.0',
    gitlabVersion: '18.5',
    ...overrides,
  };
}
