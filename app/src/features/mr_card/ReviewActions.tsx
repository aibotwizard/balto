// The review queue's actions on the MR card (R3; UC-06 step 3, A4, A5, E3; UC-04 E3). Which ones
// are shown is the API's list of allowed actions: nothing here decides who may do what.
import { useState } from 'react';
import { Banner, Button, ButtonAnchor, Inline, Stack, formatMoment } from '../../design_system';
import { api, messageOf, type Schemas } from '../../platform/api';
import { ReviewerSheet, type ReviewerStep } from '../../platform/ReviewerSheet';
import { TakeSheet } from '../../platform/TakeSheet';

export function ReviewActions({ mr, onChanged }: { mr: Schemas['MrSummary']; onChanged: () => void }) {
  const [taking, setTaking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<ReviewerStep>();
  const [note, setNote] = useState<string>();
  const [error, setError] = useState<string>();
  const can = (action: string) => mr.allowedActions.includes(action);
  const look = can('i_reviewed_it') ? 'I reviewed it' : can('check_now') ? 'Check now' : null;
  if (!can('review_in_gitlab') && !can('take') && look === null && note === undefined) return null;

  // "I reviewed it", "Check now" and "Snooze" tell nobody, so they need no sheet (R4).
  const post = async (path: string, done?: (after: Schemas['MergeRequest']) => string) => {
    setBusy(true);
    setError(undefined);
    try {
      const after = await api.post<Schemas['MergeRequest']>(`/merge-requests/${encodeURIComponent(mr.id)}/${path}`);
      if (done) setNote(done(after));
      onChanged();
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack gap={2}>
      {error && <Banner tone="danger">{error}</Banner>}
      {note && <Banner tone="ok">{note}</Banner>}
      <Inline gap={2}>
        {can('review_in_gitlab') && <ButtonAnchor variant="primary" href={mr.webUrl}>Review in GitLab</ButtonAnchor>}
        {can('take') && <Button variant="primary" onClick={() => setTaking(true)}>Take it</Button>}
        {can('commit') && <Button onClick={() => setStep('commit')}>Commit to a time</Button>}
        {can('cant_review') && <Button onClick={() => setStep('cant')}>Can&apos;t review</Button>}
        {can('snooze') && (
          <Button busy={busy} onClick={() => void post('snooze', (after) => `Hidden from your queue until ${after.summary.snoozedUntil ? formatMoment(after.summary.snoozedUntil) : 'your next review window'}. The response clock keeps running.`)}>Snooze</Button>
        )}
        {look !== null && !mr.checking && <Button busy={busy} onClick={() => void post('fresh-look')}>{look}</Button>}
      </Inline>
      <ReviewerSheet
        mr={step ? mr : undefined}
        step={step ?? 'commit'}
        onStep={setStep}
        onClose={() => setStep(undefined)}
        onDone={(done) => {
          setStep(undefined);
          setNote(done);
          onChanged();
        }}
      />
      <TakeSheet
        mr={taking ? mr : undefined}
        onClose={() => setTaking(false)}
        onTaken={() => {
          setTaking(false);
          onChanged();
        }}
      />
    </Stack>
  );
}
