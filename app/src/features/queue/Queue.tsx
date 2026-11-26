// R1 Home, "Waiting on me" (UC-06): the MRs that wait for the member's review, in the order the API
// gives (least time left first), and the two lists of the team a member can take from. The clock,
// the order and the allowed actions all come from the API; this screen shows them.
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Banner, Button, ButtonAnchor, ButtonLink, Card, CardHeader, ClockChip, EmptyState, List, MrRow, Stack, Tabs, formatMoment } from '../../design_system';
import type { Schemas } from '../../platform/api';
import { HOME_TABS } from '../../platform/home_tabs';
import { commitmentWords, teamRowStatus, waitingStatus } from '../../platform/queue_words';
import { ReviewerSheet, type ReviewerStep } from '../../platform/ReviewerSheet';
import { Screen } from '../../platform/Screen';
import { useLive } from '../../platform/live';
import { useMember } from '../../platform/session';
import { TakeSheet } from '../../platform/TakeSheet';
import styles from './Queue.module.css';

type Mr = Schemas['MrSummary'];

function row(mr: Mr, me: string) {
  return {
    to: `/mr/${mr.id}`,
    title: mr.title,
    reference: mr.reference,
    project: mr.projectName,
    author: mr.authorName,
    holder: { kind: mr.holder.kind, names: mr.holder.names, ids: mr.holder.memberIds },
    you: mr.holder.memberIds.includes(me),
    lastSeenAt: mr.lastSeenAt,
    pipeline: mr.pipeline,
    changedLines: mr.changedLines,
    agentAuthored: mr.agentAuthored,
    jiraKey: mr.jiraKey,
  };
}

/** The clock of a row: the time left, or the reviewer's own commitment (UC-07 A1). */
function Clock({ mr }: { mr: Mr }) {
  const target = mr.responseTargetMinutes !== null ? { targetMinutes: mr.responseTargetMinutes } : {};
  if (mr.commitment) return <ClockChip minutesLeft={mr.responseMinutesLeft} state="committed" label={commitmentWords(mr.commitment).chip} {...target} />;
  return <ClockChip minutesLeft={mr.responseMinutesLeft} {...target} />;
}

/** A list of the team: its state and holder, and "Take it" where the API allows it. No number about a person. */
function TeamSection({ title, mrs, open, me, onTake }: { title: string; mrs: Mr[]; open: boolean; me: string; onTake: (mr: Mr) => void }) {
  if (mrs.length === 0) return null;
  return (
    <Card flush aria-label={title}>
      <details className={styles.section} open={open}>
        <summary>
          {title} <span className={styles.count}>{mrs.length}</span>
        </summary>
        <List card={false}>
          {mrs.map((mr) => (
            <MrRow
              key={mr.id}
              {...row(mr, me)}
              status={teamRowStatus(mr)}
              heldMinutes={null}
              trailing={mr.allowedActions.includes('take') ? <Button size="sm" variant="primary" onClick={() => onTake(mr)}>Take it</Button> : undefined}
            />
          ))}
        </List>
      </details>
    </Card>
  );
}

export function Queue() {
  const { member } = useMember();
  const [params] = useSearchParams();
  const projects = params.get('projects');
  const live = useLive<Schemas['Queue']>(`/queue${projects ? `?projects=${encodeURIComponent(projects)}` : ''}`);
  const [taking, setTaking] = useState<Mr>();
  const [note, setNote] = useState<string>();
  const [acting, setActing] = useState<Mr>();
  const [step, setStep] = useState<ReviewerStep>('menu');

  return (
    <Screen live={live} title="Home" subtitle="What waits for your review, in the order that keeps the team's promise">
      {(queue) => {
        const empty = queue.waiting.length === 0;
        return (
          <Stack gap={4}>
            <Tabs tabs={HOME_TABS} label="Home" />
            {note && <Banner tone="ok">{note}</Banner>}
            {empty ? (
              <EmptyState title="Nothing is waiting on you" action={<ButtonLink to="/all">All merge requests</ButtonLink>}>
                {queue.needsReviewer.length + queue.pastTarget.length > 0 ? 'These merge requests of the team could use you.' : 'Every review asked of you is answered.'}
              </EmptyState>
            ) : (
              <Card flush aria-label="Waiting on me">
                <CardHeader title="Waiting on me" count={queue.waiting.length} />
                <List card={false}>
                  {queue.waiting.map((mr, index) => (
                    <MrRow
                      key={mr.id}
                      {...row(mr, member.id)}
                      {...(waitingStatus(mr) ? { status: waitingStatus(mr) as string } : {})}
                      heldMinutes={null}
                      trailing={
                        <>
                          <Clock mr={mr} />
                          {/* Only the first row shows its buttons; the others open their card, where the same actions sit. */}
                          {index === 0 && mr.allowedActions.includes('review_in_gitlab') && <ButtonAnchor size="sm" variant="primary" href={mr.webUrl}>Review in GitLab</ButtonAnchor>}
                          {index === 0 && (
                            <Button size="sm" variant="quiet" aria-label={`More for ${mr.reference}`} onClick={() => { setStep('menu'); setActing(mr); }}>More</Button>
                          )}
                        </>
                      }
                    />
                  ))}
                </List>
              </Card>
            )}
            {queue.snoozed.length > 0 && (
              <Card flush aria-label="Snoozed">
                <details className={styles.section}>
                  <summary>
                    Snoozed until {formatMoment(queue.snoozed[0]?.snoozedUntil ?? '')} <span className={styles.count}>{queue.snoozed.length}</span>
                  </summary>
                  <List card={false}>
                    {queue.snoozed.map((mr) => <MrRow key={mr.id} {...row(mr, member.id)} status="The response clock keeps running" heldMinutes={null} trailing={<Clock mr={mr} />} />)}
                  </List>
                </details>
              </Card>
            )}
            <TeamSection title="Needs reviewer in the team" mrs={queue.needsReviewer} open={empty} me={member.id} onTake={setTaking} />
            <TeamSection title="Past target in the team" mrs={queue.pastTarget} open={empty} me={member.id} onTake={setTaking} />
            <ReviewerSheet
              mr={acting}
              step={step}
              onStep={setStep}
              onClose={() => setActing(undefined)}
              onDone={(done) => {
                setActing(undefined);
                setNote(done);
                void live.reload();
              }}
            />
            <TakeSheet
              mr={taking}
              onClose={() => setTaking(undefined)}
              onTaken={(taken) => {
                setTaking(undefined);
                setNote(`You took ${taken.summary.reference}. It is in your queue.`);
                void live.reload();
              }}
            />
          </Stack>
        );
      }}
    </Screen>
  );
}
