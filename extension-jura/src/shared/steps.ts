// The gate's six steps (product, section 4), and which of them a refusal's code names. Pure. The
// gate decides; this only lets a call's row say where it was stopped (JA-05.10).

export const STEPS = ['catalogue', 'policy', 'scope', 'approval', 'guard', 'jira'] as const;
export type Step = (typeof STEPS)[number];

const WORDS: Record<Step, string> = { catalogue: 'Catalogue', policy: 'Policy', scope: 'Scope', approval: 'Approval', guard: 'Guard', jira: 'Jira' };
export const stepWords = (step: Step): string => WORDS[step];

const AT: Record<string, Step> = {
  unknown_tool: 'catalogue',
  bad_arguments: 'catalogue',
  off: 'policy',
  plan_mode: 'policy',
  out_of_scope: 'scope',
  field_not_allowed: 'scope',
  denied: 'approval',
  expired: 'approval',
  refused_by_guard: 'guard',
  jira_refused: 'jira',
  not_signed_in: 'jira',
  unreachable: 'jira',
  no_jira_tab: 'jira',
};

/** The step a refusal's code names; null for a call that ended otherwise (stopped, the browser away). */
export const stepOf = (code: string | null | undefined): Step | null => (code && Object.hasOwn(AT, code) ? (AT[code] ?? null) : null);

/** A code as an event may carry it: a closed word, never a text. */
export const CODE = /^[a-z_]{1,40}$/;
