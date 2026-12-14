// Each operation in the words the screens need beside the catalogue's own: how to count it, what the
// button of its card says, and the card's title. Pure. `shared.test.ts` holds that none is missing.

type Words = {
  /** One of them, several of them: "1 search", "2 searches". */
  one: string;
  many: string;
  /** A change's act, as its card's button says it (JA-08.9). */
  act?: string;
  /** The card's title when the call names an issue; `{key}` is its key. */
  title?: string;
};

const W: Record<string, Words> = {
  scope: { one: 'look at the bounds', many: 'looks at the bounds' },
  search: { one: 'search', many: 'searches' },
  get_issue: { one: 'issue', many: 'issues' },
  list_comments: { one: 'comment list', many: 'comment lists' },
  list_transitions: { one: 'transition list', many: 'transition lists' },
  project_fields: { one: 'field list', many: 'field lists' },
  list_boards: { one: 'board list', many: 'board lists' },
  list_sprints: { one: 'sprint list', many: 'sprint lists' },
  board_issues: { one: 'board read', many: 'board reads' },
  assignable: { one: 'people lookup', many: 'people lookups' },
  add_comment: { one: 'comment', many: 'comments', act: 'Post comment', title: 'Add a comment to {key}' },
  edit_comment: { one: 'comment edit', many: 'comment edits', act: 'Save comment', title: 'Edit a comment on {key}' },
  edit_issue: { one: 'edit', many: 'edits', act: 'Save changes', title: 'Edit {key}' },
  transition: { one: 'move', many: 'moves', act: 'Move issue', title: 'Move {key} through its workflow' },
  assign: { one: 'assignment', many: 'assignments', act: 'Assign issue', title: 'Assign {key}' },
  create_issue: { one: 'new issue', many: 'new issues', act: 'Create issue' },
  link: { one: 'link', many: 'links', act: 'Link issues', title: 'Link {key}' },
  add_worklog: { one: 'work log', many: 'work logs', act: 'Log work', title: 'Log work on {key}' },
  move_to_sprint: { one: 'sprint move', many: 'sprint moves', act: 'Move issues' },
  rank: { one: 'ranking', many: 'rankings', act: 'Rank issues' },
  delete_comment: { one: 'comment delete', many: 'comment deletes', act: 'Delete comment', title: 'Delete a comment on {key}' },
  delete_link: { one: 'link delete', many: 'link deletes', act: 'Delete link' },
  delete_issue: { one: 'issue delete', many: 'issue deletes', act: 'Delete issue', title: 'Delete {key}' },
  request: { one: 'other request', many: 'other requests', act: 'Send request' },
};

const of = (tool: string): Words | null => (Object.hasOwn(W, tool) ? (W[tool] ?? null) : null);

export const nounOf = (tool: string, n: number): string => {
  const w = of(tool);
  return w ? (n === 1 ? w.one : w.many) : n === 1 ? 'call' : 'calls';
};
export const countOf = (tool: string, n: number): string => `${n} ${nounOf(tool, n)}`;

/** What the first button of a card says. A read that asks has no act of its own. */
export const actOf = (tool: string): string => of(tool)?.act ?? 'Allow';
/** The same act for the `n` calls alike that wait: "Post all 3". */
export const actAllOf = (tool: string, n: number): string => `${actOf(tool).split(' ')[0]} all ${n}`;
/** The card's title: the act and its object when the call names an issue. */
export const titleOf = (tool: string, key: string | null, words: string): string => {
  const title = of(tool)?.title;
  return title && key ? title.replace('{key}', key) : words;
};
