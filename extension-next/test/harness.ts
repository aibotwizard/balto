// The service worker's dependencies over the GitLab model and the fake Chrome.
import { createGitLab } from '../src/gitlab/api';
import type { Deps } from '../src/engine/sync';
import { handle, type Message } from '../src/engine/service';
import { fakeChrome } from './fake_chrome';
import { modelHttp } from './gitlab_model';
import { BASE, scenario, type Scenario } from './scenario';

export function harness(s: Scenario = scenario()) {
  const chrome = fakeChrome();
  const deps: Deps = { chrome, now: () => s.clock.now, gitlab: (settings) => createGitLab({ base: settings.base ?? BASE, http: modelHttp(s.model) }) };
  const send = (m: Message) => handle(deps, m);
  return { s, chrome, deps, send };
}

/** UC-28 to the end: allow, sign in, alone or a team space. */
export async function setUp(h: ReturnType<typeof harness>, space?: string) {
  await h.send({ type: 'setup:use', base: BASE });
  return space ? h.send({ type: 'setup:space', path: space }) : h.send({ type: 'setup:alone' });
}
