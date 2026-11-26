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

// The backend's dependency rules are Go now: internal/archtest checks them.

test('an app feature imports platform/, design_system/ and api/, never another feature', async () => {
  await refused('app/src/features/home/x.tsx', "import { Members } from '../members/Members';\nexport const a = Members;");
  await refused('app/src/features/home/x.tsx', "import { Members } from '../../features/members/Members';\nexport const a = Members;");
  await allowed('app/src/features/home/x.tsx', "import { Button } from '../../design_system';\nimport { useApi } from '../../platform/api';\nimport { y } from './y';\nexport const a = [Button, useApi, y];");
});

test('the design system knows no feature, platform code or API', async () => {
  await refused('app/src/design_system/x.tsx', "import { client } from '../api/client';\nexport const a = client;");
  await refused('app/src/design_system/x.tsx', "import { x } from '../platform/session';\nexport const a = x;");
});
