// Lint for the web app, the extension and the end-to-end tests. The Go backend's dependency rules are
// checked by internal/archtest.
const tseslint = require('typescript-eslint');


module.exports = tseslint.config(
  { ignores: ['**/node_modules/**', '**/dist/**', 'app/src/api/api.ts', 'extension/src/api/api.ts', 'extension/src/api/schemas.ts', 'docs/**', 'e2e/test-results/**', 'e2e/report/**', '.tools/**'] },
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
  {
    files: ['app/src/design_system/**/*.{ts,tsx}'],
    rules: { 'no-restricted-imports': ['error', { patterns: [{ group: ['**/features/**', '**/platform/**', '**/api/**'], message: 'The design system knows no feature, no platform code and no API.' }] }] },
  },
);
