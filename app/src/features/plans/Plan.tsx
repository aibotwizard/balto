// R8 Review plan (UC-22): one ticket's plan, its people with their answers, and the ticket's MRs.
// It shows who reviewed which MR and never how long anyone took (constitution: no speed numbers).
import { useEffect, useState, type FormEvent } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { Avatar, Banner, Button, ButtonLink, Card, CardHeader, Chip, Form, Inline, List, ListItem, MrRow, Select, Sheet, Stack, TextField, formatDay, stateLabel } from '../../design_system';
import { api, messageOf, type Schemas } from '../../platform/api';
import { Screen } from '../../platform/Screen';
import { useLive } from '../../platform/live';
import { useMember } from '../../platform/session';
import { MODE_LABEL, answerWords, bernDate, firstName, namesList, peopleInput } from './words';
import styles from './Plans.module.css';

type Detail = Schemas['ReviewPlanDetail'];
type Plan = Schemas['ReviewPlan'];
type Person = Plan['people'][number];
type Candidate = Schemas['PartnerCandidates']['candidates'][number];
type Mr = Schemas['MrSummary'];

/** What the mode means for the ticket's MRs, in one line under the people. */
function modeLine(plan: Plan): string {
  if (plan.mode === 'anyone') return 'Each MR goes to the next developer.';
  if (plan.mode === 'pool') return 'Balto picks one of them for each MR.';
  if (plan.everyPartnerReviews) return 'Every partner reviews each MR.';
  return plan.people.length > 1 ? 'One of them reviews each MR.' : 'Reviews every MR of this ticket.';
}

/** UC-22 A4: the lead names who covers a partner who is off, and until when. */
function StandInSheet({ plan, open, onClose, onSaved }: { plan: Plan; open: boolean; onClose(): void; onSaved(): Promise<void> }) {
  const off = plan.people.filter((p) => p.offUntil !== null && p.standInForName === null);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [covered, setCovered] = useState('');
  const [standIn, setStandIn] = useState('');
  const [until, setUntil] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    const first = off[0];
    setCovered(first?.memberId ?? '');
    setUntil(first?.offUntil ? bernDate(first.offUntil) : '');
    setError(undefined);
    api.get<Schemas['PartnerCandidates']>(`/review-plans/candidates?projectId=${encodeURIComponent(plan.projectId)}`).then(
      (loaded) => {
        const free = loaded.candidates.filter((c) => !plan.people.some((p) => p.memberId === c.memberId) && c.memberId !== plan.lead.memberId);
        setCandidates(free);
        setStandIn((free.find((c) => c.proposed) ?? free[0])?.memberId ?? '');
      },
      (caught: unknown) => setError(messageOf(caught)),
    );
    // Only when the sheet opens: the plan's people do not change while it is open.
  }, [open, plan.id]);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      await api.put(`/review-plans/${plan.id}`, {
        mode: plan.mode,
        everyPartnerReviews: plan.everyPartnerReviews,
        people: [...peopleInput(plan.people), { memberId: standIn, standInFor: covered, standInUntil: until }],
      } satisfies Schemas['ReviewPlanChange']);
      await onSaved();
      onClose();
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Name a stand-in"
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>Cancel</Button>
          <Button type="submit" form="stand-in" variant="primary" busy={busy} disabled={!standIn || !covered || !until}>Ask the stand-in</Button>
        </>
      }
    >
      <Form id="stand-in" onSubmit={save}>
        <Stack gap={3}>
          {error && <Banner tone="danger">{error}</Banner>}
          <Select label="Stands in for" value={covered} onChange={(e) => { setCovered(e.target.value); const p = off.find((o) => o.memberId === e.target.value); setUntil(p?.offUntil ? bernDate(p.offUntil) : ''); }}>
            {off.map((p) => <option key={p.memberId} value={p.memberId}>{p.name}</option>)}
          </Select>
          {candidates.length === 0 ? (
            <p className={styles.note}>Nobody else is allocated to {plan.projectName}.</p>
          ) : (
            <Select label="Stand-in" value={standIn} onChange={(e) => setStandIn(e.target.value)}>
              {candidates.map((c) => <option key={c.memberId} value={c.memberId}>{c.name}</option>)}
            </Select>
          )}
          <TextField label="Until" type="date" value={until} onChange={(e) => setUntil(e.target.value)} hint="The last day of the stand-in." />
          <p className={styles.note}>The stand-in is asked once, like a partner. The plan keeps its people.</p>
        </Stack>
      </Form>
    </Sheet>
  );
}

/** UC-22 step 5: the lead attaches one of their open MRs of the project. The API refuses an MR that is not the lead's. */
function AttachSheet({ detail, open, onClose, onSaved }: { detail: Detail; open: boolean; onClose(): void; onSaved(): Promise<void> }) {
  const { plan } = detail;
  const [mrs, setMrs] = useState<Mr[]>();
  const [chosen, setChosen] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(undefined);
    setMrs(undefined);
    api.get<Schemas['Home']>(`/home?projects=${encodeURIComponent(plan.projectId)}`).then(
      (home) => {
        const others = [...home.open, ...home.drafts].filter((mr) => mr.projectId === plan.projectId && !detail.open.some((o) => o.id === mr.id));
        setMrs(others);
        setChosen(others[0]?.id ?? '');
      },
      (caught: unknown) => setError(messageOf(caught)),
    );
  }, [open, plan.id]);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      await api.put(`/merge-requests/${chosen}/review-plan`, { planId: plan.id } satisfies Schemas['MrPlanInput']);
      await onSaved();
      onClose();
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Attach an MR"
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>Cancel</Button>
          <Button type="submit" form="attach-mr" variant="primary" busy={busy} disabled={!chosen}>Attach</Button>
        </>
      }
    >
      <Form id="attach-mr" onSubmit={save}>
        <Stack gap={3}>
          {error && <Banner tone="danger">{error}</Banner>}
          {mrs !== undefined && mrs.length === 0 ? (
            <p className={styles.note}>No other open MR in {plan.projectName}.</p>
          ) : (
            <Select label={`Open MR in ${plan.projectName}`} value={chosen} onChange={(e) => setChosen(e.target.value)} hint="An MR with this ticket's Jira key is in the plan by itself. Attach one that has no key.">
              {(mrs ?? []).map((mr) => <option key={mr.id} value={mr.id}>{mr.reference} {mr.title} · {mr.authorName}</option>)}
            </Select>
          )}
        </Stack>
      </Form>
    </Sheet>
  );
}

export function PlanScreen() {
  const { id = '' } = useParams();
  const { member } = useMember();
  const location = useLocation();
  const note = (location.state as { note?: string } | null)?.note;
  const live = useLive<Detail>(`/review-plans/${encodeURIComponent(id)}`);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState<'end' | 'step_down' | 'stand_in' | 'attach'>();

  const act = async (send: () => Promise<unknown>) => {
    setBusy(true);
    setError(undefined);
    try {
      await send();
      await live.reload();
      setSheet(undefined);
    } catch (caught) {
      setError(messageOf(caught));
      setSheet(undefined);
    } finally {
      setBusy(false);
    }
  };
  const plan = live.data?.plan;

  return (
    <Screen
      live={live}
      title={plan?.label ?? 'Review plan'}
      back="/plans"
      {...(plan ? { subtitle: `${plan.projectName} · led by ${plan.lead.memberId === member.id ? 'you' : plan.lead.name}${plan.scope === 'merge_request' ? ' · for this MR only' : ''}` } : {})}
      actions={plan?.canEdit ? <ButtonLink to={`/plans/${plan.id}/edit`} variant="secondary">Change</ButtonLink> : undefined}
    >
      {(detail) => {
        const p = detail.plan;
        const active = p.status === 'active';
        const lead = firstName(p.lead.name);
        const mine = p.myRole === 'partner';
        const unanswered = p.people.filter((person) => person.answer === 'declined' || person.answer === 'no_answer');
        const off = p.people.filter((person) => person.offUntil !== null && person.standInForName === null);
        const personName = (person: Person) => (person.memberId === member.id ? 'You' : person.name);
        const said = (person: Person) => `${firstName(person.name)} ${person.answer === 'declined' ? 'declined' : 'has not answered'}`;
        return (
          <Stack gap={4}>
            {note && <Banner tone="info">{note}</Banner>}
            {error && <Banner tone="danger">{error}</Banner>}
            {!active && <Banner tone="info" title={`Ended ${p.endedAt ? formatDay(p.endedAt) : ''}`}>This plan is kept as history and cannot be changed.</Banner>}

            {active && mine && (p.myAnswer === 'asked' || p.myAnswer === 'no_answer') && (
              <Banner
                tone="info"
                title={`${lead} asks you to spar on ${p.label}`}
                action={
                  <Inline gap={2}>
                    <Button size="sm" variant="primary" busy={busy} onClick={() => void act(() => api.post(`/review-plans/${p.id}/answer`, { accept: true }))}>Accept</Button>
                    <Button size="sm" variant="secondary" onClick={() => void act(() => api.post(`/review-plans/${p.id}/answer`, { accept: false }))}>Decline</Button>
                  </Inline>
                }
              >
                You would review {p.everyPartnerReviews || p.people.length === 1 ? 'every MR' : 'MRs'} of this ticket.
              </Banner>
            )}

            {active && unanswered.length > 0 && p.assignedAs === 'anyone' && (
              <Banner
                tone="warn"
                title={`${unanswered.map(said).join('. ')}.${p.proposedNext ? ` Balto proposes ${firstName(p.proposedNext.name)}.` : ''}`}
                action={
                  p.canEdit ? (
                    <Inline gap={2}>
                      {p.proposedNext && (
                        <Button
                          size="sm"
                          variant="primary"
                          busy={busy}
                          onClick={() => void act(() => api.put(`/review-plans/${p.id}`, {
                            mode: p.mode,
                            everyPartnerReviews: p.everyPartnerReviews,
                            people: [...peopleInput(p.people.filter((person) => person.answer !== 'declined')), { memberId: p.proposedNext?.memberId ?? '' }],
                          } satisfies Schemas['ReviewPlanChange']))}
                        >
                          Ask {firstName(p.proposedNext.name)}
                        </Button>
                      )}
                      <ButtonLink size="sm" variant="secondary" to={`/plans/${p.id}/edit`}>Pick someone else</ButtonLink>
                    </Inline>
                  ) : undefined
                }
              >
                Until someone accepts, MRs are assigned as in Anyone.
              </Banner>
            )}
            {active && p.mode !== 'anyone' && p.assignedAs === 'anyone' && unanswered.length === 0 && (
              <Banner tone="info">
                {p.mode === 'pool' || p.people.length === 0
                  ? `MRs are assigned as in Anyone until ${p.canEdit ? 'you repair' : `${lead} repairs`} the plan.`
                  : `Until ${namesList(p.people.filter((person) => person.answer === 'asked').map((person) => firstName(person.name))) || 'someone'} accepts, MRs are assigned as in Anyone.`}
              </Banner>
            )}
            {p.removed.map((removed) => (
              <Banner key={`${removed.name}${removed.at}`} tone="warn">{firstName(removed.name)} is no longer in {p.projectName} and was taken out of this plan.</Banner>
            ))}
            {active && off.map((person) => (
              <Banner
                key={person.memberId}
                tone="info"
                action={p.canEdit && p.mode === 'sparring' ? <Button size="sm" variant="secondary" onClick={() => setSheet('stand_in')}>Name a stand-in</Button> : undefined}
              >
                {firstName(person.name)} is off until {formatDay(person.offUntil ?? '')}.{p.mode === 'sparring' && p.people.length === 1 ? ' Single MRs go to a stand-in.' : ''}
              </Banner>
            ))}

            <Card flush aria-label="Who reviews">
              <CardHeader title={MODE_LABEL[p.mode]} />
              {p.people.length > 0 && (
                <List card={false}>
                  {p.people.map((person) => (
                    <ListItem key={person.memberId} leading={<Avatar name={person.name} id={person.memberId} size="md" />}>
                      <strong>{personName(person)}</strong>
                      {answerWords(person) && <div className={styles.quiet}>{answerWords(person)}</div>}
                    </ListItem>
                  ))}
                </List>
              )}
              <List card={false}><ListItem><span className={styles.quiet}>{modeLine(p)}</span></ListItem></List>
            </Card>

            {active && (
              <Card flush>
                <CardHeader title="Open" count={detail.open.length} />
                {detail.open.length === 0 ? (
                  <List card={false}><ListItem><span className={styles.quiet}>No open MR of this ticket yet. The next one follows this plan.</span></ListItem></List>
                ) : (
                  <List card={false}>
                    {detail.open.map((mr) => (
                      <MrRow
                        key={mr.id}
                        to={`/mr/${mr.id}`}
                        title={mr.title}
                        reference={mr.reference}
                        project={mr.projectName}
                        author={mr.authorName}
                        holder={{ kind: mr.holder.kind, names: mr.holder.names, ids: mr.holder.memberIds }}
                        you={mr.holder.memberIds.includes(member.id)}
                        status={stateLabel(mr.state)}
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
                )}
              </Card>
            )}

            {detail.merged.length > 0 && (
              <Card flush>
                <CardHeader title="Merged or closed" count={detail.merged.length} />
                <List card={false}>
                  {detail.merged.map((mr) => (
                    <ListItem key={mr.id} to={`/mr/${mr.id}`}>
                      <strong>{mr.reference} {mr.title}</strong>
                      <div className={styles.quiet}>
                        {mr.state === 'closed' ? <Chip>Closed</Chip> : null}
                        {mr.reviewers.length > 0 ? `Reviewed by ${namesList(mr.reviewers.map(firstName))}` : 'No reviewer recorded'}
                      </div>
                    </ListItem>
                  ))}
                </List>
              </Card>
            )}

            {active && (p.canEdit || (mine && p.myAnswer === 'accepted')) && (
              <Inline gap={2}>
                {p.canEdit && p.scope === 'ticket' && <Button variant="secondary" onClick={() => setSheet('attach')}>Attach an MR</Button>}
                {mine && p.myAnswer === 'accepted' && <Button variant="secondary" onClick={() => setSheet('step_down')}>Step down</Button>}
                {p.canEdit && <Button variant="danger" onClick={() => setSheet('end')}>End the plan</Button>}
              </Inline>
            )}

            <Sheet
              open={sheet === 'end'}
              onClose={() => setSheet(undefined)}
              title={`End the plan of ${p.label}?`}
              footer={
                <>
                  <Button variant="quiet" onClick={() => setSheet(undefined)}>Cancel</Button>
                  <Button variant="danger" busy={busy} onClick={() => void act(() => api.post(`/review-plans/${p.id}/end`))}>End the plan</Button>
                </>
              }
            >
              <p>The plan and its MRs stay as history. MRs opened from now on go to the next developer.</p>
            </Sheet>
            <Sheet
              open={sheet === 'step_down'}
              onClose={() => setSheet(undefined)}
              title={`Step down from ${p.label}?`}
              footer={
                <>
                  <Button variant="quiet" onClick={() => setSheet(undefined)}>Cancel</Button>
                  <Button variant="danger" busy={busy} onClick={() => void act(() => api.post(`/review-plans/${p.id}/answer`, { accept: false }))}>Step down</Button>
                </>
              }
            >
              <p>{lead} sees it in the plan. MRs you hold now stay with you.</p>
            </Sheet>
            <StandInSheet plan={p} open={sheet === 'stand_in'} onClose={() => setSheet(undefined)} onSaved={live.reload} />
            <AttachSheet detail={detail} open={sheet === 'attach'} onClose={() => setSheet(undefined)} onSaved={live.reload} />
          </Stack>
        );
      }}
    </Screen>
  );
}
