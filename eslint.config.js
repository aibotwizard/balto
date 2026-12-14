// Lint for the web app, the extension and the end-to-end tests. The Go backend's dependency rules are
// checked by internal/archtest.
const tseslint = require('typescript-eslint');


module.exports = tseslint.config(
  { ignores: ['**/node_modules/**', '**/dist/**', 'app/src/api/api.ts', 'extension/src/api/api.ts', 'extension/src/api/schemas.ts', 'e2e/test-results/**', 'e2e/report/**', 'extension-next/dist-e2e/**', 'extension-next/dist-vscode/**', 'extension-next/e2e/test-results/**', 'extension-next-2/dist-e2e/**', 'extension-next-2/dist-vscode/**', 'extension-next-2/e2e/test-results/**', 'extension-jura/dist-e2e/**', 'extension-jura/dist-bridge/**', 'extension-jura/dist-vscode/**', 'extension-jura/e2e/test-results/**'] },
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' }],
      '@typescript-eslint/no-require-imports': 'off',
    },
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
  // Extension-next (plan, section 1): core/ is pure; only src/gitlab/ knows GitLab's REST interface.
  {
    files: ['extension-next/src/core/**/*.ts'],
    rules: { 'no-restricted-imports': ['error', { patterns: [{ regex: '^\\.\\./\\.\\./', message: 'core/ imports only core/.' }, { group: ['**/engine/**', '**/gitlab/**', '**/ui/**', '**/content/**', '**/teamspace/**'], message: 'core/ imports only core/.' }] }] },
  },
  {
    files: ['extension-next/src/**/*.ts'],
    ignores: ['extension-next/src/gitlab/**', 'extension-next/src/**/*.test.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        { selector: "Literal[value=/^\\/api\\/v4/]", message: 'Only src/gitlab/ holds a GitLab path.' },
        { selector: "TemplateElement[value.raw=/^\\/api\\/v4/]", message: 'Only src/gitlab/ holds a GitLab path.' },
        // The addresses of GitLab's pages are built in src/gitlab/links.ts (plan E4b.2).
        { selector: "Literal[value=/\\/-\\/|\\/diffs|\\/pipelines|\\/dashboard\\//]", message: 'Only src/gitlab/ builds the address of a GitLab page.' },
        { selector: "TemplateElement[value.raw=/\\/-\\/|\\/diffs|\\/pipelines|\\/dashboard\\//]", message: 'Only src/gitlab/ builds the address of a GitLab page.' },
      ],
    },
  },
  // Jura (extension-jura/docs/architecture.md, section 3): shared/ and policy/ are pure; only src/jira/ holds Jira's paths.
  {
    files: ['extension-jura/src/shared/**/*.ts', 'extension-jura/src/policy/**/*.ts'],
    rules: { 'no-restricted-imports': ['error', { patterns: [{ group: ['**/engine/**', '**/jira/**', '**/ui/**', '**/bridge/**', 'node:*'], message: 'shared/ and policy/ import only shared/ and policy/.' }] }] },
  },
  {
    files: ['extension-jura/src/**/*.ts'],
    ignores: ['extension-jura/src/jira/**', 'extension-jura/src/**/*.test.ts'],
    rules: { 'no-restricted-syntax': ['error', { selector: "Literal[value=/^\\/rest\\/(api|agile)\\//]", message: 'Only src/jira/ holds a Jira path.' }, { selector: "TemplateElement[value.raw=/^\\/rest\\/(api|agile)\\//]", message: 'Only src/jira/ holds a Jira path.' }] },
  },
  {
    files: ['app/src/design_system/**/*.{ts,tsx}'],
    rules: { 'no-restricted-imports': ['error', { patterns: [{ group: ['**/features/**', '**/platform/**', '**/api/**'], message: 'The design system knows no feature, no platform code and no API.' }] }] },
  },
);
