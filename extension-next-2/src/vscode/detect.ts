// Where the GitLab address comes from in VS Code (UC-36 step 1; rule 21: none is written here).
// In order: the member's setting, the environment of the workspace, the git remotes of its folders.
// These are only candidates: the host uses one after GitLab answered there.

export type Candidate = { base: string; from: 'setting' | 'environment' | 'git remote' };

/** The environment variables that name a GitLab, the first that is set winning. */
export const ENVIRONMENT = ['BALTO_GITLAB_URL', 'GITLAB_URL', 'GITLAB_HOST', 'CI_SERVER_URL'] as const;

/** An address as typed or found: trimmed, with a scheme, without a trailing slash. Null when it is none. */
export function addressOf(raw: string | null | undefined): string | null {
  const text = (raw ?? '').trim();
  if (!text) return null;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    if (!url.hostname) return null;
    return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
  } catch {
    return null;
  }
}

/** The `url = …` lines of a git config: the remotes of a folder. */
export function remotesOf(gitConfig: string): string[] {
  return [...gitConfig.matchAll(/^\s*url\s*=\s*(\S+)\s*$/gm)].map((m) => m[1] as string);
}

type Remote = { origin: string; path: string[] };

function parseRemote(remote: string): Remote | null {
  // git@host:group/project.git
  const scp = /^[\w.-]+@([\w.-]+):(?!\/)(.+)$/.exec(remote);
  if (scp) return { origin: `https://${scp[1]}`, path: (scp[2] as string).split('/').filter(Boolean) };
  try {
    const url = new URL(remote);
    const path = url.pathname.split('/').filter(Boolean);
    // An ssh remote says nothing about the web port: GitLab's pages are taken to be on https.
    if (url.protocol === 'ssh:' || url.protocol === 'git:') return { origin: `https://${url.hostname}`, path };
    if (url.protocol === 'https:' || url.protocol === 'http:') return { origin: url.origin, path };
  } catch {
    // not an address
  }
  return null;
}

/** Where a remote's GitLab may be: the host itself, then the host with the first folder (an installation under a sub-path). */
export function basesOfRemote(remote: string): string[] {
  const parsed = parseRemote(remote);
  if (!parsed) return [];
  return parsed.path.length >= 3 ? [parsed.origin, `${parsed.origin}/${parsed.path[0]}`] : [parsed.origin];
}

/** The project a remote names under a GitLab address: "payments/api". Null when the remote is elsewhere. */
export function projectOfRemote(remote: string, base: string): string | null {
  const parsed = parseRemote(remote);
  let root: URL;
  try {
    root = new URL(base);
  } catch {
    return null;
  }
  if (!parsed || new URL(parsed.origin).hostname.toLowerCase() !== root.hostname.toLowerCase()) return null;
  const prefix = root.pathname.split('/').filter(Boolean);
  const path = parsed.path.slice(parsed.path.slice(0, prefix.length).join('/').toLowerCase() === prefix.join('/').toLowerCase() ? prefix.length : 0);
  const project = path.join('/').replace(/\.git$/, '');
  return project || null;
}

export function candidates(input: { setting: string | null; env: Record<string, string | undefined>; gitConfigs: string[] }): Candidate[] {
  const out: Candidate[] = [];
  const add = (base: string | null, from: Candidate['from']) => {
    if (base && !out.some((c) => c.base === base)) out.push({ base, from });
  };
  add(addressOf(input.setting), 'setting');
  for (const name of ENVIRONMENT) add(addressOf(input.env[name]), 'environment');
  for (const config of input.gitConfigs) for (const remote of remotesOf(config)) for (const base of basesOfRemote(remote)) add(base, 'git remote');
  return out;
}
