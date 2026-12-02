import { describe, expect, it } from 'vitest';
import { harness, setUp } from '../../test/harness';
import { scenario } from '../../test/scenario';
import { noteClicked, type NoteSurface } from './note_click';

// Monday 23 November 2026. Bern is UTC+1: 07:00Z is 08:00 in Bern, when the working day starts.
const at = (time: string) => `2026-11-23T${time}:00.000Z`;
const NOTE = 'balto|payments/api!131';
const MR = 'https://gitlab.company.test/payments/api/-/merge_requests/131';

/** A review of !131 asked of Teo, and its reminder on screen: "Review in GitLab", "Commit to a time". */
async function reminded() {
  const h = harness(scenario(at('07:30')));
  const { teo, sam } = h.s.people;
  const mr = h.s.model.mr(h.s.api, 131, sam, { title: 'Retry failed webhooks', createdAt: at('07:00') });
  await setUp(h);
  h.s.clock.set(at('08:00'));
  h.s.model.requestReview(mr, sam, teo, at('08:00'));
  await h.send({ type: 'refresh' });
  expect(h.chrome.shown.get(NOTE)?.buttons?.map((b) => b.title)).toEqual(['Review in GitLab', 'Commit to a time']);
  const did: string[] = [];
  const surface: NoteSurface = {
    async openMr(url, forSheet) {
      did.push(`mr ${url}${forSheet ? ' for a sheet' : ''}`);
      return 7;
    },
    async openPanel(where) {
      did.push(`panel ${where}`);
    },
    async openHome() {
      did.push('home');
    },
  };
  return { h, did, surface };
}

describe('A click on a notification (UX section 7), the same in Chrome and in VS Code', () => {
  it('X4: a click on the body opens the MR in GitLab and its row in the panel', async () => {
    const { h, did, surface } = await reminded();
    await noteClicked(h.deps, surface, NOTE, null);
    expect(did).toEqual([`mr ${MR}`, 'panel 7']);
    expect(h.chrome.store.focus).toEqual({ key: 'payments/api!131', sheet: null });
    expect(h.chrome.shown.has(NOTE)).toBe(false);
  });

  it('X4: "Review in GitLab" opens the MR; no sheet, so the panel is left as it is', async () => {
    const { h, did, surface } = await reminded();
    await noteClicked(h.deps, surface, NOTE, 0);
    expect(did).toEqual([`mr ${MR}`]);
    expect(h.chrome.store.focus).toEqual({ key: 'payments/api!131', sheet: null });
  });

  it('UC-07 A1: "Commit to a time" opens the MR and that sheet in the panel', async () => {
    const { h, did, surface } = await reminded();
    await noteClicked(h.deps, surface, NOTE, 1);
    expect(did).toEqual([`mr ${MR} for a sheet`, 'panel 7']);
    expect(h.chrome.store.focus).toEqual({ key: 'payments/api!131', sheet: 'commit' });
  });

  it('the digest, and a notification about nothing Balto knows, open Home', async () => {
    const { h, did, surface } = await reminded();
    await noteClicked(h.deps, surface, 'balto|digest', 0);
    await noteClicked(h.deps, surface, 'balto|digest', null);
    expect(did).toEqual(['home', 'home']);
  });

  it('a notification that is not Balto\'s is left alone', async () => {
    const { h, did, surface } = await reminded();
    await noteClicked(h.deps, surface, 'someone-else', null);
    expect(did).toEqual([]);
  });
});
