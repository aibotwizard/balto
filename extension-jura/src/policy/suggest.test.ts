import { describe, expect, it } from 'vitest';
import { normalise, presetModes, type Policy } from './policy';
import { accepted, boardOffers, findProjects, normaliseQuiet, suggestion, tabProject, type Known } from './suggest';

const policyOf = (patch: Partial<Policy> = {}): Policy => normalise({ projects: ['ATK'], boards: [], operations: presetModes('read'), ...patch });
const known: Known = {
  projects: [
    { key: 'ATK', name: 'Atlas Kit' },
    { key: 'OPS', name: 'Operations' },
  ],
  boards: [
    { id: 3, name: 'ATK board', project: 'ATK' },
    { id: 7, name: 'Ops kanban', project: 'OPS' },
    { id: 9, name: 'Across teams', project: null },
    { id: 11, name: 'ATK support', project: 'ATK' },
  ],
};
const open = (board: number | null, issue: string | null = null) => ({ issue, board });

describe('what the open tab suggests (JA-10)', () => {
  it('JA-10.3: an open board that is not in the policy, and that Jira lists, is suggested by name', () => {
    expect(suggestion(policyOf(), open(3), known, [])).toEqual({ kind: 'board', id: 'board:3', board: 3, name: 'ATK board', project: null });
  });

  it('JA-10.3: no suggestion for a board in the policy, with all boards, without an open board, or for one Jira does not list', () => {
    expect(suggestion(policyOf({ boards: [3] }), open(3), known, [])).toBeNull();
    expect(suggestion(policyOf({ boards: 'all' }), open(3), known, [])).toBeNull();
    expect(suggestion(policyOf(), open(null), known, [])).toBeNull();
    expect(suggestion(policyOf(), open(404), known, [])).toBeNull();
  });

  it('JA-10.3: accepting adds the board and nothing else; the policy given is not changed', () => {
    const before = policyOf({ boards: [11] });
    const s = suggestion(before, open(3), known, []);
    const after = accepted(before, s!, false);
    expect(after.boards).toEqual([11, 3]);
    expect(after.projects).toEqual(['ATK']);
    expect(after.operations).toEqual(before.operations);
    expect(before.boards).toEqual([11]);
  });

  it('JA-10.4: a board whose project is out of scope names that project; accepting can add both, or the board only', () => {
    const s = suggestion(policyOf(), open(7), known, []);
    expect(s).toEqual({ kind: 'board', id: 'board:7', board: 7, name: 'Ops kanban', project: { key: 'OPS', name: 'Operations' } });
    expect(accepted(policyOf(), s!, true)).toMatchObject({ boards: [7], projects: ['ATK', 'OPS'] });
    expect(accepted(policyOf(), s!, false)).toMatchObject({ boards: [7], projects: ['ATK'] });
  });

  it('JA-10.4: a board of no one project, or of a project in scope, names no project', () => {
    expect(suggestion(policyOf(), open(9), known, [])).toMatchObject({ board: 9, project: null });
    expect(suggestion(policyOf({ projects: 'all' }), open(7), known, [])).toMatchObject({ board: 7, project: null });
  });

  it('JA-10.5: an open issue of a project that is out of scope, and that Jira lists, suggests the project', () => {
    const s = suggestion(policyOf(), open(null, 'OPS-12'), known, []);
    expect(s).toEqual({ kind: 'project', id: 'project:OPS', key: 'OPS', name: 'Operations', issue: 'OPS-12' });
    expect(accepted(policyOf(), s!, false)).toMatchObject({ projects: ['ATK', 'OPS'], boards: [] });
    expect(suggestion(policyOf(), open(null, 'ATK-1'), known, [])).toBeNull();
    expect(suggestion(policyOf(), open(null, 'SEC-1'), known, [])).toBeNull();
    expect(suggestion(policyOf({ projects: 'all' }), open(null, 'OPS-12'), known, [])).toBeNull();
  });

  it('JA-10.5: the board comes first when the tab shows both', () => {
    expect(suggestion(policyOf(), open(3, 'OPS-12'), known, [])).toMatchObject({ kind: 'board', board: 3 });
    expect(suggestion(policyOf({ boards: [3] }), open(3, 'OPS-12'), known, [])).toMatchObject({ kind: 'project', key: 'OPS' });
  });

  it('JA-10.6: what you turned down is not suggested again; another board still is', () => {
    expect(suggestion(policyOf(), open(3), known, ['board:3'])).toBeNull();
    expect(suggestion(policyOf(), open(11), known, ['board:3'])).toMatchObject({ board: 11 });
    expect(suggestion(policyOf(), open(null, 'OPS-12'), known, ['project:OPS'])).toBeNull();
  });

  it('JA-10.6: the list of what was turned down keeps only boards and projects, once each, the last 200', () => {
    expect(normaliseQuiet(['board:3', 'board:3', 'project:OPS', 'board:0', 'board:x', 'project:ops', '<b>', 7, null])).toEqual(['board:3', 'project:OPS']);
    expect(normaliseQuiet('board:3')).toEqual([]);
    const many = Array.from({ length: 260 }, (_, i) => `board:${i + 1}`);
    expect(normaliseQuiet(many)).toHaveLength(200);
    expect(normaliseQuiet(many).at(-1)).toBe('board:260');
  });

  it('JA-10.6: Access is offered the open board first, then the boards of the projects in scope, whatever was turned down', () => {
    expect(boardOffers(policyOf(), open(7), known)).toEqual([
      { id: 7, name: 'Ops kanban', open: true },
      { id: 3, name: 'ATK board', open: false },
      { id: 11, name: 'ATK support', open: false },
    ]);
    expect(boardOffers(policyOf({ boards: [3] }), open(null), known)).toEqual([{ id: 11, name: 'ATK support', open: false }]);
    expect(boardOffers(policyOf({ boards: 'all' }), open(7), known)).toEqual([]);
  });

  it('JA-01.8: the open tab\'s project is the one its page, its issue or its board names, when Jira lists it', () => {
    expect(tabProject({ ...open(null), project: 'OPS' }, known)).toEqual({ key: 'OPS', name: 'Operations' });
    expect(tabProject(open(null, 'ATK-4'), known)).toEqual({ key: 'ATK', name: 'Atlas Kit' });
    expect(tabProject(open(7), known)).toEqual({ key: 'OPS', name: 'Operations' });
    expect(tabProject({ ...open(7), project: 'ATK' }, known)).toEqual({ key: 'ATK', name: 'Atlas Kit' });
    expect(tabProject(open(9), known)).toBeNull();
    expect(tabProject({ ...open(null), project: 'NOPE' }, known)).toBeNull();
    expect(tabProject(open(null), known)).toBeNull();
  });

  it('JA-01.8: projects are found by key or name, whatever the case; a key that starts as typed comes first; none is left out', () => {
    const projects = [
      { key: 'DATA', name: 'Warehouse' },
      { key: 'ATK', name: 'Atlas Kit' },
      { key: 'KIT', name: 'Tooling' },
      { key: 'OPS', name: 'Operations at night' },
    ];
    expect(findProjects(projects, '')).toEqual(projects);
    expect(findProjects(projects, ' kit ').map((p) => p.key)).toEqual(['KIT', 'ATK']);
    expect(findProjects(projects, 'AT').map((p) => p.key)).toEqual(['ATK', 'DATA', 'OPS']);
    expect(findProjects(projects, 'ware').map((p) => p.key)).toEqual(['DATA']);
    expect(findProjects(projects, 'xyz')).toEqual([]);
    const many = Array.from({ length: 2000 }, (_, i) => ({ key: `P${i}`, name: `Project ${i}` }));
    expect(findProjects(many, '')).toHaveLength(2000);
    expect(findProjects(many, 'p1999')).toEqual([{ key: 'P1999', name: 'Project 1999' }]);
  });
});
