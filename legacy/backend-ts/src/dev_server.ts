// A local server for development and end-to-end tests: the same API as production, with the data
// in memory and mail kept in an outbox. It also serves the built web app, like Hosting does.
// It is not exported from index.ts and is never deployed as a function.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import express from 'express';
import { createApp } from './api';
import { MemoryStore } from './db/memory_store';
import type { Deps } from './core/ports';
import { DevOutbox } from './gateways/email/dev_outbox';
import { DevIdentity } from './gateways/identity/dev';
import { runWorker } from './worker';

const port = Number(process.env.PORT ?? 5005);
const baseUrl = process.env.BALTO_BASE_URL ?? `http://127.0.0.1:${port}`;

const deps: Deps = {
  store: new MemoryStore(),
  email: new DevOutbox(),
  identity: new DevIdentity(() => new Date()),
  now: () => new Date(),
  config: { baseUrl, pepper: 'dev-pepper-not-a-secret', version: process.env.BALTO_VERSION ?? 'dev', devMode: true, processInline: true, networkLimits: false },
};
const app = createApp(deps);

// In production a scheduled function runs the worker every minute. Here a timer does, more often,
// so that a local run and the end-to-end tests do not wait.
const workerSeconds = Number(process.env.BALTO_WORKER_SECONDS ?? 5);
let working = false;
setInterval(() => {
  if (working) return;
  working = true;
  runWorker(deps)
    .catch((error: unknown) => console.error('worker', error instanceof Error ? error.stack : String(error)))
    .finally(() => (working = false));
}, workerSeconds * 1000).unref();

const dist = join(__dirname, '../../app/dist');
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.use((req, res, next) => (req.method === 'GET' ? res.sendFile(join(dist, 'index.html')) : next()));
}

app.listen(port, '127.0.0.1', () => {
  console.log(`Balto dev server on ${baseUrl} (data in memory, mail in /api/dev/outbox)`);
});
