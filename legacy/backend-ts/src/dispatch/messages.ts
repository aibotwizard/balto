// What each notification of the ladder says (UX, notifications 4.2). Data only: a channel decides
// how it looks. Nothing here but the MR's title and reference comes from GitLab: never a diff, a
// comment or a description (constitution article 12).
import { BALTO_ZONE, localTimeOf } from '../core/clock/zone';
import type { ReminderStep } from '../core/escalation/ladder';
import type { MemberDoc, MergeRequestDoc } from '../core/model';
import type { NotificationMessage, Stored } from '../core/ports';

const URGENT_REASONS = { incident: 'Production incident', blocks_several: 'Blocks several people' } as const;

export function messageFor(step: ReminderStep, mr: Stored<MergeRequestDoc>, members: Stored<MemberDoc>[], baseUrl: string, id: string): NotificationMessage {
  const first = (memberId: string | null | undefined, fallback: string): string => members.find((m) => m.id === memberId)?.firstName ?? fallback;
  const author = first(mr.accountable?.memberId, mr.authorName);
  const reviewers = mr.holder?.kind === 'reviewers' ? mr.holder.people.map((p) => first(p.memberId, p.name)).join(' and ') : 'The reviewer';
  const promise = (mr.commitments ?? []).filter((c) => c.round === mr.round).map((c) => c.promisedFor).sort()[0];
  const away = (mr.handOffs ?? []).filter((h) => h.reason === 'away').pop();
  const size = mr.changedLines === null ? '' : ` · ${mr.changedLines} lines`;
  const text: Record<Exclude<ReminderStep, 'holder_away'>, [title: string, body: string]> = {
    assigned: mr.round > 1 ? [`Round ${mr.round}: ${mr.title}`, `${author} handed back.`] : [`Review: ${mr.title}`, `${author}${size}`],
    urgent: [`Urgent: ${mr.title}`, `${author}${mr.urgent?.reason ? `: ${URGENT_REASONS[mr.urgent.reason]}` : ''}${size}`],
    target_missed: [`Past target: ${mr.title}`, `${author} is waiting for your review.`],
    commitment_missed: [`You committed to ${promise ? localTimeOf(BALTO_ZONE, Date.parse(promise)) : 'a time'}: ${mr.title}`, `${author} is still waiting.`],
    nudged: [`Past target: ${mr.title}`, `${author} nudged you.`],
    reassign_offer: [`Still waiting: ${mr.title}`, `${reviewers} has not responded. You can reassign the review.`],
    author_idle: [`Your move: ${mr.title}`, 'It has waited on you for 24 working hours.'],
    unmerged: [`Ready to merge: ${mr.title}`, 'Approved, and not merged for 24 working hours.'],
    away_reassigned: [`Reassigned: ${mr.title}`, `${first(away?.from, 'The reviewer')} is away. ${away?.to ? `${first(away.to, 'Someone else')} reviews it now.` : 'It needs a reviewer.'}`],
  };
  const [title, body] = text[step === 'holder_away' ? 'assigned' : step];
  return { id, step, urgent: step === 'urgent', title, body, link: `${baseUrl}/merge-requests/${mr.id}` };
}
