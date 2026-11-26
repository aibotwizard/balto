// "Take it" (R4; UC-06 A4, A5): one confirmation. Whether the member may take the MR is the API's
// answer: the sheet is opened only for an MR whose allowed actions hold "take", and a refusal is shown as given.
import { useEffect, useState } from 'react';
import { Banner, Button, Sheet, Stack } from '../design_system';
import { api, messageOf, type Schemas } from './api';
import { takeWords } from './queue_words';

export function TakeSheet({ mr, onClose, onTaken }: { mr: Schemas['MrSummary'] | undefined; onClose: () => void; onTaken: (taken: Schemas['MergeRequest']) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  // The sheet keeps its words while it closes.
  const [shown, setShown] = useState(mr);
  useEffect(() => {
    if (mr) {
      setShown(mr);
      setError(undefined);
    }
  }, [mr]);
  const words = shown ? takeWords(shown) : undefined;

  const take = async () => {
    if (!mr) return;
    setBusy(true);
    setError(undefined);
    try {
      onTaken(await api.post<Schemas['MergeRequest']>(`/merge-requests/${encodeURIComponent(mr.id)}/take`));
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      open={mr !== undefined}
      onClose={onClose}
      title={words?.title ?? 'Take it?'}
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>Cancel</Button>
          <Button variant="primary" busy={busy} onClick={() => void take()}>Take it</Button>
        </>
      }
    >
      <Stack gap={3}>
        {error && <Banner tone="danger">{error}</Banner>}
        <p>{words?.body}</p>
        <p>{words?.note}</p>
      </Stack>
    </Sheet>
  );
}
