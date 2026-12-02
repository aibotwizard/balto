// The bridge's socket (claude-tab.md, section 5): the one file of Balto that listens. It listens on
// the loopback address only, so nothing outside the workspace's machine reaches it; VS Code
// forwards the port to the member's computer. It reads a request, hands it to the bridge and
// writes the answer. It sends no header that would let a web page read an answer.
import { createServer } from 'node:http';
import type { BridgeRequest, BridgeResponse } from './bridge';

/** A prompt of 100 000 characters fits; nothing much longer is read. */
const BODY_MAX = 500_000;

export type Listening = { port: number; close(): Promise<void> };

export async function listen(o: { /** The port to use when it is free. */ port: number; /** When the port is taken: fail, instead of taking another one. */ strict?: boolean; handle(request: BridgeRequest): Promise<BridgeResponse> }): Promise<Listening> {
  const server = createServer((req, res) => {
    const answer = (response: BridgeResponse) => {
      if (res.headersSent) return;
      res.writeHead(response.status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      res.end(JSON.stringify(response.body));
    };
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > BODY_MAX) {
        answer({ status: 413, body: { error: 'too_long' } });
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('error', () => undefined);
    req.on('end', () => {
      if (size > BODY_MAX) return;
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      const headers = Object.fromEntries(Object.entries(req.headers).map(([name, value]) => [name, Array.isArray(value) ? value.join(', ') : value]));
      o.handle({ method: req.method ?? 'GET', path: url.pathname, query: Object.fromEntries(url.searchParams), headers, body: Buffer.concat(chunks).toString('utf8') }).then(answer, () => answer({ status: 500, body: { error: 'failed' } }));
    });
  });
  const bind = (port: number) =>
    new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, '127.0.0.1', () => {
        server.off('error', reject);
        resolve();
      });
    });
  await bind(o.port).catch((error: NodeJS.ErrnoException) => (!o.strict && (error.code === 'EADDRINUSE' || error.code === 'EACCES') ? bind(0) : Promise.reject(error)));
  const address = server.address();
  return {
    port: typeof address === 'object' && address ? address.port : o.port,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}
