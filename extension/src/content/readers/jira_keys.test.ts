import { describe, expect, it } from 'vitest';
import { hasEvidenceBlock, jiraKeysOf, jiraUrlOf } from './jira_keys.js';

describe('UC-14: Jira keys of an MR', () => {
  it('finds keys in the title, the branch and the description', () => {
    expect(jiraKeysOf({ title: 'PAY-123: totals', sourceBranch: 'feature/PAY-124-basket', description: 'Also fixes OPS-9.' })).toEqual(['PAY-123', 'PAY-124', 'OPS-9']);
  });
  it('takes only upper-case keys, so lower-case branch words are not keys', () => {
    expect(jiraKeysOf({ title: 'Fix typo', sourceBranch: 'fix/issue-40241-retry', description: null })).toEqual([]);
    expect(jiraKeysOf({ title: 'Bump x', sourceBranch: 'renovate/node-22.x', description: null })).toEqual([]);
    // The same limit as GitLab's own Jira integration: an upper-case word with a number looks like a key.
    expect(jiraKeysOf({ title: 'Read UTF-8', sourceBranch: 'main', description: null })).toEqual(['UTF-8']);
  });
  it('links the ticket only when there is exactly one key and a Jira address', () => {
    expect(jiraUrlOf(['PAY-1'], 'https://jira.company.test')).toBe('https://jira.company.test/browse/PAY-1');
    expect(jiraUrlOf(['PAY-1', 'PAY-2'], 'https://jira.company.test')).toBeNull();
    expect(jiraUrlOf(['PAY-1'], null)).toBeNull();
  });
});

describe('UC-16: the evidence block', () => {
  it('is present when the description states the purpose, the tests run and the proof', () => {
    expect(hasEvidenceBlock('## Evidence\n\nPurpose: totals\n**Tests run:** npm test\n- Proof it works: screenshot')).toBe(true);
  });
  it('is missing when one of the three is missing', () => {
    expect(hasEvidenceBlock('Purpose: totals\nTests run: none')).toBe(false);
    expect(hasEvidenceBlock(null)).toBe(false);
  });
});
