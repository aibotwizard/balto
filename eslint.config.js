// Lint, and the dependency rules of docs/architecture/c4-code.md, section 6.
const tseslint = require('typescript-eslint');

const noNowInPureCode = [
  { selector: "CallExpression[callee.object.name='Date'][callee.property.name='now']", message: 'Pure code takes the current time as an argument.' },
  { selector: "NewExpression[callee.name='Date'][arguments.length=0]", message: 'Pure code takes the current time as an argument.' },
  { selector: "CallExpression[callee.object.name='Math'][callee.property.name='random']", message: 'Nothing in the rules is random.' },
];
const gitlabOrJira = { group: ['@gitbeaker/*', 'gitlab', 'node-gitlab', 'jira-client', 'jira.js', 'jira-connector', '@atlassian/*'], message: "Balto's servers do not connect to GitLab or Jira (constitution article 4)." };
const restrict = (...patterns) => ['error', { patterns: [gitlabOrJira, ...patterns] }];

module.exports = tseslint.config(
  { ignores: ['**/node_modules/**', '**/lib/**', '**/dist/**', '**/generated/**', 'app/src/api/api.ts', 'extension/src/api/api.ts', 'extension/src/api/schemas.ts', 'docs/**', 'e2e/test-results/**', 'e2e/report/**', '.tools/**'] },
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' }],
      '@typescript-eslint/no-require-imports': 'off',
    },
  },
  // Backend: nothing imports a GitLab or Jira client, and only dispatch/ may send notifications.
  {
    files: ['backend/src/**/*.ts'],
    ignores: ['backend/src/dispatch/**'],
    rules: { 'no-restricted-imports': restrict({ group: ['**/gateways/channels', '**/gateways/channels/**'], message: 'Only dispatch/ sends notifications (constitution article 3).' }) },
  },
  { files: ['backend/src/dispatch/**/*.ts'], rules: { 'no-restricted-imports': restrict() } },
  // core/ depends on interfaces only.
  {
    files: ['backend/src/core/**/*.ts'],
    rules: {
      'no-restricted-imports': restrict(
        { group: ['**/db', '**/db/**', '**/http', '**/http/**', '**/gateways', '**/gateways/**', '**/auth/**', '**/intake/**', '**/freshness/**', '**/dispatch/**', 'firebase-admin', 'firebase-admin/*', 'firebase-functions', 'firebase-functions/*', 'express', 'nodemailer'], message: 'core/ imports nothing from db/, http/, gateways/ or a framework. It depends on core/ports only.' },
      ),
    },
  },
  // The timeline engine and the working clock are pure and import nothing outside themselves.
  {
    files: ['backend/src/core/clock/**/*.ts', 'backend/src/core/timeline/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-syntax': ['error', ...noNowInPureCode],
      'no-restricted-imports': restrict({ group: ['../*', '!../clock', 'node:*', 'fs', 'path', 'crypto'], message: 'core/timeline and core/clock import nothing outside themselves (timeline may use the clock).' }),
    },
  },
  // The reviewer rule is pure too: it is given calendars, load counts and review plans as data.
  {
    files: ['backend/src/core/assignment/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-syntax': ['error', ...noNowInPureCode],
      'no-restricted-imports': restrict({ group: ['../*', '!../clock', '!../timeline', 'node:*', 'fs', 'path', 'crypto'], message: 'core/assignment reads no database and no clock: it imports only the types of the clock and the timeline.' }),
    },
  },
  {
    files: ['backend/src/core/clock/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: { 'no-restricted-imports': restrict({ group: ['../*', 'node:*', 'fs', 'path', 'crypto'], message: 'core/clock imports nothing outside itself.' }) },
  },
  // Only auth/ and core/teams/ use the email interface's implementations.
  {
    files: ['backend/src/api.ts', 'backend/src/worker.ts'],
    rules: { 'no-restricted-imports': restrict({ group: ['./worker', './api'], message: 'api.ts and worker.ts do not import each other.' }) },
  },
  // App: features import platform/, design_system/ and api/, never each other. No business rules in the client.
  {
    files: ['app/src/features/**/*.{ts,tsx}'],
    rules: { 'no-restricted-imports': ['error', { patterns: [{ regex: '^\\.\\./[^./][^/]*(/.*)?$|features/', message: 'A feature does not import another feature. Share through platform/.' }] }] },
  },
  // Extension: only background/ holds the token (AGENTS.md rule 20).
  {
    files: ['extension/src/**/*.ts'],
    ignores: ['extension/src/background/**'],
    rules: { 'no-restricted-imports': ['error', { patterns: [{ group: ['**/token', '**/token/**'], message: 'Only background/ holds the token.' }] }] },
  },
  {
    files: ['app/src/design_system/**/*.{ts,tsx}'],
    rules: { 'no-restricted-imports': ['error', { patterns: [{ group: ['**/features/**', '**/platform/**', '**/api/**'], message: 'The design system knows no feature, no platform code and no API.' }] }] },
  },
);
