// Generates the typed clients and the request schemas from api/openapi.yaml.
// With --check it writes nothing and fails when a generated file is out of date.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const contract = join(root, 'api/openapi.yaml');
const check = process.argv.includes('--check');
const banner = '// Generated from api/openapi.yaml by scripts/generate-api.mjs. Never edit by hand.\n';

const tmp = mkdtempSync(join(tmpdir(), 'balto-api-'));
const typesFile = join(tmp, 'types.ts');
execFileSync(join(root, 'node_modules/.bin/openapi-typescript'), [contract, '-o', typesFile], { stdio: 'pipe' });
const types = banner + readFileSync(typesFile, 'utf8');

const doc = parse(readFileSync(contract, 'utf8'));
const schemas = JSON.stringify({ $id: 'balto', components: { schemas: doc.components.schemas } }, null, 2) + '\n';

// Every operation's answers by status, as schema names: the Go use-case tests check each answer.
const refName = (schema) => (schema?.$ref ? schema.$ref.split('/').pop() : null);
const responseRef = (response) => (response?.$ref ? doc.components.responses[response.$ref.split('/').pop()] : response);
const routes = [];
for (const [path, item] of Object.entries(doc.paths)) {
  for (const [method, operation] of Object.entries(item)) {
    const answers = {};
    for (const [status, response] of Object.entries(operation.responses ?? {})) {
      const content = responseRef(response)?.content ?? {};
      answers[status] = refName(content['application/json']?.schema) ?? (Object.keys(content).length ? 'binary' : null);
    }
    routes.push({ method: method.toUpperCase(), path, operationId: operation.operationId, answers });
  }
}
const routesJson = JSON.stringify(routes, null, 2) + '\n';

const outputs = [
  // The Go server validates request bodies and the use-case tests check answers against these schemas.
  ['internal/contract/schemas.json', schemas],
  ['internal/contract/routes.json', routesJson],
  ['app/src/api/api.ts', types],
  ['extension/src/api/api.ts', types],
  // The extension cannot import JSON in its service worker, and cannot compile a schema with eval.
  // Its scope guard walks this plain object instead.
  ['extension/src/api/schemas.ts', banner + 'export const schemas = ' + schemas.trimEnd() + ' as const;\n'],
];

let stale = false;
for (const [rel, content] of outputs) {
  const file = join(root, rel);
  const current = existsSync(file) ? readFileSync(file, 'utf8') : null;
  if (current === content) continue;
  if (check) {
    console.error(`Out of date: ${rel}. Run "npm run generate".`);
    stale = true;
  } else {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
    console.log(`Wrote ${rel}`);
  }
}
if (stale) process.exit(1);
