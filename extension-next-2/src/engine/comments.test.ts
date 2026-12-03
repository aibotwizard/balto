import { describe, expect, it } from 'vitest';
import { EMPTY_BOARD } from './board';
import { commentCount, commentEvent, newComments, openComments, othersThreads } from './comments';
import type { MrView } from './model';

const view = (key: string, role: MrView['role']) => ({ key, role }) as MrView;

describe('Comments on my MRs (UC-09 A6)', () => {
  it('UC-09 A6: keeps the threads others started, as their id and whether resolved; my own are not kept', () => {
    expect(othersThreads([{ id: 'a', startedBy: 'sam', resolved: false }, { id: 'b', startedBy: 'teo', resolved: false }, { id: 'c', startedBy: 'ana', resolved: true }], 'teo')).toEqual([{ id: 'a', resolved: false }, { id: 'c', resolved: true }]);
  });

  it('UC-09 A6: counts the open comments of the MRs I wrote that are in my lists; resolved ones, reviews and unread threads are not counted', () => {
    const board = { ...EMPTY_BOARD, mine: [view('p!1', 'author'), view('p!2', 'author'), view('p!3', 'reviewer')] };
    const threads = {
      'p!1': { updatedAt: 't', threads: [{ id: 'a', resolved: false }, { id: 'b', resolved: true }, { id: 'c', resolved: false }] },
      'p!3': { updatedAt: 't', threads: [{ id: 'd', resolved: false }] },
      // A dismissed MR is in no list.
      'p!4': { updatedAt: 't', threads: [{ id: 'e', resolved: false }] },
    };
    const open = openComments(board, threads);
    // !2's threads were not read yet: it is not in the map, so what the Inbox told of it stays.
    expect(open).toEqual({ 'p!1': ['a', 'c'] });
    expect(commentCount(open)).toBe(2);
  });

  it('UC-09 A6: only comments the Inbox has not told are new', () => {
    expect(newComments({ 'p!1': ['a', 'c'], 'p!2': ['x'] }, { 'p!1': ['a'], 'p!2': ['x'] })).toEqual({ 'p!1': ['c'] });
    expect(newComments({ 'p!1': [] }, {})).toEqual({});
    expect(commentEvent(1)).toBe('1 new unresolved comment');
    expect(commentEvent(3)).toBe('3 new unresolved comments');
  });
});
