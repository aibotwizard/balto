// The author's actions on the MR card (R3; UC-08, UC-10). Which ones are shown is the API's list of
// allowed actions, and the first is the one the API named as next.
import { useState } from 'react';
import { Banner, Button, ButtonAnchor, Inline, Stack } from '../../design_system';
import type { Schemas } from '../../platform/api';
import { AuthorSheet, type AuthorStep } from '../../platform/AuthorSheet';
import { nextActionLabel } from '../../platform/author_words';

const STEP: Record<string, AuthorStep> = { nudge: 'nudge', reassign: 'reassign', mark_urgent: 'urgent', hand_back: 'hand_back' };
const LABEL: Record<string, string> = { nudge: 'Nudge', reassign: 'Reassign', mark_urgent: 'Mark urgent', hand_back: 'Hand back' };

export function AuthorActions({ mr, onChanged }: { mr: Schemas['MergeRequest']; onChanged: () => void }) {
  const [step, setStep] = useState<AuthorStep>();
  const [note, setNote] = useState<string>();
  const s = mr.summary;
  const offered = ['hand_back', 'reassign', 'nudge', 'mark_urgent'].filter((a) => s.allowedActions.includes(a));
  const link = s.nextAction === 'merge_in_gitlab' || s.nextAction === 'fix_pipeline' ? nextActionLabel(s) : null;
  if (offered.length === 0 && link === null && note === undefined) return null;
  return (
    <Stack gap={2}>
      {note && <Banner tone="ok">{note}</Banner>}
      <Inline gap={2}>
        {link !== null && <ButtonAnchor variant="primary" href={s.webUrl}>{link}</ButtonAnchor>}
        {offered.map((action) => (
          <Button key={action} variant={s.nextAction === action ? 'primary' : 'secondary'} onClick={() => setStep(STEP[action])}>
            {s.nextAction === action ? (nextActionLabel(s) ?? LABEL[action]) : LABEL[action]}
          </Button>
        ))}
      </Inline>
      <AuthorSheet
        mr={step ? s : undefined}
        round={mr.round}
        step={step ?? 'nudge'}
        onClose={() => setStep(undefined)}
        onDone={(done) => {
          setStep(undefined);
          setNote(done);
          onChanged();
        }}
      />
    </Stack>
  );
}
