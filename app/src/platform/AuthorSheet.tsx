// The author's sheets (R4; UC-08, UC-10): Nudge, Reassign, Mark urgent and Hand back. Whether an
// action is allowed, whom the MR can go to and how often "urgent" was used come from the API; the
// sheet shows them and decides nothing. A refusal, for example because the MR changed a moment
// ago (UC-08 E2), is shown as the API worded it.
import { useEffect, useState } from 'react';
import { Banner, Button, RadioGroup, Sheet, Skeleton, Stack } from '../design_system';
import { api, messageOf, type Schemas } from './api';
import { URGENT_REASON, handBackWords, urgentCountLine } from './author_words';
import { notEligibleWords, personLine } from './queue_words';

export type AuthorStep = 'nudge' | 'reassign' | 'urgent' | 'hand_back';
type Mr = Schemas['MrSummary'];
type Options = Schemas['AuthorOptions'];

const first = (name: string): string => name.trim().split(/\s+/)[0] ?? name;
const andList = (names: string[]): string => (names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);
const TITLE: Record<AuthorStep, string> = { nudge: 'Nudge on', reassign: 'Reassign', urgent: 'Mark urgent:', hand_back: 'Hand back' };

export function AuthorSheet({ mr, round, step, onClose, onDone }: { mr: Mr | undefined; round?: number; step: AuthorStep; onClose: () => void; onDone: (note: string) => void }) {
  const [options, setOptions] = useState<Options>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [to, setTo] = useState('');
  const [reason, setReason] = useState<'incident' | 'blocks_several'>('incident');
  // The sheet keeps its words while it closes.
  const [shown, setShown] = useState(mr);
  const id = mr?.id;

  useEffect(() => {
    if (!mr) return;
    setShown(mr);
    setOptions(undefined);
    setError(undefined);
    setTo('');
    setReason('incident');
    let current = true;
    api.get<Options>(`/merge-requests/${encodeURIComponent(mr.id)}/author-options`).then(
      (loaded) => {
        if (!current) return;
        setOptions(loaded);
        const proposed = step === 'hand_back' ? loaded.handBack.proposed : loaded.reassign.proposed;
        setTo(proposed?.memberId ?? (step === 'reassign' ? (loaded.reassign.others[0]?.memberId ?? '') : ''));
      },
      (caught) => current && setError(messageOf(caught)),
    );
    return () => {
      current = false;
    };
    // Loaded once per opening: the choices are for the MR as it is when the sheet opens.
  }, [id, step]);

  const send = async (path: string, body: unknown, note: string) => {
    if (!shown) return;
    setBusy(true);
    setError(undefined);
    try {
      await api.post(`/merge-requests/${encodeURIComponent(shown.id)}/${path}`, body);
      onDone(note);
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setBusy(false);
    }
  };

  const reference = shown?.reference ?? '';
  const holders = andList((shown?.holder.names ?? []).map(first));
  const people = options ? [...(options.reassign.proposed ? [options.reassign.proposed] : []), ...options.reassign.others] : [];
  const chosen = people.find((p) => p.memberId === to);
  const away = options?.handBack.away ?? false;
  const backTo = options?.handBack.to ?? shown?.answeredBy ?? [];
  const who = (
    <RadioGroup
      label={step === 'hand_back' ? 'Hand back to' : 'Reassign to'}
      name="authorTo"
      value={to}
      onChange={setTo}
      options={[
        ...people.map((p) => ({ value: p.memberId, label: p.name, hint: personLine(p) })),
        ...(options?.reassign.notEligible ?? []).map((p) => ({ value: `off:${p.name}`, label: p.name, hint: notEligibleWords(p), disabled: true })),
      ]}
    />
  );

  let action: { label: string; run: () => void } | undefined;
  if (step === 'nudge') action = { label: 'Nudge', run: () => void send('nudge', {}, `Nudged ${holders}. The nudge shows on the merge request.`) };
  if (step === 'urgent') action = { label: 'Mark urgent', run: () => void send('urgent', { reason }, `${reference} is marked urgent: ${URGENT_REASON[reason].toLowerCase()}.`) };
  if (step === 'reassign' && chosen) action = { label: `Reassign to ${first(chosen.name)}`, run: () => void send('reassign', { to: chosen.memberId }, `Reassigned to ${first(chosen.name)}, who has a fresh response clock.`) };
  if (step === 'hand_back' && options) {
    if (!away) action = { label: `Hand back to ${andList(backTo)}`, run: () => void send('hand-back', {}, `Handed back to ${andList(backTo)}. Round ${(round ?? 1) + 1} started.`) };
    else if (chosen) action = { label: `Hand back to ${first(chosen.name)}`, run: () => void send('hand-back', { to: chosen.memberId }, `Handed to ${first(chosen.name)} for round ${(round ?? 1) + 1}.`) };
  }

  return (
    <Sheet
      open={mr !== undefined}
      onClose={onClose}
      title={`${TITLE[step]} ${reference}`}
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>Cancel</Button>
          {action && <Button variant="primary" busy={busy} onClick={action.run}>{action.label}</Button>}
        </>
      }
    >
      <Stack gap={3}>
        {error && <Banner tone="danger">{error}</Banner>}
        {step === 'nudge' && <p>{holders} missed the response target. Balto records your nudge once for this wait, and {holders} sees it on the merge request.</p>}
        {step !== 'nudge' && !options && !error && <Skeleton lines={3} />}
        {step === 'reassign' && options && (
          people.length === 0 ? (
            <p>Nobody else can take this review now.</p>
          ) : (
            <>
              <p>{andList(options.reassign.current)} no longer {options.reassign.current.length > 1 ? 'hold' : 'holds'} it.</p>
              {who}
              {chosen && <p>{first(chosen.name)} gets a fresh response clock. Nothing is changed in GitLab.</p>}
            </>
          )
        )}
        {step === 'urgent' && options && (
          <>
            <RadioGroup
              label="Why is it urgent?"
              name="urgentReason"
              value={reason}
              onChange={(value) => setReason(value as typeof reason)}
              options={[
                { value: 'incident', label: URGENT_REASON.incident },
                { value: 'blocks_several', label: URGENT_REASON.blocks_several },
              ]}
            />
            <p>{urgentCountLine(options.urgent.thisMonth)}</p>
          </>
        )}
        {step === 'hand_back' && options && (
          <>
            <p>{handBackWords(round ?? 1, backTo, away && chosen ? chosen.name : null)}</p>
            {away && (people.length > 0 ? who : <p>{andList(backTo)} {backTo.length > 1 ? 'are' : 'is'} away, and nobody else can take this review now.</p>)}
          </>
        )}
      </Stack>
    </Sheet>
  );
}
