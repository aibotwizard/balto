// The scope around a JQL query (JA-05.3): `project in (…) AND (<query>)`, with the query's order
// kept at the end. A query whose brackets or quotes do not close is refused: it could not be put
// inside brackets safely. The gate drops issues out of scope from the answer anyway (JR-5). Pure.

/** Where the query's brackets and quotes stand: null when they close, else what is wrong. */
export function unbalanced(jql: string): string | null {
  let depth = 0;
  let quote: string | null = null;
  for (let i = 0; i < jql.length; i += 1) {
    const c = jql[i];
    if (quote) {
      if (c === '\\') i += 1;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'") quote = c;
    else if (c === '(') depth += 1;
    else if (c === ')') {
      depth -= 1;
      if (depth < 0) return 'a closing bracket has no opening one';
    }
  }
  if (quote) return 'a quote is not closed';
  return depth === 0 ? null : 'a bracket is not closed';
}

/** The query's condition and its order, split at the last ORDER BY that is outside quotes and brackets. */
export function splitOrder(jql: string): { where: string; order: string | null } {
  let depth = 0;
  let quote: string | null = null;
  let at = -1;
  for (let i = 0; i < jql.length; i += 1) {
    const c = jql[i];
    if (quote) {
      if (c === '\\') i += 1;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'") quote = c;
    else if (c === '(') depth += 1;
    else if (c === ')') depth -= 1;
    else if (depth === 0 && /^order\s+by\b/i.test(jql.slice(i)) && (i === 0 || /\s/.test(jql[i - 1] ?? ''))) at = i;
  }
  if (at < 0) return { where: jql.trim(), order: null };
  return { where: jql.slice(0, at).trim(), order: jql.slice(at).replace(/^order\s+by\s+/i, '').trim() || null };
}

const quoted = (key: string): string => `"${key}"`;

/** The query inside the scope, or why it cannot be. `projects` are keys checked by the policy. */
export function scoped(projects: 'all' | string[], jql: string): { ok: true; jql: string } | { ok: false; why: string } {
  const wrong = unbalanced(jql);
  if (wrong) return { ok: false, why: `The query cannot be used: ${wrong}.` };
  const { where, order } = splitOrder(jql);
  const tail = order ? ` ORDER BY ${order}` : '';
  if (projects === 'all') return { ok: true, jql: `${where}${tail}`.trim() };
  if (projects.length === 0) return { ok: false, why: 'No project is in scope.' };
  const scope = `project in (${projects.map(quoted).join(', ')})`;
  return { ok: true, jql: `${where ? `${scope} AND (${where})` : scope}${tail}` };
}
