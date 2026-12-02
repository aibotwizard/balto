// The only things taken from an MR's description: its Jira keys and whether it has the evidence
// block (UC-24, "What the extension never sends"). The text itself never leaves the reader.

/**
 * A key in upper case, as GitLab's own Jira integration recognises it. Lower-case branch names
 * such as "fix/issue-40241" are not taken: too many words look like keys there.
 */
const KEY = /\b([A-Z][A-Z0-9_]{1,9}-[1-9]\d{0,6})\b/g;

export function jiraKeysOf(parts: { title: string; sourceBranch: string; description: string | null }): string[] {
  const keys = new Set<string>();
  for (const text of [parts.title, parts.sourceBranch, parts.description ?? '']) for (const m of text.matchAll(KEY)) if (m[1]) keys.add(m[1]);
  return [...keys].slice(0, 20);
}

/** The ticket a branch is named after: "feat/ATK-102-retry" and "fix/ATK-102-typo" both belong to ATK-102. */
export function ticketOfBranch(branch: string): string | null {
  return new RegExp(KEY.source).exec(branch)?.[1] ?? null;
}

/**
 * The evidence block (workflow step 1): the author states the purpose, the tests run and the
 * proof it works. It counts as present when the description has all three as labelled lines.
 */
const EVIDENCE_LABELS = [/^\W*purpose\W*:/im, /^\W*tests run\W*:/im, /^\W*proof it works\W*:/im];

export function hasEvidenceBlock(description: string | null): boolean {
  if (!description) return false;
  return EVIDENCE_LABELS.every((label) => label.test(description));
}

/** The ticket's link when the MR names exactly one key and the team has set its Jira address. */
export function jiraUrlOf(keys: readonly string[], jiraBase: string | null): string | null {
  return jiraBase && keys.length === 1 ? `${jiraBase}/browse/${keys[0]}` : null;
}
