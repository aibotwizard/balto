// T2 Team calendar (UC-12 step 6, A5, E1): who is off on which day, per project, as dates only.
// Never a reason: a cell says "time off" for every kind of absence (constitution article 5).
import { useState, type FormEvent } from 'react';
import { Banner, Button, Card, CardHeader, Form, Inline, Select, Stack, Tabs, TextField, VisuallyHidden, formatCalendarDay } from '../../design_system';
import { api, messageOf, type Schemas } from '../../platform/api';
import { Screen } from '../../platform/Screen';
import { useLive } from '../../platform/live';
import { useMember } from '../../platform/session';
import styles from './Calendar.module.css';
import { CALENDAR_TABS } from './MyCalendar';
import { addDays, bernToday, cellText, hours, mondayOf, type Cell } from './words';

const PERIOD_DAYS = 14;

const SYMBOL: Record<Cell['kind'], string> = { working: '', part_time_off: '▓', time_off: '▓▓▓', holiday: '◇', not_working: '·' };

function spokenCell(name: string, cell: Cell): string {
  const day = new Intl.DateTimeFormat(undefined, { timeZone: 'Europe/Zurich', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(`${cell.day}T12:00:00Z`));
  return `${name}, ${day}, ${cell.kind === 'working' ? 'working' : cellText(cell).toLowerCase()}`;
}

/** A column heading: "Mon 16". */
function shortDay(day: string): string {
  return new Intl.DateTimeFormat(undefined, { timeZone: 'Europe/Zurich', weekday: 'short', day: 'numeric' }).format(new Date(`${day}T12:00:00Z`));
}

function reviewersText(n: number): string {
  return n === 0 ? 'nobody' : n === 1 ? '1 reviewer' : `${n} reviewers`;
}

/** The phone layout: one block per day with who is off and which projects are thin. */
function DayList({ calendar, teamName }: { calendar: Schemas['TeamCalendar']; teamName: string }) {
  return (
    <ol className={`${styles.dayList} ${styles.plain}`} aria-label="Days">
      {calendar.days.map((day, i) => {
        const cells = calendar.people.map((p) => ({ person: p, cell: p.cells[i]! }));
        const holiday = calendar.holidays.find((h) => h.day === day);
        const off = cells.filter((c) => c.cell.kind === 'time_off').map((c) => c.person.name);
        const part = cells.filter((c) => c.cell.kind === 'part_time_off');
        const notWorking = cells.filter((c) => c.cell.kind === 'not_working').map((c) => c.person.name);
        const thin = calendar.projects.filter((p) => p.fewReviewers[i]);
        return (
          <li key={day}>
            <div className={styles.dayHead}>
              <span>{formatCalendarDay(day)}</span>
              {thin.length > 0 && <span className={styles.warn}>⚠ {thin.map((p) => p.name).join(', ')}</span>}
              {holiday && <span>◇ Team holiday</span>}
            </div>
            {holiday ? (
              <p>{holiday.name}. Clocks pause.</p>
            ) : (
              <>
                {off.length === 0 && part.length === 0 && notWorking.length === 0 && <p>Everyone is working</p>}
                {off.length > 0 && <p>Off: {off.join(', ')}</p>}
                {part.map(({ person, cell }) => (
                  <p key={person.memberId}>{person.name}: off {cell.offFrom && cell.offTo ? hours(cell.offFrom, cell.offTo) : 'part of the day'}</p>
                ))}
                {notWorking.length > 0 && <p>Not working for {teamName}: {notWorking.join(', ')}</p>}
                {thin.map((p) => (
                  <p key={p.projectId} className={styles.warn}>
                    {p.reviewers[i] === 0 ? `Nobody can review in ${p.name}. New merge requests will wait in Needs reviewer.` : `${p.name} has ${reviewersText(p.reviewers[i] ?? 0)}`}
                  </p>
                ))}
              </>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** The table layout, from 600 px. It is also the accessible alternative to the grid. */
function DayTable({ calendar }: { calendar: Schemas['TeamCalendar'] }) {
  return (
    <div className={styles.tableWrap}>
      <table className={styles.table}>
        <caption><VisuallyHidden>Who is off on which day, and how many people can review in each project</VisuallyHidden></caption>
        <thead>
          <tr>
            <th scope="col"><VisuallyHidden>Person or project</VisuallyHidden></th>
            {calendar.days.map((day) => (
              <th key={day} scope="col">{shortDay(day)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {calendar.people.map((person) => (
            <tr key={person.memberId}>
              <th scope="row">{person.isMe ? `${person.name} (you)` : person.name}</th>
              {person.cells.map((cell) => (
                <td key={cell.day} className={styles[`cell_${cell.kind}`]}>
                  <span aria-hidden="true">{cell.kind === 'part_time_off' && cell.offFrom ? `▓ ${cell.offFrom}` : SYMBOL[cell.kind]}</span>
                  <VisuallyHidden>{spokenCell(person.name, cell)}</VisuallyHidden>
                </td>
              ))}
            </tr>
          ))}
          {calendar.projects.map((project) => (
            <tr key={project.projectId}>
              <th scope="row">{project.name}</th>
              {project.reviewers.map((n, i) => {
                const holiday = calendar.holidays.some((h) => h.day === calendar.days[i]);
                return (
                  <td key={calendar.days[i]} className={project.fewReviewers[i] ? styles.few : undefined}>
                    <span aria-hidden="true">{holiday ? '◇' : project.fewReviewers[i] ? `⚠ ${n}` : n}</span>
                    <VisuallyHidden>{`${project.name}, ${formatCalendarDay(calendar.days[i] ?? '')}, ${holiday ? 'team holiday' : `${reviewersText(n)} can review`}`}</VisuallyHidden>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className={styles.muted}>▓ time off, ◇ team holiday, · not a working day, ⚠ fewer than two reviewers. Project rows count the people who can review.</p>
    </div>
  );
}

function Holidays({ holidays, admin, onChanged }: { holidays: Schemas['Holiday'][]; admin: boolean; onChanged(): void }) {
  const [day, setDay] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const add = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      await api.put(`/calendar/holidays/${day}`, { name });
      setDay('');
      setName('');
      onChanged();
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setBusy(false);
    }
  };
  const remove = async (holiday: string) => {
    try {
      await api.delete(`/calendar/holidays/${holiday}`);
      onChanged();
    } catch (caught) {
      setError(messageOf(caught));
    }
  };

  return (
    <Card>
      <CardHeader title="Team holidays" />
      <Stack gap={3}>
        {error && <Banner tone="danger">{error}</Banner>}
        {holidays.length === 0 ? <p className={styles.muted}>No team holidays.</p> : (
          <ul className={styles.plain}>
            {holidays.map((h) => (
              <li key={h.day}>
                <Inline gap={2} justify="between">
                  <span>{formatCalendarDay(h.day)} · {h.name}</span>
                  {admin && <Button size="sm" variant="quiet" aria-label={`Remove ${h.name} on ${formatCalendarDay(h.day)}`} onClick={() => void remove(h.day)}>Remove</Button>}
                </Inline>
              </li>
            ))}
          </ul>
        )}
        <p className={styles.muted}>Clocks pause for everyone and nobody is assigned.</p>
        {admin && (
          <Form onSubmit={add}>
            <Stack gap={2}>
              <TextField label="Day" type="date" name="holidayDay" value={day} onChange={(e) => setDay(e.target.value)} />
              <TextField label="Name" name="holidayName" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} placeholder="Company day" />
              <Inline><Button type="submit" variant="secondary" busy={busy} disabled={!day || !name.trim()}>Add a holiday</Button></Inline>
            </Stack>
          </Form>
        )}
      </Stack>
    </Card>
  );
}

export function TeamCalendar() {
  const { isAdmin, team } = useMember();
  const teamName = team.name;
  const [from, setFrom] = useState(() => mondayOf(bernToday()));
  const [project, setProject] = useState('');
  const projects = useLive<Schemas['ProjectList']>('/projects');
  const live = useLive<Schemas['TeamCalendar']>(`/calendar/team?from=${from}&days=${PERIOD_DAYS}${project ? `&projects=${project}` : ''}`);
  const last = addDays(from, PERIOD_DAYS - 1);

  return (
    <Screen live={live} title="Calendar">
      {(calendar) => {
        const quiet = calendar.people.every((p) => p.cells.every((c) => c.kind === 'working' || c.kind === 'not_working')) && calendar.holidays.every((h) => h.day < from || h.day > last);
        return (
          <Stack gap={4}>
            <Tabs tabs={CALENDAR_TABS} label="Calendar" />
            <Inline gap={2} justify="between">
              <Select label="Projects" name="project" value={project} onChange={(e) => setProject(e.target.value)}>
                <option value="">All projects</option>
                {(projects.data?.projects ?? []).filter((p) => !p.archived).map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </Select>
              <Inline gap={1}>
                <Button size="sm" variant="quiet" aria-label="Previous two weeks" onClick={() => setFrom(addDays(from, -PERIOD_DAYS))}>‹</Button>
                <span>{formatCalendarDay(from, { weekday: false })} – {formatCalendarDay(last, { weekday: false })}</span>
                <Button size="sm" variant="quiet" aria-label="Next two weeks" onClick={() => setFrom(addDays(from, PERIOD_DAYS))}>›</Button>
              </Inline>
            </Inline>
            <div className={styles.columns}>
              <Card flush>
                {quiet && <p className={styles.muted} style={{ padding: 'var(--space-3) var(--space-4)' }}>Everyone is working these two weeks.</p>}
                <DayList calendar={calendar} teamName={teamName} />
                <DayTable calendar={calendar} />
              </Card>
              <Holidays holidays={calendar.holidays} admin={isAdmin} onChanged={() => void live.reload()} />
            </div>
          </Stack>
        );
      }}
    </Screen>
  );
}
