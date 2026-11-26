/* Made-up data for the Balto prototype. In the product every value here comes from the API:
   holders, clocks, allowed actions and reasons are never computed in the client. */

const PEOPLE = {
  teo: { id: 'teo', hue: 1, name: 'Teo', full: 'Teo Marić', role: 'Member', projects: ['payments-api', 'payments-web'], today: 'Working', avail: 'available', nextOff: '25 to 26 Nov', open: 3, todayN: 0, week: 3, spar: 1, ext: 'reported 3 min ago', extOk: true },
  ana: { id: 'ana', hue: 2, name: 'Ana', full: 'Ana Kovač', role: 'Member', projects: ['payments-api', 'payments-web'], today: 'Working', avail: 'available', nextOff: '22 Dec', open: 2, todayN: 1, week: 4, spar: 1, ext: 'reported 3 min ago', extOk: true },
  ben: { id: 'ben', hue: 3, name: 'Ben', full: 'Ben Horvat', role: 'Member', projects: ['payments-api', 'infra-modules'], today: 'Working', avail: 'available', nextOff: '—', open: 0, todayN: 0, week: 3, spar: 0, ext: 'reported 12 min ago', extOk: true },
  mia: { id: 'mia', hue: 4, name: 'Mia', full: 'Mia Novak', role: 'Member', projects: ['payments-web'], today: 'Off, back Fri 27 Nov', avail: 'away', nextOff: 'now', open: 1, todayN: 1, week: 3, spar: 2, ext: 'reported 2 days ago', extOk: true },
  sam: { id: 'sam', hue: 5, name: 'Sam', full: 'Sam Babić', role: 'Admin', projects: ['payments-api'], today: 'Working', avail: 'capacity', nextOff: '—', open: 5, todayN: 2, week: 7, spar: 2, ext: '', extOk: false, problem: 'No extension connected' },
};

const PROJECTS = [
  { id: 'payments-api', open: 9, members: ['teo', 'ana', 'ben', 'sam'], seen: '3 min ago', state: 'Tracked', target: '4 h (team)' },
  { id: 'payments-web', open: 4, members: ['teo', 'ana', 'mia'], seen: '12 min ago', state: 'Tracked', target: '4 h (team)' },
  { id: 'infra-modules', open: 2, members: ['ben'], seen: '2 h ago', state: 'Tracked', target: '8 h (project)', warn: 'Fewer than two allocated members' },
  { id: 'archive-exports', open: 0, members: [], seen: '14 Oct', state: 'Archived', target: '—' },
];

function freshData() {
  return {
    /* Today's events on the member's working hours, in minutes from midnight. In the product the API returns
       these moments: only the server knows working hours, time off and holidays. */
    today: { from: 540, to: 1020, now: 645, events: [
      { mr: '131', kind: 'target', at: 570 }, { mr: '124', kind: 'target', at: 755 }, { mr: '139', kind: 'snooze', at: 810 },
      { mr: '137', kind: 'target', at: 845 }, { mr: '139', kind: 'target', at: 875 }, { mr: '412', kind: 'target', later: 'tomorrow' },
      { mr: '119', kind: 'move', at: 560 }, { mr: '128', kind: 'move', at: 595 }, { mr: '133', kind: 'target', at: 625 }, { mr: '135', kind: 'target', at: 835 },
    ] },
    mrs: [
      { id: '131', title: 'Retry failed webhooks', project: 'payments-api', author: 'sam', holder: 'teo', list: 'queue', state: 'Waiting for review',
        clock: { s: 'late', t: '1 h 15 min past target' }, held: '5 h 15 min', size: '96 lines', pipeline: 'passed', jira: 'PAY-123', flags: ['Urgent'], seen: 3, seenBy: 'Sam',
        reason: "You are Sam's sparring partner on PAY-123.", round: 1, branch: 'retry-webhooks → main', ai: '4 answered, 0 open', evidence: true, plan: 'p1',
        ticket: { sum: 'Payment retries', meta: 'Story · High · In progress', epic: 'Reliable payouts' },
        tl: [['pipeline', 'Pipeline · automated checks', '12 min', 12], ['author', 'Sam · AI findings answered', '1 h 05 min', 65], ['nobody', 'Nobody · needs reviewer', '4 min', 6], ['reviewer', 'You · waiting for review', '5 h 15 min so far', 315]],
        marks: ['Sam marked it urgent · 9:58'] },
      { id: '124', title: 'Fix rounding in refunds', project: 'payments-api', author: 'ben', holder: 'teo', list: 'queue', state: 'Waiting for review',
        clock: { s: 'half', t: '1 h 50 min left' }, held: '2 h 10 min', size: '40 lines', pipeline: 'passed', jira: 'PAY-98', flags: ['Round 2'], seen: 8, seenBy: 'Ben',
        reason: 'You reviewed round 1.', round: 2, branch: 'fix-refund-rounding → main', ai: '2 answered, 0 open', evidence: true,
        ticket: { sum: 'Refunds are off by one cent', meta: 'Bug · Medium · In review', epic: '' } },
      { id: '137', title: 'Bump the SDK', project: 'payments-web', author: 'mia', holder: 'teo', list: 'queue', state: 'Waiting for review',
        clock: { s: 'ok', t: '3 h 20 min left' }, held: '40 min', size: '12 lines', pipeline: 'running', jira: '', flags: ['Standing in for Ana'], seen: 12, seenBy: 'Ana',
        reason: 'You are standing in for Ana on this MR. You are next: 0 reviews today, 3 this week.', round: 1, branch: 'bump-sdk → main', ai: '0 open', evidence: true },
      { id: '139', title: 'Tidy the retry logs', project: 'payments-api', author: 'ana', holder: 'teo', list: 'queue', snoozed: true, state: 'Waiting for review',
        clock: { s: 'ok', t: '3 h 50 min left' }, held: '10 min', size: '22 lines', pipeline: 'passed', jira: 'PAY-123', flags: [], seen: 5, seenBy: 'Ana',
        reason: 'You are next: 0 reviews today, 3 this week.', round: 1, branch: 'tidy-retry-logs → main', ai: '1 answered, 0 open', evidence: true },
      { id: '412', title: 'Update lodash to 4.17.22', project: 'infra-modules', author: 'ben', holder: 'teo', list: 'verify', state: 'Awaiting verification',
        clock: { s: 'ok', t: '6 h 40 min left' }, held: '1 h 20 min', size: '14 lines', pipeline: 'passed', jira: '', flags: ['Agent', 'Low lane'], seen: 20, seenBy: 'Ben',
        reason: 'You are next. Work type: dependency updates.', round: 0, branch: 'deps/lodash → main', ai: '0 open', evidence: true, lane: 'Low · decided by gate 5, track record', agentBy: 'Ben' },
      { id: '140', title: 'Add currency to exports', project: 'payments-api', author: 'ben', holder: 'nobody', list: 'needs', state: 'Needs reviewer',
        clock: { s: 'late', t: 'No reviewer for 12 min' }, held: '12 min', size: '58 lines', pipeline: 'passed', jira: 'PAY-142', flags: [], seen: 4, seenBy: 'Ben',
        reason: 'Nobody was free: Ana and Sam are at the limit of open reviews.', round: 1, branch: 'export-currency → main', ai: '1 answered, 0 open', evidence: true },
      { id: '129', title: 'Cache the FX rates', project: 'payments-web', author: 'ana', holder: 'mia', list: 'past', state: 'Waiting for review',
        clock: { s: 'late', t: '2 h past target' }, held: '6 h', size: '130 lines', pipeline: 'passed', jira: 'PAY-110', flags: [], seen: 9, seenBy: 'Ana',
        reason: 'Mia was next when it was assigned. Her time off started after that.', round: 1, branch: 'fx-cache → main', ai: '3 answered, 0 open', evidence: true },
      { id: '127', title: 'Rate limit the export API', project: 'payments-api', author: 'ben', holder: 'sam', list: 'past', state: 'Waiting for review',
        clock: { s: 'late', t: '40 min past target' }, held: '4 h 40 min', size: '74 lines', pipeline: 'passed', jira: 'PAY-139', flags: [], seen: 14, seenBy: 'Ben',
        reason: 'Sam is in the pool for PAY-139.', round: 1, branch: 'export-rate-limit → main', ai: '0 open', evidence: true },

      { id: '128', title: 'Split the ledger writer', project: 'payments-api', author: 'teo', holder: 'teo', list: 'mine', group: 'move', state: 'With author',
        clock: { s: 'none', t: '' }, held: '50 min', size: '210 lines', pipeline: 'passed', jira: 'PAY-140', flags: [], seen: 2, seenBy: 'your',
        sub: '3 threads from Ana', reviewer: 'ana', next: 'handback', round: 1, branch: 'split-ledger-writer → main', ai: '5 answered, 0 open', evidence: true, plan: 'p4',
        reason: 'Ana requested changes. Hand back when the threads are answered.' },
      { id: '119', title: 'Add idempotency keys', project: 'payments-api', author: 'teo', holder: 'teo', list: 'mine', group: 'move', state: 'Ready to merge',
        clock: { s: 'none', t: '' }, held: '1 h 25 min', size: '64 lines', pipeline: 'passed', jira: 'PAY-131', flags: [], seen: 2, seenBy: 'your',
        sub: 'approved by Ben', next: 'merge', round: 1, branch: 'idempotency-keys → main', ai: '2 answered, 0 open', evidence: true, plan: 'p2',
        reason: 'All required approvals are given.' },
      { id: '133', title: 'Ledger export, part 2', project: 'payments-api', author: 'teo', holder: 'ana', list: 'mine', group: 'others', state: 'Waiting for review',
        clock: { s: 'late', t: '20 min past target' }, held: '4 h 20 min', size: '180 lines', pipeline: 'passed', jira: 'PAY-140', flags: [], seen: 6, seenBy: 'your', stack: '1 of 3',
        next: 'nudge', round: 1, branch: 'ledger-export-2 → main', ai: '3 answered, 0 open', evidence: true, plan: 'p4',
        reason: 'Ana is your sparring partner on PAY-140.' },
      { id: '135', title: 'Ledger export, part 3', project: 'payments-api', author: 'teo', holder: 'ana', list: 'mine', group: 'others', indent: true, state: 'Waiting for review',
        clock: { s: 'ok', t: '3 h 10 min left' }, held: '50 min', size: '150 lines', pipeline: 'passed', jira: 'PAY-140', flags: [], seen: 6, seenBy: 'your', stack: '2 of 3',
        sub: 'waits for !133', next: 'wait', round: 1, branch: 'ledger-export-3 → ledger-export-2', ai: '1 answered, 0 open', evidence: true, plan: 'p4',
        reason: 'Ana is your sparring partner on PAY-140.' },
      { id: '136', title: 'Retry policy config', project: 'payments-api', author: 'teo', holder: 'pipeline', list: 'mine', group: 'others', state: 'Automated checks',
        clock: { s: 'none', t: 'Checks running' }, held: '6 min', size: '30 lines', pipeline: 'running', jira: 'PAY-123', flags: [], seen: 1, seenBy: 'your',
        next: 'checks', round: 1, branch: 'retry-policy → main', ai: 'AI review running', evidence: true,
        reason: 'A person is asked only after the automated checks are answered.' },
      { id: '141', title: 'Ledger export, part 4', project: 'payments-api', author: 'teo', holder: 'teo', list: 'draft', state: 'Draft',
        clock: { s: 'none', t: 'Draft' }, held: '', size: '90 lines', pipeline: 'none', jira: 'PAY-140', flags: [], seen: 30, seenBy: 'your', stack: '3 of 3', round: 0, branch: 'ledger-export-4 → ledger-export-3', ai: '—', evidence: false, plan: 'p4', reason: 'Draft. No clock and no reminders.' },
      { id: '142', title: 'Spike: outbox pattern', project: 'payments-web', author: 'teo', holder: 'teo', list: 'draft', state: 'Draft',
        clock: { s: 'none', t: 'Draft' }, held: '', size: '340 lines', pipeline: 'failed', jira: '', flags: [], seen: 95, seenBy: 'your', round: 0, branch: 'spike-outbox → main', ai: '—', evidence: false, reason: 'Draft. No clock and no reminders.' },
    ],
    plans: [
      { id: 'p1', key: 'PAY-123', sum: 'Payment retries', project: 'payments-api', lead: 'sam', mode: 'Sparring', people: [['ana', 'accepted'], ['teo', 'accepted']], mine: 'spar', open: ['131', '139'], merged: [['!118 Webhook retry table', 'Ana'], ['!121 Retry worker', 'Ana'], ['!126 Retry metrics', 'You']] },
      { id: 'p4', key: 'PAY-140', sum: 'Ledger export', project: 'payments-api', lead: 'teo', mode: 'Sparring', people: [['ana', 'accepted']], mine: 'lead', open: ['128', '133', '135', '141'], merged: [['!122 Ledger export, part 1', 'Ana']] },
      { id: 'p2', key: 'PAY-131', sum: 'Idempotent payments', project: 'payments-api', lead: 'teo', mode: 'Pool', people: [['ben', ''], ['mia', ''], ['sam', '']], mine: 'lead', open: ['119'], merged: [] },
      { id: 'p3', key: '', sum: 'Payment refactor', project: 'payments-web', lead: 'teo', mode: 'Sparring', people: [['ben', 'asked']], mine: 'lead', open: [], merged: [], warn: 'Waiting for Ben to accept. Until then MRs are assigned as in Anyone.' },
    ],
    request: { id: 'n2', key: 'PAY-150', sum: 'Payout reconciliation', project: 'payments-api', lead: 'sam', state: 'open' },
    inbox: [
      { id: 'n1', day: 'Today', kind: 'review', mr: '131', title: 'Past target: Retry failed webhooks', body: 'Sam has waited 5 h of working time.', at: '10:02', unread: true, b: ['Commit: by end of day', "Can't review"] },
      { id: 'n2', day: 'Today', kind: 'spar', title: 'Sam asks you to spar on PAY-150', body: 'Payout reconciliation · payments-api', at: '9:41', unread: true, b: ['Accept', 'Decline'] },
      { id: 'n5', day: 'Today', kind: 'waiting', mr: '133', title: 'Still waiting: Ledger export, part 2', body: 'Ana has not responded. Ben is available now.', at: '9:20', unread: false, b: ['Reassign to Ben'] },
      { id: 'n3', day: 'Today', kind: 'info', mr: '135', title: 'Ana is reviewing Ledger export, part 3', body: 'Inbox only. No push was sent.', at: '9:15', unread: false, b: [] },
      { id: 'n4', day: 'Yesterday', kind: 'merge', mr: '119', title: 'Ready to merge: Add idempotency keys', body: 'Approved by Ben.', at: '16:40', unread: false, b: ['Merge in GitLab'] },
      { id: 'n6', day: 'Yesterday', kind: 'who', title: 'Who reviews PAY-160?', body: 'No answer means Anyone.', at: '14:05', unread: false, b: ['Anyone', 'Choose'] },
      { id: 'n7', day: 'Yesterday', kind: 'info', title: 'Daily digest: 2 MRs are past target', body: 'Cache the FX rates · Rate limit the export API', at: '9:00', unread: false, b: [], go: '#/queue' },
    ],
    tokens: [
      { id: 't1', name: 'Chrome on my laptop', rights: 'Sync, Read', created: '2 Nov', expires: '31 Jan', used: '3 min ago' },
      { id: 't2', name: 'Plan script for agents', rights: 'Sync', created: '10 Oct', expires: '28 Nov', used: 'yesterday', soon: true },
    ],
    timeoff: [
      { from: 'Tue 25', to: 'Wed 26 Nov', days: '2 working days', reason: 'Dentist' },
      { from: 'Mon 22', to: 'Wed 24 Dec', days: '3 working days', reason: '' },
    ],
    partner: { who: 'ana', state: 'accepted', narrow: false },
    joinRequest: { name: 'Luka Perić', email: 'luka@company.com', at: '9:41', state: 'open' },
    attention: [
      { kind: 'Needs owner', text: '!143 Nightly dependency sweep · agent-written, no assignee', act: 'Name an owner' },
      { kind: 'No extension connected', text: 'Sam Babić · Balto does not know what Sam sees in GitLab', act: 'Remind Sam' },
      { kind: 'Fewer than two reviewers', text: 'infra-modules · only Ben is allocated', act: 'Allocate members' },
      { kind: 'Join request', text: 'Luka Perić · luka@company.com · asked 9:41', act: 'Open Members' },
    ],
  };
}

let DB = freshData();

/* View state of the prototype. */
const S = {
  role: 'member', data: 'normal', frame: 'auto', theme: 'system', push: 'chrome',
  tab: 'queue', open: { snoozed: false, needs: false, past: false, drafts: false, ended: false },
  sheet: null, toasts: [], session: null, avail: 'available', awayUntil: '',
  planTab: 'lead', pushState: 'ready', tokenShown: null, setupStep: 1, signStep: 1, createStep: 1, joinStep: 1,
  navCollapsed: false, todayView: 'line', insightSplit: 'none', calMode: 'mine', editorMode: 'Anyone', gitlabOpened: {},
};
