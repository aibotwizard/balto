// UC-26 step 4: record an MR's steps by hand, as they happen in GitLab. The API lists in
// `allowedActions` which steps fit the MR now; this shows those and nothing else.
import { useState, type FormEvent } from 'react';
import { Banner, Button, Card, CardHeader, Checkbox, Form, Inline, Select, Sheet, Stack, TextField } from '../../design_system';
import { ApiError, api, messageOf, type Schemas } from '../../platform/api';
import { useLive } from '../../platform/live';
import { useMember } from '../../platform/session';

type Step = Schemas['MrStep']['step'];

const LABELS: Record<Step, string> = {
  mark_ready: 'Ready',
  mark_draft: 'Back to draft',
  request_review: 'Review requested',
  changes_requested: 'Changes requested',
  approved: 'Approved',
  hand_back: 'Changes pushed, review again',
  merged: 'Merged',
  closed: 'Closed',
  reopened: 'Reopened',
  set_title: 'Change the title',
  set_jira_key: 'Set the Jira key',
};

/** Steps that need a choice open a sheet; the others are recorded at once. */
const NEEDS_INPUT: Step[] = ['request_review', 'changes_requested', 'approved', 'set_title', 'set_jira_key'];
const DETAILS: Step[] = ['set_title', 'set_jira_key'];

export type StepActionsProps = { mr: Schemas['MergeRequest']; onChanged(): Promise<void> };

export function StepActions({ mr, onChanged }: StepActionsProps) {
  const { member } = useMember();
  const members = useLive<Schemas['MemberList']>('/members');
  const steps = mr.summary.allowedActions.filter((a) => a.startsWith('step:')).map((a) => a.slice('step:'.length) as Step);
  const [open, setOpen] = useState<Step>();
  const [busy, setBusy] = useState<Step>();
  const [failure, setFailure] = useState<string>();
  const [error, setError] = useState<ApiError>();
  const [reviewerIds, setReviewerIds] = useState<string[]>([]);
  const [reviewerId, setReviewerId] = useState(member.id);
  const [text, setText] = useState('');

  if (!mr.summary.enteredByHand) return null;
  const active = members.data?.members.filter((m) => m.status === 'active') ?? [];

  const record = async (body: Schemas['MrStep']) => {
    setBusy(body.step);
    setFailure(undefined);
    setError(undefined);
    try {
      await api.post(`/merge-requests/${mr.summary.id}/steps`, body);
      setOpen(undefined);
      await onChanged();
    } catch (caught) {
      if (caught instanceof ApiError && caught.field && open) setError(caught);
      else setFailure(messageOf(caught));
    } finally {
      setBusy(undefined);
    }
  };

  const start = (step: Step) => {
    if (!NEEDS_INPUT.includes(step)) return void record({ step });
    setError(undefined);
    setReviewerIds([]);
    setReviewerId(member.id);
    setText(step === 'set_title' ? mr.summary.title : step === 'set_jira_key' ? (mr.summary.jiraKey ?? '') : '');
    setOpen(step);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!open) return;
    if (open === 'request_review') void record({ step: open, reviewerIds });
    else if (open === 'approved' || open === 'changes_requested') void record({ step: open, reviewerId });
    else if (open === 'set_title') void record({ step: open, title: text });
    else if (open === 'set_jira_key') void record({ step: open, jiraKey: text.trim() === '' ? null : text });
  };

  const fieldError = error ? { error: error.message } : {};
  const moves = steps.filter((s) => !DETAILS.includes(s));
  const details = steps.filter((s) => DETAILS.includes(s));

  return (
    <Card>
      <CardHeader title="Record what happened in GitLab" />
      <Stack gap={3}>
        <p>Entered by hand by {mr.summary.enteredByHand}. Nothing you record here is sent to GitLab.</p>
        {failure && <Banner tone="danger">{failure}</Banner>}
        {moves.length > 0 && (
          <Inline gap={2}>
            {moves.map((step) => (
              <Button key={step} size="sm" variant={step === 'merged' || step === 'approved' ? 'primary' : 'secondary'} busy={busy === step} onClick={() => start(step)}>
                {LABELS[step]}
              </Button>
            ))}
          </Inline>
        )}
        {details.length > 0 && (
          <Inline gap={2}>
            {details.map((step) => (
              <Button key={step} size="sm" variant="quiet" onClick={() => start(step)}>{LABELS[step]}</Button>
            ))}
          </Inline>
        )}
      </Stack>
      <Sheet
        open={open !== undefined}
        onClose={() => setOpen(undefined)}
        title={open ? LABELS[open] : ''}
        footer={
          <>
            <Button variant="quiet" onClick={() => setOpen(undefined)}>Cancel</Button>
            <Button type="submit" form="record-step" variant="primary" busy={busy !== undefined}>Record</Button>
          </>
        }
      >
        <Form id="record-step" onSubmit={submit}>
          <Stack gap={3}>
            {open === 'request_review' && (
              <Stack gap={2}>
                <p>Who was asked to review?</p>
                {active.map((m) => (
                  <Checkbox
                    key={m.id}
                    label={`${m.firstName} ${m.lastName}`}
                    checked={reviewerIds.includes(m.id)}
                    onChange={(e) => setReviewerIds((ids) => (e.target.checked ? [...ids, m.id] : ids.filter((id) => id !== m.id)))}
                  />
                ))}
                {error && <Banner tone="danger">{error.message}</Banner>}
              </Stack>
            )}
            {(open === 'approved' || open === 'changes_requested') && (
              <Select label="Reviewer" name="reviewerId" value={reviewerId} onChange={(e) => setReviewerId(e.target.value)} {...fieldError}>
                {active.map((m) => (
                  <option key={m.id} value={m.id}>{m.id === member.id ? `${m.firstName} ${m.lastName} (you)` : `${m.firstName} ${m.lastName}`}</option>
                ))}
              </Select>
            )}
            {open === 'set_title' && <TextField label="Title" name="title" value={text} onChange={(e) => setText(e.target.value)} {...fieldError} />}
            {open === 'set_jira_key' && (
              <TextField label="Jira key" name="jiraKey" value={text} onChange={(e) => setText(e.target.value)} placeholder="PAY-123" hint="Leave empty to remove it." {...fieldError} />
            )}
          </Stack>
        </Form>
      </Sheet>
    </Card>
  );
}
