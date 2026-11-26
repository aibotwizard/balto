// Home, "All merge requests" (R2 in Phase 0): the team's open MRs with their holder, the time held and when they were
// last seen, and "Add a merge request" for teams without the extension (UC-26). The review actions
// come with Phase 1. Everything shown is what the API returned.
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Banner, Button, ButtonLink, Card, CardHeader, EmptyState, List, MrRow, Stack, StatGrid, StatTile, Tabs, stateLabel } from '../../design_system';
import { AddMrSheet } from './AddMrSheet';
import type { Schemas } from '../../platform/api';
import { ExtensionDownload } from '../../platform/ExtensionDownload';
import { HOME_TABS } from '../../platform/home_tabs';
import { backFirstText } from '../../platform/mr_words';
import { Screen } from '../../platform/Screen';
import { useLive } from '../../platform/live';
import { useMember } from '../../platform/session';

type Mr = Schemas['MrSummary'];

function Rows({ title, mrs, me }: { title: string; mrs: Mr[]; me: string }) {
  if (mrs.length === 0) return null;
  return (
    <Card flush>
      <CardHeader title={title} count={mrs.length} />
      <List card={false}>
        {mrs.map((mr) => (
          <MrRow
            key={mr.id}
            to={`/mr/${mr.id}`}
            title={mr.title}
            reference={mr.reference}
            project={mr.projectName}
            author={mr.authorName}
            holder={{ kind: mr.holder.kind, names: mr.holder.names, ids: mr.holder.memberIds }}
            you={mr.holder.memberIds.includes(me)}
            status={mr.nobodyEligible ? `${stateLabel(mr.state)} · ${backFirstText(mr.nobodyEligible)}` : stateLabel(mr.state)}
            heldMinutes={mr.heldWorkingMinutes}
            lastSeenAt={mr.lastSeenAt}
            pipeline={mr.pipeline}
            changedLines={mr.changedLines}
            draft={mr.draft}
            agentAuthored={mr.agentAuthored}
            jiraKey={mr.jiraKey}
          />
        ))}
      </List>
    </Card>
  );
}

export function Home() {
  const { member, isAdmin } = useMember();
  const [params] = useSearchParams();
  const projects = params.get('projects');
  const live = useLive<Schemas['Home']>(`/home${projects ? `?projects=${encodeURIComponent(projects)}` : ''}`);
  const [adding, setAdding] = useState(false);
  const canAdd = live.data?.setup.hasGitlabUrl === true && live.data.setup.hasProject;

  return (
    <Screen
      live={live}
      title="Home"
      subtitle="Every open merge request of the team, and whose move it is"
      actions={canAdd ? <Button variant="primary" onClick={() => setAdding(true)}>Add a merge request</Button> : undefined}
    >
      {(home) => {
        const { setup } = home;
        // The extension is optional (UC-26): a team can work with merge requests added by hand.
        const ready = setup.hasGitlabUrl && setup.hasProject;
        const nobody = home.open.filter((mr) => mr.holder.kind === 'nobody');
        const people = home.open.filter((mr) => mr.holder.kind === 'author' || mr.holder.kind === 'reviewers');
        const checks = home.open.filter((mr) => mr.holder.kind === 'automation');
        return (
          <Stack gap={4}>
            <Tabs tabs={HOME_TABS} label="Home" />
            {home.counts.stale > 0 && (
              <Banner tone="warn" title="Some of this is old">
                {home.counts.stale === 1 ? '1 merge request was' : `${home.counts.stale} merge requests were`} last seen more than 30 minutes ago. Balto knows only what its
                members&apos; browsers have seen and what members recorded. Open GitLab in Chrome with the extension, or record the latest step on the merge request&apos;s card.
              </Banner>
            )}
            {home.counts.open === 0 ? (
              <>
              <EmptyState
                title={ready ? 'No open merge requests' : 'No merge requests yet'}
                action={
                  !setup.hasGitlabUrl && isAdmin ? <ButtonLink to="/team/setup" variant="primary">Set the GitLab address</ButtonLink>
                  : !setup.hasProject ? <ButtonLink to="/projects" variant="primary">Add a project</ButtonLink>
                  : <Button variant="primary" onClick={() => setAdding(true)}>Add a merge request</Button>
                }
              >
                {ready
                  ? setup.hasToken
                    ? 'Merge requests appear here as soon as a browser with the Balto extension sees them in GitLab, or when you add one by its link.'
                    : 'Add a merge request by its link and record its steps by hand. With the Balto extension in Chrome, merge requests also appear by themselves.'
                  : !setup.hasGitlabUrl
                    ? "Balto does not know where your GitLab is yet. An admin sets the address in Team setup."
                    : 'No project is tracked yet. Add one under Projects, or open it in GitLab with the extension.'}
              </EmptyState>
              {/* UC-23 A6: where a team with no merge requests yet gets the extension. */}
              <ExtensionDownload />
              </>
            ) : (
              <>
                <StatGrid>
                  <StatTile label="Open" value={String(home.open.length)} sub="ready or in review" />
                  <StatTile label="With nobody" value={String(nobody.length)} sub="no named holder" />
                  <StatTile label="Drafts" value={String(home.drafts.length)} sub="not ready yet" />
                </StatGrid>
                <Rows title="With nobody" mrs={nobody} me={member.id} />
                <Rows title="With a person" mrs={people} me={member.id} />
                <Rows title="Automated checks" mrs={checks} me={member.id} />
                <Rows title="Drafts" mrs={home.drafts} me={member.id} />
              </>
            )}
            <AddMrSheet open={adding} onClose={() => setAdding(false)} />
          </Stack>
        );
      }}
    </Screen>
  );
}
