// The worker: what Balto does by the clock, not on a request (C2). It runs every minute and each
// step is safe to run twice: it names reviewers after the grace period (UC-05), and hands the
// reminders that are due to the dispatcher (UC-09). With nothing due it costs two reads.
import { nameDueReviewers } from './assignment/name_reviewer';
import type { Deps } from './core/ports';
import { dispatchDue, type Dispatched } from './dispatch/dispatcher';

export async function runWorker(deps: Deps): Promise<{ named: number } & Dispatched> {
  const named = await nameDueReviewers(deps);
  return { named, ...(await dispatchDue(deps)) };
}
