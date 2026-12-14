import { describe, expect, it } from 'vitest';
import { OPERATIONS } from './catalogue';
import { actAllOf, actOf, countOf, nounOf, titleOf } from './op_words';
import { STEPS, stepOf, stepWords } from './steps';

describe('the gate\'s steps, as a row says them (JA-05.10)', () => {
  it('JA-05.10: every refusal code names the step that stopped the call', () => {
    expect(STEPS).toEqual(['catalogue', 'policy', 'scope', 'approval', 'guard', 'jira']);
    expect(['unknown_tool', 'bad_arguments'].map(stepOf)).toEqual(['catalogue', 'catalogue']);
    expect(['off', 'plan_mode'].map(stepOf)).toEqual(['policy', 'policy']);
    expect(['out_of_scope', 'field_not_allowed'].map(stepOf)).toEqual(['scope', 'scope']);
    expect(['denied', 'expired'].map(stepOf)).toEqual(['approval', 'approval']);
    expect(stepOf('refused_by_guard')).toBe('guard');
    expect(['jira_refused', 'not_signed_in', 'unreachable', 'no_jira_tab'].map(stepOf)).toEqual(['jira', 'jira', 'jira', 'jira']);
  });

  it('JA-05.10: a call nobody stopped at the gate has no step', () => {
    expect([null, undefined, '', 'stopped', 'browser_away', 'something_new'].map(stepOf)).toEqual([null, null, null, null, null, null]);
  });

  it('JA-05.10: the step in words', () => {
    expect(STEPS.map(stepWords)).toEqual(['Catalogue', 'Policy', 'Scope', 'Approval', 'Guard', 'Jira']);
  });
});

describe('the words of each operation (JA-08.9, JA-05.11)', () => {
  it('JA-05.11: every operation can be counted in words', () => {
    for (const o of OPERATIONS) {
      expect(nounOf(o.tool, 1), o.tool).not.toBe('');
      expect(nounOf(o.tool, 2), o.tool).not.toBe(nounOf(o.tool, 1));
    }
    expect(countOf('search', 2)).toBe('2 searches');
    expect(countOf('get_issue', 1)).toBe('1 issue');
    expect(countOf('nothing_known', 3)).toBe('3 calls');
  });

  it('JA-08.9: every change has the words of its act, and of the same act for several', () => {
    for (const o of OPERATIONS.filter((x) => x.group !== 'read')) {
      expect(actOf(o.tool), o.tool).toMatch(/^[A-Z][a-z]+ [a-z]/);
      expect(actAllOf(o.tool, 3), o.tool).toMatch(/^[A-Z][a-z]+ all 3$/);
    }
    expect(actOf('add_comment')).toBe('Post comment');
    expect(actAllOf('add_comment', 3)).toBe('Post all 3');
    expect(actOf('delete_comment')).toBe('Delete comment');
    expect(actOf('get_issue')).toBe('Allow');
  });

  it('JA-08.9: the card\'s title is the act and its object', () => {
    expect(titleOf('add_comment', 'ATK-1', 'Add a comment')).toBe('Add a comment to ATK-1');
    expect(titleOf('edit_issue', 'ATK-2', "Edit an issue's fields")).toBe('Edit ATK-2');
    expect(titleOf('delete_comment', 'ATK-7', 'Delete a comment')).toBe('Delete a comment on ATK-7');
    expect(titleOf('create_issue', null, 'Create an issue')).toBe('Create an issue');
    expect(titleOf('request', null, 'Any other request')).toBe('Any other request');
  });
});
