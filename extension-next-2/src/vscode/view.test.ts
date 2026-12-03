// @vitest-environment jsdom
// The shared screens when their host is VS Code (vscode.md, sections 3 and 4): Setup is in the
// view, Settings has no token field, no theme and no popup, and no word names Chrome or a browser.
// A token is typed into VS Code's own box, never into the view (UC-36 A5).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { scenario, BASE } from '../../test/scenario';
import { vscodeHarness } from '../../test/vscode_harness';
import type { Snapshot } from '../engine/service';
import { EMPTY_AGREEMENT_FORM } from '../ui/app/agreement';
import { EMPTY_CLAUDE } from '../ui/app/claude';
import { renderApp, type AppActions, type Route, type UiState } from '../ui/app/screens';
import { pageHtml } from './page';

const at = (time: string) => `2026-11-23T${time}:00.000Z`;

const uiOf = (over: Partial<UiState> = {}): UiState => ({ view: 'panel', route: 'home', tab: 'waiting', stage: null, later: [], more: [], openTickets: [], openKey: null, menu: null, sheet: null, sheetKey: null, showSnoozed: false, showDismissed: false, filter: '', undo: null, keysHelp: false, inboxOnlyMine: false, inboxEarlier: null, busy: null, error: null, toast: null, onTabKey: null, space: { groups: null, groupId: null, projects: null, chosen: [], name: '', created: null }, trackForm: { groups: null, groupId: null, projects: null, chosen: null }, agreement: EMPTY_AGREEMENT_FORM, note: null, claude: EMPTY_CLAUDE, ...over });
const actionsOf = (): AppActions => new Proxy({}, { get: (target: Record<string, unknown>, name: string) => (name === 'inSidePanel' ? undefined : (target[name] ??= vi.fn())) }) as unknown as AppActions;

function render(s: Snapshot, ui = uiOf()) {
  const root = document.createElement('div');
  document.body.replaceChildren(root);
  const a = actionsOf();
  renderApp(root, s, ui, a);
  const button = (name: string | RegExp) => Array.from(root.querySelectorAll<HTMLElement>('button, a')).find((b) => (typeof name === 'string' ? (b.getAttribute('aria-label') ?? b.textContent) === name : name.test(b.getAttribute('aria-label') ?? b.textContent ?? '')));
  return { root, a, button, text: () => root.textContent ?? '' };
}

const open: { host: { dispose(): void } }[] = [];
afterEach(() => open.splice(0).forEach((h) => h.host.dispose()));

/** Teo in VS Code, with a review of !131 that Sam asked of him. */
async function teo(env: Record<string, string> = { GITLAB_URL: BASE }) {
  const s = scenario(at('07:30'));
  const mr = s.model.mr(s.api, 131, s.people.sam, { title: 'Retry failed webhooks', createdAt: at('07:00') });
  s.model.requestReview(mr, s.people.sam, s.people.teo, at('07:20'));
  const h = vscodeHarness(s, { env });
  open.push(h);
  await h.host.start();
  return h;
}

describe('UC-36: Setup in the view', () => {
  it('step 3: the team is the only thing asked: the member is greeted by name, and chooses', async () => {
    const h = await teo();
    const { snapshot } = await h.send({ type: 'snapshot' });
    const { text, button, a } = render(snapshot);
    expect(text()).toContain('Hello, Teo');
    expect(text()).toContain('@teo on gitlab.company.test');
    expect(text()).not.toContain('Click the Balto icon');
    button(/^Only my merge requests/)?.click();
    expect(a.act).toHaveBeenCalledWith({ type: 'setup:alone' }, 'Showing only your merge requests');
  });

  it('A1: no address was found: the view asks for it, and sends what was typed', async () => {
    const h = await teo({});
    const { snapshot } = await h.send({ type: 'snapshot' });
    const { root, text, button, a } = render(snapshot);
    expect(text()).toContain('Where is your GitLab?');
    expect(text()).toContain('balto.gitlabUrl');
    (root.querySelector('input[name="gitlab"]') as HTMLInputElement).value = ` ${BASE} `;
    button('Use this GitLab')?.click();
    expect(a.act).toHaveBeenCalledWith({ type: 'setup:use', base: BASE }, 'Asked GitLab');
  });

  it('A2: GitLab names no user: the view says so, offers "Try again" and another address, and shows no merge request', async () => {
    const h = await teo({});
    h.s.model.signedInAs = null;
    const { snapshot } = await h.send({ type: 'setup:use', base: BASE });
    const { text, button, a } = render(snapshot);
    expect(text()).toContain('GitLab did not say who you are.');
    expect(text()).not.toContain('!131');
    button('Try again')?.click();
    expect(a.act).toHaveBeenCalledWith({ type: 'setup:signin' }, 'Asked GitLab again');
  });

  it('UC-36 A5: GitLab.com, or a GitLab that asks for a sign-in: the view offers an access token, typed in VS Code\'s own box and not in the view', async () => {
    const h = await teo({});
    h.s.model.signedInAs = null;
    const { snapshot } = await h.send({ type: 'setup:use', base: BASE });
    const { root, text, button, a } = render(snapshot);
    expect(text()).toContain('GitLab.com, and a GitLab that asks for a sign-in, need a personal access token with the scope api');
    expect(root.querySelector('input[type="password"], input[name="token"]')).toBeNull();
    button('Use an access token…')?.click();
    expect(a.gitlabToken).toHaveBeenCalledWith('set', 'The token is kept in VS Code');
  });
});

describe('The same screens in VS Code (vscode.md, section 3)', () => {
  async function ready() {
    const h = await teo();
    return (await h.send({ type: 'setup:alone' })).snapshot;
  }

  it('Home is the same Home: the next decision, with the row\'s own actions', async () => {
    const { root } = render(await ready());
    expect(root.querySelector('[role="list"][aria-label="Your next decision"]')?.textContent).toContain('!131 Retry failed webhooks');
    expect(root.querySelector('nav[aria-label="Balto"]')?.textContent).toBe('HomeOverviewInboxDaysMore');
  });

  it('Settings: no token field, no theme, no popup; the words are VS Code\'s', async () => {
    const snapshot = await ready();
    const { root, text, button, a } = render(snapshot, uiOf({ route: 'settings' }));
    const headings = Array.from(root.querySelectorAll('h3')).map((h3) => h3.textContent);
    // X2: the actions of the view are at the top, as in Chrome's side panel; VS Code's title bar has them too.
    expect(headings).toEqual(['Actions', 'GitLab', 'Team space', 'Jira', 'Notifications in VS Code', 'Way of working', 'Data in this VS Code']);
    expect(root.querySelector('.sidepanel > .head')).toBeNull();
    expect(text()).toContain('No sign-in needed');
    expect(text()).toContain('keeps no token and no password');
    expect(text()).toContain('Reminders reach you now');
    expect(root.querySelector('input[name="token"], input[name="theme"], input[name="iconOpens"], input[name="pref-sound"], input[name="pref-keep"]')).toBeNull();
    button('Forget everything in this VS Code')?.click();
    expect(a.forget).toHaveBeenCalledWith('Forget everything Balto keeps in this VS Code?', 'Balto forgot everything in this VS Code');
    // UC-36 A5: a token can be given here too, in VS Code's own box.
    button('Use an access token…')?.click();
    expect(a.gitlabToken).toHaveBeenCalledWith('set', 'The token is kept in VS Code');
  });

  it('UC-36 A5: Settings with a token says where it is kept and offers to replace or remove it', async () => {
    const snapshot = { ...(await ready()), tokenSet: true };
    const { text, button, a } = render(snapshot, uiOf({ route: 'settings' }));
    expect(text()).toContain('Access token');
    expect(text()).toContain('with your access token, kept in VS Code\'s secret storage and sent only to gitlab.company.test');
    expect(text()).not.toContain('No sign-in needed');
    button('Remove the token')?.click();
    expect(a.gitlabToken).toHaveBeenCalledWith('remove', 'The token is removed');
    button('Use another token…')?.click();
    expect(a.gitlabToken).toHaveBeenCalledWith('set', 'The token is kept in VS Code');
  });

  it('no screen names Chrome or a browser', async () => {
    const snapshot = await ready();
    const routes: Route[] = ['home', 'tree', 'inbox', 'days', 'more', 'agreement', 'settings', 'space'];
    for (const route of routes) {
      for (const view of ['panel', 'full'] as const) {
        const words = render(snapshot, uiOf({ route, view })).text();
        expect(words, `${route} ${view}`).not.toMatch(/chrome|browser|popup|toolbar/i);
      }
    }
  });

  it('the MR of the branch that is checked out is offered as "Your branch", where Chrome says "You are on"', async () => {
    const snapshot = await ready();
    const { text } = render(snapshot, uiOf({ onTabKey: 'payments/api!131', tab: 'mine' }));
    expect(text()).toContain('Your branch is !131');
  });
});

describe('The page of the view (vscode.md, section 4)', () => {
  const html = pageHtml({ view: 'full', route: 'settings', source: 'https://view.test', script: 'https://view.test/app.js', styles: ['https://view.test/balto.css', 'https://view.test/vscode.css'], nonce: 'N0nce' });

  it('says which host, width and screen it is, and loads the shared stylesheet before VS Code\'s look', () => {
    expect(html).toContain('<html lang="en" data-host="vscode" data-view="full" data-route="settings">');
    expect(html.indexOf('balto.css')).toBeLessThan(html.indexOf('vscode.css'));
    expect(html).toContain('<script nonce="N0nce" src="https://view.test/app.js"></script>');
  });

  it('runs only its own script and loads nothing from elsewhere', () => {
    const policy = /Content-Security-Policy" content="([^"]+)"/.exec(html)?.[1] ?? '';
    expect(policy).toContain('default-src \'none\'');
    expect(policy).toContain('script-src \'nonce-N0nce\'');
    expect(policy).not.toMatch(/script-src[^;]*unsafe/);
    expect(policy).not.toContain('connect-src');
  });

  it('a screen that is none starts on Home, and nothing typed into it becomes markup', () => {
    expect(pageHtml({ view: 'panel', route: '"><script>alert(1)</script>', source: 's', script: 'a"b', styles: [], nonce: 'n' })).toContain('data-route="home"');
    expect(pageHtml({ view: 'panel', route: 'home', source: 's', script: 'a"b<', styles: [], nonce: 'n' })).toContain('src="a&quot;b&lt;"');
  });
});
