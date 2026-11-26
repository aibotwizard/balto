// The time-off sheet of T1 (UC-12 step 3, step 4, A6, A8, E2, E4): whole days or part of a day,
// a reason only the member sees, and what the entry affects before it is saved.
import { useEffect, useState, type FormEvent } from 'react';
import { Banner, Button, Form, IconLock, Inline, RadioGroup, Sheet, Stack, TextField, formatCalendarDay } from '../../design_system';
import { ApiError, api, messageOf, type Schemas } from '../../platform/api';
import { Effect, useEffectOf } from './Effect';

export type TimeOffSheetProps = {
  open: boolean;
  onClose(): void;
  /** Called after a save or a delete, with a sentence for the screen to show. */
  onSaved(message: string): void;
  /** The entry being changed, or the days to start a new one with. */
  entry?: Schemas['TimeOffEntry'] | undefined;
  startDate?: string | undefined;
  endDate?: string | undefined;
  /** The first day time off may start on (UC-12 A6), from the API. */
  earliestStart: string;
};

type Kind = 'days' | 'part';

export function TimeOffSheet({ open, onClose, onSaved, entry, startDate: initialStart, endDate: initialEnd, earliestStart }: TimeOffSheetProps) {
  const [kind, setKind] = useState<Kind>('days');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [startTime, setStartTime] = useState('13:00');
  const [endTime, setEndTime] = useState('15:00');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();

  // Each opening starts from the entry or the chosen days.
  useEffect(() => {
    if (!open) return;
    const partOfDay = Boolean(entry?.startTime || entry?.endTime);
    setKind(partOfDay ? 'part' : 'days');
    setStartDate(entry?.startDate ?? initialStart ?? '');
    setEndDate(entry?.endDate ?? initialEnd ?? initialStart ?? '');
    setStartTime(entry?.startTime ?? '13:00');
    setEndTime(entry?.endTime ?? '15:00');
    setNote(entry?.privateNote ?? '');
    setFailure(undefined);
  }, [open, entry, initialStart, initialEnd]);

  const dates = (): Schemas['TimeOffInput'] | null => {
    if (!startDate) return null;
    if (kind === 'part') return { startDate, endDate: startDate, startTime, endTime };
    return endDate ? { startDate, endDate } : null;
  };
  const input = open ? dates() : null;
  const { effect, error, loading } = useEffectOf(input ? { ...input, replacing: entry?.id ?? null } : null);
  // The API refuses an end before the start (UC-12 E4) or a day too far back (A6): Save waits for a fix.
  const fieldError = (field: string) => (error?.field === field ? { error: error.message } : {});
  const blocked = !input || Boolean(error?.field) || loading;

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!input) return;
    setBusy(true);
    setFailure(undefined);
    try {
      const body: Schemas['TimeOffInput'] = { ...input, privateNote: note.trim() === '' ? null : note.trim() };
      const saved = entry ? await api.put<Schemas['TimeOffSaved']>(`/calendar/time-off/${entry.id}`, body) : await api.post<Schemas['TimeOffSaved']>('/calendar/time-off', body);
      onSaved(
        saved.mergedWith.length > 0
          ? `Merged with your time off on ${saved.mergedWith.map((day) => formatCalendarDay(day, { weekday: false })).join(', ')}.`
          : entry
            ? 'Time off changed. You can be assigned again from now on the days you took out.'
            : 'Time off saved.',
      );
    } catch (caught) {
      setFailure(caught instanceof ApiError && caught.field ? caught.message : messageOf(caught));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!entry) return;
    setBusy(true);
    try {
      await api.delete(`/calendar/time-off/${entry.id}`);
      onSaved('Time off deleted. You can be assigned again from now.');
    } catch (caught) {
      setFailure(messageOf(caught));
    } finally {
      setBusy(false);
    }
  };

  const backHint = 'Time off can be added for the last two working days.';
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={entry ? 'Change time off' : 'Time off'}
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>Cancel</Button>
          <Button type="submit" form="time-off" variant="primary" busy={busy} disabled={blocked}>Save</Button>
        </>
      }
    >
      <Form id="time-off" onSubmit={save}>
        <Stack gap={3}>
          {failure && <Banner tone="danger">{failure}</Banner>}
          <RadioGroup
            label="How long"
            hideLabel
            name="kind"
            value={kind}
            onChange={(value) => setKind(value as Kind)}
            options={[
              { value: 'days', label: 'Whole days' },
              { value: 'part', label: 'Part of a day' },
            ]}
          />
          {kind === 'days' ? (
            <>
              <TextField label="From" type="date" name="startDate" value={startDate} min={earliestStart} onChange={(e) => setStartDate(e.target.value)} hint={backHint} {...fieldError('startDate')} />
              <TextField label="To" type="date" name="endDate" value={endDate} min={startDate || earliestStart} onChange={(e) => setEndDate(e.target.value)} {...fieldError('endDate')} />
            </>
          ) : (
            <>
              <TextField label="Day" type="date" name="startDate" value={startDate} min={earliestStart} onChange={(e) => setStartDate(e.target.value)} hint={backHint} {...fieldError('startDate')} />
              <Inline gap={3}>
                <TextField label="From" type="time" name="startTime" value={startTime} onChange={(e) => setStartTime(e.target.value)} {...fieldError('startTime')} />
                <TextField label="To" type="time" name="endTime" value={endTime} onChange={(e) => setEndTime(e.target.value)} {...fieldError('endTime')} />
              </Inline>
              <p>All times are Bern time.</p>
            </>
          )}
          <TextField label="Reason (optional)" name="privateNote" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
          <p>
            <IconLock size={16} /> Only you see this
          </p>
          {error && !error.field && <Banner tone="danger">{error.message}</Banner>}
          {effect && !error && <Effect effect={effect} />}
          {entry && (
            <Inline>
              <Button variant="danger" onClick={() => void remove()} busy={busy}>Delete this time off</Button>
            </Inline>
          )}
        </Stack>
      </Form>
    </Sheet>
  );
}
