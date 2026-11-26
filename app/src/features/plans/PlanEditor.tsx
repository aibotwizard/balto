// R7 Review plan editor (UC-22, UC-05 A9): the lead answers "Who reviews PAY-123?" in one screen.
// The people offered, the proposal, the limit and every refusal come from the API.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Banner, Button, ButtonLink, Card, Checkbox, Form, PageHeader, RadioGroup, Select, Skeleton, Stack, TextField } from '../../design_system';
import { ApiError, api, messageOf, type Schemas } from '../../platform/api';
import { useMember } from '../../platform/session';
import { MODE_HINT, MODE_LABEL, candidateWords, firstName, namesList, peopleInput, saveLabel, whoIsAsked, type Mode } from './words';
import styles from './Plans.module.css';

type Candidates = Schemas['PartnerCandidates'];
type Plan = Schemas['ReviewPlan'];
type Project = Schemas['Project'];

const MODES: Mode[] = ['sparring', 'pool', 'anyone'];

export function PlanEditor() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const mrId = params.get('mr');
  const { member } = useMember();
  const navigate = useNavigate();

  const [plan, setPlan] = useState<Plan>();
  const [projects, setProjects] = useState<Project[]>();
  const [mr, setMr] = useState<Schemas['MrSummary']>();
  const [general, setGeneral] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<Candidates>();
  const [loadError, setLoadError] = useState<string>();

  const [projectId, setProjectId] = useState('');
  const [jiraKey, setJiraKey] = useState('');
  const [title, setTitle] = useState('');
  const [scope, setScope] = useState<'ticket' | 'merge_request'>('ticket');
  const [mode, setMode] = useState<Mode>('anyone');
  const [selected, setSelected] = useState<string[]>([]);
  const [every, setEvery] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError>();
  const [failure, setFailure] = useState<string>();
  /** The member chose a mode or a person, so no default replaces the choice any more. */
  const touched = useRef(false);

  // What the screen starts from: the plan to change, or the member's projects, the MR it was opened from, and their general sparring partner.
  useEffect(() => {
    const failed = (caught: unknown) => setLoadError(caught instanceof ApiError && caught.status === 404 ? 'You do not have access to this.' : messageOf(caught));
    if (id) {
      api.get<Schemas['ReviewPlanDetail']>(`/review-plans/${encodeURIComponent(id)}`).then(({ plan: loaded }) => {
        setPlan(loaded);
        setProjectId(loaded.projectId);
        setMode(loaded.mode);
        setSelected(loaded.people.filter((p) => p.answer !== 'declined').map((p) => p.memberId));
        setEvery(loaded.everyPartnerReviews);
        touched.current = true;
      }, failed);
      return;
    }
    api.get<Schemas['ProjectList']>('/projects').then(({ projects: all }) => {
      const mine = all.filter((p) => !p.archived && p.memberIds.includes(member.id));
      setProjects(mine);
      setProjectId((current) => current || (mine[0]?.id ?? ''));
    }, failed);
    api.get<Schemas['GeneralPartner']>('/general-partner').then((g) => setGeneral(g.partner?.answer === 'accepted' ? g.partner.memberId : null), () => undefined);
    if (mrId) {
      api.get<Schemas['MergeRequest']>(`/merge-requests/${encodeURIComponent(mrId)}`).then(({ summary }) => {
        setMr(summary);
        setProjectId(summary.projectId);
        setJiraKey(summary.jiraKey ?? '');
        if (summary.jiraKey === null) setScope('merge_request');
      }, failed);
    }
  }, [id, mrId, member.id]);

  useEffect(() => {
    if (!projectId) return;
    setCandidates(undefined);
    let current = true;
    api.get<Candidates>(`/review-plans/candidates?projectId=${encodeURIComponent(projectId)}`).then(
      (loaded) => {
        if (!current) return;
        setCandidates(loaded);
        if (touched.current) {
          // Another project has other people: keep only those who are in it.
          if (!id) setSelected((before) => before.filter((memberId) => loaded.candidates.some((c) => c.memberId === memberId)));
          return;
        }
        // UC-22 A11: Sparring with the general sparring partner when the member has one, otherwise Anyone.
        const partner = loaded.candidates.find((c) => c.memberId === general);
        setMode(partner ? 'sparring' : 'anyone');
        setSelected(partner ? [partner.memberId] : []);
      },
      (caught: unknown) => current && setLoadError(messageOf(caught)),
    );
    return () => {
      current = false;
    };
  }, [projectId, general, id]);

  const people = candidates?.candidates ?? [];
  const chosen = mode === 'anyone' ? [] : people.filter((c) => selected.includes(c.memberId));
  const names = chosen.map((c) => firstName(c.name));
  const project = plan ? { id: plan.projectId, name: plan.projectName } : projects?.find((p) => p.id === projectId);
  const label = plan?.label ?? (scope === 'merge_request' && mr ? mr.reference : jiraKey.trim() || title.trim());
  const heading = label ? `Who reviews ${label}?` : 'New review plan';
  const back = plan ? `/plans/${plan.id}` : mr ? `/mr/${mr.id}` : '/plans';
  const complete = mode === 'anyone' || (mode === 'pool' ? chosen.length >= 2 : chosen.length >= 1);
  const fieldError = (field: string) => (error?.field === field ? { error: error.message } : {});

  const chooseMode = (next: string) => {
    touched.current = true;
    setMode(next as Mode);
    // UC-22 step 3: Balto's proposal is ticked first; the lead can change it.
    if (next === 'sparring' && selected.length === 0) setSelected(people.filter((c) => c.proposed).map((c) => c.memberId));
  };
  const tick = (memberId: string, on: boolean) => {
    touched.current = true;
    setSelected((before) => (on ? [...before.filter((m) => m !== memberId), memberId] : before.filter((m) => m !== memberId)));
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(undefined);
    setFailure(undefined);
    try {
      const everyPartnerReviews = mode === 'sparring' && every;
      if (plan) {
        // Who stands in for whom stays as it was for the people who stay (UC-22 A4).
        const kept = peopleInput(plan.people).filter((p) => chosen.some((c) => c.memberId === p.memberId));
        const added = chosen.filter((c) => !kept.some((p) => p.memberId === c.memberId)).map((c) => ({ memberId: c.memberId }));
        await api.put(`/review-plans/${plan.id}`, { mode, everyPartnerReviews, people: mode === 'sparring' ? [...kept, ...added] : chosen.map((c) => ({ memberId: c.memberId })) } satisfies Schemas['ReviewPlanChange']);
        navigate(`/plans/${plan.id}`, { state: { note: 'Saved. The change applies to MRs not yet under review.' } });
        return;
      }
      const forOneMr = scope === 'merge_request' && mr !== undefined;
      const saved = await api.post<Schemas['ReviewPlanSaved']>('/review-plans', {
        projectId,
        jiraKey: forOneMr ? null : jiraKey.trim() || null,
        title: forOneMr || jiraKey.trim() ? null : title.trim() || null,
        mergeRequestId: forOneMr ? mr.id : null,
        mode,
        everyPartnerReviews,
        people: chosen.map((c) => ({ memberId: c.memberId })),
      } satisfies Schemas['ReviewPlanInput']);
      // UC-22 E2: the ticket already had a plan, so that plan opens and nothing changed.
      navigate(`/plans/${saved.plan.plan.id}`, saved.created ? { state: { note: mode === 'sparring' ? `${namesList(names)} ${names.length === 1 ? 'was' : 'were'} asked.` : 'Saved.' } } : { state: { note: `${saved.plan.plan.label} already has a review plan. Nothing was changed.` } });
    } catch (caught) {
      if (caught instanceof ApiError && caught.field) setError(caught);
      else setFailure(messageOf(caught));
    } finally {
      setBusy(false);
    }
  };

  if (loadError) {
    return (
      <Stack gap={4}>
        <PageHeader title="Review plan" back="/plans" />
        <Banner tone="danger">{loadError}</Banner>
      </Stack>
    );
  }
  if ((id && !plan) || (!id && projects === undefined) || (mrId && !mr)) {
    return (
      <Stack gap={4}>
        <PageHeader title="Review plan" back="/plans" />
        <Skeleton lines={5} />
      </Stack>
    );
  }
  // UC-22 E2: only the lead or an admin changes a plan; an ended plan is history.
  if (plan && !plan.canEdit) {
    return (
      <Stack gap={4}>
        <PageHeader title={heading} back={back} />
        <Banner tone="info" action={<ButtonLink size="sm" variant="secondary" to={back}>Open the plan</ButtonLink>}>
          {plan.status === 'ended' ? 'This plan has ended. It stays as history.' : `${firstName(plan.lead.name)} leads this plan. Only ${firstName(plan.lead.name)} or an admin can change it.`}
        </Banner>
      </Stack>
    );
  }
  if (!plan && projects?.length === 0) {
    return (
      <Stack gap={4}>
        <PageHeader title="New review plan" back="/plans" />
        <Banner tone="info" action={<ButtonLink size="sm" variant="secondary" to="/projects">Projects</ButtonLink>}>You are not allocated to a project yet, so there is no ticket to plan.</Banner>
      </Stack>
    );
  }

  return (
    <Stack gap={4}>
      <PageHeader title={heading} back={back} />
      <Form onSubmit={save}>
        <Stack gap={4}>
          {failure && <Banner tone="danger">{failure}</Banner>}
          {plan && <Banner tone="info">The change applies to MRs not yet under review. New partners see the ticket&apos;s earlier MRs.</Banner>}

          {plan ? (
            <p className={styles.note}>{plan.projectName} · led by {plan.lead.memberId === member.id ? 'you' : plan.lead.name}</p>
          ) : (
            <Card>
              <Stack gap={3}>
                {mr ? (
                  <p className={styles.note}>{mr.projectName} · {mr.reference} {mr.title}</p>
                ) : (
                  <Select label="Project" name="projectId" value={projectId} onChange={(e) => setProjectId(e.target.value)} {...fieldError('projectId')}>
                    {(projects ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </Select>
                )}
                {mr && mr.jiraKey !== null && (
                  <RadioGroup
                    label="Plan for"
                    name="scope"
                    value={scope}
                    onChange={(value) => setScope(value as 'ticket' | 'merge_request')}
                    options={[
                      { value: 'ticket', label: `The whole ticket ${mr.jiraKey}`, hint: 'Every MR of the ticket follows the plan.' },
                      { value: 'merge_request', label: `This MR only, ${mr.reference}` },
                    ]}
                  />
                )}
                {!mr && (
                  <>
                    <TextField label="Jira key" name="jiraKey" value={jiraKey} onChange={(e) => { setJiraKey(e.target.value); setError(undefined); }} placeholder="PAY-123" autoCapitalize="characters" {...fieldError('jiraKey')} />
                    {jiraKey.trim() === '' && (
                      <TextField label="Or a title, for work without a ticket" name="title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} hint="You attach its MRs to the plan yourself." {...fieldError('title')} />
                    )}
                  </>
                )}
                {mr && mr.jiraKey === null && <p className={styles.note}>This MR has no Jira key, so the plan is for this MR only.</p>}
              </Stack>
            </Card>
          )}

          <RadioGroup label="Mode" hideLabel name="mode" value={mode} onChange={chooseMode} options={MODES.map((m) => ({ value: m, label: MODE_LABEL[m], hint: MODE_HINT[m] }))} />

          {candidates === undefined ? (
            <Skeleton lines={3} />
          ) : people.length === 0 ? (
            // UC-22 E5
            <Banner tone="warn" action={<ButtonLink size="sm" variant="secondary" to="/projects">Open Projects</ButtonLink>}>
              Nobody else is allocated to {project?.name ?? 'this project'}. No plan can be made.
            </Banner>
          ) : mode !== 'anyone' ? (
            <fieldset className={styles.people}>
              <legend>{mode === 'sparring' ? 'Sparring partners' : 'People in the pool'}</legend>
              {people.map((c) => (
                <div key={c.memberId}>
                  <Checkbox label={`${c.name} · ${candidateWords(c)}`} checked={selected.includes(c.memberId)} onChange={(e) => tick(c.memberId, e.target.checked)} />
                  {/* UC-22 E1: at the limit they are not proposed. The lead may still ask. */}
                  {mode === 'sparring' && c.atLimit && selected.includes(c.memberId) && (
                    <p className={styles.note}>{firstName(c.name)} is already partner on {c.ticketCount} {c.ticketCount === 1 ? 'ticket' : 'tickets'}, the team&apos;s limit of {candidates.limit}. {firstName(c.name)} decides.</p>
                  )}
                </div>
              ))}
            </fieldset>
          ) : null}

          {mode === 'sparring' && people.length > 0 && <Checkbox label="Every partner reviews each MR" checked={every} onChange={(e) => setEvery(e.target.checked)} />}

          {people.length > 0 && (
            <>
              <p className={styles.note}>{whoIsAsked(mode, names)}</p>
              <div>
                <Button type="submit" variant="primary" busy={busy} disabled={!complete || (!plan && !mr && jiraKey.trim() === '' && title.trim() === '')}>
                  {plan && mode === 'sparring' ? 'Save the partners' : saveLabel(mode, names)}
                </Button>
              </div>
            </>
          )}
        </Stack>
      </Form>
    </Stack>
  );
}
