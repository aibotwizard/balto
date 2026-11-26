// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GITLAB } from '../../../test/observation.js';
import { panelView, type PanelView } from '../../../test/panel_view.js';
import type { PanelMessage, PanelState } from '../../background/panel/panel.js';
import { mountPanel } from './controller.js';

const NOW = '2026-11-23T09:05:00.000Z';
const shown = (view: PanelView): PanelState => ({
  kind: 'shown',
  view,
  at: NOW,
  now: NOW,
  unreachable: false,
  readerOutOfDate: null,
  baltoUrl: 'https://balto.test',
  gitlab: { base: GITLAB, projectPath: 'payments/api', iid: 12 },
  prefs: { collapsed: false, side: 'right' },
});
const settle = async () => {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
};

function setup(answers: (message: PanelMessage) => PanelState | undefined = () => undefined, setReviewer = vi.fn(async () => true)) {
  const sent: PanelMessage[] = [];
  const timers: { ms: number; run: () => void }[] = [];
  const panel = mountPanel({
    doc: document,
    width: () => 1400,
    send: async (message) => {
      sent.push(message);
      return answers(message) ?? shown(panelView());
    },
    setReviewer,
    later: (run, ms) => void timers.push({ ms, run }),
  });
  const text = () => (panel.root.textContent ?? '').replace(/\s+/g, ' ');
  const button = (label: string) => [...panel.root.querySelectorAll('button')].find((b) => b.textContent?.trim() === label) as HTMLButtonElement;
  return { panel, sent, timers, text, button, setReviewer };
}

describe('T1.14: the panel on the page', () => {
  beforeEach(() => {
    document.head.innerHTML = '<meta name="csrf-token" content="tok-123">';
    document.body.innerHTML = '<main><button id="ready">Mark as ready</button><button id="edit">Edit</button></main>';
  });

  it('UC-25 step 1: the panel asks the background, is drawn in a shadow root after GitLab\'s content, and takes no focus', async () => {
    const { panel, sent, text } = setup();
    await settle();
    expect(sent).toEqual([{ type: 'panel' }]);
    expect(text()).toContain('Ana holds it');
    const host = document.querySelector('balto-panel') as HTMLElement;
    expect(document.body.lastElementChild).toBe(host);
    // GitLab's page cannot reach into the panel, and its styles do not apply there.
    expect(host.shadowRoot).toBeNull();
    expect(host.textContent).toBe('');
    expect(panel.root.querySelector('style')).not.toBeNull();
    expect(document.activeElement).toBe(document.body);
  });

  it('UC-24 E5: where the background says there is nothing to show, the page is left alone', async () => {
    setup(() => ({ kind: 'hidden' }));
    await settle();
    expect(document.querySelector('balto-panel')).toBeNull();
  });

  it('UC-24 A2: a click on one of GitLab\'s controls tells the background that GitLab may have changed, and nothing about the MR', async () => {
    const { sent } = setup();
    await settle();
    (document.querySelector('#edit') as HTMLElement).click();
    (document.querySelector('#ready') as HTMLElement).click();
    await settle();
    expect(sent).toEqual([{ type: 'panel' }, { type: 'panel_clicked' }]);
  });

  it('UC-25 step 4 to 6: after the click the panel shows what Balto says then', async () => {
    const { text } = setup((message) => (message.type === 'panel_clicked' ? shown(panelView({ summary: { reviewerReason: 'Ana is your sparring partner on PAY-123.' } })) : shown(panelView({ summary: { state: 'draft', draft: true, mine: true, holder: { kind: 'author', names: ['Teo Admin'], memberIds: ['teo'] }, responseMinutesLeft: null, reviewerReason: null } }))));
    await settle();
    expect(text()).toContain('You hold it · Draft');
    (document.querySelector('#ready') as HTMLElement).click();
    await settle();
    expect(text()).toContain('Ana holds it');
    expect(text()).toContain('Ana is your sparring partner on PAY-123.');
  });

  it('UC-24 A2: Balto works an observation a moment after it arrives, so after a click the panel asks again shortly', async () => {
    let asked = 0;
    const draft = shown(panelView({ summary: { state: 'draft', draft: true, mine: true, holder: { kind: 'author', names: ['Teo Admin'], memberIds: ['teo'] }, responseMinutesLeft: null, reviewerReason: null } }));
    // Balto still shows the draft straight after the click, and the new state at the next question.
    const { sent, timers, text } = setup(() => ((asked += 1) <= 2 ? draft : shown(panelView())));
    await settle();
    (document.querySelector('#ready') as HTMLElement).click();
    await settle();
    expect(text()).toContain('You hold it · Draft');
    const again = timers.filter((t) => t.ms > 300);
    expect(again.map((t) => t.ms)).toEqual([2000, 6000, 15000]);
    again[0]?.run();
    await settle();
    expect(sent.at(-1)).toEqual({ type: 'panel' });
    expect(text()).toContain('Ana holds it');
  });

  it('UC-25 step 7: "Set as reviewer in GitLab" runs only after the click, then GitLab is read again', async () => {
    const view = panelView({ summary: { mine: true }, setReviewer: { username: 'ana', firstName: 'Ana' } });
    const { sent, button, setReviewer } = setup((message) => (message.type === 'panel_clicked' ? shown(panelView({ summary: { mine: true } })) : shown(view)));
    await settle();
    expect(setReviewer).not.toHaveBeenCalled();
    button('Set Ana as reviewer in GitLab').click();
    await settle();
    expect(setReviewer).toHaveBeenCalledTimes(1);
    expect(setReviewer).toHaveBeenCalledWith('tok-123', { base: GITLAB, projectPath: 'payments/api', iid: 12, username: 'ana' });
    expect(sent.at(-1)).toEqual({ type: 'panel_clicked' });
    expect(button('Set Ana as reviewer in GitLab')).toBeUndefined();
  });

  it('UC-25 E5: when setting the reviewer fails the panel says so, and Balto is asked nothing new', async () => {
    const view = panelView({ summary: { mine: true }, setReviewer: { username: 'ana', firstName: 'Ana' } });
    const { sent, button, text } = setup(() => shown(view), vi.fn(async () => false));
    await settle();
    button('Set Ana as reviewer in GitLab').click();
    await settle();
    expect(text()).toContain('Could not set the reviewer in GitLab. Ana is still the reviewer in Balto and was already told.');
    expect(sent).toEqual([{ type: 'panel' }]);
    expect(button('Try again')).toBeDefined();
  });

  it('UC-25 step 3, A4: the member\'s choices go to the background as the panel\'s own messages', async () => {
    const options: NonNullable<PanelView['reviewOptions']> = {
      commit: { made: null, choices: [{ choice: 'within_1_hour', promisedFor: '2026-11-23T10:05:00.000Z' }] },
      handOff: { handOffs: 0, stopped: false, proposed: null, others: [], notEligible: [], canReturn: false, sparringOn: null },
      snoozeUntil: null,
    };
    const { sent, button } = setup(() => shown(panelView({ summary: { allowedActions: ['commit', 'cant_review'] }, reviewOptions: options })));
    await settle();
    button('Within 1 hour').click();
    await settle();
    expect(sent.at(-1)).toEqual({ type: 'panel_action', action: 'commit', choice: 'within_1_hour' });
  });

  it('UC-24 A1: while Balto has not seen the MR, the panel asks again shortly', async () => {
    let asked = 0;
    const { timers, text } = setup(() => ((asked += 1) === 1 ? { kind: 'unknown', prefs: { collapsed: false, side: 'right' } } : undefined));
    await settle();
    expect(text()).toContain('Balto is reading this merge request');
    // The first timer is the skeleton's; the next is the question asked again.
    const again = timers.find((t) => t.ms > 300);
    expect(again?.ms).toBeLessThanOrEqual(3000);
    again?.run();
    await settle();
    expect(text()).toContain('Ana holds it');
  });

  it('X3: collapsing is drawn at once and remembered through the background', async () => {
    const { panel, sent } = setup();
    await settle();
    (panel.root.querySelector('button[aria-label="Collapse"]') as HTMLButtonElement).click();
    await settle();
    expect(panel.root.querySelector('button.pill')).not.toBeNull();
    expect(sent.at(-1)).toEqual({ type: 'panel_prefs', collapsed: true });
  });
});
