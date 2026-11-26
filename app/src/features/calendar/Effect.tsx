// "This affects" (UC-12 step 4, E1, A6): what a time-off entry would change, as the API worked it out.
import { useEffect, useState } from 'react';
import { Banner, Stack, formatCalendarDay } from '../../design_system';
import { ApiError, api, type Schemas } from '../../platform/api';
import { thinCoverText, workingDaysText } from './words';

export type EffectInput = Schemas['TimeOffPreviewInput'];

/** Asks the API for the effect of the dates, a moment after they stop changing. */
export function useEffectOf(input: EffectInput | null): { effect?: Schemas['TimeOffPreview']; error?: ApiError; loading: boolean } {
  const [state, setState] = useState<{ effect?: Schemas['TimeOffPreview']; error?: ApiError; loading: boolean }>({ loading: false });
  const key = input ? JSON.stringify(input) : '';
  useEffect(() => {
    if (!key) {
      setState({ loading: false });
      return;
    }
    let current = true;
    setState((previous) => ({ ...previous, loading: true }));
    const timer = window.setTimeout(() => {
      api
        .post<Schemas['TimeOffPreview']>('/calendar/time-off/preview', JSON.parse(key) as EffectInput)
        .then((effect) => current && setState({ effect, loading: false }))
        .catch((caught: unknown) => current && setState({ error: caught instanceof ApiError ? caught : new ApiError(0, 'offline', 'Balto cannot be reached.'), loading: false }));
    }, 250);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [key]);
  return state;
}

export function Effect({ effect, holdsText }: { effect: Schemas['TimeOffPreview']; holdsText?: string }) {
  const held = effect.heldReviews;
  return (
    <section aria-label="This affects" aria-live="polite">
      <Stack gap={2}>
        <h3>This affects</h3>
        <p>{workingDaysText(effect.workingDays)}</p>
        {held.length > 0 && (
          <div>
            <p>{held.length === 1 ? '1 review you hold' : `${held.length} reviews you hold`}</p>
            <ul>
              {held.map((mr) => (
                <li key={mr.id}>
                  {mr.reference} {mr.title}
                </li>
              ))}
            </ul>
            <p>{holdsText ?? 'Balto does not reassign reviews yet. Tell their authors, or change the reviewer in GitLab.'}</p>
          </div>
        )}
        {effect.sparringTickets.length > 0 && <p>{`Sparring partner on ${effect.sparringTickets.join(', ')}`}</p>}
        {effect.thinCover.map((item) => (
          <p key={`${item.projectId}-${item.day}`}>{thinCoverText(item)}</p>
        ))}
        {effect.mergesWith.length > 0 && <p>It joins your time off that starts {effect.mergesWith.map((day) => formatCalendarDay(day)).join(', ')}. They are saved as one.</p>}
        {effect.backfill && <Banner tone="info">Clocks for these days are recomputed. Reminders already sent stay sent.</Banner>}
      </Stack>
    </section>
  );
}
