// Proves that the lint configuration really enforces the dependency rules of C4, section 6.
// Run with: node --test scripts/lint-rules.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ESLint } from 'eslint';

const eslint = new ESLint();
async function errors(filePath, code) {
  const [result] = await eslint.lintText(code, { filePath });
  return result.messages.filter((m) => m.severity === 2).map((m) => m.message);
}
const refused = async (filePath, code) => assert.notEqual((await errors(filePath, code)).length, 0, `${filePath} should fail lint: ${code}`);
const allowed = async (filePath, code) => assert.deepEqual(await errors(filePath, code), [], `${filePath} should pass lint: ${code}`);

test('core/ imports nothing from db/, http/ or gateways/', async () => {
  await refused('backend/src/core/teams/x.ts', "import { MemoryStore } from '../../db/memory_store';\nexport const a = MemoryStore;");
  await refused('backend/src/core/teams/x.ts', "import { parseBody } from '../../http/validate';\nexport const a = parseBody;");
  await refused('backend/src/core/roster/x.ts', "import { DevOutbox } from '../../gateways/email/dev_outbox';\nexport const a = DevOutbox;");
  await refused('backend/src/core/roster/x.ts', "import { getFirestore } from 'firebase-admin/firestore';\nexport const a = getFirestore;");
  await allowed('backend/src/core/roster/x.ts', "import { Refused } from '../ports';\nexport const a = Refused;");
});

test('core/timeline and core/clock import nothing outside themselves and never read the current time', async () => {
  await refused('backend/src/core/timeline/x.ts', "import { C } from '../model';\nexport const a = C;");
  await refused('backend/src/core/clock/x.ts', "import { x } from '../timeline';\nexport const a = x;");
  await refused('backend/src/core/clock/x.ts', "import { readFileSync } from 'node:fs';\nexport const a = readFileSync;");
  await refused('backend/src/core/timeline/x.ts', 'export const a = Date.now();');
  await refused('backend/src/core/clock/x.ts', 'export const a = new Date();');
  await refused('backend/src/core/timeline/x.ts', 'export const a = Math.random();');
  await allowed('backend/src/core/timeline/x.ts', "import { createWorkingClock } from '../clock';\nexport const a = createWorkingClock;");
  await allowed('backend/src/core/clock/x.ts', "import { x } from './zone';\nexport const a = new Date(x);");
});

test('only dispatch/ imports gateways/channels', async () => {
  await refused('backend/src/intake/x.ts', "import { push } from '../gateways/channels/web_push';\nexport const a = push;");
  await refused('backend/src/http/app/x.ts', "import { push } from '../../gateways/channels';\nexport const a = push;");
  await allowed('backend/src/dispatch/x.ts', "import { push } from '../gateways/channels/web_push';\nexport const a = push;");
});

test('nothing in the backend imports a GitLab or Jira client', async () => {
  await refused('backend/src/intake/x.ts', "import { Gitlab } from '@gitbeaker/rest';\nexport const a = Gitlab;");
  await refused('backend/src/dispatch/x.ts', "import Jira from 'jira-client';\nexport const a = Jira;");
  await refused('backend/src/core/teams/x.ts', "import { Version3Client } from 'jira.js';\nexport const a = Version3Client;");
});

test('an app feature imports platform/, design_system/ and api/, never another feature', async () => {
  await refused('app/src/features/home/x.tsx', "import { Members } from '../members/Members';\nexport const a = Members;");
  await refused('app/src/features/home/x.tsx', "import { Members } from '../../features/members/Members';\nexport const a = Members;");
  await allowed('app/src/features/home/x.tsx', "import { Button } from '../../design_system';\nimport { useApi } from '../../platform/api';\nimport { y } from './y';\nexport const a = [Button, useApi, y];");
});

test('the design system knows no feature, platform code or API', async () => {
  await refused('app/src/design_system/x.tsx', "import { client } from '../api/client';\nexport const a = client;");
  await refused('app/src/design_system/x.tsx', "import { x } from '../platform/session';\nexport const a = x;");
});
