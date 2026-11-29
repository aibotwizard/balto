// The team of the prototype, in a GitLab model: Payments, five people, two projects.
import { GitLabModel, type ModelProject, type ModelUser } from './gitlab_model';

export const BASE = 'https://gitlab.company.test';

export type Scenario = {
  model: GitLabModel;
  people: Record<'teo' | 'sam' | 'ben' | 'ana' | 'lea', ModelUser>;
  api: ModelProject;
  web: ModelProject;
  clock: { now: string; set(at: string): void };
};

/** Monday 23 November 2026, 10:00 in Bern unless told otherwise. */
export function scenario(now = '2026-11-23T09:00:00.000Z'): Scenario {
  const clock = { now, set(at: string) { clock.now = at; } };
  const model = new GitLabModel(BASE, () => clock.now);
  const teo = model.user('teo', 'Teo Eter');
  const sam = model.user('sam', 'Sam Keller');
  const ben = model.user('ben', 'Ben Weber');
  const ana = model.user('ana', 'Ana Rossi');
  const lea = model.user('lea', 'Lea Meier');
  model.group('payments', [[teo, 50], [sam, 30], [ben, 30], [ana, 30], [lea, 30]]);
  const api = model.project('payments/api', []);
  const web = model.project('payments/web', []);
  model.signedInAs = teo.id;
  return { model, people: { teo, sam, ben, ana, lea }, api, web, clock };
}
