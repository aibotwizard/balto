import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { MemoryStore } from '../../src/db/memory_store';
import { createApp } from '../../src/api';
import { DevIdentity } from '../../src/gateways/identity/dev';
import { CLIENT, createHarness } from '../support/harness';

/** The client's network address as Firebase Hosting hands it on (UC-02 E9). */
const NETWORK = (n: number) => ({ 'Fastly-Client-IP': `203.0.113.${n + 1}` });

describe('UC-02 Sign in', () => {
  it('UC-02: a member signs in with a verified address and gets a session', async () => {
    const h = await createHarness();
    await h.createTeam();
    const agent = await h.signIn('teo@company.com');
    const session = await agent.get('/api/app/session').expect(200);
    expect(session.body.state).toBe('member');
    expect(session.body.member.firstName).toBe('Teo');
    expect(session.body.team.name).toBe('Payments');
  });

  it('UC-02: the address is matched whatever its spelling', async () => {
    const h = await createHarness();
    await h.createTeam();
    const entered = await h.anonymous().post('/api/app/auth/identity').set(CLIENT).send({ proof: h.proof('Teo@Company.com'), purpose: 'sign_in' }).expect(200);
    expect(entered.body.state).toBe('member');
  });

  it('UC-02: the app learns which identity provider this installation uses', async () => {
    const h = await createHarness();
    const options = await h.anonymous().get('/api/app/auth/options').expect(200);
    expect(options.body).toEqual({ identity: 'dev', code: true });
  });

  it('UC-02 E1: a verified address that belongs to no team is told so, and gets no session', async () => {
    const h = await createHarness();
    await h.createTeam();
    const agent = h.anonymous();
    const refused = await agent.post('/api/app/auth/identity').set(CLIENT).send({ proof: h.proof('stranger@company.com'), purpose: 'sign_in' }).expect(404);
    expect(refused.body.error).toBe('no_team');
    expect(refused.body.message).toContain('stranger@company.com');
    await agent.get('/api/app/session').expect(401);
  });

  it('UC-02 E2: a proof the identity provider does not confirm is refused', async () => {
    const h = await createHarness();
    await h.createTeam();
    for (const proof of ['', 'not-a-proof', 'dev:', 'teo@company.com']) {
      const refused = await h.anonymous().post('/api/app/auth/identity').set(CLIENT).send({ proof, purpose: 'sign_in' });
      expect(refused.status).toBeGreaterThanOrEqual(400);
      expect(refused.status).toBeLessThan(500);
    }
    const refused = await h.anonymous().post('/api/app/auth/identity').set(CLIENT).send({ proof: 'not-a-proof', purpose: 'sign_in' }).expect(401);
    expect(refused.body.error).toBe('proof_invalid');
  });

  it('UC-02 E2: a proof older than ten minutes is refused, so a kept one cannot be used later', async () => {
    const h = await createHarness();
    await h.createTeam();
    const proof = h.proof('teo@company.com');
    h.advance(9);
    await h.anonymous().post('/api/app/auth/identity').set(CLIENT).send({ proof, purpose: 'sign_in' }).expect(200);
    h.advance(2);
    const late = await h.anonymous().post('/api/app/auth/identity').set(CLIENT).send({ proof, purpose: 'sign_in' }).expect(401);
    expect(late.body.error).toBe('proof_invalid');
  });

  it('UC-02 E7: an address the identity provider has not verified is refused, for every purpose', async () => {
    const h = await createHarness();
    const team = await h.createTeam();
    const proof = h.proof('teo@company.com', { verified: false });
    for (const body of [{ purpose: 'sign_in' }, { purpose: 'create_team' }, { purpose: 'join', invite: team.invite }]) {
      const refused = await h.anonymous().post('/api/app/auth/identity').set(CLIENT).send({ proof, ...body }).expect(401);
      expect(refused.body.error).toBe('address_not_verified');
    }
  });

  it('UC-02: Balto stores no sign-in proof, and session tokens as hashes only', async () => {
    const h = await createHarness();
    await h.createTeam();
    const proof = h.proof('teo@company.com');
    const entered = await h.anonymous().post('/api/app/auth/identity').set(CLIENT).send({ proof, purpose: 'sign_in' }).expect(200);
    const cookie = String(entered.headers['set-cookie']);
    const sessionToken = decodeURIComponent(/__session=([^;]+)/.exec(cookie)?.[1] ?? '');
    expect(sessionToken.length).toBeGreaterThan(20);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    if (!(h.store instanceof MemoryStore)) return; // the search below reads the memory store
    expect(h.store.dump()).not.toContain(sessionToken);
    expect(h.store.dump()).not.toContain(proof);
  });

  it('UC-02: the session cookie is Secure outside the emulator', async () => {
    const h = await createHarness({ devMode: false });
    const entered = await h.anonymous().post('/api/app/auth/identity').set(CLIENT).send({ proof: h.proof('teo@company.com'), purpose: 'create_team', firstName: 'Teo', lastName: 'A' }).expect(200);
    expect(String(entered.headers['set-cookie'])).toContain('Secure');
  });

  it('UC-02: a changing request without the client header is refused', async () => {
    const h = await createHarness();
    const refused = await request(h.app).post('/api/app/auth/identity').send({ proof: h.proof('teo@company.com'), purpose: 'sign_in' }).expect(403);
    expect(refused.body.error).toBe('client_header_missing');
  });

  it('UC-02: the stand-in identity provider of local runs cannot be used outside them', async () => {
    const { deps } = await createHarness();
    const outside = { ...deps, config: { ...deps.config, devMode: false }, identity: new DevIdentity(() => new Date()) };
    expect(() => createApp(outside)).toThrow(/stand-in identity/);
  });

  it('UC-02: outside a local run the app is told to use Firebase Authentication', async () => {
    const h = await createHarness({ devMode: false });
    const options = await h.anonymous().get('/api/app/auth/options').expect(200);
    expect(options.body).toEqual({ identity: 'firebase', firebase: { apiKey: 'test-key', authDomain: 'balto.test', projectId: 'balto-test' }, code: true });
  });

  it('UC-02 A7: a Microsoft work address is accepted when Microsoft sign-in is set up', async () => {
    const h = await createHarness({ devMode: false, microsoftTenant: 'company.onmicrosoft.com' });
    // Firebase does not mark a Microsoft work address as verified: the company's own directory vouches for it.
    const proof = h.proof('Teo@Company.com', { microsoft: true });
    const entered = await h.anonymous().post('/api/app/auth/identity').set(CLIENT).send({ proof, purpose: 'create_team', firstName: 'Teo', lastName: 'A' }).expect(200);
    expect(entered.body.state).toBe('verified');
    expect(entered.body.verified.email).toBe('teo@company.com');
    // UC-02 E1 holds for it too: an address with no team is told so, once it is accepted.
    const noTeam = await h.anonymous().post('/api/app/auth/identity').set(CLIENT).send({ proof, purpose: 'sign_in' }).expect(404);
    expect(noTeam.body.error).toBe('no_team');
  });

  it('UC-02 A7: the app learns the Microsoft tenant only when Microsoft sign-in is set up', async () => {
    const withIt = await createHarness({ devMode: false, microsoftTenant: 'company.onmicrosoft.com' });
    const options = await withIt.anonymous().get('/api/app/auth/options').expect(200);
    expect(options.body.microsoft).toEqual({ tenant: 'company.onmicrosoft.com' });
    const without = await createHarness({ devMode: false });
    expect((await without.anonymous().get('/api/app/auth/options').expect(200)).body.microsoft).toBeUndefined();
  });

  it('UC-02 E7: a Microsoft proof is refused where Microsoft sign-in is not set up', async () => {
    const h = await createHarness({ devMode: false });
    const proof = h.proof('teo@company.com', { microsoft: true });
    for (const body of [{ purpose: 'sign_in' }, { purpose: 'create_team' }]) {
      const refused = await h.anonymous().post('/api/app/auth/identity').set(CLIENT).send({ proof, ...body }).expect(401);
      expect(refused.body.error).toBe('address_not_verified');
    }
  });

  it('UC-02 E7: with Microsoft set up, an unverified address from another provider is still refused', async () => {
    const h = await createHarness({ devMode: false, microsoftTenant: 'company.onmicrosoft.com' });
    const proof = h.proof('teo@company.com', { verified: false });
    const refused = await h.anonymous().post('/api/app/auth/identity').set(CLIENT).send({ proof, purpose: 'sign_in' }).expect(401);
    expect(refused.body.error).toBe('address_not_verified');
  });

  it('UC-02 A8: a member signs in with a code sent to their address', async () => {
    const h = await createHarness();
    await h.createTeam();
    const agent = h.anonymous();
    await agent.post('/api/app/auth/code/start').set(CLIENT).send({ email: 'Teo@Company.com' }).expect(200);
    const code = h.codeFor('teo@company.com');
    expect(code).toMatch(/^\d{6}$/);
    const entered = await agent.post('/api/app/auth/code/verify').set(CLIENT).send({ email: 'teo@company.com', code, purpose: 'sign_in' }).expect(200);
    expect(entered.body.state).toBe('member');
    expect((await agent.get('/api/app/session').expect(200)).body.member.firstName).toBe('Teo');
  });

  it('UC-02 A8: a code creates a team and joins one, like any verified address', async () => {
    const h = await createHarness();
    const founder = h.anonymous();
    await founder.post('/api/app/auth/code/start').set(CLIENT).send({ email: 'teo@company.com' }).expect(200);
    const created = await founder.post('/api/app/auth/code/verify').set(CLIENT).send({ email: 'teo@company.com', code: h.codeFor('teo@company.com'), purpose: 'create_team', firstName: 'Teo', lastName: 'A' }).expect(200);
    expect(created.body.verified.purpose).toBe('create_team');

    const team = await h.createTeam({ email: 'admin@company.com' });
    const joiner = h.anonymous();
    await joiner.post('/api/app/auth/code/start').set(CLIENT).send({ email: 'ana@company.com' }).expect(200);
    const joined = await joiner.post('/api/app/auth/code/verify').set(CLIENT).send({ email: 'ana@company.com', code: h.codeFor('ana@company.com'), purpose: 'join', invite: team.invite }).expect(200);
    expect(joined.body.verified.purpose).toBe('join');
  });

  it('UC-02 A8: asking for a code answers the same for a known and an unknown address', async () => {
    const h = await createHarness();
    await h.createTeam();
    const known = await h.anonymous().post('/api/app/auth/code/start').set(CLIENT).send({ email: 'teo@company.com' }).expect(200);
    const unknown = await h.anonymous().post('/api/app/auth/code/start').set(CLIENT).send({ email: 'stranger@company.com' }).expect(200);
    expect(unknown.body).toEqual(known.body);
    // UC-02 E1: only once the address is verified is it told that it belongs to no team.
    const refused = await h.anonymous().post('/api/app/auth/code/verify').set(CLIENT).send({ email: 'stranger@company.com', code: h.codeFor('stranger@company.com'), purpose: 'sign_in' }).expect(404);
    expect(refused.body.error).toBe('no_team');
  });

  it('UC-02 A8: the code is stored as a hash only, and works once', async () => {
    const h = await createHarness();
    await h.createTeam();
    await h.anonymous().post('/api/app/auth/code/start').set(CLIENT).send({ email: 'teo@company.com' }).expect(200);
    const code = h.codeFor('teo@company.com');
    if (h.store instanceof MemoryStore) expect(h.store.dump()).not.toContain(code);
    await h.anonymous().post('/api/app/auth/code/verify').set(CLIENT).send({ email: 'teo@company.com', code, purpose: 'sign_in' }).expect(200);
    const again = await h.anonymous().post('/api/app/auth/code/verify').set(CLIENT).send({ email: 'teo@company.com', code, purpose: 'sign_in' }).expect(401);
    expect(again.body.error).toBe('code_invalid');
  });

  it('UC-02 E8: a wrong code is refused, and after five wrong tries the right one no longer works', async () => {
    const h = await createHarness();
    await h.createTeam();
    await h.anonymous().post('/api/app/auth/code/start').set(CLIENT).send({ email: 'teo@company.com' }).expect(200);
    const code = h.codeFor('teo@company.com');
    const wrong = code === '000000' ? '000001' : '000000';
    for (let i = 0; i < 5; i += 1) {
      const refused = await h.anonymous().post('/api/app/auth/code/verify').set(CLIENT).send({ email: 'teo@company.com', code: wrong, purpose: 'sign_in' }).expect(401);
      expect(refused.body.error).toBe('code_invalid');
    }
    await h.anonymous().post('/api/app/auth/code/verify').set(CLIENT).send({ email: 'teo@company.com', code, purpose: 'sign_in' }).expect(401);
  });

  it('UC-02 E8: a code no longer works after ten minutes, and a code never asked for is refused', async () => {
    const h = await createHarness();
    await h.createTeam();
    await h.anonymous().post('/api/app/auth/code/verify').set(CLIENT).send({ email: 'teo@company.com', code: '123456', purpose: 'sign_in' }).expect(401);
    await h.anonymous().post('/api/app/auth/code/start').set(CLIENT).send({ email: 'teo@company.com' }).expect(200);
    const code = h.codeFor('teo@company.com');
    h.advance(11);
    const late = await h.anonymous().post('/api/app/auth/code/verify').set(CLIENT).send({ email: 'teo@company.com', code, purpose: 'sign_in' }).expect(401);
    expect(late.body.error).toBe('code_invalid');
  });

  it('UC-02 E8: a new code replaces the one before it', async () => {
    const h = await createHarness();
    await h.createTeam();
    await h.anonymous().post('/api/app/auth/code/start').set(CLIENT).send({ email: 'teo@company.com' }).expect(200);
    const first = h.codeFor('teo@company.com');
    h.advance(2);
    await h.anonymous().post('/api/app/auth/code/start').set(CLIENT).send({ email: 'teo@company.com' }).expect(200);
    const second = h.codeFor('teo@company.com');
    if (first !== second) await h.anonymous().post('/api/app/auth/code/verify').set(CLIENT).send({ email: 'teo@company.com', code: first, purpose: 'sign_in' }).expect(401);
    await h.anonymous().post('/api/app/auth/code/verify').set(CLIENT).send({ email: 'teo@company.com', code: second, purpose: 'sign_in' }).expect(200);
  });

  it('UC-02 E3: a new code can be asked for after 60 seconds, and at most five an hour', async () => {
    const h = await createHarness();
    await h.anonymous().post('/api/app/auth/code/start').set(CLIENT).send({ email: 'teo@company.com' }).expect(200);
    const soon = await h.anonymous().post('/api/app/auth/code/start').set(CLIENT).send({ email: 'teo@company.com' }).expect(429);
    expect(soon.body.error).toBe('code_too_soon');
    expect(soon.body.retryAfterSeconds).toBeGreaterThan(0);
    for (let i = 0; i < 4; i += 1) {
      h.advance(2);
      await h.anonymous().post('/api/app/auth/code/start').set(CLIENT).send({ email: 'teo@company.com' }).expect(200);
    }
    h.advance(2);
    const capped = await h.anonymous().post('/api/app/auth/code/start').set(CLIENT).send({ email: 'teo@company.com' }).expect(429);
    expect(capped.body.error).toBe('too_many_codes');
    h.advance(60);
    await h.anonymous().post('/api/app/auth/code/start').set(CLIENT).send({ email: 'teo@company.com' }).expect(200);
  });

  it('UC-02 E3: an address with a tag counts as the address without it, and its code still works for it', async () => {
    const h = await createHarness();
    await h.anonymous().post('/api/app/auth/code/start').set(CLIENT).send({ email: 'teo@company.com' }).expect(200);
    const soon = await h.anonymous().post('/api/app/auth/code/start').set(CLIENT).send({ email: 'teo+again@company.com' }).expect(429);
    expect(soon.body.error).toBe('code_too_soon');
    h.advance(2);
    await h.anonymous().post('/api/app/auth/code/start').set(CLIENT).send({ email: 'teo+again@company.com' }).expect(200);
    // The code shows the tagged address is theirs; that address belongs to no team.
    const entered = await h.anonymous().post('/api/app/auth/code/verify').set(CLIENT).send({ email: 'teo+again@company.com', code: h.codeFor('teo+again@company.com'), purpose: 'sign_in' }).expect(404);
    expect(entered.body.error).toBe('no_team');
  });

  it('UC-02 E3: an address containing , ; < > or " is refused', async () => {
    const h = await createHarness();
    for (const email of ['a,teo@company.com', 'teo@company.com;x', '<teo@company.com>', '"teo"@company.com']) {
      const refused = await h.anonymous().post('/api/app/auth/code/start').set(CLIENT).send({ email }).expect(400);
      expect(refused.body.error).toBe('invalid_request');
    }
    expect(h.outbox.mails.length).toBe(0);
  });

  it('UC-02 E3: Balto sends at most 200 codes a day in all, then points to the other ways', async () => {
    const h = await createHarness();
    // Twenty network addresses, ten codes each: none of them reaches its own limit (E9).
    const start = (i: number, network = i % 20) => h.anonymous().post('/api/app/auth/code/start').set(CLIENT).set(NETWORK(network)).send({ email: `person${i}@company.com` });
    for (let i = 0; i < 200; i += 1) await start(i).expect(200);
    const paused = await start(200, 50).expect(429);
    expect(paused.body.error).toBe('codes_paused');
    expect(paused.body.message).toMatch(/Google|Microsoft|link/);
    expect(h.outbox.latestFor('person200@company.com')).toBeUndefined();
    h.advance(24 * 60);
    await start(200, 51).expect(200);
  });

  it('UC-02 E8: after ten wrong tries in 24 hours, no more codes go to the address for 24 hours', async () => {
    const h = await createHarness();
    await h.createTeam();
    const wrongFive = async () => {
      const code = h.codeFor('teo@company.com');
      const wrong = code === '000000' ? '000001' : '000000';
      for (let i = 0; i < 5; i += 1) await h.anonymous().post('/api/app/auth/code/verify').set(CLIENT).send({ email: 'teo@company.com', code: wrong, purpose: 'sign_in' }).expect(401);
    };
    await h.anonymous().post('/api/app/auth/code/start').set(CLIENT).send({ email: 'teo@company.com' }).expect(200);
    await wrongFive();
    h.advance(2);
    await h.anonymous().post('/api/app/auth/code/start').set(CLIENT).send({ email: 'Teo+other@company.com' }).expect(200);
    const code = h.codeFor('teo+other@company.com');
    const wrong = code === '000000' ? '000001' : '000000';
    for (let i = 0; i < 5; i += 1) await h.anonymous().post('/api/app/auth/code/verify').set(CLIENT).send({ email: 'teo+other@company.com', code: wrong, purpose: 'sign_in' }).expect(401);
    h.advance(61);
    const held = await h.anonymous().post('/api/app/auth/code/start').set(CLIENT).send({ email: 'teo@company.com' }).expect(429);
    expect(held.body.error).toBe('too_many_wrong_codes');
    expect(held.body.message).toContain('another way');
    h.advance(23 * 60);
    await h.anonymous().post('/api/app/auth/code/start').set(CLIENT).send({ email: 'teo@company.com' }).expect(200);
    await h.anonymous().post('/api/app/auth/code/verify').set(CLIENT).send({ email: 'teo@company.com', code: h.codeFor('teo@company.com'), purpose: 'sign_in' }).expect(200);
  });

  it('UC-02 E9: at most 10 code requests an hour from one network address', async () => {
    const h = await createHarness();
    const start = (i: number, network = NETWORK(1)) => h.anonymous().post('/api/app/auth/code/start').set(CLIENT).set(network).send({ email: `person${i}@company.com` });
    for (let i = 0; i < 10; i += 1) await start(i).expect(200);
    const refused = await start(10).expect(429);
    expect(refused.body.error).toBe('too_many_tries');
    expect(refused.body.message).toBe('Too many tries. Wait a few minutes, or sign in another way.');
    expect(refused.body.retryAfterSeconds).toBeGreaterThan(0);
    expect(h.outbox.latestFor('person10@company.com')).toBeUndefined();
    await start(10, NETWORK(2)).expect(200);
    h.advance(60);
    await start(11).expect(200);
  });

  it('UC-02 E9: at most 20 wrong codes an hour from one network address', async () => {
    const h = await createHarness();
    await h.createTeam();
    const people = ['a', 'b', 'c', 'd'].map((n) => `${n}@company.com`);
    for (const email of people) {
      await h.anonymous().post('/api/app/auth/code/start').set(CLIENT).set(NETWORK(9)).send({ email }).expect(200);
      const code = h.codeFor(email);
      const wrong = code === '000000' ? '000001' : '000000';
      for (let i = 0; i < 5; i += 1) await h.anonymous().post('/api/app/auth/code/verify').set(CLIENT).set(NETWORK(1)).send({ email, code: wrong, purpose: 'sign_in' }).expect(401);
    }
    await h.anonymous().post('/api/app/auth/code/start').set(CLIENT).set(NETWORK(9)).send({ email: 'teo@company.com' }).expect(200);
    const code = h.codeFor('teo@company.com');
    const refused = await h.anonymous().post('/api/app/auth/code/verify').set(CLIENT).set(NETWORK(1)).send({ email: 'teo@company.com', code, purpose: 'sign_in' }).expect(429);
    expect(refused.body.error).toBe('too_many_tries');
    // The refusal used nothing up: the right code still works from elsewhere.
    await h.anonymous().post('/api/app/auth/code/verify').set(CLIENT).set(NETWORK(2)).send({ email: 'teo@company.com', code, purpose: 'sign_in' }).expect(200);
  });

  it('UC-02 E9: at most 60 requests a minute without a session or a token, from one network address', async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    for (let i = 0; i < 40; i += 1) await h.anonymous().get(`/api/app/invites/nothing${i}`).set(NETWORK(1)).expect(404);
    for (let i = 0; i < 20; i += 1) await request(h.app).get('/api/v1/me').set(NETWORK(1)).set('Authorization', `Bearer balto_unknown${i}`).expect(401);
    const invite = await h.anonymous().get(`/api/app/invites/${team.invite}`).set(NETWORK(1)).expect(429);
    expect(invite.body.error).toBe('too_many_tries');
    const unknown = await request(h.app).get('/api/v1/me').set(NETWORK(1)).set('Authorization', 'Bearer balto_unknown').expect(429);
    expect(unknown.body.error).toBe('too_many_tries');
    // A signed-in member and another network address are not held back.
    await team.agent.get('/api/app/session').set(NETWORK(1)).expect(200);
    await h.anonymous().get(`/api/app/invites/${team.invite}`).set(NETWORK(2)).expect(200);
    h.advance(1);
    await h.anonymous().get(`/api/app/invites/${team.invite}`).set(NETWORK(1)).expect(200);
  });

  it('UC-02 E9: calls with a known token are not counted', async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    for (let i = 0; i < 70; i += 1) await request(h.app).get('/api/v1/me').set(NETWORK(1)).set('Authorization', `Bearer ${team.token.secret}`).expect(200);
    await h.anonymous().get(`/api/app/invites/${team.invite}`).set(NETWORK(1)).expect(200);
  });

  it('UC-02 E3: when the email cannot be sent, Balto says so and no code is left behind', async () => {
    const h = await createHarness();
    await h.createTeam();
    h.outbox.failing = true;
    const refused = await h.anonymous().post('/api/app/auth/code/start').set(CLIENT).send({ email: 'teo@company.com' }).expect(503);
    expect(refused.body.error).toBe('email_not_sent');
    h.outbox.failing = false;
    await h.anonymous().post('/api/app/auth/code/start').set(CLIENT).send({ email: 'teo@company.com' }).expect(200); // not held back for 60 seconds
  });

  it('UC-02 A8: an installation with no mail relay offers no code', async () => {
    const h = await createHarness({ devMode: false, relay: false });
    expect((await h.anonymous().get('/api/app/auth/options').expect(200)).body.code).toBe(false);
    const refused = await h.anonymous().post('/api/app/auth/code/start').set(CLIENT).send({ email: 'teo@company.com' }).expect(503);
    expect(refused.body.error).toBe('email_not_sent');
  });

  it('UC-02 A8: something that is not an address gets no code', async () => {
    const h = await createHarness();
    const refused = await h.anonymous().post('/api/app/auth/code/start').set(CLIENT).send({ email: 'not-an-address' }).expect(400);
    expect(refused.body.field).toBe('email');
  });

  it('UC-02 A2: a second device gets its own session', async () => {
    const h = await createHarness();
    const team = await h.createTeam();
    const second = await h.signIn(team.email);
    await team.agent.get('/api/app/session').expect(200);
    await second.get('/api/app/session').expect(200);
  });

  it('UC-02 A4: sign out everywhere ends every session of the member', async () => {
    const h = await createHarness();
    const team = await h.createTeam();
    const second = await h.signIn(team.email);
    await second.post('/api/app/auth/signout').set(CLIENT).send({ everywhere: true }).expect(200);
    await team.agent.get('/api/app/session').expect(401);
    await second.get('/api/app/session').expect(401);
  });

  it('UC-02: signing out ends only this session', async () => {
    const h = await createHarness();
    const team = await h.createTeam();
    const second = await h.signIn(team.email);
    await second.post('/api/app/auth/signout').set(CLIENT).send({}).expect(200);
    await second.get('/api/app/session').expect(401);
    await team.agent.get('/api/app/session').expect(200);
  });

  it('UC-02: the outbox for local runs does not exist outside the emulator', async () => {
    const h = await createHarness({ devMode: false });
    await request(h.app).get('/api/dev/outbox?to=teo@company.com').expect(404);
    const dev = await createHarness();
    await request(dev.app).get('/api/dev/outbox?to=teo@company.com').expect(200);
  });
});
