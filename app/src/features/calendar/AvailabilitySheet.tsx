// The availability sheet, opened from the avatar on every screen (UC-12 A2, A3, A8, E3, step 4).
// Available, At capacity, or Away until a date. Away comes from the calendar, so it always has a date.
import { useEffect, useState } from 'react';
import { Banner, Button, ButtonLink, RadioGroup, Sheet, Spinner, Stack, TextField, formatCalendarDay, formatDay, formatMoment, IconLock } from '../../design_system';
import { api, messageOf, type Schemas } from '../../platform/api';
import { Effect, useEffectOf } from './Effect';
import { cellText } from './words';

type Availability = Schemas['Availability'];

export type AvailabilitySheetProps = {
  open: boolean;
  onClose(): void;
  /** Called after a change, so the shell can show the new state. */
  onChanged?(availability: Availability): void;
};

export function availabilityLabel(a: Availability): string {
  if (a.kind === 'at_capacity') return 'At capacity';
  // Away by the calendar on a day not worked, with no time off running.
  if (a.kind === 'away' && !a.currentTimeOffId) return 'Not working today';
  if (a.kind === 'away') return a.awayUntil ? `Away until ${formatCalendarDay(a.awayUntil)}` : 'Away';
  return 'Available';
}

export function AvailabilitySheet({ open, onClose, onChanged }: AvailabilitySheetProps) {
  const [availability, setAvailability] = useState<Availability>();
  const [step, setStep] = useState<'choose' | 'away'>('choose');
  const [until, setUntil] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();

  useEffect(() => {
    if (!open) return;
    setStep('choose');
    setFailure(undefined);
    setNote('');
    api
      .get<Availability>('/calendar/availability')
      .then((loaded) => {
        setAvailability(loaded);
        setUntil(loaded.today.day);
      })
      .catch((caught: unknown) => setFailure(messageOf(caught)));
  }, [open]);

  const today = availability?.today.day ?? '';
  // "Away" in this sheet is time off. On a day not worked, with no time off running, the member is
  // away by the calendar but can still start time off, so the stored status is the one selected.
  const offDay = availability?.kind === 'away' && !availability.currentTimeOffId;
  const chosen = !availability ? '' : offDay ? (availability.atCapacitySince ? 'at_capacity' : 'available') : availability.kind;
  const { effect, error } = useEffectOf(open && step === 'away' && until ? { startDate: today, endDate: until, fromNow: true } : null);

  const changed = (next: Availability) => {
    setAvailability(next);
    onChanged?.(next);
  };
  const run = async (action: () => Promise<Availability>) => {
    setBusy(true);
    setFailure(undefined);
    try {
      changed(await action());
    } catch (caught) {
      setFailure(messageOf(caught));
    } finally {
      setBusy(false);
    }
  };

  const choose = (value: string) => {
    if (!availability) return;
    if (value === 'away') return setStep('away');
    if (value === 'at_capacity') return void run(() => api.put<Availability>('/calendar/capacity', { atCapacity: true }));
    if (chosen === 'at_capacity') return void run(() => api.put<Availability>('/calendar/capacity', { atCapacity: false }));
    // Available while away ends the time off running now (UC-12 A8).
    if (availability.kind === 'away' && availability.currentTimeOffId) return void run(() => api.post<Availability>('/calendar/back'));
  };

  const goAway = async () => {
    setBusy(true);
    setFailure(undefined);
    try {
      await api.post<Schemas['TimeOffSaved']>('/calendar/away', { until, privateNote: note.trim() === '' ? null : note.trim() });
      changed(await api.get<Availability>('/calendar/availability'));
      setStep('choose');
    } catch (caught) {
      setFailure(messageOf(caught));
    } finally {
      setBusy(false);
    }
  };

  if (step === 'away') {
    return (
      <Sheet
        open={open}
        onClose={onClose}
        title="Away until"
        footer={
          <>
            <Button variant="quiet" onClick={() => setStep('choose')}>Back</Button>
            <Button variant="primary" busy={busy} disabled={!effect || Boolean(error)} onClick={() => void goAway()}>Set away</Button>
          </>
        }
      >
        <Stack gap={3}>
          {failure && <Banner tone="danger">{failure}</Banner>}
          <TextField label="From now until" type="date" name="until" value={until} min={today} onChange={(e) => setUntil(e.target.value)} {...(error?.field ? { error: error.message } : {})} />
          {effect?.backAt && <p>Back {formatMoment(effect.backAt)}</p>}
          {effect && !error && <Effect effect={effect} />}
          <TextField label="Reason (optional)" name="privateNote" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
          <p>
            <IconLock size={16} /> Only you see this
          </p>
        </Stack>
      </Sheet>
    );
  }

  return (
    <Sheet open={open} onClose={onClose} title="Your availability" footer={<Button variant="primary" onClick={onClose}>Done</Button>}>
      {!availability ? (
        failure ? <Banner tone="danger">{failure}</Banner> : <Spinner />
      ) : (
        <Stack gap={3}>
          {failure && <Banner tone="danger">{failure}</Banner>}
          {availability.confirmCapacity && availability.atCapacitySince && (
            <Banner tone="warn" title="Still at capacity?">
              You have been at capacity since {formatDay(availability.atCapacitySince)}.
            </Banner>
          )}
          <RadioGroup
            label="Your availability"
            hideLabel
            name="availability"
            value={chosen}
            onChange={choose}
            options={[
              { value: 'available', label: 'Available', disabled: busy },
              { value: 'at_capacity', label: 'At capacity', hint: 'Working, no new reviews as next developer. Sparring MRs still arrive.', disabled: busy },
              {
                value: 'away',
                label: chosen === 'away' && availability.awayUntil ? `Away until ${formatCalendarDay(availability.awayUntil)}` : 'Away until…',
                hint: chosen === 'away' && availability.backAt ? `Back ${formatMoment(availability.backAt)}` : 'Starts time off now.',
                disabled: busy,
              },
            ]}
          />
          {availability.kind === 'away' && availability.currentTimeOffId && (
            <Button variant="secondary" busy={busy} onClick={() => void run(() => api.post<Availability>('/calendar/back'))}>I am back</Button>
          )}
          {chosen === 'at_capacity' && availability.confirmCapacity && (
            <Button variant="secondary" busy={busy} onClick={() => void run(() => api.put<Availability>('/calendar/capacity', { atCapacity: true }))}>Yes, keep it</Button>
          )}
          <p>
            Today: {availability.today.kind === 'working' ? `working ${cellText(availability.today)}` : cellText(availability.today).toLowerCase()}
            {offDay && availability.backAt ? `. Back ${formatMoment(availability.backAt)}` : ''}
          </p>
          {availability.nextTimeOff && (
            <p>
              Next time off:{' '}
              {availability.nextTimeOff.startDate === availability.nextTimeOff.endDate
                ? formatCalendarDay(availability.nextTimeOff.startDate)
                : `${formatCalendarDay(availability.nextTimeOff.startDate)} to ${formatCalendarDay(availability.nextTimeOff.endDate)}`}
            </p>
          )}
          <ButtonLink to="/calendar" variant="quiet" onClick={onClose}>Open my calendar</ButtonLink>
        </Stack>
      )}
    </Sheet>
  );
}
