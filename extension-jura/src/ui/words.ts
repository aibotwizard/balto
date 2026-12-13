// What an error code means, in words, and the times as they are shown.

const WORDS: Record<string, string> = {
  unreachable: 'The bridge does not answer. Is it running in the container, and is its port forwarded? If it was started again, connect with its new code.',
  code_invalid: 'The bridge refuses the code. It was started again and printed a new one: connect with that.',
  not_bridge: 'Something else answers at this address, not Jura\'s bridge.',
  bridge_version: 'The bridge is older or newer than this extension. Build both from the same version.',
  not_from_jura: 'The bridge refused the request.',
  busy: 'Claude is still working on the last prompt.',
  too_long: 'The prompt is too long.',
  empty: 'Write a prompt first.',
  not_found: 'The bridge cannot do this.',
  no_conversation: 'This conversation is not there any more.',
  too_many: 'There are 8 conversations already. Close one to start another.',
  not_connected: 'Not connected to the bridge.',
  not_a_code: 'This is not a connection code. It starts with http://127.0.0.1: copy it again from the bridge\'s terminal.',
  not_allowed_local: 'Chrome was not allowed to reach 127.0.0.1, this computer, so Jura cannot reach the bridge.',
  not_allowed: 'Chrome was not allowed to reach this address.',
  no_scope: 'Choose a project under Access first.',
  no_approval: 'This call does not wait any more.',
  no_jira: 'Set up your Jira first.',
  failed: 'Something went wrong.',
};

export const wordsFor = (code: string, say?: string): string => say ?? WORDS[code] ?? `Something went wrong (${code}).`;

const two = (n: number): string => String(n).padStart(2, '0');
export const timeOf = (iso: string): string => {
  const d = new Date(iso);
  return `${two(d.getHours())}:${two(d.getMinutes())}`;
};
export const dayOf = (iso: string): string => {
  const d = new Date(iso);
  const today = new Date();
  const same = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  if (same(d, today)) return 'Today';
  if (same(d, new Date(today.getTime() - 86_400_000))) return 'Yesterday';
  return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
};
export const left = (ms: number): string => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${two(s % 60)}`;
};
