// R3 MR card: who holds the MR, since when, why that person (UC-05), and its timeline. For an MR
// entered by hand, the steps a member can record (UC-26). The queue's actions (UC-06): Review in
// GitLab, I reviewed it, Take it. The other review actions come with UC-07 and UC-08.
// Balto holds no description and no finding text (constitution articles 12 and 20), so none is shown.
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Banner, Button, ButtonLink, Card, CardHeader, Chip, ClockChip, Facts, HolderChip, Inline, LastSeen, ReasonLine, Stack, Timeline, formatChangedLines, formatMoment, formatWorkingMinutes, stateLabel, type Fact } from '../../design_system';
import type { Schemas } from '../../platform/api';
import { URGENT_REASON } from '../../platform/author_words';
import { backFirstText } from '../../platform/mr_words';
import { commitmentWords, reviewStartedLine } from '../../platform/queue_words';
import { Screen } from '../../platform/Screen';
import { useLive } from '../../platform/live';
import { useMember } from '../../platform/session';
import { AuthorActions } from './AuthorActions';
import { ReviewActions } from './ReviewActions';
import { StepActions } from './StepActions';
import styles from './MrCard.module.css';

const first = (name: string): string => name.trim().split(/\s+/)[0] ?? name;
const PIPELINE: Record<Schemas['MrSummary']['pipeline'], string> = { none: 'None', running: 'Running', success: 'Passed', failed: 'Failed' };

const MODE: Record<Schemas['ReviewMode'], string> = { sparring: 'Sparring', pool: 'Pool', anyone: 'Anyone' };

/** UC-05 step 1: the plan that decides who reviews this MR, as the API named it. With none, the next developer. */
function planFact(mr: Schemas['MergeRequest']) {
  const plan = mr.reviewPlan;
  if (plan === null) return 'None: the next developer';
  if (plan.general || plan.id === null) return 'General sparring partner';
  return <Link to={`/plans/${plan.id}`}>{[plan.label, MODE[plan.mode]].filter(Boolean).join(' · ')}</Link>;
}

/** What Balto knows about the MR, as labelled facts. The response target is the one of the agreement version that governs this review (UC-03 step 4). */
function facts(mr: Schemas['MergeRequest']): Fact[] {
  const s = mr.summary;
  return [
    { label: 'Project', value: s.projectName },
    { label: 'Author', value: <>{s.authorName}{s.agentAuthored && <Chip>Agent</Chip>}</> },
    { label: 'Size', value: s.changedLines !== null ? formatChangedLines(s.changedLines) : 'Not known' },
    { label: 'Pipeline', value: PIPELINE[s.pipeline] },
    { label: 'Jira ticket', value: s.jiraKey ?? 'None' },
    { label: 'Review plan', value: planFact(mr) },
    { label: 'Round', value: String(mr.round) },
    ...(s.handOffs > 0 ? [{ label: 'Handed off', value: s.handOffs === 1 ? 'Once' : s.handOffs === 2 ? 'Twice: Balto stopped reassigning' : `${s.handOffs} times` }] : []),
    ...(s.responseTargetMinutes !== null ? [{ label: 'Response target', value: `${formatWorkingMinutes(s.responseTargetMinutes)} of working time` }] : []),
    ...(mr.aiFindings ? [{ label: 'AI findings', value: `${mr.aiFindings.answered} answered, ${mr.aiFindings.open} open` }] : []),
  ];
}

/**
 * UC-06 E2: the card does not change under the reader. When the MR changed in GitLab since the
 * card was opened, the reader keeps what they were reading and is told; "Show" brings the new
 * state. What the reader did themselves, and what only Balto changed, is shown at once.
 */
function useSteadyCard(latest: Schemas['MergeRequest']) {
  const [held, setHeld] = useState(latest);
  const [own, setOwn] = useState(false);
  const sameMr = held.summary.id === latest.summary.id;
  const changedInGitLab = sameMr && held.summary.gitlabUpdatedAt !== latest.summary.gitlabUpdatedAt;
  // While a fresh look is awaited, the reader asked for the change.
  const wait = changedInGitLab && !own && !held.summary.checking;
  if (held !== latest && !wait) {
    setHeld(latest);
    if (own) setOwn(false);
  }
  return { mr: wait ? held : latest, updated: wait, show: () => setHeld(latest), acted: () => setOwn(true) };
}

export function MrCard() {
  const { id = '' } = useParams();
  const { member } = useMember();
  const live = useLive<Schemas['MergeRequest']>(`/merge-requests/${encodeURIComponent(id)}`);
  const title = live.data ? `${live.data.summary.reference} ${live.data.summary.title}` : 'Merge request';

  return (
    <Screen live={live} title={title} back="/queue">
      {(latest) => <CardBody latest={latest} memberId={member.id} reload={live.reload} />}
    </Screen>
  );
}

function CardBody({ latest, memberId, reload }: { latest: Schemas['MergeRequest']; memberId: string; reload: () => Promise<void> }) {
  const { mr, updated, show, acted } = useSteadyCard(latest);
  const member = { id: memberId };
  const changed = async () => {
    acted();
    await reload();
  };
  const s = mr.summary;
  const promise = s.commitment ? commitmentWords(s.commitment) : null;
  const started = reviewStartedLine(s, s.holder.memberIds.length === 1 && s.holder.memberIds[0] === memberId);
  return (
    <Stack gap={4}>
      {updated && (
        <Banner tone="info" title="Updated since you opened it" action={<Button size="sm" variant="secondary" onClick={show}>Show</Button>}>
          This merge request changed in GitLab. You are reading it as it was.
        </Banner>
      )}
      {s.stale && (
        <Banner tone="warn">
          {s.enteredByHand
            ? 'Nothing was recorded for this merge request for more than 30 minutes. If it moved in GitLab, record the step below.'
            : s.reminderHeld
              ? 'No browser has seen this merge request for more than 30 minutes. What you see may be out of date, and a reminder is held until a browser has seen it.'
              : 'No browser has seen this merge request for more than 30 minutes. What you see may be out of date.'}
        </Banner>
      )}
      {mr.needsOwner && <Banner tone="danger" title="Needs an owner">An agent opened this merge request and it has no assignee, so nobody answers for it. Set an assignee in GitLab.</Banner>}
      {mr.authorOutsideTeam && !mr.needsOwner && <Banner tone="info">The author is not a member of this team, so Balto cannot reach them.</Banner>}
      {s.nobodyEligible && (
        <Banner tone="warn" title="Nobody is eligible to review this">
          {s.nobodyEligible.backFirstName !== null && s.nobodyEligible.backAt !== null
            ? `${backFirstText(s.nobodyEligible)}. Balto names a reviewer as soon as someone is free.`
            : 'Everyone in this project is away, At capacity or at the limit of open reviews. Balto names a reviewer as soon as someone is free.'}
        </Banner>
      )}
      {mr.suggestSparring && (
        <Banner tone="info" title="Name a sparring partner for this ticket?" action={<ButtonLink size="sm" variant="secondary" to={`/plans/new?mr=${encodeURIComponent(s.id)}`}>Plan the review</ButtonLink>}>
          This is a larger piece of work. One partner who follows the ticket reviews faster than a new person for each MR. Without a plan it goes to the next developer.
        </Banner>
      )}
      <Card>
        <Stack gap={4}>
          <Inline gap={2}>
            <Chip tone="info">{stateLabel(s.state)}</Chip>
            {s.urgent && <Chip tone="warn">Urgent{s.urgent.reason ? `: ${URGENT_REASON[s.urgent.reason].toLowerCase()}` : ''}</Chip>}
            <HolderChip holder={{ kind: s.holder.kind, names: s.holder.names, ids: s.holder.memberIds }} you={s.holder.memberIds.includes(member.id)} />
            <ClockChip minutesLeft={s.responseMinutesLeft} {...(s.responseTargetMinutes !== null ? { targetMinutes: s.responseTargetMinutes } : {})} {...(promise ? { state: 'committed' as const, label: promise.chip } : {})} />
            {s.heldWorkingMinutes !== null && <span className={styles.held}>held {formatWorkingMinutes(s.heldWorkingMinutes)} of working time</span>}
          </Inline>
          {s.reviewerReason !== null && <ReasonLine>{s.reviewerReason}</ReasonLine>}
          {promise && <p className={styles.started}>{promise.line}</p>}
          {s.couldNotReach !== null && <p className={styles.started}>Couldn&apos;t reach {s.couldNotReach}: no notification got through. You can reassign the review.</p>}
          {s.nudgedAt !== null && <p className={styles.started}>{s.mine ? 'You nudged' : `${first(s.authorName)} nudged`} at {formatMoment(s.nudgedAt)}.</p>}
          {s.answeredBy.length > 0 && s.mine && <p className={styles.started}>{s.answeredBy.join(' and ')} responded in GitLab. Hand back when your changes are in.</p>}
          {started !== null && <p className={styles.started}>{started}</p>}
          {s.snoozedUntil !== null && <p className={styles.started}>Hidden from your queue until {formatMoment(s.snoozedUntil)}. The response clock keeps running.</p>}
          <ReviewActions mr={s} onChanged={() => void changed()} />
          <AuthorActions mr={mr} onChanged={() => void changed()} />
          <Facts items={facts(mr)} />
          <div className={styles.foot}>
            {s.checking ? <span className={styles.held}>Checking…</span> : <LastSeen at={s.lastSeenAt} by={s.lastSeenBy} byHand={s.enteredByHand !== null} />}
            <a className={styles.gitlab} href={s.webUrl} target="_blank" rel="noreferrer">Open in GitLab ↗</a>
          </div>
        </Stack>
      </Card>
      <StepActions mr={mr} onChanged={changed} />
      <Card>
        <CardHeader title="Timeline" />
        <Timeline intervals={mr.timeline} />
      </Card>
    </Stack>
  );
}
