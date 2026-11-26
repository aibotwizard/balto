// Value types of the working clock. Pure data: no database, no network, no current time.

/** ISO 8601 in UTC, for example "2026-11-23T09:00:00.000Z". */
export type Instant = string;
/** A calendar day in Bern time: "YYYY-MM-DD". */
export type LocalDate = string;
/** A wall-clock time in Bern time: "HH:MM". */
export type LocalTime = string;

export type Weekday = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

/** The days a member works and the hours on each. A day that is absent is not worked. */
export type WorkingPattern = { [day in Weekday]?: { from: LocalTime; to: LocalTime } };

/** Every member's days and hours are read in Bern time (BALTO_ZONE). There is no per-member zone. */
export type WorkingHours = {
  /** The pattern in force now, and on every day not covered by an earlier pattern. */
  pattern: WorkingPattern;
  /**
   * Patterns the member had before they changed it (UC-12 step 2: a change applies from the day it
   * was saved). Each covers the days before its `until`, back to the previous entry's `until`.
   */
  earlierPatterns?: { until: LocalDate; pattern: WorkingPattern }[];
  timeOff: { startsAt: Instant; endsAt: Instant }[];
  teamHolidays: LocalDate[];
  reviewWindows: LocalTime[];
};

export type WorkingHoursLookup = (member: string) => WorkingHours;

export interface WorkingClock {
  /**
   * Working minutes a member accrues between two instants. Zero when `to` is not after `from`.
   * The value is exact and may carry a fraction when the instants are not on a whole minute.
   */
  workingMinutesBetween(member: string, from: Instant, to: Instant): number;
  /**
   * The earliest instant at which a member will have accrued the given working minutes.
   * Returns `from` for zero or fewer minutes, and FAR_FUTURE when the member never accrues them.
   */
  instantAfter(member: string, from: Instant, minutes: number): Instant;
  /** The member's next working moment, honouring review windows unless urgent. */
  nextDeliveryMoment(member: string, from: Instant, urgent: boolean): Instant;
  isWorkingAt(member: string, at: Instant): boolean;
}

/** Monday to Friday, 09:00 to 17:00. */
export const DEFAULT_PATTERN: WorkingPattern = {
  mon: { from: '09:00', to: '17:00' },
  tue: { from: '09:00', to: '17:00' },
  wed: { from: '09:00', to: '17:00' },
  thu: { from: '09:00', to: '17:00' },
  fri: { from: '09:00', to: '17:00' },
};

/**
 * Returned when a member never reaches the asked moment: an empty pattern, or time off that
 * covers the whole search horizon. Callers must treat it as "never".
 */
export const FAR_FUTURE: Instant = '9999-12-31T23:59:59.999Z';
