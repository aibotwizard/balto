// The request guard (constitution rule 1, plan E1.3 AC4 and E3.4 AC2). Every request the
// extension makes to GitLab passes here. Reads are GET under /api/v4. A write is one of four:
// the reviewers of an MR, a file of the team space, the team space's project, or its branch.
// Nothing here approves, merges, closes, comments, labels or edits an MR.

const PROJECT = '[^/?#]+'; // an encoded path or a numeric id
const FILE = /^(team\.json|members\/[A-Za-z0-9_.-]+\.json)$/;

export type WriteRule = { method: 'POST' | 'PUT'; path: RegExp; keys: readonly string[]; required: readonly string[] };

export const WRITE_RULES: readonly WriteRule[] = [
  // UC-25, UC-06 A4, UC-07: the reviewer field, and nothing else of the MR.
  { method: 'PUT', path: new RegExp(`^/api/v4/projects/${PROJECT}/merge_requests/\\d+$`), keys: ['reviewer_ids'], required: ['reviewer_ids'] },
  // The team space's files: team.json and one member file.
  { method: 'POST', path: new RegExp(`^/api/v4/projects/${PROJECT}/repository/files/[^/?#]+$`), keys: ['branch', 'content', 'commit_message', 'encoding'], required: ['branch', 'content', 'commit_message'] },
  { method: 'PUT', path: new RegExp(`^/api/v4/projects/${PROJECT}/repository/files/[^/?#]+$`), keys: ['branch', 'content', 'commit_message', 'last_commit_id', 'encoding'], required: ['branch', 'content', 'commit_message', 'last_commit_id'] },
  // UC-29: the team space itself.
  { method: 'POST', path: /^\/api\/v4\/projects$/, keys: ['name', 'path', 'namespace_id', 'topics', 'visibility', 'initialize_with_readme', 'description'], required: ['name', 'path', 'namespace_id', 'topics'] },
  { method: 'POST', path: new RegExp(`^/api/v4/projects/${PROJECT}/repository/branches$`), keys: ['branch', 'ref'], required: ['branch', 'ref'] },
];

export type GuardVerdict = { ok: true } | { ok: false; reason: string };

export function allowedRead(path: string): GuardVerdict {
  if (!path.startsWith('/api/v4/')) return { ok: false, reason: `Balto reads only /api/v4, not ${path}` };
  if (/\/(diffs?|changes|raw|blobs\/[^/]+\/raw|archive)(\?|$|\/)/.test(path.split('?')[0] ?? '')) return { ok: false, reason: `Balto never reads code or diffs: ${path}` };
  return { ok: true };
}

export function allowedWrite(method: string, path: string, body: Record<string, unknown>): GuardVerdict {
  const rule = WRITE_RULES.find((r) => r.method === method && r.path.test(path));
  if (!rule) return { ok: false, reason: `Balto does not ${method} ${path}` };
  const keys = Object.keys(body);
  const extra = keys.filter((k) => !rule.keys.includes(k));
  if (extra.length > 0) return { ok: false, reason: `Balto does not send ${extra.join(', ')} to ${path}` };
  const missing = rule.required.filter((k) => !keys.includes(k));
  if (missing.length > 0) return { ok: false, reason: `${path} needs ${missing.join(', ')}` };
  const file = /\/repository\/files\/([^/?#]+)$/.exec(path);
  if (file && !FILE.test(decodeURIComponent(file[1] ?? ''))) return { ok: false, reason: `Balto writes only team.json and member files, not ${decodeURIComponent(file[1] ?? '')}` };
  if (rule.keys.includes('reviewer_ids') && (!Array.isArray(body.reviewer_ids) || !body.reviewer_ids.every((id) => Number.isInteger(id)))) return { ok: false, reason: 'reviewer_ids must be user ids' };
  return { ok: true };
}
