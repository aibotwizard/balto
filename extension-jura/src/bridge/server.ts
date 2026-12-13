// The bridge's socket (JR-9): the one file of Jura that listens. Bound to the loopback address only,
// so nothing outside the container reaches it but what VS Code forwards from your computer. It sends
// no header that would let a web page read an answer. A held tool call is written as a stream, with
// a comment every 15 seconds, so Claude Code does not give up while you decide.
import { createServer } from 'node:http';
import type { BridgeRequest, BridgeResponse } from './routes';

const BODY_MAX = 500_000;
const KEEPALIVE_MS = 15_000;

export type Listening = { port: number; close(): Promise<void> };

export async function listen(o: { port: number; handle(request: BridgeRequest): Promise<BridgeResponse> }): Promise<Listening> {
  const server = createServer((req, res) => {
    const json = (status: number, body: unknown) => {
      if (res.headersSent) return;
      if (body === undefined) {
        res.writeHead(status, { 'Cache-Control': 'no-store' });
        res.end();
        return;
      }
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      res.end(JSON.stringify(body));
    };
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > BODY_MAX) {
        json(413, { error: 'too_long' });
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
      const request: BridgeRequest = { method: req.method ?? 'GET', path: url.pathname, query: Object.fromEntries(url.searchParams), headers, body: Buffer.concat(chunks).toString('utf8') };
      o.handle(request).then(
        (response) => {
          if (!response.stream) return json(response.status, response.body);
          if (!(headers.accept ?? '').includes('text/event-stream')) {
            void response.stream.then((body) => json(response.status, body), () => json(500, { error: 'failed' }));
            return;
          }
          res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
          const alive = setInterval(() => res.write(': waiting for the browser\n\n'), KEEPALIVE_MS);
          res.on('close', () => clearInterval(alive));
          void response.stream.then(
            (body) => {
              clearInterval(alive);
              res.end(`event: message\ndata: ${JSON.stringify(body)}\n\n`);
            },
            () => {
              clearInterval(alive);
              res.end();
            },
          );
        },
        () => json(500, { error: 'failed' }),
      );
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(o.port, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });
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
