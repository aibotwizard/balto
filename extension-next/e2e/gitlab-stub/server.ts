// The stub GitLab for the end-to-end tests (plan, section 1): the GitLab model of the unit tests
// over HTTP, plus bare MR pages that state what a GitLab page states about itself.
import { createServer, type Server } from 'node:http';
import type { GitLabModel } from '../../test/gitlab_model';

export const CSRF = 'stub-csrf-token';

function page(model: GitLabModel, path: string): string | null {
  const mr = /^\/(.+?)\/-\/merge_requests\/(\d+)$/.exec(path);
  const project = mr ? model.projects.find((p) => p.path === mr[1]) : undefined;
  const found = project ? model.mrs.find((m) => m.projectId === project.id && m.iid === Number(mr?.[2])) : undefined;
  const title = found ? `${found.title} (!${found.iid})` : 'GitLab';
  return `<!doctype html><html><head><meta charset="utf-8"><title>${title} · GitLab</title>
<meta property="og:site_name" content="GitLab"><meta name="csrf-token" content="${CSRF}"><link rel="stylesheet" href="/assets/application.css"></head>
<body data-page="${found ? 'projects:merge_requests:show' : 'dashboard:projects:index'}" data-project-full-path="${project?.path ?? ''}">
<h1>${title}</h1><aside><h4>Reviewers</h4><ul id="reviewers">${(found?.reviewers ?? []).map((r) => `<li>${model.users.find((u) => u.id === r.userId)?.username}</li>`).join('')}</ul></aside></body></html>`;
}

/**
 * `open`: a GitLab that the workspace reaches without a sign-in, as Balto in VS Code expects
 * (UC-36): a write needs no CSRF token and no access token.
 */
export function startStub(model: GitLabModel, port: number, options: { open?: boolean } = {}): Promise<Server> {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', `http://127.0.0.1:${port}`);
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      if (url.pathname.startsWith('/api/v4/')) {
        // A write with the session must carry the page's CSRF token, as on GitLab.
        if (!options.open && req.method !== 'GET' && req.headers['x-csrf-token'] !== CSRF && !req.headers['private-token']) {
          res.writeHead(401, { 'content-type': 'application/json' }).end(JSON.stringify({ message: '401 Unauthorized' }));
          return;
        }
        const answer = model.handle({ method: req.method ?? 'GET', path: `${url.pathname}${url.search}`, body: raw ? JSON.parse(raw) : undefined });
        res.writeHead(answer.status, { 'content-type': 'application/json', ...(answer.headers ?? {}) }).end(JSON.stringify(answer.body));
        return;
      }
      if (url.pathname.startsWith('/assets/')) {
        res.writeHead(200, { 'content-type': 'text/css' }).end('');
        return;
      }
      res.writeHead(200, { 'content-type': 'text/html' }).end(page(model, url.pathname));
    });
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}
