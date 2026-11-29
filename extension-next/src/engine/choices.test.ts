import { describe, expect, it } from 'vitest';
import { emptyMemberFile } from '../teamspace/schemas';
import { commitChoices } from './choices';

describe('Commit to a time (UC-07 A1)', () => {
  it('offers an hour, the end of my day and tomorrow morning, in my hours', () => {
    // Monday 10:00 in Bern; my day ends at 17:00.
    expect(commitChoices('2026-11-23T09:00:00.000Z', emptyMemberFile())).toEqual([
      { label: 'Within 1 hour', by: '2026-11-23T10:00:00.000Z' },
      { label: 'By end of day', by: '2026-11-23T16:00:00.000Z' },
      { label: 'Tomorrow morning', by: '2026-11-24T08:00:00.000Z' },
    ]);
  });

  it('late on Friday: the hour runs into Monday, and the end of day is not offered', () => {
    expect(commitChoices('2026-11-27T15:30:00.000Z', emptyMemberFile()).map((c) => c.label)).toEqual(['Within 1 hour', 'Tomorrow morning']);
  });
});
