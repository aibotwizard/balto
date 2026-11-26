// The HTTP handler of the `api` function: the public API, the app API and the health check.
import express, { type NextFunction, type Request, type Response } from 'express';
import { networkOf, Throttle } from './auth/throttle';
import { Refused, type Deps } from './core/ports';
import { DevOutbox } from './gateways/email/dev_outbox';
import { appRoutes } from './http/app/routes';
import { publicRoutes } from './http/public/routes';

const CLIENT_HEADER = 'x-balto-client';

export function createApp(deps: Deps): express.Express {
  // The stand-in takes any address at its word: it must never answer for a real installation.
  if (deps.identity.kind === 'dev' && !deps.config.devMode) throw new Error('The stand-in identity provider is for local runs only.');
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '2mb' }));
  app.use((_req, res, next) => {
    // Hosting must never cache an API answer.
    res.setHeader('Cache-Control', 'private, no-store');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', version: deps.config.version });
  });

  // The session cookie is sent by the browser on its own, so a changing request must also carry
  // a header that only Balto's own page can add.
  app.use('/api/app', (req, _res, next) => {
    if (req.method !== 'GET' && !req.headers[CLIENT_HEADER]) {
      next(new Refused(403, 'client_header_missing', 'This request did not come from Balto.'));
      return;
    }
    next();
  });
  // UC-02 E9: requests made without a session or a token are counted per network address, before
  // anything is read from the database. The public API counts only the tokens it does not know.
  const throttle = new Throttle(deps.now, deps.config.networkLimits);
  for (const path of ['/api/app/auth', '/api/app/invites']) {
    app.use(path, (req, _res, next) => {
      try {
        throttle.take('anonymous', networkOf(req));
        next();
      } catch (error) {
        next(error);
      }
    });
  }
  app.use('/api/app', appRoutes(deps, throttle));
  app.use('/api/v1', publicRoutes(deps, throttle));

  // The mail of local runs and end-to-end tests. It exists only in the emulator and the
  // dev server, where mail is kept in memory instead of being sent.
  if (deps.config.devMode && deps.email instanceof DevOutbox) {
    const outbox = deps.email;
    app.get('/api/dev/outbox', (req, res) => {
      const to = typeof req.query.to === 'string' ? req.query.to.toLowerCase() : '';
      res.json({ mail: outbox.latestFor(to) ?? null });
    });
  }

  app.use('/api', (_req, _res, next) => next(new Refused(404, 'not_found', 'There is no such endpoint.')));

  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof Refused) {
      if (error.extra.retryAfterSeconds !== undefined) res.setHeader('Retry-After', String(error.extra.retryAfterSeconds));
      res.status(error.status).json({ error: error.code, message: error.message, ...error.extra });
      return;
    }
    if (error instanceof SyntaxError || (error as { type?: string }).type === 'entity.too.large') {
      res.status(400).json({ error: 'invalid_request', message: 'The request could not be read.' });
      return;
    }
    // The cause goes to the log, without request bodies or headers: they may hold a token or a code.
    console.error('Unhandled error', error instanceof Error ? error.stack : String(error));
    res.status(500).json({ error: 'internal', message: 'Something went wrong on our side. Try again.' });
  });

  return app;
}
