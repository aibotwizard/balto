// Which GitLab page a link is: an MR, or a project's MR list. Only links under the team's base
// address count, so a sub-path installation (`/gitlab`) and another GitLab are told apart.
export type GitLabPage =
  | { kind: 'merge_request'; projectPath: string; iid: number }
  | { kind: 'overview'; projectPath: string };

export function gitlabPageOf(base: string, link: string): GitLabPage | null {
  let url: URL;
  let root: URL;
  try {
    url = new URL(link);
    root = new URL(base);
  } catch {
    return null;
  }
  if (url.origin.toLowerCase() !== root.origin.toLowerCase()) return null;
  const prefix = root.pathname.replace(/\/+$/, '');
  const path = url.pathname;
  if (prefix && path.toLowerCase() !== prefix.toLowerCase() && !path.toLowerCase().startsWith(`${prefix.toLowerCase()}/`)) return null;
  const rest = decodeURIComponent(path.slice(prefix.length));
  const mr = /^\/(.+?)\/-\/merge_requests\/(\d+)(?:\/.*)?$/.exec(rest);
  if (mr && Number(mr[2]) >= 1) return { kind: 'merge_request', projectPath: mr[1] as string, iid: Number(mr[2]) };
  const list = /^\/(.+?)\/-\/merge_requests\/?$/.exec(rest);
  if (list) return { kind: 'overview', projectPath: list[1] as string };
  return null;
}
