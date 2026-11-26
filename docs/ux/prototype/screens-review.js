/* Screens R1 to R9, N1 and N2. See docs/ux/screens-review.md and docs/ux/notifications.md. */

function listOf(name) {
  if (S.data === 'empty' && ['queue', 'mine', 'draft', 'verify'].includes(name)) return [];
  return DB.mrs.filter(m => m.list === name);
}
function group(key, label, items, ctx, forceOpen) {
  if (!items.length) return '';
  const open = forceOpen || S.open[key];
  return `<button type="button" class="group-head" data-act="toggle" data-arg="${key}" aria-expanded="${open}">${ico('chev')}${label}<span class="n">${items.length}</span></button>
    ${open ? `<div class="group">${items.map(m => mrRow(m, ctx)).join('')}</div>` : ''}`;
}

/* R1 */
function colQueue() {
  const q = listOf('queue').filter(m => !m.snoozed), snoozed = listOf('queue').filter(m => m.snoozed);
  const verify = listOf('verify'), needs = listOf('needs'), past = listOf('past');
  const none = q.length === 0;
  let h = `<div class="col-head"><h2>Waiting on me <span class="n">${q.length}</span></h2>${q.length ? btn(ico('play') + 'Start session', 'session', 'start') : ''}</div>`;
  if (S.avail === 'away') h += `<div class="card warn note"><div class="line between"><span>You are away until ${S.awayUntil || 'Thu 27 Nov'}. Nothing new is assigned to you.</span>${btn("I'm back", 'back')}</div></div>`;
  if (S.pushState === 'blocked') h += `<div class="card warn note"><div class="line between"><span>Balto cannot reach you. Turn on push or connect chat.</span><a class="btn" href="#/settings/notifications">Fix</a></div></div>`;
  h += none ? empty('Nothing is waiting on you.', '', true) : `<div class="group">${q.map((m, i) => mrRow(m, 'queue', i === 0)).join('')}</div>`;
  if (verify.length) h += `<div class="group-head">To verify <span class="n">${verify.length}</span> <span class="flag">Phase 3</span></div><div class="group">${verify.map(m => mrRow(m, 'verify')).join('')}</div>`;
  h += group('snoozed', 'Snoozed until 13:30', snoozed, 'queue');
  h += group('needs', 'Needs reviewer in the team', needs, 'team', none);
  h += group('past', 'Past target in the team', past, 'team', none);
  return h;
}

/* R2 */
function colMine() {
  const mine = listOf('mine'), move = mine.filter(m => m.group === 'move'), others = mine.filter(m => m.group === 'others'), drafts = listOf('draft');
  let h = `<div class="col-head"><h2>My MRs <span class="n">${mine.length}</span></h2></div>`;
  if (!mine.length && !drafts.length) return h + empty('You have no open MRs. They appear here when a browser with the extension sees them.');
  if (move.length) h += `<div class="group-head">Your move <span class="n">${move.length}</span></div><div class="group">${move.map(m => mrRow(m, 'mine', true)).join('')}</div>`;
  if (others.length) h += `<div class="group-head">Waiting on others <span class="n">${others.length}</span></div><div class="group">${others.map((m, i) => mrRow(m, 'mine', i === 0)).join('')}</div>`;
  h += group('drafts', 'Drafts', drafts, 'mine');
  return h;
}

/* The overview on top of Home: today's events on the member's working hours, and one summary per list.
   It shows what the two lists already hold. Every moment and every state comes from the API. */
const hm = m => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
function todayEvents() {
  if (S.data === 'empty') return [];
  const t = DB.today, span = t.to - t.from;
  const evs = t.events.map(e => ({ ...e, m: MR(e.mr) })).filter(({ m, kind }) => {
    if (!m || !['queue', 'verify', 'mine'].includes(m.list)) return false;
    if (kind === 'move') return m.group === 'move';
    if (kind === 'snooze') return !!m.snoozed;
    if (kind === 'commit') return !!m.committed;
    return m.list !== 'mine' || (m.group === 'others' && PEOPLE[m.holder]);
  }).map(e => {
    const m = e.m, s = clockOf(m).s, at = e.later || hm(e.at);
    const lane = m.list === 'mine' ? 'out' : 'in';
    const who = lane === 'out' && m.holder !== 'teo' ? ` · ${PEOPLE[m.holder].name} holds it` : '';
    const look = e.kind === 'target' ? (['late', 'half', 'held'].includes(s) ? s : 'ok') : e.kind === 'snooze' ? 'paused' : e.kind;
    const text = e.kind === 'snooze' ? `returns from snooze at ${at}`
      : e.kind === 'move' ? `became your move at ${at}${m.sub ? ' · ' + m.sub : ''}`
      : e.kind === 'commit' ? `you committed to review it${e.later ? ', ' + at : ' by ' + at}`
      : m.list === 'verify' ? `reaches its verification target ${at}`
      : s === 'late' || e.at < t.now ? `went past its response target at ${at}${who}`
      : s === 'held' ? `response target at ${at} · the reminder is held${who}`
      : `reaches its response target at ${at}${who}`;
    return { ...e, lane, look, text, when: at, off: !!e.later || e.at > t.to, pct: e.later ? 100 : Math.max(0, Math.min(100, (e.at - t.from) / span * 100)) };
  });
  return evs.sort((a, b) => (a.off - b.off) || (a.at || 0) - (b.at || 0));
}
function today(sel) {
  const t = DB.today, span = t.to - t.from, evs = todayEvents(), nowPct = (t.now - t.from) / span * 100;
  const icon = e => e.look === 'move' ? ico('you', 'ring') : ring(e.look === 'commit' ? 'commit' : e.look);
  const label = e => `!${e.m.id} ${esc(e.m.title)}: ${esc(e.text)}`;
  const lane = key => {
    const on = evs.filter(e => e.lane === key && !e.off), later = evs.filter(e => e.lane === key && e.off);
    let prev = null;
    for (const e of on) { if (prev && e.pct - prev.pct < 4.5) { prev.shift = prev.shift || 'up'; e.shift = prev.shift === 'up' ? 'down' : 'up'; } prev = e; }
    return `<div class="dl-lane"><i class="el" style="width:calc(${nowPct}% + 16px)"></i>
      ${on.map(e => `<a class="dl-m ${e.look} ${e.shift || ''} ${sel && sel.id === e.m.id ? 'sel' : ''}" href="#/mr/${e.m.id}" style="left:${e.pct}%" title="${label(e)}" aria-label="${label(e)}">${icon(e)}<span class="lbl" aria-hidden="true">!${e.m.id}</span></a>`).join('')}
      ${later.length ? `<button type="button" class="dl-later" data-act="set" data-arg="todayView=list" title="${later.map(label).join('. ')}">+${later.length} later</button>` : ''}</div>`;
  };
  const ticks = []; for (let m = t.from; m <= t.to; m += 60) if (Math.abs(m - t.now) > 50) ticks.push(`<span class="${(m / 60) % 2 ? '' : 'minor'}" style="left:${(m - t.from) / span * 100}%">${hm(m)}</span>`);
  const line = `<div class="dl">
      <div class="dl-names"><span>${ico('in')}<span>Waiting on me</span></span><span></span><span>${ico('out')}<span>My MRs</span></span></div>
      <div class="dl-plot"><div class="dl-inner" role="group" aria-label="Today's events. Waiting on me above, my MRs below.">
        ${lane('in')}<div class="dl-axis" aria-hidden="true">${ticks.join('')}</div>${lane('out')}
        <div class="dl-now" style="left:${nowPct}%"><b>Now ${hm(t.now)}</b></div></div></div></div>`;
  const list = evs.length ? `<ol class="dl-list">${evs.map(e => `<li><a href="#/mr/${e.m.id}"><span class="when">${e.when}</span><span class="${e.look}">${icon(e)}</span><span><b>!${e.m.id}</b> ${esc(e.m.title)} <span class="muted">· ${esc(e.text)}</span><span class="sr"> (${e.lane === 'in' ? 'waiting on me' : 'my MR'})</span></span></a></li>`).join('')}</ol>` : '';
  const mine = sel ? evs.filter(e => e.m.id === sel.id) : [], next = evs.find(e => !e.off && e.at > t.now);
  const note = !evs.length ? 'No events today.'
    : mine.length ? mine.map(e => `<b>!${e.m.id}</b> ${esc(e.text)}`).join(' · ')
    : next ? `Next: <b>!${next.m.id}</b> ${esc(next.text)}` : 'Nothing more is due today.';
  return `<section class="today" aria-label="Today">
    <div class="today-head"><h2>Today</h2><span class="muted small"><span class="only-wide">Your working hours, </span>${hm(t.from)} to ${hm(t.to)}<span class="sr only-compact"> working hours</span></span>
      ${seg([['line', 'Timeline'], ['list', 'List']], S.todayView, 'today-view', 'inline sm')}</div>
    ${S.todayView === 'list' ? (list || '<p class="dl-next">No events today.</p>') : line + `<p class="dl-next">${note}</p>`}
  </section>`;
}
function tiles() {
  const q = listOf('queue').filter(m => !m.snoozed), mine = listOf('mine'), st = m => clockOf(m).s, n = (a, f) => a.filter(f).length;
  const others = mine.filter(m => m.group === 'others');
  const qa = [['late', 'past target', n(q, m => st(m) === 'late')], ['half', 'half used', n(q, m => st(m) === 'half')], ['commit', 'committed', n(q, m => st(m) === 'commit')],
    ['held', 'held', n(q, m => st(m) === 'held')], ['ok', 'on track', n(q, m => st(m) === 'ok')]];
  const ma = [['move', 'your move', n(mine, m => m.group === 'move')], ['late', 'past target', n(others, m => st(m) === 'late')], ['ok', 'waiting on others', n(others, m => st(m) !== 'late')]];
  const tile = (key, icon, label, count, parts, none) => {
    const p = parts.filter(x => x[2]);
    return `<button type="button" class="tile" role="tab" aria-selected="${S.tab === key}" data-act="tab" data-arg="${key}">
      <span class="tile-n">${count}</span><span class="tile-label">${ico(icon)}${label}</span>
      <span class="tile-bar" aria-hidden="true">${count ? p.map(([k, , c]) => `<i class="${k}" style="flex:${c}"></i>`).join('') : '<i class="none"></i>'}</span>
      <span class="tile-legend">${count ? p.map(([k, l, c]) => `<span class="${k}">${k === 'move' ? ico('you') : ring(k)}${c} <span class="w">${l}</span></span>`).join('') : none}</span></button>`;
  };
  return `<div class="tiles" role="tablist" aria-label="Home lists">${tile('queue', 'in', 'Waiting on me', q.length, qa, 'Nothing is waiting on you')}${tile('mine', 'out', 'My MRs', mine.length, ma, 'No open MRs')}</div>`;
}
ACT['today-view'] = arg => { S.todayView = arg; render(); };

function homeScreen(r) {
  const mr = r[0] === 'mr' ? MR(r[1]) : null;
  if (r[0] === 'queue' || r[0] === 'mine') S.tab = r[0];
  if (mr) S.tab = ['mine', 'draft'].includes(mr.list) ? 'mine' : 'queue';
  const pane = r[0] !== 'mr' ? '' : mr ? mrCard(mr) : empty('You do not have access to this.', '<a class="btn" href="#/queue">Home</a>');
  return { nav: 'home', title: mr ? `${mr.project} · !${mr.id}` : 'Home', back: mr ? (S.tab === 'mine' ? '#/mine' : '#/queue') : '', html: `<div class="home ${r[0] === 'mr' ? 'has-card' : ''}" data-tab="${S.tab}" data-scroll="h">
    ${today(mr)}${tiles()}
    <section class="col col-queue" data-scroll="q" aria-label="Waiting on me">${colQueue()}</section>
    <section class="col col-mine" data-scroll="m" aria-label="My MRs">${colMine()}</section>
    <aside class="pane" data-scroll="p" aria-label="Merge request">${pane}</aside></div>` };
}

/* R3 */
const TL_COLOR = { pipeline: 'var(--color-border-strong)', author: 'var(--chart-2)', nobody: 'var(--color-late-text)', reviewer: 'var(--color-primary)' };
function timeline(mr) {
  const tl = mr.tl || [['pipeline', 'Pipeline · automated checks', '8 min', 8],
    [mr.holder === mr.author ? 'author' : mr.holder === 'nobody' ? 'nobody' : mr.holder === 'pipeline' ? 'pipeline' : 'reviewer', `${nameOf(mr.holder)} · ${mr.state.toLowerCase()}`, (mr.held || '0 min') + ' so far', 80]];
  return `<div class="tl-bar only-wide" role="img" aria-label="Timeline of holders. The list below has the same content.">${tl.map(([k, , , w]) => `<div class="tl-seg-${k}" style="flex:${Math.sqrt(w)}"></div>`).join('')}</div>
    <ol class="tl-list" reversed>${[...tl].reverse().map(([k, l, d]) => `<li><span class="sw" style="background:${TL_COLOR[k]}"></span><span>${esc(l)}</span><span class="d">${d}</span></li>`).join('')}</ol>
    ${(mr.marks || []).map(m => `<div class="tl-mark">${ico('flag')}${esc(m)}</div>`).join('')}
    <p class="caption">Durations are working hours. Nights, weekends and time off do not count.</p>`;
}
function cardActions(mr) {
  if (mr.list === 'queue') {
    return `${btn('Review in GitLab', 'gitlab', mr.id, 'primary main', true)}${btn('Commit to a time', 'sheet', 'commit:' + mr.id)}${btn("Can't review", 'sheet', 'cant:' + mr.id)}${btn(ico('more') + '<span class="sr">More actions</span>', 'sheet', 'more:' + mr.id, 'icon')}`;
  }
  if (mr.list === 'mine') {
    const n = nextFor(mr);
    return `${n.label ? btn(n.label, n.act, n.arg, 'primary main', n.ext) : ''}${n.status ? `<span class="status-text">${esc(n.status)}</span>` : ''}${n.why ? btn('Nudge', 'fake', `Nudge is not available yet: ${n.why}.`, '', false, 'aria-disabled="true"') : ''}${btn(ico('more') + '<span class="sr">More actions</span>', 'sheet', 'more:' + mr.id, 'icon')}`;
  }
  if (mr.list === 'needs' || mr.list === 'past') return `${btn('Take it', 'sheet', 'take:' + mr.id, 'primary main')}${btn('Open in GitLab', 'gitlab', mr.id, '', true)}`;
  if (mr.list === 'verify') return `${btn('Open in GitLab', 'gitlab', mr.id, 'primary main', true)}${btn('Verified', 'verify', mr.id)}${btn('Concern', 'sheet', 'concern:' + mr.id)}${btn("Can't verify", 'sheet', 'cant:' + mr.id)}`;
  return btn('Open in GitLab', 'gitlab', mr.id, '', true);
}
function mrCard(mr) {
  const who = mr.list === 'gone' ? 'No longer waiting on you' : mr.holder === 'teo' ? (mr.list === 'verify' ? 'To verify: you' : mr.list === 'queue' ? 'Waiting on you' : mr.state + ': your move') : mr.state;
  const back = ['mine', 'draft'].includes(mr.list) ? '#/mine' : '#/queue';
  const m = seenMin(mr), plan = DB.plans.find(p => p.id === mr.plan);
  return `<article>
    <div class="section">
      <div class="line between only-wide"><span class="crumb">${mr.project} · !${mr.id}</span><a class="btn icon" href="${back}" aria-label="Close">${ico('x')}</a></div>
      <h1>${esc(mr.title)}</h1>${mr.flags.length ? `<div class="line">${flagsOf(mr)}</div>` : ''}
      <div class="who-box">${mr.list === 'gone' ? '' : lead(mr.holder)}<b>${who}</b>${chip(clockOf(mr))}</div>
      <div class="muted small">${mr.held ? `Held ${mr.held} of working time · ` : ''}${mr.checking ? 'Checking…' : `Seen ${ago(m)} by ${mr.seenBy === 'your' ? 'your' : mr.seenBy + "'s"} browser`}${m >= 30 ? ` · <a href="#" data-act="fake" data-arg="Balto asked the extensions for a fresh look.">Check now</a>` : ''}</div>
      ${reason(mr.reason)}
      ${mr.started && mr.list === 'queue' ? `<div class="card soft"><div class="line between"><span class="small">Waiting for your review in GitLab. Submitted it in another browser or on a phone?</span>${btn('I reviewed it', 'reviewed', mr.id)}</div></div>` : ''}
      ${S.gitlabOpened[mr.id] ? `<div class="line small muted">Could not open GitLab? ${btn('Remind me at my desk', 'fake', 'On top of your queue on your computer.', 'quiet')}</div>` : ''}
    </div>
    <div class="cardbar">${cardActions(mr)}</div>
    <div class="section"><dl class="kv">
      <dt>Author</dt><dd>${mr.agentBy ? `Agent, directed by ${mr.agentBy}` : nameOf(mr.author)}</dd>
      <dt>Size</dt><dd>${mr.size}${mr.round ? ` · round ${mr.round}` : ''}</dd>
      <dt>Pipeline</dt><dd>${pipe(mr) || 'none'}</dd>
      <dt>Branch</dt><dd class="mono">${esc(mr.branch)}</dd>
      <dt>Checks</dt><dd>AI findings: ${mr.ai} · ${mr.evidence ? '✓ evidence block' : 'evidence block missing'}<br><span class="caption">Counts only. The findings stay in GitLab, with the author.</span></dd>
      ${mr.stack ? `<dt>Stack</dt><dd>${mr.stack}${mr.stack.startsWith('1') ? ' · the bottom MR, blocking the rest' : ''}</dd>` : ''}
      ${mr.lane ? `<dt>Lane</dt><dd>${mr.lane}</dd>` : ''}
    </dl></div>
    <div class="section"><h3>Ticket</h3>${mr.jira ? `<div><a href="#" data-act="fake" data-arg="In the product this opens ${mr.jira} in Jira.">${mr.jira} ↗</a> ${mr.ticket ? esc(mr.ticket.sum) : ''}</div>${mr.ticket ? `<div class="muted small">${mr.ticket.meta}${mr.ticket.epic ? ' · Epic: ' + mr.ticket.epic : ''}</div>` : '<div class="muted small">Details appear when a member opens the ticket in Jira.</div>'}` : '<div class="muted small">No Jira ticket</div>'}</div>
    <div class="section"><h3>Review plan</h3>${plan ? `<div><a href="#/plans/${plan.id}">${plan.mode} · ${plan.people.map(([p]) => nameOf(p)).join(', ')}</a></div><div class="muted small">${plan.merged.length} earlier MRs of this ticket</div>` : `<div>Anyone · the next developer</div>`}
      ${mr.author === 'teo' ? `<div><a href="#/plans/new?mr=${mr.id}">Change for this MR</a></div>` : ''}</div>
    <div class="section"><h3>Timeline</h3>${timeline(mr)}</div>
  </article>`;
}

/* R5 */
function sessionStart() {
  const q = listOf('queue').filter(m => !m.snoozed).map(m => m.id);
  if (!q.length) { toast('Nothing is waiting on you.'); return; }
  S.session = { queue: q, i: 0, phase: 'review', log: [] }; location.hash = '#/session'; render();
}
function sessionAdvance(mr, what) {
  const s = S.session; if (!s) return;
  s.log.push([mr, what]); s.i++; s.phase = s.i >= s.queue.length ? 'summary' : 'next';
}
function sessionEnd() { S.session = null; location.hash = '#/queue'; toast('Session ended. Held notifications arrive now.'); render(); }
function sessionScreen() {
  const s = S.session;
  if (!s) return { nav: 'home', title: 'Review session', flow: true, html: `<div class="flow-page"><div class="flow-box"><h1>Review session</h1><p class="muted">Review the MRs that wait on you one after another. New notifications are held while you are in a session.</p>${btn('Start session', 'session', 'start', 'primary block')}<a class="btn quiet block" href="#/queue">Back to Home</a></div></div>` };
  const total = s.queue.length, bar = `<div class="line between">${btn(ico('x') + 'End session', 'session', 'end', 'quiet')}<span class="muted small num">${Math.min(s.i + 1, total)} of ${total}</span></div><div class="progress"><i style="width:${Math.round(s.i / total * 100)}%"></i></div>`;
  let body;
  if (s.phase === 'summary') {
    body = `<div class="empty"><div class="dog" aria-hidden="true">${LOGO}</div><h1>Session done</h1><p>${s.log.length} handled. Nothing is waiting on you.</p></div>
      <div class="card"><ul class="tl-list">${s.log.map(([m, w]) => `<li><span>!${m.id} ${esc(m.title)}</span><span class="d">${w}</span></li>`).join('')}</ul></div>${btn('Done', 'session', 'end', 'primary block')}`;
  } else if (s.phase === 'next') {
    const [last, what] = s.log[s.log.length - 1], nx = MR(s.queue[s.i]);
    body = `<div class="card"><b>✓ !${last.id} ${what}</b><div class="muted small">${PEOPLE[last.author].name} was told.</div></div>
      <h3>Next</h3><div class="card"><div class="stack tight"><b>!${nx.id} ${esc(nx.title)}</b><span class="muted small">${PEOPLE[nx.author].name} · about ${nx.size.replace(' lines', '')} changed lines</span><div class="line">${flagsOf(nx)}${chip(clockOf(nx))}</div></div></div>
      ${btn('Continue', 'session', 'next', 'primary block')}${btn('End session', 'session', 'end', 'quiet block')}`;
  } else {
    const mr = MR(s.queue[s.i]);
    body = `<div class="stack tight"><h1>!${mr.id} ${esc(mr.title)}</h1><div class="line">${flagsOf(mr)}</div>
      <span class="muted small">${PEOPLE[mr.author].name} · ${mr.project}${mr.jira ? ' · ' + mr.jira : ''}</span><span class="muted small">${mr.size} · ${pipe(mr)} · AI findings: ${mr.ai}</span><div>${chip(clockOf(mr))}</div></div>
      ${reason(mr.reason)}
      ${mr.started ? `<div class="card soft"><div class="stack"><span>Waiting for your review in GitLab.</span>${btn('I reviewed it', 'reviewed', mr.id, 'block')}</div></div>` : ''}
      ${btn('Review in GitLab', 'gitlab', mr.id, 'primary block', true)}
      <div class="line">${btn('Commit to a time', 'sheet', 'commit:' + mr.id, 'grow')}${btn("Can't review", 'sheet', 'cant:' + mr.id, 'grow')}</div>
      <p class="caption">Notifications are held while you are in a session, for 2 hours at most. Urgent MRs still reach you.</p>
      <a href="#/mr/${mr.id}">Open the MR card</a>`;
  }
  return { nav: 'home', title: 'Review session', flow: true, html: `<div class="flow-page"><div class="flow-box top">${bar}${body}</div></div>` };
}

/* R6, R7, R8 */
function planRow(p) {
  const who = p.people.map(([x]) => nameOf(x)).join(', ');
  return `<div class="row ${location.hash === '#/plans/' + p.id ? 'selected' : ''}" data-go="#/plans/${p.id}" tabindex="0" role="link"><div class="row-body">
    <div class="t">${p.key ? `<span class="ref">${p.key}</span>` : ''}${esc(p.sum)}</div>
    <div class="meta"><span>${p.project}</span><span>·</span><span>${p.mode}${who ? ' · ' + who : ''}</span></div>
    <div class="foot"><span class="status-text">${p.open.length} open · ${p.merged.length} merged</span>${p.warn ? `<span class="chip half">${ring('half')}Needs an answer</span>` : ''}</div></div></div>`;
}
function plansList() {
  const all = S.data === 'empty' ? [] : DB.plans.filter(p => !p.ended), lead = all.filter(p => p.mine === 'lead'), spar = all.filter(p => p.mine === 'spar');
  const cur = S.planTab === 'lead' ? lead : spar, rq = DB.request;
  return `<div class="col-head"><h2>Review plans</h2><span class="grow"></span><a class="btn primary" href="#/plans/new">New</a></div>
    <div style="padding:0 16px 12px">${seg([['lead', 'I lead', lead.length], ['spar', 'I spar on', spar.length]], S.planTab, 'plan-tab')}</div>
    ${rq.state === 'open' && S.data !== 'empty' ? `<div style="padding:0 16px 12px"><div class="card soft"><div class="stack"><div><b>Sam asks you to spar on ${rq.key}</b><div class="muted small">${rq.sum} · ${rq.project}</div></div><div class="line">${btn('Accept', 'spar-yes', '', 'primary grow')}${btn('Decline', 'spar-no', '', 'grow')}</div></div></div></div>` : ''}
    ${cur.length ? cur.map(planRow).join('') : empty(S.planTab === 'lead' ? 'No review plans. Without one, each MR goes to the next developer. Make a plan for a bigger task.' : 'Nobody has asked you to be a sparring partner.')}
    ${S.planTab === 'lead' && cur.length ? `<div style="padding:12px 16px"><div class="card"><div class="line between"><span class="small">PAY-101 is done in Jira. End its plan?</span><span class="line">${btn('End', 'fake', 'Plan for PAY-101 ended.')}${btn('Keep', 'fake', 'Kept. Balto asks again when no MR was open for ten working days.', 'quiet')}</span></div></div></div>` : ''}`;
}
function planEditor(q) {
  const mr = q.mr ? MR(q.mr) : null, mode = S.editorMode;
  const ppl = [['ana', 'partner on 1 ticket', false, mode === 'Sparring'], ['ben', 'partner on 0 tickets', false, false], ['sam', 'partner on 2 tickets (limit). Sam decides.', false, false], ['mia', 'off until Fri 27 Nov', false, false], ['teo', 'The lead cannot review their own ticket.', true, false]];
  const told = mode === 'Sparring' ? 'Each partner gets one notification and accepts or declines.' : mode === 'Pool' ? 'Nobody is asked. Each person hears from Balto when picked for an MR.' : 'Each MR goes to the next developer: free, with the fewest reviews assigned today and lately.';
  return `<div class="page narrow"><div class="page-head"><a class="btn icon back" href="#/plans" aria-label="Back">${ico('back')}</a><h1>Who reviews ${mr ? '!' + mr.id : 'PAY-160'}?</h1></div>
    <dl class="kv"><dt>Project</dt><dd>payments-api</dd><dt>Ticket</dt><dd>${mr ? (mr.jira || 'No Jira key: the plan is for this MR') : 'PAY-160 · Chargeback webhooks'}</dd>${mr ? '<dt>Scope</dt><dd>This MR only</dd>' : ''}</dl>
    <div class="stack tight" role="radiogroup" aria-label="Mode">
      ${['Sparring', 'Pool', 'Anyone'].map(m => `<label class="choice" data-act="plan-mode" data-arg="${m}"><input type="radio" name="mode" ${mode === m ? 'checked' : ''}><span><b>${m}</b><br><span class="sub">${{ Sparring: 'One partner follows the ticket. For bigger tasks with several MRs.', Pool: 'Balto picks one of the people you name, for each MR.', Anyone: 'The next developer. For bug fixes and small changes. The default.' }[m]}</span></span></label>`).join('')}</div>
    ${mode !== 'Anyone' ? `<div class="field"><span class="label">${mode === 'Sparring' ? 'Sparring partners' : 'People in the pool (at least two)'}</span><div class="stack tight">${ppl.map(([id, sub, dis, chk]) => choice('pp', id, PEOPLE[id].name, sub, chk, dis, 'checkbox')).join('')}</div></div>` : ''}
    ${mode === 'Sparring' ? `<label class="switch"><input type="checkbox"> Every partner reviews each MR</label>` : ''}
    <p class="muted small">${told}</p>
    ${btn(mode === 'Sparring' ? 'Ask the partners' : mode === 'Pool' ? 'Save the pool' : 'Use Anyone', 'plan-save', '', 'primary block')}</div>`;
}
function planDetail(p) {
  if (!p) return empty('Choose a plan, or make a new one.', '<a class="btn" href="#/plans/new">New review plan</a>');
  const lead = p.lead === 'teo';
  return `<div class="page narrow"><div class="page-head"><a class="btn icon back" href="#/plans" aria-label="Back">${ico('back')}</a><h1>${p.key || esc(p.sum)}</h1></div>
    <div class="stack tight"><b>${esc(p.sum)}</b><span class="muted small">${p.project} · led by ${nameOf(p.lead) === 'You' ? 'you' : nameOf(p.lead)}</span></div>
    ${p.warn ? `<div class="card warn">${esc(p.warn)}</div>` : ''}
    <div class="card"><div class="stack"><h3>${p.mode}</h3>${p.people.map(([id, st]) => `<div class="line between">${personChip(id)}<span class="muted small">${st || 'in the pool'}</span></div>`).join('')}
      <span class="caption">${p.mode === 'Sparring' ? 'One partner reviews each MR.' : 'Balto picks the next developer among them for each MR.'}</span></div></div>
    <div><h3>Open</h3><div class="card flush">${p.open.map(id => MR(id)).filter(m => m && m.list !== 'gone').map(m => mrRow(m, m.author === 'teo' ? 'mine' : 'queue')).join('') || '<div class="section muted small">No open MRs.</div>'}</div></div>
    <div><h3>Merged</h3><div class="card">${p.merged.length ? `<ul class="tl-list">${p.merged.map(([t, w]) => `<li><span>${t}</span><span class="d">reviewed by ${w}</span></li>`).join('')}</ul>` : '<span class="muted small">Nothing merged yet.</span>'}</div></div>
    <div class="line">${lead ? `<a class="btn" href="#/plans/new">Change</a>${btn('End the plan', 'plan-end', p.id)}` : btn('Step down', 'fake', 'You stepped down. Sam was told. MRs you hold now stay with you.')}</div>
    <p class="caption">The plan shows who reviewed which MR, never how long each person took.</p></div>`;
}
function plansScreen(r, q) {
  const detail = r[1] === 'new' ? planEditor(q) : r[1] ? planDetail(DB.plans.find(p => p.id === r[1])) : planDetail(null);
  return { nav: 'plans', title: 'Review plans', html: `<div class="split ${r[1] ? 'has-detail' : ''}"><div class="list" data-scroll="pl">${plansList()}</div><div class="detail" data-scroll="pd">${detail}</div></div>` };
}

/* N1 */
ACT['act-commit'] = arg => {
  const [id, when] = arg.split('|'), mr = MR(id), at = when === 'By end of day' ? '17:30' : when === 'Tomorrow morning' ? 'tomorrow 10:00' : 'in 1 hour';
  mr.clock = { s: 'commit', t: `You: ${at}` }; mr.committed = true; handled('n1', `committed: ${at}`); commitAt(id, when);
  toast(`Committed: ${when.toLowerCase()}. ${PEOPLE[mr.author].name} was told.`); render();
};
ACT['direct-reassign'] = id => {
  const mr = MR(id); Object.assign(mr, { holder: 'ben', clock: { s: 'ok', t: '4 h left' }, held: '0 min', next: 'wait', sub: '' }); retime(id, 'target', DB.today.now + 240);
  handled('n5', 'reassigned to Ben'); toast('Reassigned to Ben. Ana and Ben were told.'); render();
};
function actScreen(r) {
  const n = DB.inbox.find(x => x.id === r[1]);
  const wrap = body => ({ nav: 'inbox', title: 'Balto', flow: true, html: `<div class="flow-page"><div class="flow-box top"><div class="line between"><a class="btn icon" href="#/queue" aria-label="Close">${ico('x')}</a><span class="brand"><span class="mark">${LOGO}</span></span></div>${body}</div></div>` });
  if (!n) return wrap(`<h1>This notification is no longer available</h1><a class="btn block" href="#/queue">Home</a>`);
  if (S.data === 'offline') return wrap(`<h1>${esc(n.title)}</h1><p class="muted">${esc(n.body)}</p><div class="card warn">You are offline. ${btn('Retry', 'fake', 'Still offline.')}</div>`);
  n.unread = false;
  const mr = n.mr ? MR(n.mr) : null;
  const summary = mr ? `<div class="stack tight"><h1>!${mr.id} ${esc(mr.title)}</h1><span class="muted small">${PEOPLE[mr.author].name} · ${mr.project}${mr.jira ? ' · ' + mr.jira : ''}</span><span class="muted small">${mr.size} · ${pipe(mr)} · AI findings: ${mr.ai}</span>
    <div class="line">${chip(clockOf(mr))}</div><span class="caption">Seen ${ago(seenMin(mr))}${seenMin(mr) >= 30 ? ' · <a href="#" data-act="fake" data-arg="Balto asked the extensions for a fresh look.">Check now</a>' : ''}</span></div>` : '';
  const next = DB.mrs.find(m => m.list === 'queue' && !m.snoozed && (!mr || m.id !== mr.id));
  const after = `${next ? `<a class="btn block" href="#/mr/${next.id}">Next: !${next.id}, about ${next.size.replace(' lines', '')} changed lines</a>` : ''}<a class="btn quiet block" href="#/queue">Done</a>`;
  if (n.done) return wrap(`<h3>Already handled</h3>${summary || `<h1>${esc(n.title)}</h1>`}<div class="card soft">Outcome: ${esc(n.done)}. Nothing is done twice.</div>${mr ? `<a href="#/mr/${mr.id}">Open the MR card</a>` : ''}${after}`);
  if (mr && mr.list === 'gone') return wrap(`<h3>The MR moved on</h3>${summary}<div class="card soft">It is no longer waiting on you. Nothing to do.</div>${after}`);
  let body = '';
  if (n.kind === 'review') body = `<h3>Waiting on you</h3>${summary}${reason(mr.reason)}<div class="big-actions">${btn('Review in GitLab', 'gitlab', mr.id, 'primary block', true)}
      <div><div class="caption" style="margin-bottom:6px">I'll review</div><div class="trio">${[['Within 1 hour', ''], ['By end of day', '17:30'], ['Tomorrow morning', '10:00']].map(([w, t]) => `<button type="button" class="btn" data-act="act-commit" data-arg="${mr.id}|${w}"><span>${w}</span><small>${t}</small></button>`).join('')}</div></div>
      ${btn("Can't review", 'sheet', 'cant:' + mr.id, 'block')}</div><a href="#/mr/${mr.id}">Open the MR card</a>`;
  else if (n.kind === 'waiting') body = `<h3>Waiting on ${PEOPLE[mr.holder].name}</h3>${summary}<p class="reason">Ana has not responded. Ben is available now: 0 reviews today, 3 this week.</p><div class="big-actions">${btn('Reassign to Ben', 'direct-reassign', mr.id, 'primary block')}${btn('Pick someone else', 'sheet', 'reassign:' + mr.id, 'block')}${btn('Nudge', 'sheet', 'nudge:' + mr.id, 'block')}${btn('Mark urgent', 'sheet', 'urgent:' + mr.id, 'block')}</div><a href="#/mr/${mr.id}">Open the MR card</a>`;
  else if (n.kind === 'merge') body = `<h3>Ready to merge</h3>${summary}<div class="big-actions">${btn('Merge in GitLab', 'gitlab', mr.id, 'primary block', true)}</div><p class="caption">Balto never merges. GitLab does.</p><a href="#/mr/${mr.id}">Open the MR card</a>`;
  else if (n.kind === 'spar') body = `<h3>Sparring request</h3><h1>Sam asks you to spar on PAY-150</h1><p class="muted">Payout reconciliation · payments-api</p><p class="reason">You review every MR of this ticket, so the context is built once. You are partner on 1 ticket now; the team's limit is 2.</p><div class="big-actions">${btn('Accept', 'spar-yes', '', 'primary block')}${btn('Decline', 'spar-no', '', 'block')}</div>`;
  else if (n.kind === 'who') body = `<h3>Review plan</h3><h1>Who reviews PAY-160?</h1><p class="muted">Chargeback webhooks · payments-api. No answer means Anyone.</p><div class="big-actions"><a class="btn block" href="#/plans/new" data-act="set" data-arg="editorMode=Sparring">Sparring: name a partner</a><a class="btn block" href="#/plans/new" data-act="set" data-arg="editorMode=Pool">Pool: name several people</a>${btn('Anyone: the next developer', 'who-anyone', '', 'primary block')}</div>`;
  else body = `<h1>${esc(n.title)}</h1><p class="muted">${esc(n.body)}</p>${mr ? `<a class="btn block" href="#/mr/${mr.id}">Open the MR card</a>` : ''}`;
  return wrap(body);
}

/* N2 */
function inboxScreen() {
  const items = S.data === 'empty' ? [] : DB.inbox;
  const acts = n => {
    if (n.done) return `<span class="chip done">${ring('done')}${esc(n.done)}</span>`;
    switch (n.kind) {
      case 'review': return btn('Review in GitLab', 'gitlab', n.mr, '', true) + btn("Can't review", 'sheet', 'cant:' + n.mr);
      case 'spar': return btn('Accept', 'spar-yes') + btn('Decline', 'spar-no');
      case 'waiting': return btn('Reassign to Ben', 'direct-reassign', n.mr);
      case 'merge': return btn('Merge in GitLab', 'gitlab', n.mr, '', true);
      case 'who': return btn('Anyone', 'who-anyone') + `<a class="btn" href="#/plans/new">Choose</a>`;
      default: return '';
    }
  };
  let h = '', day = '';
  for (const n of items) {
    if (n.day !== day) { day = n.day; h += `<div class="group-head">${day}</div>`; }
    h += `<div class="row" data-go="${n.go || (n.kind === 'info' && n.mr ? '#/mr/' + n.mr : '#/act/' + n.id)}" tabindex="0" role="link"><div class="row-body">
      <div class="t">${n.unread ? '<span class="status-dot unread" title="Unread"></span>' : ''}${esc(n.title)}</div>
      <div class="meta"><span>${esc(n.body)}</span><span>·</span><span>${n.at}</span></div></div><div class="row-actions always">${acts(n)}</div></div>`;
  }
  return { nav: 'inbox', title: 'Inbox', html: `<div class="page"><div class="page-head hide-compact"><h1>Inbox</h1></div>
    ${items.length ? `<div class="card flush">${h}</div><p class="caption">The inbox keeps 30 days. It shows everything push delivered, and what is never pushed.</p>` : empty('Nothing new. Balto tells you here when it is your move.')}</div>` };
}
