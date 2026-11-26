// R6 Review plans (UC-22): the tickets a member leads and those they review as sparring partner,
// with the requests asked of them. Pool membership is not listed: the API leaves it out.
import { useState } from 'react';
import { Banner, Button, ButtonLink, Card, CardHeader, Chip, EmptyState, IconWarning, Inline, List, ListItem, Stack, Tabs, formatDay } from '../../design_system';
import { api, messageOf, type Schemas } from '../../platform/api';
import { Screen } from '../../platform/Screen';
import { useLive } from '../../platform/live';
import { firstName, planSummary, planWarning } from './words';
import styles from './Plans.module.css';

type Plan = Schemas['ReviewPlan'];

const waitsForMe = (plan: Plan): boolean => plan.myRole === 'partner' && (plan.myAnswer === 'asked' || plan.myAnswer === 'no_answer');
const mrCount = (n: number): string => `${n} open ${n === 1 ? 'MR' : 'MRs'}`;

function PlanRows({ plans }: { plans: Plan[] }) {
  return (
    <List>
      {plans.map((plan) => {
        const warning = planWarning(plan);
        return (
          <ListItem key={plan.id} to={`/plans/${plan.id}`}>
            <strong>{plan.label}</strong>
            <div className={styles.quiet}>{planSummary(plan)}</div>
            <div className={styles.quiet}>
              {plan.status === 'ended' ? `Ended ${plan.endedAt ? formatDay(plan.endedAt) : ''}` : mrCount(plan.openMrs)}
            </div>
            {warning && <Chip tone="warn" icon={<IconWarning size={14} />}>{warning}</Chip>}
          </ListItem>
        );
      })}
    </List>
  );
}

export function Plans({ view }: { view: 'lead' | 'spar' }) {
  const live = useLive<Schemas['ReviewPlanList']>('/review-plans');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState<string>();

  const answer = async (key: string, send: () => Promise<unknown>) => {
    setBusy(key);
    setError(undefined);
    try {
      await send();
      await live.reload();
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setBusy(undefined);
    }
  };

  return (
    <Screen live={live} title="Review plans" subtitle="Who reviews each of your tickets" actions={<ButtonLink to="/plans/new" variant="primary">New review plan</ButtonLink>}>
      {({ plans, generalRequests }) => {
        const active = plans.filter((p) => p.status === 'active');
        const lead = active.filter((p) => p.myRole === 'lead');
        const asked = active.filter(waitsForMe);
        const spar = active.filter((p) => p.myRole === 'partner' && !waitsForMe(p));
        const ended = plans.filter((p) => p.status === 'ended');
        return (
          <Stack gap={4}>
            <Tabs label="Review plans" tabs={[{ to: '/plans', label: 'I lead', count: lead.length }, { to: '/plans/sparring', label: 'I spar on', count: spar.length }]} />
            {error && <Banner tone="danger">{error}</Banner>}

            {(asked.length > 0 || generalRequests.length > 0) && (
              <Card flush aria-label="Asked of you">
                <CardHeader title="Asked of you" count={asked.length + generalRequests.length} />
                <List card={false}>
                  {asked.map((plan) => (
                    <ListItem key={plan.id}>
                      <strong>{firstName(plan.lead.name)} asks you to spar on {plan.label}</strong>
                      <div className={styles.quiet}>{plan.projectName} · {mrCount(plan.openMrs)}</div>
                      <Inline gap={2} className={styles.answer}>
                        <Button size="sm" variant="primary" busy={busy === plan.id} onClick={() => void answer(plan.id, () => api.post(`/review-plans/${plan.id}/answer`, { accept: true }))}>Accept</Button>
                        <Button size="sm" variant="secondary" onClick={() => void answer(plan.id, () => api.post(`/review-plans/${plan.id}/answer`, { accept: false }))}>Decline</Button>
                        <ButtonLink size="sm" variant="quiet" to={`/plans/${plan.id}`}>Open the plan</ButtonLink>
                      </Inline>
                    </ListItem>
                  ))}
                  {generalRequests.map((request) => (
                    <ListItem key={request.memberId}>
                      <strong>{firstName(request.name)} asks you to be their general sparring partner</strong>
                      <div className={styles.quiet}>You review {firstName(request.name)}&apos;s tickets that have no review plan. You accept once.</div>
                      <Inline gap={2} className={styles.answer}>
                        <Button size="sm" variant="primary" busy={busy === request.memberId} onClick={() => void answer(request.memberId, () => api.post('/general-partner/answer', { memberId: request.memberId, accept: true }))}>Accept</Button>
                        <Button size="sm" variant="secondary" onClick={() => void answer(request.memberId, () => api.post('/general-partner/answer', { memberId: request.memberId, accept: false }))}>Decline</Button>
                      </Inline>
                    </ListItem>
                  ))}
                </List>
              </Card>
            )}

            {view === 'lead' ? (
              lead.length === 0 ? (
                <EmptyState title="No review plans" action={<ButtonLink to="/plans/new" variant="primary">New review plan</ButtonLink>}>
                  Without one, each MR goes to the next developer. Make a plan for a bigger task.
                </EmptyState>
              ) : (
                <PlanRows plans={lead} />
              )
            ) : spar.length === 0 ? (
              <EmptyState title={asked.length > 0 ? 'You have not accepted a request yet' : 'Nobody has asked you to be a sparring partner'} />
            ) : (
              <PlanRows plans={spar} />
            )}

            {ended.length > 0 && (
              <details className={styles.ended}>
                <summary>Ended <span className={styles.quiet}>{ended.length}</span></summary>
                <PlanRows plans={ended} />
              </details>
            )}
          </Stack>
        );
      }}
    </Screen>
  );
}
