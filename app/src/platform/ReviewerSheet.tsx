// The reviewer's sheets (R4; UC-07): "Commit to a time" and "Can't review", and from a row of the
// queue a first step that lists every action the API allows. What can be chosen (the times, the
// people, whether the MR may be returned) is the API's answer; the sheet shows it and decides
// nothing. A sheet never opens another sheet: the second step replaces the first.
import { useEffect, useState } from 'react';
import { Banner, Button, RadioGroup, Sheet, Skeleton, Stack, formatMoment } from '../design_system';
import { api, messageOf, type Schemas } from './api';
import { cantReviewNotes, commitChoiceLabel, notEligibleWords, personLine, type HandOffReason } from './queue_words';

export type ReviewerStep = 'menu' | 'commit' | 'cant';
type Mr = Schemas['MrSummary'];
type Options = Schemas['ReviewOptions'];

const RETURN = '__return';
const first = (name: string): string => name.trim().split(/\s+/)[0] ?? name;

export function ReviewerSheet({ mr, step, onStep, onClose, onDone }: { mr: Mr | undefined; step: ReviewerStep; onStep: (step: ReviewerStep) => void; onClose: () => void; onDone: (note: string) => void }) {
  const [options, setOptions] = useState<Options>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [choice, setChoice] = useState('');
  const [reason, setReason] = useState('none');
  const [to, setTo] = useState('');
  // The sheet keeps its words while it closes.
  const [shown, setShown] = useState(mr);
  const id = mr?.id;

  useEffect(() => {
    if (!mr) return;
    setShown(mr);
    setOptions(undefined);
    setError(undefined);
    setChoice('');
    setReason('none');
    setTo('');
    let current = true;
    api.get<Options>(`/merge-requests/${encodeURIComponent(mr.id)}/review-options`).then(
      (loaded) => {
        if (!current) return;
        setOptions(loaded);
        setChoice(loaded.commit.choices[0]?.choice ?? '');
        setTo(loaded.handOff.proposed?.memberId ?? loaded.handOff.others[0]?.memberId ?? (loaded.handOff.canReturn ? RETURN : ''));
      },
      (caught) => current && setError(messageOf(caught)),
    );
    return () => {
      current = false;
    };
    // Loaded once per opening: the choices are for the MR as it is when the sheet opens.
  }, [id]);

  const send = async (path: string, body: unknown, note: (after: Schemas['MergeRequest']) => string) => {
    if (!shown) return;
    setBusy(true);
    setError(undefined);
    try {
      onDone(note(await api.post<Schemas['MergeRequest']>(`/merge-requests/${encodeURIComponent(shown.id)}/${path}`, body)));
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setBusy(false);
    }
  };
  const can = (action: string) => shown?.allowedActions.includes(action) ?? false;
  const reference = shown?.reference ?? '';
  const handOff = options?.handOff;
  const people = handOff ? [...(handOff.proposed ? [handOff.proposed] : []), ...handOff.others] : [];
  const chosen = people.find((p) => p.memberId === to);
  const picked = options?.commit.choices.find((c) => c.choice === choice);

  const title = step === 'commit' ? `Commit to a time for ${reference}` : step === 'cant' ? `Can't review ${reference}` : `${reference}: what do you want to do?`;
  const cancel = <Button variant="quiet" onClick={onClose}>Cancel</Button>;
  let footer = cancel;
  if (step === 'commit' && picked) {
    footer = (
      <>
        {cancel}
        <Button variant="primary" busy={busy} onClick={() => void send('commit', { choice }, () => `You committed to respond by ${formatMoment(picked.promisedFor)}. ${shown ? first(shown.authorName) : 'The author'} sees it on the card.`)}>Commit</Button>
      </>
    );
  } else if (step === 'cant' && handOff && !handOff.stopped && (chosen || to === RETURN)) {
    const body = { to: chosen ? chosen.memberId : null, reason: reason === 'none' ? null : reason };
    footer = (
      <>
        {cancel}
        <Button variant="primary" busy={busy} onClick={() => void send('hand-off', body, () => (chosen ? `Handed off to ${first(chosen.name)}. ${first(chosen.name)} has a fresh response clock.` : `${reference} is back under Needs reviewer.`))}>
          {chosen ? `Hand off to ${first(chosen.name)}` : 'Return to Needs reviewer'}
        </Button>
      </>
    );
  }

  return (
    <Sheet open={mr !== undefined} onClose={onClose} title={title} footer={footer}>
      <Stack gap={3}>
        {error && <Banner tone="danger">{error}</Banner>}
        {step === 'menu' && (
          <Stack gap={2}>
            {can('commit') && <Button fullWidth onClick={() => onStep('commit')}>Commit to a time</Button>}
            {can('cant_review') && <Button fullWidth onClick={() => onStep('cant')}>Can&apos;t review</Button>}
            {can('snooze') && (
              <Button fullWidth busy={busy} onClick={() => void send('snooze', {}, (after) => `Hidden until ${after.summary.snoozedUntil ? formatMoment(after.summary.snoozedUntil) : 'your next review window'}. The response clock keeps running.`)}>
                Snooze to my next review window
              </Button>
            )}
            {can('i_reviewed_it') && <Button fullWidth busy={busy} onClick={() => void send('fresh-look', {}, () => 'Balto is checking with GitLab.')}>I reviewed it</Button>}
          </Stack>
        )}
        {step !== 'menu' && !options && !error && <Skeleton lines={3} />}
        {step === 'commit' && options && (
          options.commit.made ? (
            <p>You committed to {formatMoment(options.commit.made.promisedFor)}. One commitment per round.</p>
          ) : options.commit.choices.length === 0 ? (
            <p>There is no time to commit to within one business day by your calendar.</p>
          ) : (
            <>
              <RadioGroup label="I will respond" name="commitChoice" value={choice} onChange={setChoice} options={options.commit.choices.map((c) => ({ value: c.choice, label: commitChoiceLabel(c) }))} />
              <p>The author sees your commitment. You keep the merge request, and can commit once per round.</p>
            </>
          )
        )}
        {step === 'cant' && handOff && (
          handOff.stopped ? (
            <p>This MR was handed off twice, so Balto stopped reassigning it. It is listed for the admins under Needs attention. You can still commit to a time.</p>
          ) : (
            <>
              <RadioGroup
                label="Why? (optional)"
                name="handOffReason"
                value={reason}
                onChange={setReason}
                options={[
                  { value: 'none', label: 'No reason' },
                  { value: 'no_capacity', label: 'No capacity' },
                  { value: 'wrong_person', label: 'Wrong person' },
                  { value: 'away', label: 'Away' },
                ]}
              />
              {people.length + handOff.notEligible.length > 0 && (
                <RadioGroup
                  label="Hand off to"
                  name="handOffTo"
                  value={to}
                  onChange={setTo}
                  options={[
                    ...people.map((p) => ({ value: p.memberId, label: p.name, hint: personLine(p) })),
                    ...handOff.notEligible.map((p) => ({ value: `off:${p.name}`, label: p.name, hint: notEligibleWords(p), disabled: true })),
                  ]}
                />
              )}
              {handOff.canReturn && <p>Nobody else can take this review now. Keep it with a commitment, or return it to Needs reviewer for the next person who is free.</p>}
              {chosen && <p>{first(chosen.name)} gets a fresh response clock. The merge request&apos;s time in review keeps running.</p>}
              {cantReviewNotes(handOff, reason === 'none' ? null : (reason as HandOffReason)).map((note) => <p key={note}>{note}</p>)}
            </>
          )
        )}
      </Stack>
    </Sheet>
  );
}
