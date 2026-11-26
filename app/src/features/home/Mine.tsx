// R2 Home, "My MRs" (UC-08, UC-10): the MRs the member wrote or answers for, by whose move it is,
// each with the one next action the API chose. The groups, their order, the clock and the allowed
// actions come from the API; this screen shows them.
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Banner, Button, ButtonAnchor, ButtonLink, Card, CardHeader, ClockChip, EmptyState, List, MrRow, Stack, Tabs } from '../../design_system';
import { AddMrSheet } from './AddMrSheet';
import type { Schemas } from '../../platform/api';
import { AuthorSheet, type AuthorStep } from '../../platform/AuthorSheet';
import { authorStatus, nextActionLabel } from '../../platform/author_words';
import { HOME_TABS } from '../../platform/home_tabs';
import { Screen } from '../../platform/Screen';
import { useLive } from '../../platform/live';
import { useMember } from '../../platform/session';
import styles from './Mine.module.css';

type Mr = Schemas['MrSummary'];
const SHEET: Partial<Record<NonNullable<Mr['nextAction']>, AuthorStep>> = { nudge: 'nudge', reassign: 'reassign', hand_back: 'hand_back' };

export function Mine() {
  const { member } = useMember();
  const [params] = useSearchParams();
  const projects = params.get('projects');
  const live = useLive<Schemas['Mine']>(`/mine${projects ? `?projects=${encodeURIComponent(projects)}` : ''}`);
  const [acting, setActing] = useState<{ mr: Mr; step: AuthorStep }>();
  const [note, setNote] = useState<string>();
  const [adding, setAdding] = useState(false);

  const rows = (mrs: Mr[]) =>
    mrs.map((mr) => {
      const label = nextActionLabel(mr);
      const step = mr.nextAction ? SHEET[mr.nextAction] : undefined;
      return (
        <MrRow
          key={mr.id}
          to={`/mr/${mr.id}`}
          title={mr.title}
          reference={mr.reference}
          project={mr.projectName}
          author={mr.authorName}
          holder={{ kind: mr.holder.kind, names: mr.holder.names, ids: mr.holder.memberIds }}
          you={mr.holder.memberIds.includes(member.id)}
          status={mr.urgent ? `Urgent · ${authorStatus(mr)}` : authorStatus(mr)}
          heldMinutes={mr.heldWorkingMinutes}
          lastSeenAt={mr.lastSeenAt}
          pipeline={mr.pipeline}
          changedLines={mr.changedLines}
          draft={mr.draft}
          agentAuthored={mr.agentAuthored}
          jiraKey={mr.jiraKey}
          trailing={
            <>
              {mr.responseMinutesLeft !== null && mr.responseMinutesLeft < 0 && <ClockChip minutesLeft={mr.responseMinutesLeft} />}
              {label !== null && (step ? <Button size="sm" variant="primary" onClick={() => setActing({ mr, step })}>{label}</Button> : <ButtonAnchor size="sm" variant="primary" href={mr.webUrl}>{label}</ButtonAnchor>)}
            </>
          }
        />
      );
    });

  return (
    <Screen live={live} title="Home" subtitle="Your merge requests: who holds each, and what moves it" actions={<Button variant="primary" onClick={() => setAdding(true)}>Add a merge request</Button>}>
      {(mine) => (
        <Stack gap={4}>
          <Tabs tabs={HOME_TABS} label="Home" />
          {note && <Banner tone="ok">{note}</Banner>}
          {mine.yourMove.length + mine.waitingOnOthers.length + mine.drafts.length === 0 && (
            <EmptyState title="You have no open merge requests" action={<ButtonLink to="/all">All merge requests</ButtonLink>}>
              Merge requests you wrote, or that an agent wrote for you, appear here with who holds them.
            </EmptyState>
          )}
          {mine.yourMove.length > 0 && (
            <Card flush aria-label="Your move">
              <CardHeader title="Your move" count={mine.yourMove.length} />
              <List card={false}>{rows(mine.yourMove)}</List>
            </Card>
          )}
          {mine.waitingOnOthers.length > 0 && (
            <Card flush aria-label="Waiting on others">
              <CardHeader title="Waiting on others" count={mine.waitingOnOthers.length} />
              <List card={false}>{rows(mine.waitingOnOthers)}</List>
            </Card>
          )}
          {mine.drafts.length > 0 && (
            <Card flush aria-label="Drafts">
              <details className={styles.section}>
                <summary>
                  Drafts <span className={styles.count}>{mine.drafts.length}</span>
                </summary>
                <List card={false}>{rows(mine.drafts)}</List>
              </details>
            </Card>
          )}
          <AuthorSheet
            mr={acting?.mr}
            step={acting?.step ?? 'nudge'}
            onClose={() => setActing(undefined)}
            onDone={(done) => {
              setActing(undefined);
              setNote(done);
              void live.reload();
            }}
          />
          <AddMrSheet open={adding} onClose={() => setAdding(false)} />
        </Stack>
      )}
    </Screen>
  );
}
