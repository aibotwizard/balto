// The guard (JR-2, JR-6): the last check before a request leaves for Jira. A request of the
// catalogue must be one of these shapes. A request of "any other request" (JA-12) must stay under
// the two roots after normalising, and must not be one of administration. Pure.

export type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';
export type JiraRequest = { method: Method; path: string; query?: Record<string, string>; body?: unknown };

const K = '[A-Z][A-Z0-9_]{0,49}-[1-9][0-9]{0,9}';
const P = '[A-Z][A-Z0-9_]{0,49}';
const N = '[1-9][0-9]{0,17}';
const API = '/rest/api/2';
const AGILE = '/rest/agile/1.0';

/** Every request the catalogue and Setup make: method, path, and the query parameters it may carry. */
const SHAPES: { method: Method; path: RegExp; query: string[] }[] = [
  { method: 'GET', path: re(`${API}/myself`), query: [] },
  { method: 'GET', path: re(`${API}/serverInfo`), query: [] },
  { method: 'GET', path: re(`${API}/project`), query: [] },
  { method: 'GET', path: re(`${API}/field`), query: [] },
  { method: 'POST', path: re(`${API}/search`), query: [] },
  { method: 'POST', path: re(`${API}/issue`), query: [] },
  { method: 'GET', path: re(`${API}/issue/${K}`), query: ['fields'] },
  { method: 'PUT', path: re(`${API}/issue/${K}`), query: [] },
  { method: 'DELETE', path: re(`${API}/issue/${K}`), query: ['deleteSubtasks'] },
  { method: 'GET', path: re(`${API}/issue/${K}/comment`), query: ['startAt', 'maxResults', 'orderBy'] },
  { method: 'POST', path: re(`${API}/issue/${K}/comment`), query: [] },
  { method: 'GET', path: re(`${API}/issue/${K}/comment/${N}`), query: [] },
  { method: 'PUT', path: re(`${API}/issue/${K}/comment/${N}`), query: [] },
  { method: 'DELETE', path: re(`${API}/issue/${K}/comment/${N}`), query: [] },
  { method: 'GET', path: re(`${API}/issue/${K}/transitions`), query: [] },
  { method: 'POST', path: re(`${API}/issue/${K}/transitions`), query: [] },
  { method: 'PUT', path: re(`${API}/issue/${K}/assignee`), query: [] },
  { method: 'POST', path: re(`${API}/issue/${K}/worklog`), query: [] },
  { method: 'GET', path: re(`${API}/user/assignable/search`), query: ['issueKey', 'username', 'maxResults'] },
  { method: 'GET', path: re(`${API}/issue/createmeta/${P}/issuetypes`), query: [] },
  { method: 'GET', path: re(`${API}/issue/createmeta/${P}/issuetypes/${N}`), query: [] },
  { method: 'POST', path: re(`${API}/issueLink`), query: [] },
  { method: 'GET', path: re(`${API}/issueLink/${N}`), query: [] },
  { method: 'DELETE', path: re(`${API}/issueLink/${N}`), query: [] },
  { method: 'GET', path: re(`${AGILE}/board`), query: ['startAt', 'maxResults'] },
  { method: 'GET', path: re(`${AGILE}/board/${N}`), query: [] },
  { method: 'GET', path: re(`${AGILE}/board/${N}/sprint`), query: ['state', 'startAt', 'maxResults'] },
  { method: 'GET', path: re(`${AGILE}/board/${N}/(issue|backlog)`), query: ['startAt', 'maxResults', 'fields'] },
  { method: 'GET', path: re(`${AGILE}/board/${N}/sprint/${N}/issue`), query: ['startAt', 'maxResults', 'fields'] },
  { method: 'GET', path: re(`${AGILE}/sprint/${N}`), query: [] },
  { method: 'POST', path: re(`${AGILE}/sprint/${N}/issue`), query: [] },
  { method: 'POST', path: re(`${AGILE}/backlog/issue`), query: [] },
  { method: 'PUT', path: re(`${AGILE}/issue/rank`), query: [] },
];

function re(path: string): RegExp {
  return new RegExp(`^${path}$`);
}

/** Paths of administration under /rest/api/2/: refused for any method (JA-12.2). */
const ADMIN = /^\/rest\/api\/2\/(user(?!\/(assignable\/search|search|picker)$)|group|groups|groupuserpicker|permissions|permissionscheme|role|workflow|workflowscheme|screens|fieldconfiguration|fieldconfigurationscheme|issuetypescheme|issuetypescreenscheme|notificationscheme|issuesecurityschemes|securitylevel|settings|application-properties|applicationrole|configuration|reindex|index|cluster|upgrade|auditing|licenseValidator|customFields|project\/[^/]+\/role|project\/[^/]+\/properties|projectvalidate|webhook|plugins)(\/|$)/i;
/** Paths under the roots where only reading is not administration. */
const ADMIN_CHANGE = /^\/rest\/api\/2\/(project|projectCategory|component|version|issuetype|priority|resolution|status|statuscategory|issueLinkType|field|screens|avatar|universal_avatar)(\/|$)|^\/rest\/agile\/1\.0\/board(\/[0-9]+)?(\/(properties|configuration|settings)(\/.*)?)?$/i;
const ROOTS = /^\/rest\/(api\/2|agile\/1\.0)\//;
const SAFE_PATH = /^[A-Za-z0-9/_.\-~:@,;=+]*$/;

/** Why a request may not leave, or null when it may. `any`: the request of "any other request". */
export function refusal(request: JiraRequest, any = false): string | null {
  if (!['GET', 'POST', 'PUT', 'DELETE'].includes(request.method)) return 'This method is not allowed.';
  const path = request.path;
  if (any) {
    // JA-12.3: nothing that could leave the two roots once the server normalises the path.
    if (!SAFE_PATH.test(path) || /\/\.\.?(\/|$)|\/\//.test(path)) return 'The path is not a plain path.';
    if (!ROOTS.test(path)) return 'Only paths under /rest/api/2/ and /rest/agile/1.0/ can be asked.';
    if (ADMIN.test(path) || (request.method !== 'GET' && ADMIN_CHANGE.test(path))) return 'Jura never administers Jira: this path is refused.';
    for (const [name, value] of Object.entries(request.query ?? {})) if (!/^[A-Za-z0-9_.-]{1,60}$/.test(name) || typeof value !== 'string') return 'A query parameter is not plain.';
    return null;
  }
  const shape = SHAPES.find((s) => s.method === request.method && s.path.test(path));
  if (!shape) return 'This request is not one of the catalogue.';
  for (const name of Object.keys(request.query ?? {})) if (!shape.query.includes(name)) return `The query parameter ${name} is not one of the catalogue.`;
  return null;
}

export const paths = { API, AGILE };
