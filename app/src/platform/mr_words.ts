// Sentences about a merge request that more than one screen shows. They word what the API
// returned and decide nothing.
import { formatMoment } from '../design_system';
import type { Schemas } from './api';

/** UC-05 E1: "Ana is back first: Mon 9:00", or that nobody is known to come back. */
export function backFirstText(nobody: NonNullable<Schemas['MrSummary']['nobodyEligible']>, now: Date = new Date()): string {
  if (nobody.backFirstName === null || nobody.backAt === null) return 'Nobody is eligible to review';
  return `${nobody.backFirstName} is back first: ${formatMoment(nobody.backAt, now)}`;
}
