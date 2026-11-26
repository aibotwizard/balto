// T1 My calendar and availability (UC-12): working days and hours, review windows, time off.
// Every day's kind and every effect come from the API; the screen only shows and collects.
import { useEffect, useState, type FormEvent } from 'react';
import {
  Banner,
  Button,
  CalendarGrid,
  Card,
  CardHeader,
  Checkbox,
  Chip,
  EmptyState,
  Form,
  IconLock,
  Inline,
  List,
  ListItem,
  Stack,
  Tabs,
  TextField,
  formatCalendarDay,
  formatClockTime,
} from '../../design_system';
import { api, messageOf, type Schemas } from '../../platform/api';
import { Screen } from '../../platform/Screen';
import { useLive } from '../../platform/live';
import { useMember } from '../../platform/session';
import { AvailabilitySheet, availabilityLabel } from './AvailabilitySheet';
import { TimeOffSheet } from './TimeOffSheet';
import styles from './Calendar.module.css';
import { WEEKDAYS, addDays, bernToday, daysInMonth, gridDay, monthName, monthStart, patternSummary, rangeText, workingDaysText, type Pattern, type Weekday } from './words';

export const CALENDAR_TABS = [
  { to: '/calendar', label: 'Mine' },
  { to: '/calendar/team', label: 'Team' },
];

function Schedule({ calendar, teamName, onSaved }: { calendar: Schemas['MyCalendar']; teamName: string; onSaved(message: string): void }) {
  const firstDay = WEEKDAYS.map(([key]) => calendar.pattern[key]).find(Boolean);
  const [days, setDays] = useState<Set<Weekday>>(new Set());
  const [from, setFrom] = useState('09:00');
  const [to, setTo] = useState('17:00');
  const [windows, setWindows] = useState<string[]>([]);
  const [newWindow, setNewWindow] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    setDays(new Set(WEEKDAYS.filter(([key]) => calendar.pattern[key]).map(([key]) => key)));
    setFrom(firstDay?.from ?? '09:00');
    setTo(firstDay?.to ?? '17:00');
    setWindows(calendar.reviewWindows);
  }, [calendar, firstDay?.from, firstDay?.to]);

  const save = async (pattern: Pattern, reviewWindows: string[], message: string) => {
    setBusy(true);
    setError(undefined);
    try {
      await api.put<Schemas['MyCalendar']>('/calendar/me/schedule', { pattern, reviewWindows });
      setEditing(false);
      onSaved(message);
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setBusy(false);
    }
  };

  const submitDays = (event: FormEvent) => {
    event.preventDefault();
    const pattern: Pattern = {};
    for (const [key] of WEEKDAYS) if (days.has(key)) pattern[key] = { from, to };
    void save(pattern, windows, 'Working days saved. They apply from today.');
  };
  const saveWindows = (next: string[]) => void save(calendar.pattern, next, next.length === 0 ? 'Notifications arrive as they are sent.' : 'Review windows saved.');

  return (
    <Card>
      <CardHeader title={`Working days for ${teamName}`} action={!editing && <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>Change</Button>} />
      <Stack gap={3}>
        {error && <Banner tone="danger">{error}</Banner>}
        {editing ? (
          <Form onSubmit={submitDays}>
            <Stack gap={3}>
              <fieldset className={styles.weekdays}>
                <legend>Days</legend>
                {WEEKDAYS.map(([key, label]) => (
                  <Checkbox
                    key={key}
                    label={label}
                    checked={days.has(key)}
                    onChange={(e) => {
                      const next = new Set(days);
                      if (e.target.checked) next.add(key);
                      else next.delete(key);
                      setDays(next);
                    }}
                  />
                ))}
              </fieldset>
              <Inline gap={3}>
                <TextField label="From" type="time" name="from" value={from} onChange={(e) => setFrom(e.target.value)} />
                <TextField label="To" type="time" name="to" value={to} onChange={(e) => setTo(e.target.value)} />
              </Inline>
              <p>All times are Bern time. Changes apply from today; earlier days keep their hours.</p>
              <Inline gap={2}>
                <Button type="submit" variant="primary" busy={busy}>Save</Button>
                <Button variant="quiet" onClick={() => setEditing(false)}>Cancel</Button>
              </Inline>
            </Stack>
          </Form>
        ) : (
          <p>
            {patternSummary(calendar.pattern)}
            <br />
            <span className={styles.muted}>Bern time</span>
          </p>
        )}
        <section aria-label="Review windows">
          <Stack gap={2}>
            <h3>Review windows</h3>
            {windows.length === 0 ? <p className={styles.muted}>None. Notifications arrive as they are sent.</p> : (
              <Inline gap={2}>
                {windows.map((time) => (
                  <Chip key={time}>
                    {formatClockTime(time)}{' '}
                    <button type="button" className={styles.chipRemove} aria-label={`Remove the review window at ${formatClockTime(time)}`} onClick={() => saveWindows(windows.filter((w) => w !== time))}>
                      ✕
                    </button>
                  </Chip>
                ))}
              </Inline>
            )}
            {windows.length < calendar.maxReviewWindows && (
              <Inline gap={2} align="end">
                <TextField label="Add a time" type="time" name="window" value={newWindow} onChange={(e) => setNewWindow(e.target.value)} />
                <Button variant="secondary" disabled={!newWindow} busy={busy} onClick={() => { saveWindows([...windows, newWindow]); setNewWindow(''); }}>Add</Button>
              </Inline>
            )}
            <p className={styles.muted}>Non-urgent notifications arrive at the next window.</p>
          </Stack>
        </section>
      </Stack>
    </Card>
  );
}

export function MyCalendar() {
  const { team } = useMember();
  const teamName = team.name;
  const [month, setMonth] = useState(() => monthStart(bernToday()));
  const live = useLive<Schemas['MyCalendar']>(`/calendar/me?from=${month}&days=${daysInMonth(month)}`);
  const [sheet, setSheet] = useState<{ entry?: Schemas['TimeOffEntry']; startDate?: string; endDate?: string } | null>(null);
  const [rangeStart, setRangeStart] = useState<string | null>(null);
  const [availabilityOpen, setAvailabilityOpen] = useState(false);
  const [message, setMessage] = useState<string>();

  const done = (text: string) => {
    setSheet(null);
    setRangeStart(null);
    setMessage(text);
    void live.reload();
  };

  // A range is two taps on the grid (foundations: no dragging is needed).
  const pick = (day: string) => {
    if (rangeStart === null) return setRangeStart(day);
    const [startDate, endDate] = rangeStart <= day ? [rangeStart, day] : [day, rangeStart];
    setRangeStart(null);
    setSheet({ startDate, endDate });
  };

  return (
    <Screen live={live} title="Calendar" actions={<Button variant="primary" onClick={() => setSheet({})}>Add time off</Button>}>
      {(calendar) => (
        <Stack gap={4}>
          <Tabs tabs={CALENDAR_TABS} label="Calendar" />
          {message && <Banner tone="ok">{message}</Banner>}
          {calendar.availability.confirmCapacity && (
            <Banner tone="warn" title="Still at capacity?" action={<Button size="sm" variant="secondary" onClick={() => setAvailabilityOpen(true)}>Review</Button>}>
              You have been at capacity for more than five working days.
            </Banner>
          )}
          <div className={styles.columns}>
            <Stack gap={4}>
              <Card>
                <CardHeader title={monthName(month)} action={
                  <Inline gap={1}>
                    <Button size="sm" variant="quiet" aria-label="Previous month" onClick={() => setMonth(monthStart(addDays(month, -1)))}>‹</Button>
                    <Button size="sm" variant="quiet" aria-label="Next month" onClick={() => setMonth(monthStart(addDays(month, 32)))}>›</Button>
                  </Inline>
                } />
                <Stack gap={3}>
                  {rangeStart && (
                    <Banner tone="info" action={<Button size="sm" variant="secondary" onClick={() => { setSheet({ startDate: rangeStart, endDate: rangeStart }); setRangeStart(null); }}>Just this day</Button>}>
                      From {formatCalendarDay(rangeStart)}. Choose the last day.
                    </Banner>
                  )}
                  <CalendarGrid label={monthName(month)} days={calendar.days.map((cell) => gridDay(cell, cell.day === rangeStart))} onSelect={pick} />
                </Stack>
              </Card>
            </Stack>
            <Stack gap={4}>
              <Card>
                <CardHeader title="Availability" action={<Button size="sm" variant="secondary" onClick={() => setAvailabilityOpen(true)}>Change</Button>} />
                <p>{availabilityLabel(calendar.availability)}</p>
              </Card>
              <Schedule calendar={calendar} teamName={teamName} onSaved={done} />
              <Card flush>
                <CardHeader title="Time off" action={<Button size="sm" variant="secondary" onClick={() => setSheet({})}>Add</Button>} />
                {calendar.timeOff.length === 0 ? (
                  <EmptyState title="No time off planned">Add a day, a range, or part of a day.</EmptyState>
                ) : (
                  <List card={false}>
                    {calendar.timeOff.map((entry) => (
                      <ListItem key={entry.id} trailing={<Button size="sm" variant="quiet" onClick={() => setSheet({ entry })}>Change</Button>}>
                        <span>{rangeText(entry)}</span>
                        <br />
                        <span className={styles.muted}>
                          {workingDaysText(entry.workingDays)}
                          {entry.privateNote && (
                            <>
                              {' · '}
                              <IconLock size={14} /> {entry.privateNote}
                            </>
                          )}
                        </span>
                      </ListItem>
                    ))}
                  </List>
                )}
              </Card>
              {calendar.holidays.length > 0 && (
                <Card>
                  <CardHeader title="Team holidays" />
                  <ul className={styles.plain}>
                    {calendar.holidays.map((h) => (
                      <li key={h.day}>{formatCalendarDay(h.day)} · {h.name}</li>
                    ))}
                  </ul>
                </Card>
              )}
            </Stack>
          </div>
          <TimeOffSheet
            open={sheet !== null}
            onClose={() => setSheet(null)}
            onSaved={done}
            entry={sheet?.entry}
            startDate={sheet?.startDate}
            endDate={sheet?.endDate}
            earliestStart={calendar.earliestStart}
          />
          <AvailabilitySheet open={availabilityOpen} onClose={() => { setAvailabilityOpen(false); void live.reload(); }} />
        </Stack>
      )}
    </Screen>
  );
}
