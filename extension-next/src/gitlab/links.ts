// The addresses of GitLab's own pages that Balto opens for the member (UC-06 A6). Pure. Every
// address is built from the MR's link as GitLab gave it, or from the address the member allowed
// (rule 21): nothing here is read by Balto, the pages are only opened in a tab.
export type MrLinks = {
  overview: string;
  /** Where a review is written. */
  changes: string;
  /** Null when the MR has no pipeline. */
  pipeline: string | null;
  /** The Jira issue, when the MR names one and the team set the Jira address. */
  ticket: string | null;
  /** The project's list of merge requests. */
  projectMrs: string;
};

export type HomeLinks = {
  /** GitLab's own list of merge requests for the signed-in member. */
  myMrs: string;
  /** The members of the team space, for "Manage people in GitLab". */
  members: string | null;
};

const clean = (url: string): string => (url.split(/[?#]/)[0] ?? url).replace(/\/+$/, '');

/** A ticket's page in Jira, under the address the member or the team set. Null without one (rule 21: never a guessed address). */
export function ticketLink(key: string | null, jiraBase: string | null): string | null {
  return key && jiraBase ? `${jiraBase.replace(/\/+$/, '')}/browse/${encodeURIComponent(key)}` : null;
}

export function mrLinks(mr: { webUrl: string; pipeline: 'success' | 'failed' | 'running' | 'none' }, ticket: string | null): MrLinks {
  const overview = clean(mr.webUrl);
  return {
    overview,
    changes: `${overview}/diffs`,
    pipeline: mr.pipeline === 'none' ? null : `${overview}/pipelines`,
    ticket,
    projectMrs: overview.replace(/\/\d+$/, ''),
  };
}

export function homeLinks(base: string, spacePath: string | null): HomeLinks {
  const root = base.replace(/\/+$/, '');
  return { myMrs: `${root}/dashboard/merge_requests`, members: spacePath ? `${root}/${spacePath}/-/project_members` : null };
}

/** The MR a GitLab address belongs to: its overview's address, whatever part of the MR is shown. Null for another page. */
export function mrRootOf(url: string): string | null {
  const match = /^(.*\/-\/merge_requests\/\d+)(?:[/?#].*)?$/.exec(url);
  return match ? (match[1] as string) : null;
}

/** Whether a tab's address shows the same MR as a link, so that tab is used again instead of a new one. */
export function sameMr(tabUrl: string | undefined, link: string): boolean {
  const root = mrRootOf(link);
  return root !== null && tabUrl !== undefined && mrRootOf(tabUrl) === root;
}
