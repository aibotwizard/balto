// Where the tests find Balto. Shared by the configuration and the helpers, so that a helper that
// makes its own API context (a second member) talks to the same server as the pages.
//   BALTO_E2E_URL   test a running installation instead of starting one
//   BALTO_E2E_PORT  the port of the server this run starts, when 5005 is taken by a running "npm run dev"
export const E2E_PORT = process.env.BALTO_E2E_PORT ?? '5005';
export const BASE_URL = (process.env.BALTO_E2E_URL ?? `http://127.0.0.1:${E2E_PORT}`).replace(/\/+$/, '');
