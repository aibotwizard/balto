// Reads every MR of a scenario through the real GitLab port, as the extension would.
import { createGitLab } from '../src/gitlab/api';
import { isFailure } from '../src/gitlab/port';
import type { MrObservation } from '../src/core/timeline';
import { modelHttp } from './gitlab_model';
import type { Scenario } from './scenario';
import { BASE } from './scenario';

export async function readAll(s: Scenario): Promise<MrObservation[]> {
  const gitlab = createGitLab({ base: BASE, http: modelHttp(s.model) });
  const out: MrObservation[] = [];
  for (const mr of s.model.mrs) {
    const project = s.model.projects.find((p) => p.id === mr.projectId);
    if (!project) continue;
    const o = await gitlab.mergeRequest(project.path, mr.iid);
    if (isFailure(o)) throw new Error(o.detail);
    out.push(o);
  }
  return out;
}
