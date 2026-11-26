/* Screens T1 to T9, S1 to S8, N3, A1 to A7 and the extension surfaces X1 to X3.
   See docs/ux/screens-team.md, screens-access.md, notifications.md and extension.md. */

const page = (title, body, cls = '') => `<div class="page ${cls}"><div class="page-head hide-compact"><h1>${title}</h1></div>${body}</div>`;
const subnav = (items, cur) => `<div class="seg inline" role="tablist" style="overflow:auto;max-width:100%">${items.map(([href, l]) => `<button type="button" role="tab" aria-selected="${href === cur}" data-act="go" data-arg="${href}">${l}</button>`).join('')}</div>`;
const lockNote = t => `<span class="private">${ico('lock').replace('class="ico"', 'class="ico" style="width:14px;height:14px"')}${t}</span>`;
const ro = () => isAdmin() ? '' : 'disabled';

/* ---------- T1, T2 Calendar ---------- */
function calendarScreen(r) {
  const team = r[1] === 'team';
  const tabs = subnav([['#/calendar', 'Mine'], ['#/calendar/team', 'Team']], team ? '#/calendar/team' : '#/calendar');
  return { nav: 'calendar', title: 'Calendar', html: page('Calendar', tabs + (team ? teamCalendar() : myCalendar())) };
}
function myCalendar() {
  const days = [[16, 'w'], [17, 'w'], [18, 'w'], [19, 'w'], [20, 'o'], [21, 'o'], [22, 'o'], [23, 'w', 1], [24, 'w'], [25, 't'], [26, 't'], [27, 'o'], [28, 'o'], [29, 'o'], [30, 'w'], [1, 'h'], [2, 'w'], [3, 'w'], [4, 'o'], [5, 'o'], [6, 'o']];
  const lab = { w: '9–17', o: 'not working', t: 'time off', h: 'holiday' }, cls = { w: '', o: 'off', t: 'timeoff', h: 'holiday' };
  const grid = `<div class="cal only-wide">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => `<div class="dow">${d}</div>`).join('')}
    ${days.map(([d, k, today]) => `<button type="button" class="${cls[k]} ${today ? 'today' : ''}" data-act="sheet" data-arg="timeoff" aria-label="${d} ${d > 15 ? 'November' : 'December'}: ${lab[k]}${today ? ', today' : ''}">${d}<small>${lab[k]}</small></button>`).join('')}</div>
    <div class="legend only-wide"><span>9–17 working</span><span><i style="background:var(--color-primary-soft)"></i>time off</span><span><i style="background:var(--color-warn-bg)"></i>team holiday</span></div>`;
  const list = `<ul class="daylist only-compact">${[['Mon 23', 'Working 9:00 to 17:00 · today'], ['Tue 24', 'Working 9:00 to 17:00'], ['Tue 25', 'Time off'], ['Wed 26', 'Time off'], ['Thu 27', 'Working 9:00 to 17:00'], ['Fri 28', 'Not a working day'], ['Mon 30', 'Working 9:00 to 17:00'], ['Tue 1', 'Team holiday: Company day']].map(([d, t]) => `<li><span class="day">${d}</span><span>${t}</span></li>`).join('')}</ul>`;
  return `<div class="card warn"><div class="line between"><span>Your time off starts on Tue 25 Nov. You hold 3 reviews.</span><span class="line">${btn('Hand off all', 'do-away')}${btn('Choose which to keep', 'fake', 'In the product you pick the reviews to keep. The rest are handed off.', 'quiet')}</span></div></div>
    <div class="pair"><div class="stack"><div class="line between"><h2>November 2026</h2>${btn('Add time off', 'sheet', 'timeoff', 'primary')}</div>${grid}${list}</div>
    <div class="stack">
      <div class="card"><div class="stack"><h3>Working days for Payments</h3><div class="line">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].map((d, i) => `<label class="line nowrap small"><input type="checkbox" ${i < 4 ? 'checked' : ''}>${d}</label>`).join('')}</div>
        <div class="line small">Hours <input class="input" style="width:96px" value="9:00"> to <input class="input" style="width:96px" value="17:00"></div><div class="small muted">Time zone: Europe/Zurich</div>${btn('Save', 'fake', 'Saved. Your clocks now count these hours.')}</div></div>
      <div class="card"><div class="stack tight"><h3>Review windows</h3><div class="line"><span class="flag">9:30</span><span class="flag">13:30</span><span class="flag">16:30</span>${btn('Add a time', 'fake', 'In the product you add a time of day.', 'quiet')}</div><span class="caption">Non-urgent notifications arrive at the next window.</span></div></div>
      <div class="card"><div class="stack"><h3>Time off</h3>${DB.timeoff.map(t => `<div class="line between"><span>${t.from} to ${t.to} · ${t.days}${t.reason ? `<br>${lockNote('Only you see this: ' + esc(t.reason))}` : ''}</span>${btn('Change', 'sheet', 'timeoff', 'quiet')}</div>`).join('')}</div></div>
    </div></div>`;
}
function teamCalendar() {
  const ppl = ['ana', 'ben', 'mia', 'sam', 'teo'], days = ['Mon 23', 'Tue 24', 'Wed 25', 'Thu 26', 'Fri 27'];
  const off = { mia: [0, 1, 2, 3], teo: [2, 3], ben: [4] };
  return `<div class="line between"><h2>Week of 23 November</h2>${isAdmin() ? btn('Add a team holiday', 'fake', 'In the product an admin adds a public holiday or company day off. Clocks pause for everyone.') : ''}</div>
    <div class="table-wrap only-wide"><table><thead><tr><th>Member</th>${days.map(d => `<th>${d}</th>`).join('')}</tr></thead><tbody>
      ${ppl.map(p => `<tr><td>${personChip(p)}</td>${days.map((d, i) => `<td>${(off[p] || []).includes(i) ? '<span class="flag">off</span>' : ''}</td>`).join('')}</tr>`).join('')}
      <tr><td class="muted">Cover</td><td><span class="thin">payments-web: 2 can review</span></td><td></td><td><span class="thin">payments-web: 1 can review</span></td><td><span class="thin">payments-web: 1 can review</span></td><td></td></tr></tbody></table></div>
    <ul class="daylist only-compact">${[['Mon 23', 'Off: Mia'], ['Tue 24', 'Off: Mia'], ['Wed 25', 'Off: Mia, Teo <span class="thin">payments-web: 1 can review</span>'], ['Thu 26', 'Off: Mia, Teo <span class="thin">payments-web: 1 can review</span>'], ['Fri 27', 'Off: Ben'], ['Tue 1 Dec', 'Team holiday: Company day']].map(([d, t]) => `<li><span class="day">${d}</span><span>${t}</span></li>`).join('')}</ul>
    <p class="caption">Dates only. Nobody sees why someone is off. Marked days have fewer than two people who can review in a project.</p>`;
}

/* ---------- T3, T4 Members ---------- */
function membersScreen(r) {
  const ids = ['ana', 'ben', 'mia', 'sam', 'teo'], jr = DB.joinRequest;
  const list = `<div class="col-head"><h2>Members <span class="n">5</span></h2><span class="grow"></span>${isAdmin() ? '<a class="btn" href="#/team/setup">Invite link</a>' : ''}</div>
    ${isAdmin() && jr.state === 'open' ? `<div style="padding:0 16px 12px"><div class="card soft"><div class="stack"><div><b>1 request to join</b><div class="small">${jr.name} · ${jr.email}</div><div class="muted small">Asked ${jr.at} · all projects</div></div><div class="line">${btn('Approve', 'join-yes', '', 'primary grow')}${btn('Reject', 'join-no', '', 'grow')}</div></div></div></div>` : ''}
    ${ids.map(id => { const p = PEOPLE[id]; return `<div class="row has-lead ${r[1] === id ? 'selected' : ''}" data-go="#/members/${id}" tabindex="0" role="link"><div class="row-lead">${avatar(id, 'md')}</div><div class="row-body">
      <div class="t">${p.full}${id === 'teo' ? ' (you)' : ''} ${p.role === 'Admin' || (id === 'teo' && isAdmin()) ? '<span class="flag">Admin</span>' : ''}</div>
      <div class="meta"><span>${p.projects.join(', ')}</span></div>
      <div class="meta"><span>${p.avail === 'away' ? p.today : p.avail === 'capacity' ? 'Working · At capacity' : 'Working'}</span><span>·</span><span>next off ${p.nextOff}</span></div>
      <div class="meta"><span>${p.open} open · ${p.todayN} today · sparring on ${p.spar}</span></div>
      <div class="meta">${p.extOk ? `<span>Extension ${p.ext}</span>` : `<span class="chip half">${ring('half')}${p.problem}</span>`}</div></div></div>`; }).join('')}
    <p class="caption" style="padding:12px 16px">This list never shows anyone's response times, or the reason for time off.</p>`;
  const p = PEOPLE[r[1]];
  const detail = !p ? empty('Choose a member.') : `<div class="page narrow"><div class="page-head"><a class="btn icon back" href="#/members" aria-label="Back">${ico('back')}</a>${avatar(p.id, true)}<h1>${p.full}</h1></div>
    <dl class="kv"><dt>Role</dt><dd>${p.role}</dd><dt>Projects</dt><dd>${p.projects.join(', ')}</dd><dt>Today</dt><dd>${availText(p)}</dd><dt>Working days</dt><dd>Mon to Thu · 9:00 to 17:00</dd><dt>Next time off</dt><dd>${p.nextOff} <span class="caption">dates only</span></dd>
      <dt>Review load</dt><dd>${p.open} open · ${p.todayN} assigned today · ${p.week} this week · sparring on ${p.spar} tickets</dd><dt>Extension</dt><dd>${p.extOk ? 'Connected, ' + p.ext : p.problem}</dd><dt>GitLab user</dt><dd class="mono">@${p.id}</dd></dl>
    ${isAdmin() && p.id !== 'teo' ? `<div class="card"><div class="stack"><h3>Admin</h3><div class="line">${btn('Change projects', 'fake', 'In the product you tick the projects this member is allocated to.')}${btn(p.role === 'Admin' ? 'Remove admin role' : 'Make admin', 'fake', 'Role changed.')}${btn('Sign out everywhere', 'fake', 'All sessions of this member ended.')}${btn('Remove from team', 'sheet', 'remove:' + p.id, 'danger')}</div></div></div>${viewOnly()}` : ''}</div>`;
  return { nav: 'members', title: 'Members', html: `<div class="split ${r[1] ? 'has-detail' : ''}"><div class="list" data-scroll="ml">${list}</div><div class="detail">${detail}</div></div>` };
}

/* ---------- T5, T6 Projects ---------- */
function projectsScreen(r) {
  const list = `<div class="col-head"><h2>Projects <span class="n">${PROJECTS.length}</span></h2><span class="grow"></span>${isAdmin() ? btn('Add', 'fake', "In the product you paste the project's GitLab address. It fills with MRs when a member next opens it in GitLab.") : ''}</div>
    ${PROJECTS.map(p => `<div class="row ${r[1] === p.id ? 'selected' : ''}" data-go="#/projects/${p.id}" tabindex="0" role="link"><div class="row-body"><div class="t">${p.id} ${p.state !== 'Tracked' ? `<span class="flag">${p.state}</span>` : ''}</div>
      <div class="meta"><span>${p.open} open MRs</span><span>·</span><span>${p.members.length} members</span><span>·</span><span>seen ${p.seen}</span></div>${p.warn ? `<div class="foot"><span class="chip half">${ring('half')}${p.warn}</span></div>` : ''}</div></div>`).join('')}`;
  const p = PROJECTS.find(x => x.id === r[1]);
  const detail = !p ? empty('Choose a project.') : `<div class="page narrow"><div class="page-head"><a class="btn icon back" href="#/projects" aria-label="Back">${ico('back')}</a><h1>${p.id}</h1></div>
    ${p.warn ? `<div class="card warn">${p.warn}: an MR by one of them may have nobody to review it.</div>` : ''}
    <dl class="kv"><dt>GitLab</dt><dd class="mono">gitlab.company.com/payments/${p.id}</dd><dt>State</dt><dd>${p.state}</dd><dt>Open MRs</dt><dd>${p.open}</dd><dt>Last seen</dt><dd>${p.seen}</dd><dt>Response target</dt><dd>${p.target}</dd></dl>
    <div class="card"><div class="stack"><h3>Allocated members</h3>${['ana', 'ben', 'mia', 'sam', 'teo'].map(id => `<label class="line"><input type="checkbox" ${p.members.includes(id) ? 'checked' : ''} ${ro()}>${personChip(id)}</label>`).join('')}<span class="caption">Only allocated members can be sparring partner, pool member or next developer here.</span></div></div>
    ${isAdmin() ? `<div class="line">${btn('Save allocation', 'fake', 'Allocation saved.')}${btn('Archive project', 'fake', 'Archived. Balto stops accepting observations for it. Its history stays in Insights.')}</div>` : ''}${viewOnly()}</div>`;
  return { nav: 'projects', title: 'Projects', html: `<div class="split ${r[1] ? 'has-detail' : ''}"><div class="list">${list}</div><div class="detail">${detail}</div></div>` };
}

/* ---------- T7, T8, T9 Insights ---------- */
function bars(a, b, labels) {
  const max = Math.max(...b);
  return `<div class="chart" role="img" aria-label="Weekly chart. The numbers are in the table view.">${a.map((v, i) => `<div class="bar"><div style="display:flex;gap:2px;align-items:flex-end;height:100%;width:100%"><i style="height:${v / max * 100}%"></i><i class="b" style="height:${b[i] / max * 100}%"></i></div>${labels[i]}</div>`).join('')}</div>`;
}
function insightsScreen(r) {
  const weeks = ['W40', '41', '42', '43', '44', '45', '46', '47'];
  const tabs = subnav([['#/insights', 'Team'], ['#/insights/slowest', 'Slowest MRs'], ['#/insights/me', 'Mine']], '#/insights' + (r[1] ? '/' + r[1] : ''));
  let body;
  if (r[1] === 'me') {
    body = `${lockNote('Only you see this')}
      <div class="stats"><div class="card stat"><span class="muted small">My first response, p75</span><b>1 h 20 min</b><span class="caption">of working time, last 8 weeks</span></div><div class="card stat"><span class="muted small">Reviews I answered within target</span><b>91%</b><span class="caption">32 of 35</span></div><div class="card stat"><span class="muted small">My MRs waited for review, p75</span><b>2 h 40 min</b><span class="caption">18 MRs</span></div><div class="card stat"><span class="muted small">My review load now</span><b>3 open</b><span class="caption">0 today · 3 this week · sparring on 1</span></div></div>
      <p class="caption">These numbers are returned only to you. No admin and no teammate can open this page for you.</p>`;
  } else if (r[1] === 'slowest') {
    body = `<p class="muted small">The MRs that waited longest in the last 8 weeks. Open one to read its timeline.</p><div class="table-wrap"><table><thead><tr><th>MR</th><th>Project</th><th>Waited</th><th>Most of it with</th><th>Rounds</th></tr></thead><tbody>
      ${[['129', 'Cache the FX rates', 'payments-web', '3 working days 2 h', 'Nobody, then reviewer', 1], ['133', 'Ledger export, part 2', 'payments-api', '1 working day 4 h', 'Reviewer', 1], ['128', 'Split the ledger writer', 'payments-api', '1 working day 1 h', 'Author', 2], ['127', 'Rate limit the export API', 'payments-api', '7 h 30 min', 'Pipeline', 1]]
        .map(([id, t, p, w, wh, rd]) => `<tr class="click" data-go="#/mr/${id}"><td><a href="#/mr/${id}">!${id} ${t}</a></td><td>${p}</td><td class="num">${w}</td><td>${wh}</td><td class="num">${rd}</td></tr>`).join('')}</tbody></table></div>
      <p class="caption">The list is of MRs. It has no column that ranks a person.</p>`;
  } else {
    const split = S.insightSplit;
    body = `<div class="line"><label class="small">Period <select class="input" style="width:auto;min-height:36px"><option>Last 8 weeks</option><option>Baseline: last 90 days</option></select></label>
        <label class="small">Split <select class="input" style="width:auto;min-height:36px" data-change="insightSplit"><option value="none" ${split === 'none' ? 'selected' : ''}>None</option><option value="agent" ${split === 'agent' ? 'selected' : ''}>Agent-written against human-written</option><option value="mode" ${split === 'mode' ? 'selected' : ''}>By review mode</option></select></label>
        <label class="small">Compare <select class="input" style="width:auto;min-height:36px"><option>Agreement v3 · 3 Nov</option><option>Agreement v2 · 6 Oct</option></select></label></div>
      <p class="caption">All durations are working hours. 212 MRs · 9 left out: incomplete timeline.</p>
      ${split !== 'none' ? `<div class="table-wrap"><table><thead><tr><th>${split === 'agent' ? 'Written by' : 'Reviewer chosen as'}</th><th>MRs</th><th>First response p75</th><th>Time in review p75</th><th>Rounds per MR</th><th>Health: approvals within a minute</th></tr></thead><tbody>
        ${(split === 'agent' ? [['Agent', 148, '1 h 50 min', '5 h 30 min', '1.6', 11], ['Human', 64, '1 h 20 min', '3 h 10 min', '1.3', 3]] : [['Sparring partner', 71, '1 h 05 min', '3 h 40 min', '1.4', 4], ['Pool', 38, '1 h 40 min', '4 h 50 min', '1.5', 2], ['Anyone', 92, '2 h 00 min', '5 h 10 min', '1.5', 7], ['Stand-in', 11, '2 h 30 min', '6 h 20 min', '1.7', 1]])
          .map(row => `<tr>${row.map((c, i) => `<td class="${i ? 'num' : ''}">${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : ''}
      <div class="stack only-compact"><h3>This week · 27 MRs · working hours</h3>
        ${[['First response', 'p75 1 h 40 min · p90 3 h 50 min', 'Met the response target 86%', '1 approval within a minute'], ['Time in review', 'p75 5 h · p90 1 working day 2 h', 'Waited more than 24 working hours 6%', '4 approvals with no comments on larger MRs'], ['Where the time went', 'Reviewer 41% · Author 38% · Pipeline 14% · Nobody 7%', '', '0 reverts after merge']]
          .map(([t, a, b, hl]) => `<div class="card"><div class="stack tight"><b>${t}</b><span class="small">${a}</span>${b ? `<span class="small">${b}</span>` : ''}<span class="small muted">Health: ${hl}</span></div></div>`).join('')}
        <a class="btn" href="#/insights/slowest">Slowest MRs this week</a><h3>All charts</h3></div>
      <div class="pair even">
        <div class="card"><div class="stack"><div class="line between"><h3>First response</h3><span class="chip done">${ring('done')}Met the target 86%, from 71%</span></div>${bars([2.1, 2.0, 1.9, 1.9, 1.7, 1.5, 1.4, 1.4], [7.5, 6.8, 6.0, 5.2, 4.6, 4.0, 3.9, 3.8], weeks)}
          <div class="legend"><span><i style="background:var(--color-primary)"></i>p75, hours</span><span><i style="background:var(--chart-2)"></i>p90, hours</span><span>Target 4 h · agreement v3 from W45</span></div><hr><div class="line between small"><span><b>Health:</b> approvals within a minute</span><span class="num">2 · 1 · 3 · 2 · 1 · 2 · 2 · 1</span></div></div></div>
        <div class="card"><div class="stack"><div class="line between"><h3>Time in review</h3><span class="chip done">${ring('done')}Over 24 working hours: 6%, from 14%</span></div>${bars([9, 8.5, 8, 7, 6.5, 5.5, 5, 5], [26, 24, 21, 19, 16, 13, 11, 10], weeks)}
          <div class="legend"><span><i style="background:var(--color-primary)"></i>p75, hours</span><span><i style="background:var(--chart-2)"></i>p90, hours</span></div><hr><div class="line between small"><span><b>Health:</b> approvals with no comments on larger MRs</span><span class="num">4 · 3 · 5 · 4 · 3 · 4 · 3 · 4</span></div></div></div>
        <div class="card"><div class="stack"><h3>Where the time went</h3><div class="where"><div style="flex:41;background:var(--color-primary)"></div><div style="flex:38;background:var(--chart-2)"></div><div style="flex:14;background:var(--color-border-strong)"></div><div style="flex:7;background:var(--color-late-text)"></div></div>
          <div class="legend"><span><i style="background:var(--color-primary)"></i>Reviewer 41%</span><span><i style="background:var(--chart-2)"></i>Author 38%</span><span><i style="background:var(--color-border-strong)"></i>Pipeline 14%</span><span><i style="background:var(--color-late-text)"></i>Nobody 7%</span></div><hr><div class="line between small"><span><b>Health:</b> reverts after merge</span><span class="num">0 · 1 · 0 · 0</span></div></div></div>
        <div class="card"><div class="stack"><h3>Review load, now</h3><span class="caption">Not a ranking. Alphabetical. Load only, never speed.</span><table><thead><tr><th>Member</th><th>Open</th><th>Today</th><th>Week</th><th>Sparring on</th></tr></thead><tbody>
          ${['ana', 'ben', 'mia', 'sam', 'teo'].map(id => { const p = PEOPLE[id]; return `<tr><td>${p.name}${p.avail !== 'available' ? ` <span class="flag">${p.avail === 'away' ? 'Off' : 'At capacity'}</span>` : ''}</td><td class="num">${p.open}</td><td class="num">${p.todayN}</td><td class="num">${p.week}</td><td class="num">${p.spar}</td></tr>`; }).join('')}</tbody></table></div></div>
      </div>
      <div class="card"><div class="stack tight"><h3>Health checks</h3><span class="small">Approvals with no comments on larger MRs 30 · Approvals within a minute 14 · Reverts 1 · Merged despite an open or dismissed critical AI finding 0</span><h3 style="margin-top:8px">Agent-written MRs</h3><span class="small">Median size per week 210 → 260 lines · Closed without merging after waiting for review 3</span></div></div>`;
  }
  return { nav: 'insights', title: 'Insights', html: page('Insights', tabs + body) };
}

/* ---------- S1 to S4, N3 Settings ---------- */
function settingsScreen(r) {
  const cur = '#/settings' + (r[1] ? '/' + r[1] : '');
  const tabs = subnav([['#/settings', 'Profile'], ['#/settings/notifications', 'Notifications'], ['#/settings/tokens', 'API tokens'], ['#/settings/partner', 'Sparring partner']], cur);
  let body;
  if (r[1] === 'notifications') body = notifSettings();
  else if (r[1] === 'tokens') {
    const shown = DB.tokens.find(t => t.id === S.tokenShown);
    body = `${shown ? `<div class="card soft"><div class="stack"><b>${esc(shown.name)}: copy your token now</b><div class="secret">balto_9f3kQ2xLr7vT0pZc4mWnB8sYdH1eUa6J</div><span class="small">You will not see this again. Balto stores only a hash.</span>${btn('Copy', 'token-copied', '', 'primary')}</div></div>` : ''}
      <div class="line between"><p class="muted small">A token lets an application, such as the browser extension, call Balto as you. It can never do more than you can.</p>${btn('Create token', 'sheet', 'token', 'primary')}</div>
      <div class="table-wrap"><table><thead><tr><th>Name</th><th>Rights</th><th>Created</th><th>Expires</th><th>Last used</th><th></th></tr></thead><tbody>
      ${DB.tokens.map(t => `<tr><td>${esc(t.name)}</td><td>${t.rights}</td><td>${t.created}</td><td>${t.expires}${t.soon ? ' <span class="chip half">' + ring('half') + 'in 6 days</span>' : ''}</td><td>${t.used}</td><td>${btn('Revoke', 'revoke', t.id, 'danger')}</td></tr>`).join('')}</tbody></table></div>
      <p class="caption">${DB.tokens.length} of 10 active tokens. If a token may have leaked, revoke it and tell an admin, who can exclude what it sent.</p>`;
  } else if (r[1] === 'partner') {
    const pt = DB.partner;
    body = `<p class="muted">Your general sparring partner reviews the tickets you lead that have no review plan. A plan made for a ticket always wins.</p>
      <div class="card"><div class="stack">${field('Partner', `<select class="input">${['ana', 'ben', 'mia', 'sam'].map(id => `<option ${pt.who === id ? 'selected' : ''}>${PEOPLE[id].full}</option>`).join('')}<option>Nobody</option></select>`)}
        <div class="line">${personChip(pt.who)}<span class="chip done">${ring('done')}accepted on 3 Nov</span></div>
        <label class="switch"><input type="checkbox" ${pt.narrow ? 'checked' : ''}> Only for tickets where I choose Sparring, so bug fixes still go to the next developer</label>
        <span class="caption">When your partner is off, the next developer stands in.</span>${btn('Save', 'fake', 'Saved. A new partner gets one notification and accepts once.', 'primary')}</div></div>`;
  } else {
    body = `<div class="card"><div class="stack">${field('Name', '<input class="input" value="Teo Marić">')}${field('Corporate email', '<input class="input" value="teo@company.com" disabled>', 'An admin changes this in Members.')}${field('GitLab user', '<input class="input mono" value="@teo" disabled>', 'From your browser extension.')}</div></div>
      <div class="card"><div class="stack"><h3>This device</h3><div class="line small">Theme: use the Theme control in the prototype bar. In the product it is a setting stored on the device.</div><label class="switch"><input type="checkbox" checked> Single-key shortcuts (press ? for the list)</label></div></div>
      <div class="card"><div class="stack tight"><a href="#/calendar">Working days, time off and review windows</a><a href="#/settings/notifications">Notifications and devices</a><a href="#/settings/tokens">API tokens</a><a href="#/settings/partner">General sparring partner</a><a href="#/extension">Browser extension (prototype view)</a></div></div>
      <div class="line">${btn('Sign out', 'go', '#/signin')}${btn('Leave the team', 'fake', 'In the product this lists what happens to your reviews, MRs and plans before you confirm.', 'danger')}</div>`;
  }
  return { nav: 'settings', title: 'Settings', html: page('Settings', tabs + body, 'narrow-ish') };
}
function notifSettings() {
  const st = S.pushState;
  const picker = `<label class="caption">Prototype: state of this device <select class="input" style="width:auto;min-height:32px;font-size:13px" data-change="pushState">${[['ready', 'Ready to ask'], ['install', 'Needs installing (iPhone, Safari tab)'], ['on', 'On'], ['blocked', 'Blocked'], ['unsupported', 'Not supported']].map(([v, l]) => `<option value="${v}" ${st === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`;
  const top = {
    ready: `<div class="card"><div class="stack"><h2>Get told when it is your move</h2><div class="small">Balto sends you a notification when a review is assigned to you, an MR of yours is past target, or someone asks you to be a sparring partner.</div><div class="small muted">At most 3 a day, only in your working hours. Urgent MRs are the exception.</div>${btn('Turn on notifications', 'push-state', 'on', 'primary block')}${btn('Not on this device', 'fake', 'Remembered on this device. Balto does not ask again.', 'quiet block')}<span class="caption">The browser's own question appears only after you tap the button.</span></div></div>`,
    install: `<div class="card"><div class="stack"><h2>Add Balto to your Home Screen</h2><div class="small muted">On an iPhone, notifications work only for apps on the Home Screen.</div><ol class="small" style="margin:0;padding-left:20px;display:flex;flex-direction:column;gap:8px"><li>Tap the Share button at the bottom of Safari.</li><li>Choose “Add to Home Screen”.</li><li>Open Balto from the Home Screen and sign in there.</li></ol><div class="small muted">You will get a new sign-in code. That is expected: the installed app keeps its own sign-in.</div>${btn('I opened it from the Home Screen', 'push-state', 'ready', 'block')}${btn('Continue without push', 'fake', 'Balto uses the inbox and chat on this device.', 'quiet block')}</div></div>`,
    on: `<div class="card"><div class="line between"><span class="line"><span class="chip done">${ring('done')}Push is on for this device</span></span>${btn('Send a test', 'fake', 'Test notification sent: “Push works on this device”.')}</div></div>`,
    blocked: `<div class="card warn"><div class="stack tight"><b>Push is off</b><span class="small">The browser blocks notifications from Balto. Open the site settings from the address bar, set Notifications to Allow, and reload.</span><span class="small">Until then Balto uses the inbox and chat.</span></div></div>`,
    unsupported: `<div class="card"><div class="stack tight"><b>This browser cannot receive push</b><span class="small muted">Balto uses the inbox and chat.</span></div></div>`,
  }[st];
  return `${picker}${top}
    <div class="card"><div class="stack"><h3>How Balto reaches you</h3><label class="switch"><input type="checkbox" ${st === 'on' ? 'checked' : ''}> Push on my devices <span class="muted small">${st === 'on' ? '2 devices on' : '1 device on'}</span></label><label class="switch"><input type="checkbox"> Chat direct message <span class="muted small">Not connected · Phase 2</span></label></div></div>
    <div class="card"><div class="stack"><h3>Devices</h3><div class="line between"><span>This device · ${st === 'on' ? 'Push on' : st === 'blocked' ? 'Push blocked' : 'Push off'}</span></div><div class="line between"><span>iPhone, Balto on the Home Screen · used today · Push on</span>${btn('Remove', 'fake', 'Device removed. Its session and its push ended.', 'quiet')}</div>${btn('Sign out everywhere', 'fake', 'All your sessions ended.', 'danger')}</div></div>
    <div class="card"><div class="stack tight"><h3>When</h3><span class="small">Review windows 9:30 · 13:30 · 16:30 · <a href="#/calendar">Change</a></span><span class="caption">Non-urgent notifications arrive at the next window.</span><h3 style="margin-top:8px">Set by your team</h3><span class="small">At most 3 reminders a day · MR titles are hidden in push</span></div></div>`;
}

/* ---------- S5 to S8 Team ---------- */
function teamScreen(r) {
  const sub = r[1] || 'setup', a = isAdmin();
  const tabs = subnav([['#/team/setup', 'Setup'], ['#/team/agreement', 'Working agreement'], ['#/team/lanes', 'Lanes'], ['#/team/attention', `Attention ${DB.attention.length}`]], '#/team/' + sub);
  const note = a ? viewOnly() : `<p class="caption">You see the team's settings. Admins change them: Sam.</p>`;
  let body;
  if (sub === 'agreement') {
    const rows = [['Response target', '4', 'working hours'], ['Escalation buffer after a missed target', '2', 'working hours'], ['Reminder cap per person per day', '3', ''], ['Limit on open reviews per person', '5', ''], ['Tickets one person can be sparring partner on', '2', ''], ['MR size above which Balto suggests a sparring partner', '400', 'changed lines'], ['Digest time', '9:00', ''], ['Pre-weekend check', 'Fri 14:00', '']];
    body = `${note}<div class="line between"><span class="muted small">Version 3 · published 3 Nov by Sam</span><a href="#/insights">Before and after in Insights</a></div>
      <div class="card"><div class="stack">${rows.map(([l, v, u]) => `<div class="line between"><span>${l}</span><span class="line nowrap"><input class="input num" style="width:96px;min-height:36px" value="${v}" ${ro()}><span class="muted small">${u}</span></span></div>`).join('')}</div></div>
      ${a ? `<div class="card soft"><div class="stack tight"><b>Preview against the last 30 days</b><span class="small">71% of reviews would have met this target. About 4 reminders a day would have been sent.</span><span class="line">${btn('Publish version 4', 'fake', 'Published. All members were told what changed. It applies to reviews requested from now.', 'primary')}</span></div></div>` : ''}
      <p class="caption">Who reviews is not set here. The lead chooses per ticket: sparring partners, a pool, or anyone.</p>`;
  } else if (sub === 'lanes') {
    body = `${note}<span class="flag">Phase 3</span><div class="card warn small">Ask your auditor before using the Low lane. GitLab's approval rules must mirror the lanes: GitLab enforces approvals, Balto only decides whether to assign a reviewer.</div>
      <div class="table-wrap"><table><thead><tr><th>Gate</th><th>The MR passes when</th><th>If it fails</th></tr></thead><tbody>${[['1 Sensitive', 'It touches no sensitive path, deletes no tests, changes no assertions or CI configuration, and no critical AI finding was dismissed.', 'Sensitive'], ['2 Eligible', 'It touches only low-risk paths, or carries the label of a promoted work type.', 'Standard'], ['3 Size', 'It is under the size limit for the Low lane.', 'Standard'], ['4 Checks', 'The pipeline is green and the AI review is present with no open finding.', 'Standard'], ['5 Track record', 'Its work type is trusted and under its daily cap.', 'Standard']].map(g => `<tr>${g.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
      <h3>Work types</h3><div class="table-wrap"><table><thead><tr><th>Work type</th><th>Label</th><th>Track record</th><th>Daily cap</th><th>State</th></tr></thead><tbody>
        <tr><td>Dependency updates</td><td class="mono">deps</td><td>64 MRs · 0 reverts · 61 days</td><td class="num">5</td><td><span class="chip done">${ring('done')}Promoted</span></td></tr>
        <tr><td>Formatting</td><td class="mono">fmt</td><td>22 MRs · 0 reverts · 30 days</td><td class="num">—</td><td><span class="chip half">${ring('half')}Proposed by Balto</span></td></tr>
        <tr><td>Generated API clients</td><td class="mono">codegen</td><td>18 MRs · 1 revert</td><td class="num">3</td><td><span class="chip late">${ring('late')}Suspended</span></td></tr></tbody></table></div>
      <p class="caption">A work type enters the Low lane only by a recorded team decision: publishing the working agreement. There is no switch that promotes one by itself. One revert or failed verification suspends it.</p>`;
  } else if (sub === 'attention') {
    body = `<p class="muted small">Things only an admin can fix.</p><div class="card flush">${DB.attention.map(x => `<div class="row"><div class="row-body"><div class="t">${x.kind}</div><div class="meta"><span>${x.text}</span></div></div><div class="row-actions always">${a ? btn(x.act, 'fake', 'In the product this opens the screen that fixes it.') : ''}</div></div>`).join('')}</div>${a ? '' : '<p class="caption">Your admins: Sam.</p>'}`;
  } else {
    body = `${note}
      <div class="card"><div class="stack"><h3>GitLab and Jira</h3>${field('GitLab address', `<input class="input mono" value="https://gitlab.company.com" ${ro()}>`, 'Set by Sam on 2 Nov. The extension works only here.')}${field('Jira address (optional)', `<input class="input mono" value="https://dev.company.com/jira" ${ro()}>`)}
        <span class="caption">“Take from current page” is in the browser extension. Balto's servers never contact either address.</span>${field("AI reviewer's GitLab account", `<input class="input mono" value="@review-bot" ${ro()}>`)}</div></div>
      <div class="card"><div class="stack"><h3>Who can join</h3>${field('Allowed email domains', `<input class="input" value="company.com" ${ro()}>`, 'Only verified addresses from these domains can join.')}
        ${field('Invite link', `<div class="secret">https://balto.example/join/7hQ2…k9</div>`, 'Expires 6 Dec · new members are allocated to all projects')}<div class="line">${btn('Copy link', 'fake', 'Invite link copied.')}${btn('Share', 'fake', 'In the product this opens the share sheet of the phone.', 'only-compact')}${a ? btn('Revoke and renew', 'fake', 'The old link stopped working. A new one was made.') : ''}</div></div></div>
      <div class="card"><div class="stack"><h3>Team rules</h3><label class="switch"><input type="checkbox" ${ro()}> Only admins may add a project</label><label class="switch"><input type="checkbox" checked ${ro()}> Hide MR titles in push notifications</label></div></div>
      <div class="card"><div class="stack"><h3>The team's API tokens</h3><div style="overflow-x:auto"><table><thead><tr><th>Member</th><th>Name</th><th>Expires</th><th>Last used</th><th></th></tr></thead><tbody>
        ${[['Ana', 'Chrome on my laptop', '14 Jan', '3 min ago'], ['Ben', 'Chrome', '2 Feb', '12 min ago'], ['Teo', 'Chrome on my laptop', '31 Jan', '3 min ago']].map(t => `<tr>${t.map(c => `<td>${c}</td>`).join('')}<td>${a ? btn('Revoke', 'fake', 'Token revoked.', 'quiet') : ''}</td></tr>`).join('')}</tbody></table></div><span class="caption">Token values are never shown. An admin can also exclude what a token sent after a given moment; the timelines are then rebuilt.</span></div></div>`;
  }
  return { nav: 'team', title: 'Team', html: page('Team · Payments', tabs + body) };
}

/* ---------- More (phone) ---------- */
function moreScreen() {
  return { nav: 'more', title: 'More', html: `<div class="page"><div class="card flush">${[['#/members', 'members', 'Members'], ['#/projects', 'projects', 'Projects'], ['#/insights', 'insights', 'Insights'], ['#/team/setup', 'team', 'Team'], ['#/settings', 'settings', 'Settings'], ['#/extension', 'puzzle', 'Browser extension (prototype view)']]
    .map(([h, i, l]) => `<a class="nav-item more-item" href="${h}">${ico(i)}<span>${l}</span>${ico('chev', 'chev')}</a>`).join('')}</div>
    <div class="card"><div class="line between"><span class="line">${avatar('teo', true)}<span><b>Teo Marić</b><br><span class="muted small">${S.avail === 'away' ? 'Away' : S.avail === 'capacity' ? 'At capacity' : 'Available'}</span></span></span>${btn('Change', 'sheet', 'avail')}</div></div></div>` };
}

/* ---------- A1 to A7 Access ---------- */
const flow = (body, step, of) => `<div class="flow-page"><div class="flow-box"><div class="brand"><span class="mark">${LOGO}</span><span>Balto</span></div>${of ? `<div class="steps" aria-label="Step ${step} of ${of}">${Array.from({ length: of }, (_, i) => `<i class="${i < step ? 'on' : ''}"></i>`).join('')}</div>` : ''}${body}</div></div>`;
function accessScreen(r) {
  const k = r[0]; let h;
  if (k === 'signin' && r[1] === 'code') {
    h = flow(`<h1>Check your inbox</h1><p class="muted">If teo@company.com belongs to a team, we sent a six-digit code and a link. Both work once and expire in 15 minutes.</p>
      ${field('Code', '<input class="input code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="000000" aria-label="Six-digit code">', 'From balto@company.com. On an iPhone with Balto installed, type the code: the link opens in Safari.')}
      <a class="btn primary block" href="#/queue">Sign in</a>${btn('Send a new code (in 0:48)', 'fake', 'You can ask again after 60 seconds, at most five times an hour.', 'quiet block')}<p class="caption">Not in a team yet? Joining needs an invite link from your team's admin.</p>`);
  } else if (k === 'signin') {
    h = flow(`<h1>Sign in to Balto</h1><p class="muted">Every merge request has one named person whose move it is.</p>${field('Corporate email', '<input class="input" type="email" autocomplete="email" value="teo@company.com">')}
      <a class="btn primary block" href="#/signin/code">Email me a code</a><p class="caption">No password. We email a six-digit code.</p><hr><a class="btn block" href="#/create-team">Create a team</a><p class="caption">To join an existing team you need its invite link.</p>`);
  } else if (k === 'create-team') {
    const s = S.createStep;
    const steps = [
      `<h1>Create a team</h1>${field('Name', '<input class="input" autocomplete="given-name" value="Teo">')}${field('Surname', '<input class="input" autocomplete="family-name" value="Marić">')}${field('Corporate email', '<input class="input" type="email" value="teo@company.com">')}${btn('Email me a code', 'set', 'createStep=2', 'primary block')}`,
      `<h1>Enter the code</h1><p class="muted">Sent to teo@company.com. It expires in 15 minutes.</p>${field('Code', '<input class="input code" inputmode="numeric" autocomplete="one-time-code" placeholder="000000">')}${btn('Verify', 'set', 'createStep=3', 'primary block')}`,
      `<h1>Name your team</h1>${field('Team name', '<input class="input" value="Payments">')}${field('Allowed email domain (optional)', '<input class="input" value="company.com">', 'Only addresses from this domain can join. Leave empty to approve each request yourself. Public providers such as gmail.com are refused.')}${btn('Create the team', 'set', 'createStep=4', 'primary block')}`,
      `<h1>Payments is ready</h1><p class="muted">You are its admin. Share this link with your developers.</p><div class="secret">https://balto.example/join/7hQ2…k9</div><div class="line">${btn('Copy link', 'fake', 'Invite link copied.', 'grow')}${btn('Share', 'fake', 'In the product this opens the share sheet of the phone.', 'grow only-compact')}</div><p class="caption">Expires in 14 days. You can revoke it in Team setup.</p><a class="btn primary block" href="#/welcome">Continue</a><p class="caption">Next: type the GitLab and Jira addresses in Team setup, or take them from a GitLab page with the extension in Chrome.</p>`,
    ];
    h = flow(steps[s - 1], s, 4);
  } else if (k === 'join' && r[1] === 'waiting') {
    h = flow(`<h1>Waiting for approval</h1><p class="muted">An admin of Payments has to approve your request. You will get an email with the result.</p><div class="card small">Nothing else is available until then. You can close this page.</div><a class="btn quiet block" href="#/signin">Back to sign in</a>`);
  } else if (k === 'join') {
    const s = S.joinStep;
    const steps = [
      `<h3>You are invited to join</h3><h1>Payments</h1>${field('Corporate email', '<input class="input" type="email" autocomplete="email" placeholder="you@company.com">', 'This team accepts only @company.com addresses.')}${btn('Email me a code', 'set', 'joinStep=2', 'primary block')}`,
      `<h1>Enter the code</h1>${field('Code', '<input class="input code" inputmode="numeric" autocomplete="one-time-code" placeholder="000000">', 'It expires in 15 minutes.')}${field('Name', '<input class="input" autocomplete="given-name">')}${field('Surname', '<input class="input" autocomplete="family-name">')}<a class="btn primary block" href="#/welcome">Join Payments</a><a class="btn quiet block" href="#/join/waiting">Prototype: a team without an allowed domain</a>`,
    ];
    h = flow(steps[s - 1], s, 2);
  } else if (k === 'welcome') {
    const s = S.setupStep;
    const steps = [
      `<h1>When do you work?</h1><p class="muted">Clocks count only your working hours. Nothing is assigned to you outside them.</p><div class="line">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].map((d, i) => `<label class="line nowrap small"><input type="checkbox" ${i < 4 ? 'checked' : ''}>${d}</label>`).join('')}</div><div class="line small">From <input class="input" style="width:96px" value="9:00"> to <input class="input" style="width:96px" value="17:00"></div><p class="caption">Time zone Europe/Zurich, taken from this device.</p>${btn('Continue', 'set', 'setupStep=2', 'primary block')}`,
      `<h1>Get told when it is your move</h1><p class="muted small">A review assigned to you, an MR of yours past target, a sparring request. At most 3 a day, only in your working hours.</p>${btn('Turn on notifications', 'set', 'setupStep=3', 'primary block')}<a class="btn block only-compact" href="#/settings/notifications" data-act="set" data-arg="pushState=install">On an iPhone: add Balto to the Home Screen first</a>${btn('Not on this device', 'set', 'setupStep=3', 'quiet block')}<p class="caption">Without push, Balto uses the inbox and chat.</p>`,
      `<h1>Connect your browser</h1><p class="muted small">The extension for Chrome reads MR metadata from the GitLab pages you open. Balto's servers never connect to GitLab.</p><div class="only-wide stack"><a class="btn primary block" href="#/connect">Install the extension and connect</a></div><div class="only-compact stack">${field('Your GitLab username', '<input class="input mono" placeholder="@you">', 'The extension runs in Chrome on a computer. Until you connect it there, Balto relies on your teammates’ browsers.')}</div><a class="btn block" href="#/queue">Finish</a>`,
    ];
    h = flow(steps[s - 1], s, 3);
  } else {
    h = flow(`<h1>Connect Chrome to Balto?</h1><p class="muted">The Balto extension in Chrome on this computer asks to act as you.</p><div class="card"><dl class="kv"><dt>May</dt><dd>Sync: send MR observations, add projects, change review plans<br>Read: your queue, your MRs, the team's MRs</dd><dt>Expires</dt><dd>In 90 days</dd><dt>Name</dt><dd>Chrome on this computer</dd></dl></div>
      ${btn('Connect', 'fake', 'Connected. You can close this tab. The token was handed to the extension and is never shown.', 'primary block')}<a class="btn quiet block" href="#/queue">Cancel</a>`);
  }
  return { nav: '', title: 'Balto', flow: true, bare: true, html: h };
}

/* ---------- X1 to X3 Extension (prototype view) ---------- */
function extensionScreen() {
  const v = S.panelView || 'author';
  const panel = {
    author: `<b>Who reviews PAY-160?</b><div class="stack tight">${choice('xm', 's', 'Sparring · Ana', 'Your general sparring partner', true)}${choice('xm', 'p', 'Pool', 'Name several people')}${choice('xm', 'a', 'Anyone', 'The next developer')}</div>${btn('Save', 'fake', 'Saved. After “Mark as ready”, Balto names the reviewer without the usual five minutes.', 'primary block')}`,
    assigned: `<div class="line">${holder('ana')}<b>Ana is reviewing</b></div><div>${chip({ s: 'ok', t: '4 h left' })}</div><p class="reason">Ana is your sparring partner on PAY-160.</p>${btn('Set Ana as reviewer in GitLab', 'fake', 'The extension set the reviewer field in the page, as you. This is the only change it ever makes in GitLab.', 'block')}`,
    reviewer: `<div class="line">${holder('teo')}<b>Waiting on you</b></div><div>${chip({ s: 'half', t: '2 h left' })}</div>${btn('Commit to a time', 'sheet', 'commit:124', 'block')}${btn("Can't review", 'sheet', 'cant:124', 'block')}`,
    other: `<div class="line">${holder('ana')}<b>Ana holds it</b></div><div class="muted small">since 9:40 · nothing can be changed here</div>`,
    off: `<b>Not connected</b>${btn('Connect to Balto', 'go', '#/connect', 'primary block')}`,
  }[v];
  return { nav: 'settings', title: 'Extension', html: page('Browser extension', `<p class="muted small">A view of the three extension surfaces. In the product they live in Chrome, not in the app.</p>
    <label class="caption">Prototype: who is looking at the MR page <select class="input" style="width:auto;min-height:32px;font-size:13px" data-change="panelView">${[['author', 'The lead, no review plan yet'], ['assigned', 'The lead, reviewer named'], ['reviewer', 'The reviewer'], ['other', 'Anyone else'], ['off', 'Extension not connected']].map(([k, l]) => `<option value="${k}" ${v === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <h3>X3 · Balto panel on GitLab's MR page</h3>
    <div class="gl"><div class="gl-side"><div class="stack"><div class="muted small">payments / payments-api / Merge requests / !160</div><h2>Draft: Chargeback webhooks</h2><div class="line"><button class="gl-btn">Mark as ready</button><button class="gl-btn">Edit</button></div><div class="muted small">GitLab's own page. Balto never covers GitLab's controls and adds no approve, merge or comment button.</div><div style="height:120px;border:1px dashed #89888d;border-radius:6px;display:grid;place-items:center" class="muted small">Overview · Commits · Pipelines · Changes</div></div>
      <div class="card" style="align-self:start"><div class="stack"><div class="line between"><span class="brand sm"><span class="mark">${LOGO}</span><span>Balto</span></span><a href="#/queue" class="small">Open in Balto</a></div>${panel}<span class="caption">Seen just now</span></div></div></div></div>
    <div class="pair even"><div><h3>X1 · Popup</h3><div class="card popup"><div class="stack"><div class="line between"><b>Connected as Teo</b><span class="chip done">${ring('done')}Payments</span></div><div class="small">Synced 12 MRs, just now</div><div class="small muted">payments-api 9 · payments-web 3 · reader up to date (GitLab 18.5)</div><label class="switch small"><input type="checkbox" checked> Refresh in the background every 10 minutes</label><div class="line">${btn('Import history', 'fake', 'Reading the MRs merged in the last 90 days. Keep this tab open.')}${btn('Track this project', 'fake', 'Balto now tracks this project and its open MRs.')}</div><span class="chip half">${ring('half')}Your token expires in 6 days</span></div></div></div>
      <div><h3>X2 · Address setup</h3><div class="card popup"><div class="stack">${field('GitLab address', '<input class="input mono" value="https://gitlab.company.com">')}${btn('Take from current page', 'fake', 'Use https://gitlab.company.com as your team’s GitLab? Chrome then asks you to allow the extension there.')}${field('Jira address (optional)', '<input class="input mono" placeholder="https://">')}${btn('Take from current page', 'fake', 'This page is not Jira. Nothing was saved.')}<span class="caption">The extension works only on these addresses, and asks Chrome for access when you click.</span></div></div></div></div>`) };
}
