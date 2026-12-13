// Serves the Jira in memory over HTTP for the end-to-end tests (test only).
//
// JSON in, JSON out, 204 with no body. Who is signed in is the model's
// `signedInAs`; cookies are not modelled. Tests change and read the model
// directly. `GET {context}/browse/KEY` gives a tiny page, so a browser tab
// can show an issue.

import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { JiraModel } from '../../test/jira_model';

export async function startStub(model: JiraModel, port: number): Promise<Server> {
  const server = createServer((req, res) => {
    void readBody(req).then((raw) => {
      const url = req.url ?? '/';
      const path = url.split('?')[0] ?? '/';

      const browse = new RegExp(`^${escapeRegExp(model.contextPath)}/browse/([A-Za-z][A-Za-z0-9_]*-\\d+)$`).exec(path);
      if (req.method === 'GET' && browse) {
        const page = browsePage(model, browse[1] ?? '');
        res.writeHead(page.status, { 'Content-Type': 'text/html;charset=UTF-8' }).end(page.html);
        return;
      }

      let body: unknown = undefined;
      if (raw.length > 0) {
        try {
          body = JSON.parse(raw);
        } catch {
          // What Jira's JSON reader answers to a body that is not JSON.
          send(res, 400, { errorMessages: ['Unexpected character in the request body.'], errors: {} });
          return;
        }
      }
      const headers: Record<string, string> = {};
      for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers[k] = v;

      let out;
      try {
        out = model.handle(req.method ?? 'GET', url, body, headers);
      } catch (e) {
        // A bug in the model: answer like Jira's own 500, and say why.
        send(res, 500, { errorMessages: [`Internal server error: ${e instanceof Error ? e.message : String(e)}`], errors: {} });
        return;
      }
      for (const [k, v] of Object.entries(out.headers ?? {})) res.setHeader(k, v);
      if (out.text !== undefined) {
        res.writeHead(out.status, { 'Content-Type': 'text/plain;charset=UTF-8' }).end(out.text);
      } else if (out.json === undefined) {
        res.writeHead(out.status).end();
      } else {
        send(res, out.status, out.json);
      }
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve());
  });
  return server;
}

function send(res: ServerResponse, status: number, json: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json;charset=UTF-8' }).end(JSON.stringify(json));
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/** The issue page, with the title Jira gives it; signed out, Jira's log-in page. */
function browsePage(model: JiraModel, key: string): { status: number; html: string } {
  const page = (title: string, text: string): string =>
    `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title></head><body><p>${escapeHtml(text)}</p></body></html>`;
  if (model.signedInAs === null) return { status: 200, html: page('Log in - Jira', 'Log in to Jira') };
  const issue = model.get(key);
  if (!issue) return { status: 404, html: page('Issue Does Not Exist - Jira', 'Issue Does Not Exist') };
  return { status: 200, html: page(`[${issue.key}] ${issue.summary} - Jira`, issue.summary) };
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
