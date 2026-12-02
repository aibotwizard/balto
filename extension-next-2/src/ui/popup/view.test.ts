// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { harness, setUp } from '../../../test/harness';
import { scenario } from '../../../test/scenario';
import type { Snapshot } from '../../engine/service';
import { renderPopup, type PopupActions, type PopupState } from './view';

const at = (time: string, day = 23) => `2026-11-${day}T${time}:00.000Z`;
const state = (over: Partial<PopupState> = {}): PopupState => ({ detected: null, denied: false, greeted: false, busy: null, error: null, toast: null, menu: null, justSetUp: false, ...over });
const actions = (): PopupActions => ({ useGitLab: vi.fn(), retrySignIn: vi.fn(), openGitLab: vi.fn(), greet: vi.fn(), chooseAlone: vi.fn(), chooseSpace: vi.fn(), setUpSpace: vi.fn(), row: { open: vi.fn(), toggle: vi.fn(), menu: vi.fn(), act: vi.fn(), sheet: vi.fn(), dismiss: vi.fn(), restore: vi.fn(), snooze: vi.fn(), copy: vi.fn(), inSidePanel: vi.fn() }, openSidePanel: vi.fn(), openFullView: vi.fn(), refresh: vi.fn(), setAvailability: vi.fn() });

function render(s: Snapshot | null, st = state(), a = actions()) {
  const root = document.createElement('div');
  renderPopup(root, s, st, a);
  return { root, a, text: root.textContent ?? '' };
}

async function snapshotAfter(steps: (h: ReturnType<typeof harness>) => Promise<unknown>, now = at('09:00')) {
  const h = harness(scenario(now));
  await steps(h);
  return (await h.send({ type: 'snapshot' })).snapshot;
}

describe('Setup in the popup (UX section 3, UC-28)', () => {
  it('step 1 on a GitLab page names its address; elsewhere it says to open GitLab', async () => {
    const s = await snapshotAfter(async () => undefined);
    expect(render(s, state({ detected: { base: 'https://gitlab.company.test' } })).text).toContain('Use Balto on gitlab.company.test?');
    expect(render(s, state({ detected: { notGitLab: true } })).text).toContain('Open your GitLab, then click the icon again.');
  });

  it('UC-28 E2: refused by Chrome, nothing is read and the popup says so', async () => {
    const s = await snapshotAfter(async () => undefined);
    expect(render(s, state({ detected: { base: 'https://gitlab.company.test' }, denied: true })).text).toContain('Balto is off for this address. Click Use this GitLab to be asked again.');
  });

  it('step 2 greets the member by their GitLab name; step 3 offers Only my merge requests', async () => {
    const s = await snapshotAfter((h) => h.send({ type: 'setup:use', base: 'https://gitlab.company.test' }));
    expect(render(s).text).toContain('Hello, Teo');
    const { root, a } = render(s, state({ greeted: true }));
    expect(root.textContent).toContain('Your team');
    (Array.from(root.querySelectorAll('button')).find((b) => b.textContent?.includes('Only my merge requests')) as HTMLButtonElement).click();
    expect(a.chooseAlone).toHaveBeenCalled();
  });
});

describe('The popup (UX section 4)', () => {
  it('shows Waiting on me, My MRs and the footer; a row opens the MR', async () => {
    const s = await snapshotAfter(async (h) => {
      const { teo, sam } = h.s.people;
      h.s.model.requestReview(h.s.model.mr(h.s.api, 131, sam, { title: 'Retry failed webhooks', createdAt: at('07:00') }), sam, teo, at('08:00'));
      await setUp(h);
    });
    const { root, a, text } = render(s);
    expect(text).toContain('Waiting on me1');
    // UC-34: the line of stages, as on Home.
    expect(root.querySelector('.life')?.getAttribute('aria-label')).toBe('Open MRs: 1 in Review');
    expect(root.querySelector('.life .step.now .stepcount')?.textContent).toBe('1');
    expect(text).toContain('Retry failed webhooks');
    expect(text).toContain('3 h left');
    expect(text).toContain('Read just now');
    // UC-06 A6: the title is a real link to the MR in GitLab; a plain click uses the tab that shows it.
    const title = root.querySelector('.rowlink') as HTMLAnchorElement;
    expect(title.href).toBe('https://gitlab.company.test/payments/api/-/merge_requests/131');
    title.click();
    expect(a.row.open).toHaveBeenCalledWith('https://gitlab.company.test/payments/api/-/merge_requests/131');
  });

  it('nothing waits: it says so', async () => {
    const s = await snapshotAfter((h) => setUp(h));
    expect(render(s).text).toContain('Nothing is waiting on you.');
  });

  it('GitLab cannot be reached: the rows are dimmed under the moment of the last read', async () => {
    const s = await snapshotAfter(async (h) => {
      const { teo, sam } = h.s.people;
      h.s.model.requestReview(h.s.model.mr(h.s.api, 131, sam, { createdAt: at('07:00') }), sam, teo, at('08:00'));
      await setUp(h);
      h.s.model.handle = () => ({ status: 503, body: {} });
      h.s.clock.set(at('09:25'));
      await h.send({ type: 'refresh' });
    });
    const { root, text } = render(s);
    expect(text).toContain('GitLab cannot be reached. Showing what was read 25 min ago.');
    expect(root.querySelector('.card.dim')).not.toBeNull();
  });

  it('UC-31: a row can be dismissed from the popup, and the footer line names what is hidden', async () => {
    const s = await snapshotAfter(async (h) => {
      const { teo, sam } = h.s.people;
      h.s.model.requestReview(h.s.model.mr(h.s.api, 131, sam, { createdAt: at('07:00') }), sam, teo, at('08:00'));
      h.s.model.requestReview(h.s.model.mr(h.s.api, 132, sam, { createdAt: at('07:00') }), sam, teo, at('08:00'));
      await setUp(h);
      await h.send({ type: 'act', act: 'dismiss', key: 'payments/api!132' });
    });
    const { root, a, text } = render(s);
    expect(text).toContain('Waiting on me1');
    expect(text).toContain('1 dismissed · Open in the side panel');
    (root.querySelector('button[aria-label="Dismiss: hide from my lists"]') as HTMLButtonElement).click();
    expect(a.row.dismiss).toHaveBeenCalledWith(expect.objectContaining({ iid: 131 }));
    // The popup holds no card: a row has no details to open.
    expect(root.querySelector('button[aria-label^="Details of"]')).toBeNull();
  });

  it('UC-28 step 5: after Setup it says that the icon now opens the side panel', async () => {
    const s = await snapshotAfter((h) => setUp(h));
    const { root, a, text } = render(s, state({ justSetUp: true }));
    expect(text).toContain('Balto is ready. From now on the icon opens the side panel.');
    (Array.from(root.querySelectorAll('button')).find((b) => b.textContent === 'Open the side panel') as HTMLButtonElement).click();
    expect(a.openSidePanel).toHaveBeenCalled();
  });

  it('never: a field to type in', async () => {
    const s = await snapshotAfter((h) => setUp(h));
    expect(render(s).root.querySelector('input, textarea')).toBeNull();
  });
});
