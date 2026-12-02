// The board of one moment, from what is stored. Used by the views, the badge and the dispatcher.
import type { Instant } from '../core/clock';
import { emptyMemberFile, type MemberFile } from '../teamspace/schemas';
import { memberOf } from '../teamspace/space';
import type { AgreementValues } from '../core/roster/agreement_rules';
import { agreementValues } from './agreement';
import { evaluate } from './evaluate';
import type { Board, Stored } from './model';

/** The member's own file: in a team the one in the team space; alone the one kept in this browser. */
export function myFileOf(stored: Stored): MemberFile {
  const me = stored.settings.me?.username;
  if (stored.settings.mode === 'team' && me) {
    const inSpace = memberOf(stored.cache.space, me)?.file.value;
    if (inSpace) return inSpace;
  }
  return stored.local ?? emptyMemberFile();
}

export const EMPTY_BOARD: Board = { waiting: [], mine: [], needsReviewer: [], team: [], dismissed: [], snoozed: [], returnedKeys: [], offUntil: null, planned: [], holdersByKey: {}, alert: 'none' };

export function boardOf(stored: Stored, now: Instant): Board {
  const { settings, cache } = stored;
  if (!settings.me || !settings.mode) return EMPTY_BOARD;
  const keys = new Set([...cache.mine, ...cache.team]);
  return evaluate({
    now,
    me: settings.me,
    observations: [...keys].flatMap((k) => (cache.mrs[k] ? [cache.mrs[k].observation] : [])),
    mine: new Set(cache.mine),
    space: settings.mode === 'team' ? cache.space : null,
    myFile: myFileOf(stored),
    firstSeen: cache.firstSeen,
    snoozes: stored.log.snoozes,
    dismissed: stored.log.dismissed,
    returned: stored.log.returned,
    own: settings.own,
    jiraBase: jiraBaseOf(stored),
  });
}

/** The agreement in force for this member: the team's, or their own way of working when alone. */
export function valuesOf(stored: Stored): AgreementValues {
  const team = stored.settings.mode === 'team';
  return agreementValues(team ? stored.cache.space?.team.value?.agreement : null, team ? null : stored.settings.own);
}

/** Where tickets open: the address the member set in this browser, else the team's (rule 21: never a fixed one). */
export function jiraBaseOf(stored: Stored): string | null {
  return stored.settings.jiraUrl ?? (stored.settings.mode === 'team' ? (stored.cache.space?.team.value?.jiraUrl ?? null) : null);
}
