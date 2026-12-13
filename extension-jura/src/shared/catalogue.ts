// The catalogue (product, section 3.1): the closed list of what the agent can ask of Jira. Each
// operation is one tool for Claude, one line on Access and one request shape. Its input schema is
// what Claude Code is shown and what the gate checks. No Jira path is here: those are in src/jira/.
// Pure.
import type { Schema } from './schema';

export type Group = 'read' | 'change' | 'askOnly';
export type ObjectSchema = Extract<Schema, { type: 'object' }>;

export type Operation = {
  /** The tool's name, and the operation's id in the policy. Claude sees `mcp__jira__<tool>`. */
  tool: string;
  /** The operation in words, as Access and a call row say it. */
  words: string;
  group: Group;
  /** What Claude is told the tool does. */
  description: string;
  input: ObjectSchema;
  /** `scope`: always offered, never off. */
  always?: true;
};

export const KEY = '^[A-Z][A-Z0-9_]{0,49}-[1-9][0-9]{0,9}$';
export const PROJECT = '^[A-Z][A-Z0-9_]{0,49}$';
const ID = '^[1-9][0-9]{0,17}$';
const TEXT_MAX = 32_000;

const key: Schema = { type: 'string', pattern: KEY, description: 'An issue key, such as ATK-12' };
const project: Schema = { type: 'string', pattern: PROJECT, description: 'A project key, such as ATK' };
const board: Schema = { type: 'integer', minimum: 1, description: 'A board id' };
const page = { startAt: { type: 'integer', minimum: 0, maximum: 100_000 }, maxResults: { type: 'integer', minimum: 1, maximum: 50 } } as const satisfies Record<string, Schema>;
const names = (description: string): Schema => ({ type: 'array', items: { type: 'string', minLength: 1, maxLength: 255 }, maxItems: 50, description });
const custom: Schema = {
  type: 'object',
  properties: {},
  additionalProperties: { type: ['string', 'number', 'null'], maxLength: TEXT_MAX },
  maxProperties: 20,
  description: 'Custom fields by id (customfield_12345); only those the user named under Access',
};
const obj = (properties: Record<string, Schema>, required: string[] = []): ObjectSchema => ({ type: 'object', properties, required, additionalProperties: false });

export const OPERATIONS: readonly Operation[] = [
  // ---------------------------------------------------------------- read
  { tool: 'scope', words: 'What am I allowed', group: 'read', always: true, description: 'Which projects, boards and custom fields you may use, whether this conversation is in Plan or Act, and the mode of every tool. Call it first.', input: obj({}) },
  { tool: 'search', words: 'Search issues', group: 'read', description: 'Search issues with JQL. Only issues of the projects in scope are returned; the query is combined with the scope.', input: obj({ jql: { type: 'string', minLength: 1, maxLength: 2000 }, ...page }, ['jql']) },
  { tool: 'get_issue', words: 'Read an issue', group: 'read', description: 'Read one issue: summary, description, type, status, priority, labels, components, versions, people, parent, links, subtasks, dates and the allowed custom fields.', input: obj({ key }, ['key']) },
  { tool: 'list_comments', words: 'Read comments', group: 'read', description: 'Read the comments of an issue, oldest first.', input: obj({ key, ...page }, ['key']) },
  { tool: 'list_transitions', words: 'List possible transitions', group: 'read', description: 'The workflow transitions possible for an issue now, with the status each leads to.', input: obj({ key }, ['key']) },
  { tool: 'project_fields', words: 'Issue types and fields of a project', group: 'read', description: 'The issue types of a project; with issueType (an id), the fields of that type when creating.', input: obj({ project, issueType: { type: 'string', pattern: ID } }, ['project']) },
  { tool: 'list_boards', words: 'List boards', group: 'read', description: 'The boards in scope.', input: obj({}) },
  { tool: 'list_sprints', words: 'List sprints of a board', group: 'read', description: 'The sprints of a board in scope.', input: obj({ board, state: { type: 'string', enum: ['active', 'future', 'closed'] } }, ['board']) },
  { tool: 'board_issues', words: 'Issues of a board, its backlog or a sprint', group: 'read', description: 'Issues of a board in scope: all of it, its backlog, or one of its sprints.', input: obj({ board, where: { type: 'string', enum: ['board', 'backlog', 'sprint'] }, sprint: { type: 'integer', minimum: 1 }, ...page }, ['board']) },
  { tool: 'assignable', words: 'Who can be assigned', group: 'read', description: 'People who can be assigned an issue, optionally matching a name.', input: obj({ key, query: { type: 'string', maxLength: 100 } }, ['key']) },
  // ---------------------------------------------------------------- change
  { tool: 'add_comment', words: 'Add a comment', group: 'change', description: 'Add a comment to an issue, in Jira wiki markup.', input: obj({ key, body: { type: 'string', minLength: 1, maxLength: TEXT_MAX } }, ['key', 'body']) },
  { tool: 'edit_comment', words: 'Edit a comment', group: 'change', description: 'Replace the text of a comment.', input: obj({ key, id: { type: 'string', pattern: ID }, body: { type: 'string', minLength: 1, maxLength: TEXT_MAX } }, ['key', 'id', 'body']) },
  {
    tool: 'edit_issue',
    words: "Edit an issue's fields",
    group: 'change',
    description: 'Set fields of an issue. Lists replace what is there. Only the fields named here can be set.',
    input: obj(
      {
        key,
        fields: obj({
          summary: { type: 'string', minLength: 1, maxLength: 255 },
          description: { type: ['string', 'null'], maxLength: TEXT_MAX },
          labels: { type: 'array', items: { type: 'string', pattern: '^[^\\s]{1,255}$' }, maxItems: 50 },
          components: names('Component names'),
          fixVersions: names('Version names'),
          priority: { type: 'string', minLength: 1, maxLength: 60 },
          duedate: { type: ['string', 'null'], pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
          custom,
        }),
      },
      ['key', 'fields'],
    ),
  },
  { tool: 'transition', words: 'Move an issue through its workflow', group: 'change', description: 'Move an issue with one of its possible transitions, named by the transition, its id or the status it leads to.', input: obj({ key, to: { type: 'string', minLength: 1, maxLength: 100 }, resolution: { type: 'string', minLength: 1, maxLength: 60 } }, ['key', 'to']) },
  { tool: 'assign', words: 'Assign an issue', group: 'change', description: 'Assign an issue to a person by username, or unassign it with null.', input: obj({ key, user: { type: ['string', 'null'], maxLength: 255 } }, ['key', 'user']) },
  {
    tool: 'create_issue',
    words: 'Create an issue',
    group: 'change',
    description: 'Create an issue in a project in scope. For a subtask, give its parent.',
    input: obj(
      {
        project,
        type: { type: 'string', minLength: 1, maxLength: 60, description: 'The issue type name' },
        summary: { type: 'string', minLength: 1, maxLength: 255 },
        description: { type: 'string', maxLength: TEXT_MAX },
        labels: { type: 'array', items: { type: 'string', pattern: '^[^\\s]{1,255}$' }, maxItems: 50 },
        components: names('Component names'),
        priority: { type: 'string', minLength: 1, maxLength: 60 },
        assignee: { type: 'string', minLength: 1, maxLength: 255 },
        parent: key,
        custom,
      },
      ['project', 'type', 'summary'],
    ),
  },
  { tool: 'link', words: 'Link two issues', group: 'change', description: 'Link two issues with a link type (Blocks, Relates, Duplicate…), as Jira\'s inward and outward issue.', input: obj({ type: { type: 'string', minLength: 1, maxLength: 60 }, inward: key, outward: key }, ['type', 'inward', 'outward']) },
  { tool: 'add_worklog', words: 'Log work', group: 'change', description: 'Log time spent on an issue, such as "1h 30m".', input: obj({ key, timeSpent: { type: 'string', pattern: '^[1-9][0-9]{0,3}[wdhm]( [1-9][0-9]{0,3}[wdhm]){0,3}$' }, started: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}[+-]\\d{4}$' }, comment: { type: 'string', maxLength: 2000 } }, ['key', 'timeSpent']) },
  { tool: 'move_to_sprint', words: 'Move issues to a sprint or the backlog', group: 'change', description: 'Move issues to a sprint of a board in scope, or with sprint null to the backlog.', input: obj({ issues: { type: 'array', items: key, minItems: 1, maxItems: 50 }, sprint: { type: ['integer', 'null'], minimum: 1 } }, ['issues', 'sprint']) },
  { tool: 'rank', words: 'Rank issues', group: 'change', description: 'Rank issues before or after another issue. Give exactly one of before and after.', input: obj({ issues: { type: 'array', items: key, minItems: 1, maxItems: 50 }, before: key, after: key }, ['issues']) },
  // ---------------------------------------------------------------- ask only
  { tool: 'delete_comment', words: 'Delete a comment', group: 'askOnly', description: 'Delete a comment. Always asks the user.', input: obj({ key, id: { type: 'string', pattern: ID } }, ['key', 'id']) },
  { tool: 'delete_link', words: 'Delete a link', group: 'askOnly', description: 'Delete an issue link by its id. Always asks the user.', input: obj({ id: { type: 'string', pattern: ID } }, ['id']) },
  { tool: 'delete_issue', words: 'Delete an issue', group: 'askOnly', description: 'Delete an issue. Always asks the user.', input: obj({ key }, ['key']) },
  {
    tool: 'request',
    words: 'Any other request',
    group: 'askOnly',
    description: 'Any other request to Jira\'s REST API, under /rest/api/2/ or /rest/agile/1.0/. Not for administration. Always asks the user, who sees the whole request. Use the other tools when one fits.',
    input: obj(
      {
        method: { type: 'string', enum: ['GET', 'POST', 'PUT', 'DELETE'] },
        path: { type: 'string', minLength: 7, maxLength: 500, pattern: '^/rest/' },
        query: { type: 'object', properties: {}, additionalProperties: { type: 'string', maxLength: 2000 }, maxProperties: 20 },
        body: { description: 'The JSON body' },
      },
      ['method', 'path'],
    ),
  },
];

export const TOOLS: readonly string[] = OPERATIONS.map((o) => o.tool);
export const operation = (tool: string): Operation | null => OPERATIONS.find((o) => o.tool === tool) ?? null;
export const isChange = (o: Operation): boolean => o.group !== 'read';

/** What a call is about, for its row: the issue key, the project, the board. Never a text. */
export function aboutOf(tool: string, args: unknown): string {
  const a = (typeof args === 'object' && args !== null ? args : {}) as Record<string, unknown>;
  const str = (v: unknown): string => (typeof v === 'string' && v.length <= 60 ? v : '');
  if (tool === 'link') return [str(a.inward), str(a.outward)].filter(Boolean).join(' → ');
  if (tool === 'search' && typeof a.jql === 'string') return a.jql.length > 60 ? `${a.jql.slice(0, 59)}…` : a.jql;
  if (tool === 'request') return `${str(a.method)} ${typeof a.path === 'string' ? a.path.slice(0, 80) : ''}`.trim();
  if (Array.isArray(a.issues)) {
    const keys = a.issues.filter((k): k is string => typeof k === 'string').slice(0, 3);
    return `${keys.join(', ')}${a.issues.length > 3 ? ` and ${a.issues.length - 3} more` : ''}`;
  }
  if (str(a.key)) return str(a.key);
  if (str(a.project)) return str(a.project);
  if (typeof a.board === 'number') return `board ${a.board}`;
  return '';
}
