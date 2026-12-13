#!/usr/bin/env node
// Which acceptance criteria of docs/use-cases.md a test names, and which none does.
//   node extension-jura/scripts/spec-coverage.mjs          the list
//   node extension-jura/scripts/spec-coverage.mjs --check  fails when a criterion marked Proven is named by no test
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const spec = readFileSync(join(root, 'docs', 'use-cases.md'), 'utf8');
const criteria = [...spec.matchAll(/^\| (JA-\d\d\.\d+) \| .*\| ([A-Za-z0-9 ]+) \|$/gm)].map((m) => ({ id: m[1], state: m[2].trim() }));
const tests = ['src', 'test', 'e2e'].flatMap((dir) => (readdirSync(join(root, dir), { recursive: true })).filter((f) => /\.(test|spec)\.ts$/.test(f)).map((f) => readFileSync(join(root, dir, f), 'utf8'))).join('\n');

/** A test names a criterion by its ID, or its use case's ID with its number among others ("JA-08.3, JA-08.4"). */
const named = (id) => new RegExp(`${id.replace('.', '\\.')}(?!\\d)`).test(tests);

let wrong = 0;
const rows = criteria.map((c) => {
  const has = named(c.id);
  if (c.state === 'Proven' && !has) wrong += 1;
  return `${has ? '✓' : ' '} ${c.id.padEnd(8)} ${c.state}${c.state === 'Proven' && !has ? '  ← marked Proven, named by no test' : !has ? '' : c.state !== 'Proven' ? '  ← named by a test, not marked Proven' : ''}`;
});
console.log(rows.join('\n'));
console.log(`\n${criteria.filter((c) => named(c.id)).length} of ${criteria.length} criteria are named by a test.`);
if (process.argv.includes('--check') && wrong) {
  console.error(`${wrong} criteria are marked Proven and named by no test.`);
  process.exit(1);
}
