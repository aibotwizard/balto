// Lists the use-case IDs of docs/use-cases.md that no test names (constitution article 14).
// Fails when an ID of a finished phase has no test. The finished phases are read from
// docs/implementation-plan.md: a phase counts once it says "Phase N: done".
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const spec = readFileSync(join(root, 'docs/use-cases.md'), 'utf8');

// Use case -> phase, from the catalogue table. "0 baseline, 1 full" counts as its first phase.
const phases = new Map();
for (const row of spec.matchAll(/^\| (UC-\d\d) \|.*\| ([^|]+) \|$/gm)) phases.set(row[1], Number(/\d/.exec(row[2])?.[0] ?? 9));

// Every flow: the use case itself, and its A and E flows.
const ids = new Set();
let current = null;
for (const line of spec.split('\n')) {
  const heading = /^#### (UC-\d\d) /.exec(line);
  if (heading) ids.add((current = heading[1]));
  const flow = /^- \*\*([AE]\d+) /.exec(line);
  if (flow && current) ids.add(`${current} ${flow[1]}`);
}

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (name === 'node_modules' || name === 'lib' || name === 'dist') return [];
    return statSync(path).isDirectory() ? files(path) : /\.(test|spec)\.(ts|tsx)$|_test\.go$/.test(name) ? [path] : [];
  });
}
const named = new Set();
for (const file of ['internal', 'test', 'app', 'extension', 'e2e'].flatMap((d) => files(join(root, d)))) {
  const text = readFileSync(file, 'utf8');
  // "UC-04 E2", and lists such as "UC-23 E1, E2" or "UC-20 A3, E1".
  for (const match of text.matchAll(/(UC-\d\d)((?:[ ,]+(?:[AE]\d+))*)/g)) {
    named.add(match[1]);
    for (const flow of match[2].matchAll(/[AE]\d+/g)) named.add(`${match[1]} ${flow[0]}`);
  }
}

const plan = readFileSync(join(root, 'docs/implementation-plan.md'), 'utf8');
const done = new Set([...plan.matchAll(/Phase (\d): done/g)].map((m) => Number(m[1])));

const missing = [...ids].filter((id) => !named.has(id));
const byPhase = new Map();
for (const id of missing) {
  const phase = phases.get(id.slice(0, 5)) ?? 9;
  byPhase.set(phase, [...(byPhase.get(phase) ?? []), id]);
}
console.log(`Use-case flows: ${ids.size}. With a test: ${ids.size - missing.length}. Without: ${missing.length}.`);
let failed = false;
for (const [phase, list] of [...byPhase.entries()].sort()) {
  const finished = done.has(phase);
  console.log(`  First ships in phase ${phase}${finished ? ' (done)' : ''}: ${list.join(', ')}`);
  if (finished) failed = true;
}
if (failed) {
  console.error('A finished phase has use-case flows without a test.');
  process.exit(1);
}
