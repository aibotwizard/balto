// Which acceptance criteria of docs/use-cases.md does a test name, and which IDs do tests name
// that the specification does not have? A report for people and agents; it changes nothing.
//
//   node extension-next/scripts/spec-coverage.mjs            the report
//   node extension-next/scripts/spec-coverage.mjs --strict   exits 1 when a criterion marked "Proven" is named by no test
//   node extension-next/scripts/spec-coverage.mjs --tests UC-31   the tests that name an ID
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);

// ---------------------------------------------------------------- the tests, by the IDs their titles name

/** "UC-37 A4, A5 and A6", "UC-36 steps 1 to 4", "UC-29 E2 / UC-03", "rule 1" → the IDs. */
export function idsOf(title, inherited = null) {
  const ids = new Set();
  const flows = (uc, rest) => {
    const tokens = rest.split(':')[0].split(/[\s,/]+/).filter(Boolean);
    let named = false;
    let i = 0;
    while (i < tokens.length) {
      const token = tokens[i];
      if (/^[AE]\d+$/.test(token)) {
        ids.add(`${uc} ${token}`);
        named = true;
        // "A1 to A6"
        if (tokens[i + 1] === 'to' && /^[AE]\d+$/.test(tokens[i + 2] ?? '') && tokens[i + 2][0] === token[0]) {
          for (let n = Number(token.slice(1)) + 1; n <= Number(tokens[i + 2].slice(1)); n += 1) ids.add(`${uc} ${token[0]}${n}`);
          i += 2;
        }
      } else if (token === 'step' || token === 'steps') {
        const from = Number(tokens[i + 1]);
        if (!Number.isInteger(from)) break;
        ids.add(`${uc} step ${from}`);
        named = true;
        i += 1;
        while ((tokens[i + 1] === 'to' || tokens[i + 1] === 'and') && Number.isInteger(Number(tokens[i + 2]))) {
          const to = Number(tokens[i + 2]);
          if (tokens[i + 1] === 'to') for (let n = from + 1; n <= to; n += 1) ids.add(`${uc} step ${n}`);
          else ids.add(`${uc} step ${to}`);
          i += 2;
        }
      } else if (token === 'notes' || token === 'rules' || token === 'row') {
        ids.add(`${uc} ${token === 'row' ? 'step 2' : token}`);
        named = true;
        if (token === 'row') i += 1;
      } else if (token !== 'and') break;
      i += 1;
    }
    if (!named) ids.add(uc);
  };
  let found = false;
  for (const m of title.matchAll(/UC-(\d+)([^]*?)(?=UC-\d+|$)/g)) {
    found = true;
    flows(`UC-${m[1]}`, m[2]);
  }
  // "A1: over the limit, …" under describe('UC-03 in the team space').
  if (!found && inherited && /^(?:[AE]\d+|steps? \d+)[\s,and\dAEsteps]*:/.test(title)) flows(inherited, ` ${title}`);
  for (const m of title.matchAll(/\brule (\d+)\b/g)) ids.add(`rule ${m[1]}`);
  return [...ids];
}

function testFiles() {
  const under = (dir, end) => readdirSync(join(root, dir), { recursive: true }).filter((f) => f.endsWith(end) && !f.includes('node_modules') && !f.startsWith('test-results')).map((f) => join(dir, f));
  return [...under('src', '.test.ts'), ...under('e2e', '.spec.ts')].sort();
}

/** Every test, with the IDs its title names. A test under a describe inherits the describe's use case for a bare "A1: …". */
function tests() {
  const all = [];
  for (const file of testFiles()) {
    const text = readFileSync(join(root, file), 'utf8');
    let describeUc = null;
    for (const m of text.matchAll(/\b(describe|it|test)(?:\.\w+)?\(\s*(['"`])((?:\\.|(?!\2).)*)\2/g)) {
      const title = m[3].replace(/\\(['"`])/g, '$1');
      if (m[1] === 'describe') {
        describeUc = /UC-\d+/.exec(title)?.[0] ?? null;
        continue;
      }
      all.push({ file: file.replace(/^src\//, ''), title, ids: idsOf(title, describeUc) });
    }
  }
  return all;
}

// ---------------------------------------------------------------- the criteria of the specification

/** Rows of the tables whose header is "| ID | Criterion | …": the ID, the state, and the use case's heading. */
function criteria() {
  const lines = readFileSync(join(root, 'docs', 'use-cases.md'), 'utf8').split('\n');
  const out = [];
  let inTable = false;
  let heading = '';
  for (const line of lines) {
    if (line.startsWith('#')) heading = line.replace(/^#+\s*/, '');
    if (/^\|\s*ID\s*\|\s*Criterion\s*\|/.test(line)) {
      inTable = true;
      continue;
    }
    if (!line.startsWith('|')) inTable = false;
    if (!inTable || /^\|\s*-/.test(line)) continue;
    const cells = line.split('|').slice(1, -1).map((c) => c.trim());
    if (cells.length < 4) continue;
    out.push({ id: cells[0], state: cells[cells.length - 1], heading });
  }
  return out;
}

/** "UC-37 A4, A5, A6" is three IDs; "UC-28 step 5" one. */
function expand(id) {
  const m = /^(UC-\d+)\s+((?:[AE]\d+)(?:,\s*[AE]\d+)+)$/.exec(id);
  return m ? m[2].split(/,\s*/).map((flow) => `${m[1]} ${flow}`) : [id];
}

/** A criterion that is not an alternative flow or an error (a step, the notes, a rule of the use case) is also proven by a test that names the use case alone: its main flow. */
function namedBy(id, all) {
  const uc = /^UC-\d+/.exec(id)?.[0];
  const mainFlow = uc && !/^UC-\d+ [AE]\d+/.test(id);
  if (!uc && !/^rule \d+$/.test(id)) return all.filter((t) => t.title.startsWith(`${id}:`));
  return all.filter((t) => t.ids.includes(id) || (mainFlow && t.ids.includes(uc)));
}

// ---------------------------------------------------------------- the report

const all = tests();

if (args[0] === '--tests') {
  const id = args.slice(1).join(' ');
  for (const t of all.filter((x) => x.ids.includes(id))) console.log(`${t.file}: ${t.title}`);
  process.exit(0);
}

const rows = criteria();
const byState = {};
for (const row of rows) byState[row.state] = (byState[row.state] ?? 0) + 1;

console.log(`Specification: docs/use-cases.md, ${rows.length} acceptance criteria. Tests: ${all.length} in ${testFiles().length} files.\n`);
console.log('Criteria by state');
for (const state of ['Proven', 'Untested', 'Partly', 'Differs', 'Not built']) console.log(`  ${String(byState[state] ?? 0).padStart(3)}  ${state}`);
for (const state of Object.keys(byState).filter((s) => !['Proven', 'Untested', 'Partly', 'Differs', 'Not built'].includes(s))) console.log(`  ${String(byState[state]).padStart(3)}  ${state}  <- not a state of the specification`);

const unproven = rows.filter((row) => row.state === 'Proven' && expand(row.id).some((id) => namedBy(id, all).length === 0));
console.log(`\nMarked "Proven", and no test names the ID (${unproven.length})`);
for (const row of unproven) console.log(`  ${row.id}`);

const stale = rows.filter((row) => (row.state === 'Untested' || row.state === 'Not built') && /^UC-\d+ [AE]\d+$/.test(row.id) && all.some((t) => t.ids.includes(row.id)));
console.log(`\nMarked "Untested" or "Not built", and a test names the ID: is the state out of date, or the test's ID wrong? (${stale.length})`);
for (const row of stale) console.log(`  ${row.id}  (${row.state})  <- ${all.filter((t) => t.ids.includes(row.id)).map((t) => t.file).join(', ')}`);

const known = new Set(rows.flatMap((row) => expand(row.id)));
const ucs = new Set([...known].map((id) => /^UC-\d+/.exec(id)?.[0]).filter(Boolean));
const unknown = new Map();
for (const t of all) {
  for (const id of t.ids) {
    if (!id.startsWith('UC-') || known.has(id)) continue;
    const uc = /^UC-\d+/.exec(id)[0];
    // A step, the notes and the rules of a use case that has criteria are its main flow.
    if (ucs.has(uc) && /^UC-\d+( step \d+| notes| rules)?$/.test(id)) continue;
    unknown.set(id, [...(unknown.get(id) ?? []), t.file]);
  }
}
const inScope = [...unknown].filter(([id]) => ucs.has(/^UC-\d+/.exec(id)[0]));
const outOfScope = [...unknown].filter(([id]) => !ucs.has(/^UC-\d+/.exec(id)[0]));
const sorted = (list) => list.sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }));
console.log(`\nTests name a flow that the specification of that use case does not have (${inScope.length})`);
for (const [id, files] of sorted(inScope)) console.log(`  ${id}  <- ${[...new Set(files)].join(', ')}`);
console.log(`\nTests name a use case that extension-next does not specify: inherited with the core or the reader (${outOfScope.length})`);
for (const [id, files] of sorted(outOfScope)) console.log(`  ${id}  <- ${[...new Set(files)].join(', ')}`);

if (args.includes('--strict') && unproven.length > 0) process.exit(1);
