/* Shared pieces of the prototype: components from docs/ux/foundations.md section 7,
   the sheets of screens-review.md R4, and the faked actions. */

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const MR = id => DB.mrs.find(m => m.id === id);
const isAdmin = () => S.role === 'admin';
const nameOf = id => id === 'teo' ? 'You' : id === 'pipeline' ? 'Pipeline' : id === 'nobody' ? 'Nobody' : PEOPLE[id].name;
const nowHM = () => new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/* One outline set on a 24 px grid, 1.5 px stroke (foundations, section 10). */
const ICONS = {
  home: 'M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z',
  plans: 'M5 21V4M5 4.5h12l-2.5 4 2.5 4H5',
  calendar: 'M5 5.5h14a1 1 0 0 1 1 1V19a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6.5a1 1 0 0 1 1-1zM4 10h16M8 3.5v4M16 3.5v4',
  inbox: 'M4 13.5 6.6 5.7a1 1 0 0 1 1-.7h8.8a1 1 0 0 1 1 .7L20 13.5V18a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1zM4 13.5h4.5l1 2.5h5l1-2.5H20',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  members: 'M9 11a3.25 3.25 0 1 0 0-6.5A3.25 3.25 0 0 0 9 11zM3 19.5c0-3 2.7-5 6-5s6 2 6 5M16 11a3.25 3.25 0 0 0 0-6.5M21 19.5c0-2.3-1.4-4-3.8-4.7',
  projects: 'M4 7a1 1 0 0 1 1-1h4.3l2 2.2H19a1 1 0 0 1 1 1V18a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z',
  insights: 'M4 20h16M7 20v-6M12 20V5M17 20v-9',
  team: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1',
  settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
  filter: 'M4 6.5h16M7 12h10M10 17.5h4',
  ext: 'M14 5h5v5M19 5l-8 8M17 14v4a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1h4',
  back: 'M15 5l-7 7 7 7',
  chev: 'M9 6l6 6-6 6',
  down: 'M6 9l6 6 6-6',
  x: 'M6 6l12 12M18 6L6 18',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4',
  play: 'M8 5.5v13l10.5-6.5z',
  lock: 'M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3',
  puzzle: 'M9 4h6v4h4v6h-4v6H9v-4a2 2 0 1 0 0-4z',
  in: 'M17 7 7 17M7 9v8h8',
  out: 'M7 17 17 7M9 7h8v8',
  sidebar: 'M5 5h14a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM9.5 5v14',
  flag: 'M6 21V4M6 4.5h11l-2.3 3.5L17 11.5H6',
  pipeline: 'M6 8.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM18 20.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM6 8.5V14a4 4 0 0 0 4 4h5.5',
  spin: 'M12 4a8 8 0 1 0 8 8',
  you: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM5 20c0-3.3 3-5.5 7-5.5s7 2.2 7 5.5',
};
function ico(n, cls = '') {
  const sw = n === 'more' ? 2.6 : 1.5;
  return `<svg class="ico${cls ? ' ' + cls : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICONS[n]}"/></svg>`;
}
/* The logo from docs/balto-logo.svg, inlined so the folder needs no server. */
const LOGO = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" aria-hidden="true"><rect width="120" height="120" rx="28" fill="#4F46E5"/><path d="M21 60 C18 41 20 27 24.500 21.500 C27 18.500 31 18.500 34 20.500 C43 26 51 32 57 39 Z" fill="#F2A53A"/><path d="M99 60 C102 41 100 27 95.500 21.500 C93 18.500 89 18.500 86 20.500 C77 26 69 32 63 39 Z" fill="#F2A53A"/><path d="M27.500 47 C26 38.500 27 32 29.500 28.500 C36 31.500 41 35 45 39 Z" fill="#FFD9A0"/><path d="M92.500 47 C94 38.500 93 32 90.500 28.500 C84 31.500 79 35 75 39 Z" fill="#FFD9A0"/><path d="M60 32 C87 32 102 49 102 68 C102 90 83 101 60 101 C37 101 18 90 18 68 C18 49 33 32 60 32 Z" fill="#F2A53A"/><path d="M60 60 C55 51 41 50 33 59 C25 68 27 86 39 94 C46 98.500 53 101 60 101 C67 101 74 98.500 81 94 C93 86 95 68 87 59 C79 50 65 51 60 60 Z" fill="#FFF3D6"/><ellipse cx="44" cy="48" rx="4.200" ry="3" fill="#FFF3D6" transform="rotate(-12 44 48)"/><ellipse cx="76" cy="48" rx="4.200" ry="3" fill="#FFF3D6" transform="rotate(12 76 48)"/><ellipse cx="44.500" cy="67" rx="4" ry="4.600" fill="#3A281A"/><ellipse cx="75.500" cy="67" rx="4" ry="4.600" fill="#3A281A"/><circle cx="46" cy="65.200" r="1.400" fill="#FFFFFF"/><circle cx="77" cy="65.200" r="1.400" fill="#FFFFFF"/><ellipse cx="35.500" cy="78" rx="5.200" ry="3.200" fill="#FF9E8F" opacity="0.650"/><ellipse cx="84.500" cy="78" rx="5.200" ry="3.200" fill="#FF9E8F" opacity="0.650"/><path d="M55.800 74.500 Q60 72.300 64.200 74.500 Q63.800 78.800 60 79.800 Q56.200 78.800 55.800 74.500 Z" fill="#3A281A"/><path d="M60 79.800 L60 82.500 M60 82.500 Q56.500 87 52.800 83.500 M60 82.500 Q63.500 87 67.200 83.500" fill="none" stroke="#3A281A" stroke-width="2.200" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
function ring(s) {
  const a = 'class="ring" viewBox="0 0 16 16" aria-hidden="true"';
  const c = '<circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-width="1.6"/>';
  if (s === 'ok') return `<svg ${a}>${c}</svg>`;
  if (s === 'half') return `<svg ${a}>${c}<path d="M8 2a6 6 0 0 1 0 12z" fill="currentColor"/></svg>`;
  if (s === 'late') return `<svg ${a}><circle cx="8" cy="8" r="7" fill="currentColor"/><path d="M8 4.2v4.6M8 11.4v.4" stroke="var(--color-late-bg)" stroke-width="1.8" stroke-linecap="round"/></svg>`;
  if (s === 'commit') return `<svg ${a}><path d="M4 14V2.5h8l-1.6 3 1.6 3H4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>`;
  if (s === 'paused') return `<svg ${a}><path d="M5.5 3.5v9M10.5 3.5v9" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;
  if (s === 'held') return `<svg ${a}>${c}<path d="M3.5 12.5l9-9" stroke="currentColor" stroke-width="1.6"/></svg>`;
  if (s === 'done') return `<svg ${a}><path d="M3 8.5l3.2 3.2L13 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  return '';
}

/* --- Components --- */
const seenMin = mr => mr.seen + (S.data === 'old' ? 150 : 0);
const ago = m => m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
function clockOf(mr) {
  if (S.data === 'old' && ['ok', 'half', 'late'].includes(mr.clock.s)) return { s: 'held', t: `Reminder held: last seen ${ago(seenMin(mr))}` };
  return mr.clock;
}
function chip(c) {
  if (!c || !c.t) return '';
  if (c.s === 'none') return `<span class="status-text">${esc(c.t)}</span>`;
  return `<span class="chip ${c.s}">${ring(c.s)}${esc(c.t)}</span>`;
}
function seenStamp(mr) {
  if (mr.checking) return `<span class="seen old">Checking…</span>`;
  const m = seenMin(mr);
  return m < 30 ? '' : `<span class="seen ${m >= 120 ? 'old' : ''}">seen ${ago(m)}</span>`;
}
function avatar(id, size) { return `<span class="avatar ${size === 'md' ? 'md' : size ? 'lg' : ''}" data-h="${PEOPLE[id].hue}" aria-hidden="true">${PEOPLE[id].name[0]}</span>`; }
function holder(id, plain) {
  if (id === 'nobody') return `<span class="holder nobody">Nobody</span>`;
  if (id === 'pipeline') return `<span class="holder">Pipeline</span>`;
  return `<span class="holder">${plain ? '' : avatar(id)}${nameOf(id)}</span>`;
}
/* The leading avatar of a row or of the MR card: a person, the pipeline or nobody. */
function lead(id) {
  if (id === 'nobody') return `<span class="avatar md nobody" aria-hidden="true">?</span>`;
  if (id === 'pipeline') return `<span class="avatar md" aria-hidden="true">${ico('pipeline')}</span>`;
  return avatar(id, 'md');
}
function availText(p) { return p.avail === 'away' ? p.today : p.avail === 'capacity' ? 'At capacity' : 'Available'; }
function personChip(id) {
  const p = PEOPLE[id];
  return `<span class="person">${avatar(id)}<span>${p.name}</span><span class="status-dot ${p.avail === 'available' ? '' : p.avail}" title="${availText(p)}"></span></span>`;
}
function pipe(mr) {
  const t = { passed: ['check', 'pipeline passed'], running: ['spin', 'pipeline running'], failed: ['x', 'pipeline failed'] }[mr.pipeline];
  return t ? `<span class="pipe ${mr.pipeline}">${ico(t[0])}${t[1]}</span>` : '';
}
function flagsOf(mr) { return mr.flags.map(f => `<span class="flag ${f === 'Urgent' ? 'urgent' : ''}">${esc(f)}</span>`).join(' '); }
function btn(label, act, arg, cls = '', ext = false, attrs = '') {
  return `<button type="button" class="btn ${cls}" data-act="${act}" data-arg="${arg ?? ''}" ${attrs}>${label}${ext ? ico('ext') : ''}</button>`;
}
function seg(items, cur, act, cls = '') {
  return `<div class="seg ${cls}" role="tablist">${items.map(([v, l, n]) =>
    `<button type="button" role="tab" aria-selected="${v === cur}" data-act="${act}" data-arg="${v}">${l}${n != null ? ` <span class="num">${n}</span>` : ''}</button>`).join('')}</div>`;
}
function empty(text, extra = '', dog = false) {
  return `<div class="empty">${dog ? `<div class="dog" aria-hidden="true">${LOGO}</div>` : ''}<p>${text}</p>${extra}</div>`;
}
function reason(t) { return t ? `<p class="reason">${esc(t)}</p>` : ''; }
function field(label, input, help = '', error = '') {
  return `<div class="field"><label>${label}</label>${input}${help ? `<span class="help">${help}</span>` : ''}${error ? `<span class="error">${error}</span>` : ''}</div>`;
}
function choice(name, value, title, sub = '', checked = false, disabled = false, type = 'radio') {
  return `<label class="choice"><input type="${type}" name="${name}" value="${value}" ${checked ? 'checked' : ''} ${disabled ? 'disabled' : ''}><span><span>${title}</span>${sub ? `<br><span class="sub">${sub}</span>` : ''}</span></label>`;
}
function viewOnly() { return ''; } /* Decided 22 November 2026: no screen is view only on a phone. */

/* The API would return one primary action per MR and member, the other allowed actions,
   and a reason for each action that is not allowed. This function fakes that answer. */
function nextFor(mr) {
  const h = PEOPLE[mr.holder] ? PEOPLE[mr.holder].name : '';
  switch (mr.next) {
    case 'handback': return { label: 'Hand back to Ana', act: 'sheet', arg: 'handback:' + mr.id };
    case 'merge': return { label: 'Merge in GitLab', act: 'gitlab', arg: mr.id, ext: true };
    case 'nudge': return { label: 'Nudge', act: 'sheet', arg: 'nudge:' + mr.id };
    case 'nudged': return { status: `Nudged at ${mr.nudged}`, label: 'Reassign to Ben', act: 'sheet', arg: 'reassign:' + mr.id };
    case 'checks': return { why: 'The automated checks are still running.' };
    case 'wait': return { why: mr.sub || `${h} has ${mr.clock.t.replace(' left', '')} left` };
    default: return {};
  }
}

function mrRow(mr, ctx, first) {
  const sel = currentMrId() === mr.id ? 'selected' : '';
  let meta, actions, who = mr.author;
  if (ctx === 'mine') {
    const n = nextFor(mr);
    who = mr.holder;
    meta = `${holder(mr.holder, true)}<span>·</span><span>${esc(mr.sub || (mr.held ? `held ${mr.held}` : mr.state))}</span>`;
    actions = (n.status ? `<span class="status-text">${esc(n.status)}</span>` : '') +
      (n.label ? btn(n.label, n.act, n.arg, 'primary main', n.ext) : '') +
      (mr.list === 'mine' ? btn(ico('more') + '<span class="sr">More actions</span>', 'sheet', 'more:' + mr.id, 'icon') : '');
  } else if (ctx === 'team') {
    who = mr.holder;
    meta = `<span>${PEOPLE[mr.author].name}</span><span>·</span><span>${mr.project}</span><span>·</span>${holder(mr.holder, true)}`;
    actions = btn('Take it', 'sheet', 'take:' + mr.id, 'main');
  } else if (ctx === 'verify') {
    meta = `<span>Directed by ${PEOPLE[mr.author].name}</span><span>·</span><span>${mr.project}</span><span>·</span><span>${mr.size}</span>`;
    actions = btn('Open in GitLab', 'gitlab', mr.id, 'primary main', true);
  } else {
    meta = `<span>${PEOPLE[mr.author].name}</span><span>·</span><span>${mr.project}</span>${mr.jira ? `<span>·</span><span>${mr.jira}</span>` : ''}<span>·</span><span>${mr.size}</span>`;
    actions = btn('Review in GitLab', 'gitlab', mr.id, 'primary main', true) +
      btn(ico('more') + '<span class="sr">More actions</span>', 'sheet', 'more:' + mr.id, 'icon');
  }
  const stack = mr.stack ? `<span class="flag">${mr.stack} in stack</span>` : '';
  return `<div class="row has-lead ${sel} ${first ? 'first' : ''} ${mr.indent ? 'indent' : ''}" data-go="#/mr/${mr.id}" data-mr="${mr.id}" tabindex="0" role="link" aria-label="!${mr.id} ${esc(mr.title)}">
    <div class="row-lead">${lead(who)}</div>
    <div class="row-body">
      <div class="t"><span class="ref">!${mr.id}</span>${esc(mr.title)} ${flagsOf(mr)}</div>
      <div class="meta">${meta}</div>
      <div class="foot">${chip(clockOf(mr))}${ctx === 'mine' ? '' : pipe(mr)}${stack}${mr.started && !mr.checking ? '<span class="status-text">review in progress</span>' : ''}${seenStamp(mr)}</div>
    </div>
    <div class="row-actions">${actions}</div>
  </div>`;
}

/* --- Toasts --- */
function toast(text) {
  const t = { id: Math.random().toString(36).slice(2), text };
  S.toasts.push(t);
  setTimeout(() => { S.toasts = S.toasts.filter(x => x !== t); paintToasts(); }, 5000);
  paintToasts();
}
function paintToasts() {
  const el = document.querySelector('#app .toasts');
  if (el) el.innerHTML = S.toasts.map(t => `<div class="toast" role="status">${esc(t.text)}</div>`).join('');
}

/* --- Sheets (R4) --- */
function peopleChoices(exclude, proposed) {
  const rows = [
    ['ben', 'available now', '0 reviews today, 3 this week', false],
    ['ana', 'available now', '1 review today, 4 this week', false],
    ['mia', 'off until Fri 27 Nov', '', true],
    ['sam', 'at the limit of open reviews', '', true],
  ].filter(r => !exclude.includes(r[0]));
  return rows.map(([id, st, load, dis]) =>
    choice('to', id, `${PEOPLE[id].name} · ${st}`, load, id === proposed, dis)).join('');
}
function sheetHtml() {
  const sh = S.sheet; if (!sh) return '';
  const mr = sh.id ? MR(sh.id) : null;
  const ref = mr ? `!${mr.id}` : '';
  const author = mr ? PEOPLE[mr.author].name : '';
  const foot = (label, act, cls = 'primary') => `${btn(label, act, sh.id || '', cls + ' block')}${btn('Cancel', 'close', '', 'quiet block')}`;
  let h = '';
  switch (sh.kind) {
    case 'more': {
      const mine = mr.list === 'mine';
      const items = mine
        ? [['Mark urgent', 'sheet', 'urgent:' + mr.id], ['Reassign', 'sheet', 'reassign:' + mr.id], ['Change who reviews this MR', 'go', '#/plans/new?mr=' + mr.id], ['Open in GitLab', 'gitlab', mr.id, 'ext']]
        : [['Commit to a time', 'sheet', 'commit:' + mr.id], ["Can't review", 'sheet', 'cant:' + mr.id], [mr.snoozed ? 'Bring back from snooze' : 'Snooze to my next review window (13:30)', 'snooze', mr.id], ['I reviewed it', 'reviewed', mr.id], ['Open the MR card', 'go', '#/mr/' + mr.id]];
      h = `<h2>${ref} ${esc(mr.title)}</h2><div class="menu">${items.map(([l, a, g, i]) => btn(l + (i ? ico(i) : ''), a, g)).join('')}</div>${btn('Cancel', 'close', '', 'quiet block')}`;
      break;
    }
    case 'commit':
      h = mr.committed
        ? `<h2>Commit to a time</h2><p>You committed to 17:30. One commitment per round.</p>${btn('Close', 'close', '', 'block')}`
        : `<h2>I'll review ${ref}</h2><div class="stack tight">
          ${choice('when', 'Within 1 hour', 'Within 1 hour', `by ${nowHM()} + 1 h`, false)}
          ${choice('when', 'By end of day', 'By end of day', '17:30', true)}
          ${choice('when', 'Tomorrow morning', 'Tomorrow morning', '10:00', false)}</div>
          <p class="told">${author} sees your commitment. The next reminder moves to that time. One commitment per round.</p>${foot('Commit', 'do-commit')}`;
      break;
    case 'cant': {
      const spar = mr.plan === 'p1';
      h = `<h2>Can't review ${ref}</h2>
        <div class="field"><span class="label">Why? (optional)</span><div class="stack tight">
          ${choice('why', 'No capacity', 'No capacity')}${choice('why', 'Wrong person', 'Wrong person', 'You will not be picked for this MR again.')}${choice('why', 'Away', 'Away')}</div></div>
        <div class="field"><span class="label">Hand off to</span><div class="stack tight">${peopleChoices([mr.author, 'teo'], mr.author === 'ben' ? 'ana' : 'ben')}</div></div>
        ${spar ? `<p class="told">For this MR only. You stay sparring partner on ${mr.jira}. <a href="#/plans/p1" data-act="close">Step down in the plan</a>.</p>` : ''}
        <p class="told">The new reviewer and ${author} will be told. The new reviewer gets a fresh response clock.</p>${foot('Hand off', 'do-cant')}`;
      break;
    }
    case 'take':
      h = `<h2>Take ${ref}?</h2><p>${esc(mr.title)}</p><p class="told">${author}${mr.holder !== 'nobody' ? ` and ${PEOPLE[mr.holder].name}` : ''} will be told. You get a fresh response clock.</p>${foot('Take it', 'do-take')}`;
      break;
    case 'nudge':
      h = `<h2>Nudge ${PEOPLE[mr.holder].name} about ${ref}?</h2><p class="told">${PEOPLE[mr.holder].name} gets one reminder now. It counts towards their 3 reminders a day.</p>${foot('Nudge', 'do-nudge')}`;
      break;
    case 'reassign':
      h = `<h2>Reassign ${ref}</h2><p>${PEOPLE[mr.holder].name} has held it for ${mr.held} of working time.</p>
        <div class="stack tight">${peopleChoices([mr.author, mr.holder], 'ben')}</div>
        <p class="told">${PEOPLE[mr.holder].name} and the new reviewer will be told.</p>${foot('Reassign', 'do-reassign')}`;
      break;
    case 'urgent':
      h = `<h2>Mark ${ref} urgent</h2><div class="stack tight">${choice('why', 'incident', 'Incident', '', true)}${choice('why', 'blocks', 'Blocks several people')}</div>
        <p class="told">The reviewer is notified now, even in a review session or outside a review window. The team sees urgent marks. This would be the 3rd this month.</p>${foot('Mark urgent', 'do-urgent')}`;
      break;
    case 'handback':
      h = `<h2>Hand ${ref} back to Ana?</h2><p class="told">Round 2 starts with a new response clock for Ana. Ana will be told.</p>${foot('Hand back to Ana', 'do-handback')}`;
      break;
    case 'concern':
      h = `<h2>Record a concern on ${ref}</h2>${field('What is the concern?', '<textarea class="input" rows="3" placeholder="Describe the concern. Do not paste code."></textarea>')}
        <p class="told">${author}'s next action becomes “Fix or revert”. The Low lane for dependency updates is suspended until the team restores it.</p>${foot('Record the concern', 'do-concern', 'danger')}`;
      break;
    case 'avail':
      h = sh.step === 2
        ? `<h2>Away until</h2>${field('From now until', '<input class="input" type="date" value="2026-11-26">', 'Back Thu 27 Nov, 9:00')}
           <div class="card"><div class="stack tight small"><b>This affects</b><span>3 reviews you hold: !131, !124, !137. They are reassigned now and the authors are told.</span><span>1 ticket as sparring partner: PAY-123. Sam is told when an MR goes to a stand-in.</span></div></div>
           ${field('Reason (optional)', '<input class="input" type="text">', 'Only you see this.')}
           ${btn('Set away and hand off 3 reviews', 'do-away', '', 'primary block')}${btn('Back', 'sheet', 'avail', 'quiet block')}`
        : `<h2>Your availability</h2><div class="stack tight">
           ${choice('av', 'available', 'Available', '', S.avail === 'available')}
           ${choice('av', 'capacity', 'At capacity', 'Working, no new reviews as next developer. Sparring MRs still arrive.', S.avail === 'capacity')}
           ${choice('av', 'away', 'Away until…', 'Starts time off now.', S.avail === 'away')}</div>
           <p class="told">Today: working 9:00 to 17:00. Next time off: 25 to 26 Nov. <a href="#/calendar" data-act="close">Open my calendar</a></p>
           ${btn('Done', 'do-avail', '', 'primary block')}`;
      break;
    case 'filter':
      h = `<h2>Projects</h2><div class="stack tight">${choice('pf', 'all', 'All my projects', '', true, false, 'checkbox')}${['payments-api', 'payments-web'].map(p => choice('pf', p, p, '', true, false, 'checkbox')).join('')}
        <span class="caption">Other team projects</span>${choice('pf', 'infra-modules', 'infra-modules', '', false, false, 'checkbox')}</div>
        <p class="told">The filter changes what is shown, not what you are responsible for. Notifications ignore it.</p>${btn('Done', 'close', '', 'primary block')}`;
      break;
    case 'keys':
      h = `<h2>Keys</h2><dl class="kv">${[['j / k', 'Next and previous row'], ['Enter', 'Open the MR card'], ['o', 'Open in GitLab'], ['c', 'Commit to a time'], ['x', "Can't review"], ['n', 'Nudge'], ['r', 'Reassign'], ['Ctrl or ⌘ K', 'Command palette'], ['Esc', 'Close the sheet, then the card'], ['?', 'Show the keys']]
        .map(([k, v]) => `<dt class="mono">${k}</dt><dd>${v}</dd>`).join('')}</dl>${btn('Close', 'close', '', 'block')}`;
      break;
    case 'token':
      h = `<h2>Create a token</h2>${field('Name', '<input class="input" id="tok-name" value="Chrome on my desktop">')}
        <div class="field"><span class="label">What it may do</span><div class="stack tight">${choice('r1', 'sync', 'Sync', 'Send MR observations, add projects, create and change review plans', true, false, 'checkbox')}${choice('r2', 'read', 'Read', "Read my queue, my MRs and the state of the team's MRs", true, false, 'checkbox')}</div></div>
        ${field('Expires', '<select class="input"><option>In 90 days (20 Feb)</option><option>In 30 days</option><option>In 1 year</option></select>')}${foot('Create token', 'do-token')}`;
      break;
    case 'remove':
      h = `<h2>Remove ${PEOPLE[sh.id].full} from Payments?</h2><div class="card"><div class="stack tight small"><span>Their sessions end and their API tokens stop working.</span><span>${PEOPLE[sh.id].open} reviews they hold are reassigned.</span><span>Their open MRs go to “Needs owner”.</span><span>They are taken out of ${PEOPLE[sh.id].spar} review plans, and the leads are told.</span><span>Their history stays in the timelines.</span></div></div>${btn('Remove', 'fake', 'Removed. In the product the consequences above happen now.', 'danger block')}${btn('Cancel', 'close', '', 'quiet block')}`;
      break;
    case 'timeoff':
      h = `<h2>Add time off</h2><div class="line">${field('From', '<input class="input" type="date" value="2026-12-01">')}${field('To', '<input class="input" type="date" value="2026-12-02">')}</div>
        ${choice('part', 'p', 'Only part of a day', '', false, false, 'checkbox')}${field('Reason (optional)', '<input class="input" type="text">', 'Only you see this.')}
        <div class="card"><div class="stack tight small"><b>This affects</b><span>No reviews: you hold none on those days yet.</span><span>1 ticket as sparring partner: PAY-123.</span></div></div>
        ${btn('Add time off', 'fake', 'Time off added. From then on nothing is assigned to you on those days.', 'primary block')}${btn('Cancel', 'close', '', 'quiet block')}`;
      break;
  }
  return `<div class="overlay" data-overlay><div class="sheet" role="dialog" aria-modal="true" aria-label="Dialog">${h}</div></div>`;
}

function paletteHtml() {
  const mrs = DB.mrs.filter(m => m.list !== 'gone').slice(0, 6);
  return `<div class="overlay palette" data-overlay><div class="sheet" role="dialog" aria-modal="true" aria-label="Command palette">
    <div class="pal-in">${ico('search')}<input id="pal" type="text" placeholder="!131, PAY-123, a title, or a command" aria-label="Search"></div>
    <div id="pal-list">${paletteList('')}</div></div></div>`;
}
function paletteList(q) {
  q = q.toLowerCase();
  const m = DB.mrs.filter(x => x.list !== 'gone' && (`!${x.id} ${x.title} ${x.jira}`).toLowerCase().includes(q)).slice(0, 6)
    .map(x => `<a class="opt" href="#/mr/${x.id}" data-act="close-go">!${x.id} ${esc(x.title)} · <span class="muted">${nameOf(x.holder)} ${x.holder === 'teo' ? 'hold' : 'holds'}</span></a>`).join('');
  const go = [['Calendar', '#/calendar'], ['Members', '#/members'], ['Insights', '#/insights'], ['API tokens', '#/settings/tokens'], ['Review plans', '#/plans'], ['Inbox', '#/inbox']]
    .filter(([l]) => l.toLowerCase().includes(q)).map(([l, h]) => `<a class="opt" href="${h}" data-act="close-go">${l}</a>`).join('');
  const cmd = [['Set me away until…', 'sheet', 'avail'], ['New review plan', 'go', '#/plans/new']]
    .filter(([l]) => l.toLowerCase().includes(q)).map(([l, a, g]) => `<a class="opt" href="#" data-act="${a}" data-arg="${g}">${l}</a>`).join('');
  return (m ? `<div class="grp">Merge requests</div>${m}` : '') + (go ? `<div class="grp">Go to</div>${go}` : '') + (cmd ? `<div class="grp">Do</div>${cmd}` : '') || '<div class="grp">Nothing found</div>';
}

/* --- Faked actions. Each one stands for a call to the API. --- */
const MUTATING = /^(do-|snooze|reviewed|verify|spar-|who-|join-|revoke|plan-|push-|direct)/;
function handled(nid, text) { const n = DB.inbox.find(x => x.id === nid); if (n) { n.done = text; n.unread = false; } }
function leaveCard(mr) { if (currentMrId() === mr.id) location.hash = ['mine', 'draft'].includes(mr.list) ? '#/mine' : '#/queue'; }
/* Moves an MR's marker on the Home timeline. In the product the API returns the new moment. */
function retime(id, kind, at, later) {
  const drop = kind === 'target' ? ['target', 'move', 'commit'] : [kind];
  DB.today.events = DB.today.events.filter(e => !(e.mr === id && drop.includes(e.kind)));
  DB.today.events.push(later ? { mr: id, kind, later } : { mr: id, kind, at });
}
const commitAt = (id, when) => when === 'By end of day' ? retime(id, 'commit', 0, '17:30') : when === 'Tomorrow morning' ? retime(id, 'commit', 0, 'tomorrow') : retime(id, 'commit', DB.today.now + 60);
function picked(name) { const el = document.querySelector(`input[name="${name}"]:checked`); return el ? el.value : null; }

const ACT = {
  go(arg) { S.sheet = null; location.hash = arg; render(); },
  'close-go'() { S.sheet = null; S.palette = false; },
  tab(arg) { location.hash = '#/' + arg; },
  'nav-collapse'() { S.navCollapsed = !S.navCollapsed; render(); },
  toggle(arg) { S.open[arg] = !S.open[arg]; render(); },
  sheet(arg) { const [kind, id] = arg.split(':'); S.palette = false; S.sheet = { kind, id }; render(); },
  close() { S.sheet = null; S.palette = false; render(); },
  fake(arg) { S.sheet = null; toast(arg); render(); },
  gitlab(id) { S.gitlabOpened[id] = true; const mr = MR(id); if (mr && mr.holder === 'teo' && mr.list === 'queue') mr.started = true; S.sheet = null; toast(`In the product this opens !${id} in GitLab.`); render(); },
  snooze(id) { const mr = MR(id); mr.snoozed = !mr.snoozed; S.sheet = null; toast(mr.snoozed ? 'Hidden until 13:30. The response clock keeps running.' : 'Back in your queue.'); render(); },
  reviewed(id) {
    const mr = MR(id); mr.checking = true; S.sheet = null; render();
    setTimeout(() => {
      mr.list = 'gone'; mr.checking = false; handled('n1', 'reviewed');
      const next = DB.mrs.find(m => m.list === 'queue' && !m.snoozed);
      toast(`A browser confirmed your review of !${id}.` + (next ? ` Next: !${next.id}, about ${next.size.replace(' lines', '')} changed lines.` : ' Nothing is waiting on you.'));
      if (S.session) sessionAdvance(mr, 'reviewed'); leaveCard(mr); render();
    }, 1400);
  },
  'do-commit'(id) {
    const mr = MR(id), when = picked('when') || 'By end of day';
    const at = when === 'By end of day' ? '17:30' : when === 'Tomorrow morning' ? 'tomorrow 10:00' : 'in 1 hour';
    mr.clock = { s: 'commit', t: `You: ${at}` }; mr.committed = true; handled('n1', `committed: ${at}`); commitAt(id, when);
    S.sheet = null; toast(`Committed: ${when.toLowerCase()}. ${PEOPLE[mr.author].name} was told.`);
    if (S.session) sessionAdvance(mr, 'committed'); render();
  },
  'do-cant'(id) {
    const mr = MR(id), to = picked('to') || 'ben';
    mr.holder = to; mr.list = 'gone'; handled('n1', `handed off to ${PEOPLE[to].name}`);
    S.sheet = null; toast(`Handed off to ${PEOPLE[to].name}. ${PEOPLE[to].name} and ${PEOPLE[mr.author].name} were told.`);
    if (S.session) sessionAdvance(mr, 'handed off'); leaveCard(mr); render();
  },
  'do-take'(id) {
    const mr = MR(id); const prev = mr.holder;
    mr.holder = 'teo'; mr.list = 'queue'; mr.clock = { s: 'ok', t: '4 h left' }; mr.held = '0 min'; mr.reason = 'You took this MR.'; retime(id, 'target', DB.today.now + 240);
    S.sheet = null; toast(`!${id} is yours. ${PEOPLE[mr.author].name}${prev !== 'nobody' ? ` and ${PEOPLE[prev].name}` : ''} were told.`); render();
  },
  'do-nudge'(id) { const mr = MR(id); mr.next = 'nudged'; mr.nudged = nowHM(); S.sheet = null; toast(`${PEOPLE[mr.holder].name} got one reminder.`); render(); },
  'do-reassign'(id) {
    const mr = MR(id), to = picked('to') || 'ben', prev = PEOPLE[mr.holder].name;
    mr.holder = to; mr.clock = { s: 'ok', t: '4 h left' }; mr.held = '0 min'; mr.next = 'wait'; mr.sub = ''; mr.reason = `You reassigned it from ${prev}. ${PEOPLE[to].name}: 0 reviews today, 3 this week.`;
    retime(id, 'target', DB.today.now + 240);
    handled('n5', `reassigned to ${PEOPLE[to].name}`); S.sheet = null; toast(`Reassigned to ${PEOPLE[to].name}. ${prev} and ${PEOPLE[to].name} were told.`); render();
  },
  'do-urgent'(id) { const mr = MR(id); if (!mr.flags.includes('Urgent')) mr.flags.unshift('Urgent'); S.sheet = null; toast('Marked urgent. The reviewer is notified now.'); render(); },
  'do-handback'(id) {
    const mr = MR(id);
    Object.assign(mr, { holder: 'ana', group: 'others', state: 'Waiting for review', clock: { s: 'ok', t: '4 h left' }, held: '0 min', round: 2, next: 'wait', sub: '', reason: 'Round 2. Ana reviewed round 1.' });
    mr.flags.push('Round 2'); retime(id, 'target', DB.today.now + 240); S.sheet = null; toast('Handed back to Ana. Round 2 started.'); render();
  },
  verify(id) { const mr = MR(id); mr.list = 'gone'; toast('Verified. Added to the track record of dependency updates.'); leaveCard(mr); render(); },
  'do-concern'(id) { const mr = MR(id); mr.list = 'gone'; S.sheet = null; toast('Concern recorded. Ben was told: fix or revert. The Low lane for dependency updates is suspended.'); leaveCard(mr); render(); },
  'do-avail'() { const v = picked('av') || 'available'; if (v === 'away') { S.sheet = { kind: 'avail', step: 2 }; } else { S.avail = v; S.sheet = null; toast(v === 'capacity' ? 'At capacity. You get no new reviews as next developer.' : 'You are available.'); } render(); },
  'do-away'() { S.avail = 'away'; S.awayUntil = 'Thu 27 Nov'; DB.mrs.forEach(m => { if (m.list === 'queue') { m.list = 'gone'; } }); S.sheet = null; toast('You are away until Thu 27 Nov. 3 reviews were reassigned.'); render(); },
  back() { S.avail = 'available'; toast('Welcome back. You can be assigned again.'); render(); },
  'spar-yes'() { DB.request.state = 'accepted'; handled('n2', 'accepted'); DB.plans.unshift({ id: 'p5', key: 'PAY-150', sum: 'Payout reconciliation', project: 'payments-api', lead: 'sam', mode: 'Sparring', people: [['teo', 'accepted']], mine: 'spar', open: [], merged: [] }); toast('Accepted. Sam was told.'); render(); },
  'spar-no'() { DB.request.state = 'declined'; handled('n2', 'declined'); toast('Declined. Sam was told and Balto proposes someone else.'); render(); },
  'who-anyone'() { handled('n6', 'Anyone'); toast('PAY-160: each MR goes to the next developer.'); render(); },
  'join-yes'() { DB.joinRequest.state = 'approved'; toast('Luka Perić was approved and told by email.'); render(); },
  'join-no'() { DB.joinRequest.state = 'rejected'; toast('Request rejected. Luka Perić was told by email.'); render(); },
  'do-token'() { const name = (document.getElementById('tok-name') || {}).value || 'New token'; const t = { id: 't' + Date.now(), name, rights: 'Sync, Read', created: 'today', expires: '20 Feb', used: 'never' }; DB.tokens.unshift(t); S.tokenShown = t.id; S.sheet = null; render(); },
  'token-copied'() { S.tokenShown = null; toast('Copied. The token will not be shown again.'); render(); },
  revoke(id) { DB.tokens = DB.tokens.filter(t => t.id !== id); toast('Token revoked. It stops working now.'); render(); },
  'plan-end'(id) { const p = DB.plans.find(x => x.id === id); p.ended = true; toast('Plan ended. It stays visible as history.'); location.hash = '#/plans'; render(); },
  'plan-save'() {
    const mode = S.editorMode; const who = [...document.querySelectorAll('input[name="pp"]:checked')].map(x => x.value);
    if (mode === 'Pool' && who.length < 2) { toast('A pool needs at least two people.'); return; }
    if (mode === 'Sparring' && !who.length) { toast('Name at least one sparring partner.'); return; }
    DB.plans.unshift({ id: 'p' + Date.now(), key: 'PAY-160', sum: 'Chargeback webhooks', project: 'payments-api', lead: 'teo', mode, people: who.map(w => [w, mode === 'Sparring' ? 'asked' : '']), mine: 'lead', open: [], merged: [], warn: mode === 'Sparring' ? `Waiting for ${who.map(w => PEOPLE[w].name).join(' and ')} to accept. Until then MRs are assigned as in Anyone.` : '' });
    handled('n6', mode); toast(mode === 'Sparring' ? `${who.map(w => PEOPLE[w].name).join(' and ')} got one notification and can accept or decline.` : mode === 'Pool' ? 'Pool saved. Nobody is asked; each person hears from Balto when picked.' : 'Each MR goes to the next developer.');
    location.hash = '#/plans'; render();
  },
  'plan-mode'(arg) { S.editorMode = arg; render(); },
  'plan-tab'(arg) { S.planTab = arg; render(); },
  'push-state'(arg) { S.pushState = arg; if (arg === 'on') toast('Test notification sent: “Push works on this device”.'); render(); },
  set(arg) { const [k, v] = arg.split('='); S[k] = isNaN(v) ? v : Number(v); render(); },
  palette() { S.sheet = null; S.palette = true; render(); },
  session(arg) { arg === 'start' ? sessionStart() : arg === 'next' ? (S.session.phase = 'review', render()) : sessionEnd(); },
};
