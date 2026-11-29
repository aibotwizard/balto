import { describe, expect, it } from 'vitest';
import { harness, setUp } from '../../test/harness';
import { scenario } from '../../test/scenario';
import { dispatch } from './dispatcher';
import { soonWindow } from './evaluate';
import { syncMine } from './sync';

// Monday 23 November 2026. Bern is UTC+1: 07:00Z is 08:00 in Bern, when the working day starts.
const at = (time: string, day = 23) => `2026-11-${day}T${time}:00.000Z`;

async function reviewOnTeo(requestedAt = at('08:00'), project: 'api' | 'web' = 'api') {
  const h = harness(scenario(at('07:30')));
  const pulses: boolean[] = [];
  h.deps.pulse = (on) => pulses.push(on);
  const { teo, sam } = h.s.people;
  const mr = h.s.model.mr(h.s[project], 131, sam, { title: 'Retry failed webhooks', createdAt: at('07:00') });
  await setUp(h);
  h.s.clock.set(requestedAt);
  h.s.model.requestReview(mr, sam, teo, requestedAt);
  await h.send({ type: 'refresh' });
  const at_ = async (time: string, day = 23) => {
    h.s.clock.set(at(time, day));
    return (await h.send({ type: 'refresh' })).snapshot;
  };
  return { h, mr, pulses, at: at_ };
}

describe('The colour of a clock follows the working agreement', () => {
  it('due soon is the last quarter of the response target, at most one hour', () => {
    expect([soonWindow(240), soonWindow(480), soonWindow(120), soonWindow(30), soonWindow(10)]).toEqual([60, 60, 30, 8, 5]);
  });

  it('on time, due soon in the last hour of 4 h, then late', async () => {
    const { at: when } = await reviewOnTeo();
    expect((await when('10:30')).waiting[0]?.level).toBe('ok');
    expect((await when('11:10')).waiting[0]?.level).toBe('soon');
    expect((await when('12:10')).waiting[0]?.level).toBe('late');
  });

  it('UC-07 A1: my commitment sets the colour instead of the target', async () => {
    const { h, at: when } = await reviewOnTeo();
    await h.send({ type: 'act', act: 'commit', key: 'payments/api!131', by: at('14:00') });
    expect((await when('12:10')).waiting[0]?.level).toBe('ok');
    expect((await when('13:30')).waiting[0]?.level).toBe('soon');
    expect((await when('14:01')).waiting[0]?.level).toBe('late');
  });
});

describe('X0: the icon turns red and pulses when a watched MR is due soon or late', () => {
  it('calm while on time; red, glowing and pulsing when due soon and late; calm again after hours', async () => {
    const { h, pulses, at: when } = await reviewOnTeo();
    await when('10:30');
    expect(h.chrome.icon).toBe('/icons/icon-16.png');
    expect(h.chrome.badge).toEqual({ text: '1', colour: '#2f5bd3', title: 'Balto: 1 review is waiting on you' });
    await when('11:05');
    expect(h.chrome.icon).toBe('/icons/alert-16-0.png');
    expect(h.chrome.badge).toEqual({ text: '1', colour: '#b54708', title: 'Balto: 1 waiting, 1 due soon' });
    expect(pulses.at(-1)).toBe(true);
    await when('12:30');
    expect(h.chrome.badge.colour).toBe('#b42318');
    expect(h.chrome.icon).toBe('/icons/alert-16-0.png');
    // 18:30 in Bern: outside working hours nothing glows.
    await when('17:30');
    expect(h.chrome.icon).toBe('/icons/icon-16.png');
    expect(pulses.at(-1)).toBe(false);
  });

  it('my own MR past its target makes the icon glow too, without a number', async () => {
    const h = harness(scenario(at('07:30')));
    const { teo, ben } = h.s.people;
    h.s.model.requestReview(h.s.model.mr(h.s.web, 140, teo, { createdAt: at('07:00') }), teo, ben, at('07:30'));
    await setUp(h);
    h.s.clock.set(at('12:00'));
    await h.send({ type: 'refresh' });
    expect(h.chrome.badge).toEqual({ text: '', colour: '#2f5bd3', title: 'Balto: 1 of your MRs is past the target' });
    expect(h.chrome.icon).toBe('/icons/alert-16-0.png');
  });
});

describe('Reminders on the desktop', () => {
  it('due soon: one reminder, with the system\'s sound, as the target nears', async () => {
    const { h, at: when } = await reviewOnTeo();
    await when('11:00');
    expect(h.chrome.history.map((n) => n.title)).toEqual(['Sam asks for your review: Retry failed webhooks', 'Review due in 1 h: Retry failed webhooks']);
    expect(h.chrome.shown.get('balto|payments/api!131')).toMatchObject({ silent: false, buttons: [{ title: 'Review in GitLab' }, { title: 'Commit to a time' }] });
  });

  it('a review asked for while Chrome was closed is told when Balto next reads GitLab', async () => {
    const h = harness(scenario(at('07:30')));
    const { teo, sam } = h.s.people;
    const mr = h.s.model.mr(h.s.api, 131, sam, { title: 'Retry failed webhooks', createdAt: at('07:00') });
    await setUp(h);
    // Monday 18:00 in Bern, Chrome is closed; it opens again on Tuesday at 08:30.
    h.s.model.requestReview(mr, sam, teo, at('17:00'));
    h.s.clock.set(at('07:30', 24));
    await syncMine(h.deps);
    await dispatch(h.deps);
    expect(h.chrome.history.map((n) => n.title)).toEqual(['Sam asks for your review: Retry failed webhooks']);
  });

  it('UC-04 A4: what already waited when Balto began to watch is not told afterwards', async () => {
    const h = harness(scenario(at('08:00')));
    const { teo, sam } = h.s.people;
    h.s.model.requestReview(h.s.model.mr(h.s.api, 131, sam, { createdAt: at('07:00') }), sam, teo, at('07:40'));
    await setUp(h);
    expect(h.chrome.history).toEqual([]);
  });

  it('a notification Chrome refuses does not stop the others, and Settings says why', async () => {
    const h = harness(scenario(at('07:30')));
    const { teo, sam, ben } = h.s.people;
    const a = h.s.model.mr(h.s.api, 131, sam, { createdAt: at('07:00') });
    const b = h.s.model.mr(h.s.web, 128, ben, { createdAt: at('07:00') });
    await setUp(h);
    h.chrome.refuseNotifications = 'Unable to download all specified images.';
    h.s.clock.set(at('08:00'));
    h.s.model.requestReview(a, sam, teo, at('08:00'));
    h.s.model.requestReview(b, ben, teo, at('08:00'));
    const { snapshot } = await h.send({ type: 'refresh' });
    expect(snapshot.inbox).toHaveLength(2);
    expect(snapshot.notifications.status.lastFailure).toEqual({ at: at('08:00'), detail: 'Unable to download all specified images.' });
    expect(await h.send({ type: 'notify:test' })).toMatchObject({ ok: false, error: 'Chrome did not show it: Unable to download all specified images.' });
    h.chrome.refuseNotifications = undefined;
    expect((await h.send({ type: 'notify:test' })).ok).toBe(true);
  });

  it('Settings says whether reminders reach the desktop now, and if not, until when', async () => {
    const weekend = harness(scenario(at('10:00', 28)));
    await setUp(weekend);
    expect((await weekend.send({ type: 'snapshot' })).snapshot.notifications.status).toMatchObject({ going: false, words: 'Held until Mon 08:00: outside your working hours, on time off or away. Even urgent ones wait.' });
    const monday = harness(scenario(at('08:00')));
    await setUp(monday);
    expect((await monday.send({ type: 'snapshot' })).snapshot.notifications.status).toMatchObject({ going: true, words: 'Reminders reach your desktop now: 0 of 3 today.' });
    await monday.send({ type: 'settings', notifications: false });
    expect((await monday.send({ type: 'snapshot' })).snapshot.notifications.status.words).toBe('Off: you turned reminders on the desktop off.');
  });
});
