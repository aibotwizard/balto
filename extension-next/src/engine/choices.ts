// The moments offered by "Commit to a time" (UX section 5, UC-07 A1), in the member's own hours.
import { BALTO_ZONE, createWorkingClock, type Instant } from '../core/clock';
import { localDateOf, localToUtcMs, parseLocalTime, weekdayOf } from '../core/clock/zone';
import type { MemberFile } from '../teamspace/schemas';
import { hoursOfFile } from './evaluate';

export type CommitChoice = { label: string; by: Instant };

export function commitChoices(now: Instant, file: MemberFile, holidays: string[] = []): CommitChoice[] {
  const hours = hoursOfFile(file, holidays);
  const clock = createWorkingClock(() => hours);
  const choices: CommitChoice[] = [{ label: 'Within 1 hour', by: clock.instantAfter('me', now, 60) }];
  const day = localDateOf(BALTO_ZONE, Date.parse(now));
  const today = file.workingHours[weekdayOf(day)];
  const end = today ? parseLocalTime(today.to) : null;
  if (end !== null) {
    const endAt = new Date(localToUtcMs(BALTO_ZONE, day, end)).toISOString();
    if (Date.parse(endAt) - Date.parse(now) > 90 * 60_000) choices.push({ label: 'By end of day', by: endAt });
  }
  const tomorrowStart = clock.nextDeliveryMoment('me', new Date(Date.parse(now) + 12 * 3600_000).toISOString(), true);
  choices.push({ label: 'Tomorrow morning', by: clock.instantAfter('me', tomorrowStart, 60) });
  return choices.filter((c, i, all) => all.findIndex((x) => x.by === c.by) === i && c.by > now);
}
