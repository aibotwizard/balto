/* Router, shell (docs/ux/navigation.md) and the prototype controls. */

const ROUTES = {
  queue: homeScreen, mine: homeScreen, mr: homeScreen, session: sessionScreen, plans: plansScreen,
  act: actScreen, inbox: inboxScreen, calendar: calendarScreen, members: membersScreen, projects: projectsScreen,
  insights: insightsScreen, settings: settingsScreen, team: teamScreen, more: moreScreen, extension: extensionScreen,
  signin: accessScreen, 'create-team': accessScreen, join: accessScreen, welcome: accessScreen, connect: accessScreen,
};
const SCREENS = [
  ['R1 Home: Waiting on me', '#/queue'], ['R2 Home: My MRs', '#/mine'], ['R3 MR card (reviewer)', '#/mr/131'], ['R3 MR card (author)', '#/mr/133'],
  ['R5 Review session', '#/session'], ['R6 Review plans', '#/plans'], ['R7 Review plan editor', '#/plans/new'], ['R8 Review plan', '#/plans/p4'], ['R9 Verification', '#/mr/412'],
  ['N1 Action screen', '#/act/n1'], ['N2 Inbox', '#/inbox'], ['N3 / S2 Notifications and devices', '#/settings/notifications'],
  ['T1 My calendar', '#/calendar'], ['T2 Team calendar', '#/calendar/team'], ['T3 Members', '#/members'], ['T4 Member', '#/members/ana'], ['T5 Projects', '#/projects'], ['T6 Project', '#/projects/infra-modules'],
  ['T7 Insights: team', '#/insights'], ['T8 Slowest MRs', '#/insights/slowest'], ['T9 Insights: mine', '#/insights/me'],
  ['S1 Profile', '#/settings'], ['S3 API tokens', '#/settings/tokens'], ['S4 General sparring partner', '#/settings/partner'],
  ['S5 Team setup', '#/team/setup'], ['S6 Working agreement', '#/team/agreement'], ['S7 Lanes and work types', '#/team/lanes'], ['S8 Attention', '#/team/attention'],
  ['A1 Sign in', '#/signin'], ['A2 Enter the code', '#/signin/code'], ['A3 Create a team', '#/create-team'], ['A4 Join a team', '#/join/7hQ2'], ['A5 Waiting for approval', '#/join/waiting'], ['A6 First-run setup', '#/welcome'], ['A7 Connect the extension', '#/connect'],
  ['X1 to X3 Browser extension', '#/extension'],
];

function parse() {
  const [path, qs] = (location.hash.slice(2) || 'queue').split('?');
  return { r: path.split('/'), q: Object.fromEntries(new URLSearchParams(qs || '')) };
}
function currentMrId() { const { r } = parse(); return r[0] === 'mr' ? r[1] : null; }

function banner() {
  if (S.data === 'offline') return `<div class="banner offline" role="status">Offline. Showing what Balto knew at 10:42.${btn('Retry', 'fake', 'Still offline.')}</div>`;
  if (S.data === 'old') return `<div class="banner" role="status">No browser has reported for 2 h 30 min. Reminders are on hold.${btn('How to fix', 'go', '#/extension')}</div>`;
  return '';
}
function shell(scr) {
  if (scr.bare) return scr.html;
  const nq = listOf('queue').filter(m => !m.snoozed).length, unread = S.data === 'empty' ? 0 : DB.inbox.filter(n => n.unread).length;
  const item = (key, href, icon, label, count, short) => `<a class="nav-item" href="${href}" ${scr.nav === key ? 'aria-current="page"' : ''} title="${label}">${ico(icon)}<span class="label">${label}</span><span class="label-short">${short || label}</span>${count ? `<span class="count num">${count}</span>` : ''}</a>`;
  const avail = S.avail === 'away' ? 'Away' : S.avail === 'capacity' ? 'At capacity' : 'Available';
  const me = `<span class="av-wrap">${avatar('teo')}<span class="status-dot ${S.avail === 'available' ? '' : S.avail}"></span></span>`;
  const key = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K';
  return `<div class="shell ${scr.flow ? 'flow' : ''} ${S.navCollapsed ? 'collapsed' : ''}">
    <nav class="sidebar" aria-label="Main">
      <div class="side-top"><a class="brand" href="#/queue" aria-label="Balto, home"><span class="mark">${LOGO}</span><span class="name">Balto</span></a>
        <button type="button" class="btn icon side-toggle" data-act="nav-collapse" aria-pressed="${S.navCollapsed}" aria-label="${S.navCollapsed ? 'Expand the sidebar' : 'Collapse the sidebar'}">${ico('sidebar')}</button></div>
      <button type="button" class="search-trigger" data-act="palette" aria-label="Search or jump to a screen">${ico('search')}<span class="label">Search or jump to…</span><kbd>${key}</kbd></button>
      ${item('home', '#/queue', 'home', 'Home', nq)}${item('plans', '#/plans', 'plans', 'Review plans', 0, 'Plans')}${item('calendar', '#/calendar', 'calendar', 'Calendar')}
      ${item('members', '#/members', 'members', 'Members')}${item('projects', '#/projects', 'projects', 'Projects')}${item('insights', '#/insights', 'insights', 'Insights')}
      <div class="nav-sep"></div>${item('team', '#/team/setup', 'team', 'Team', isAdmin() ? DB.attention.length : 0)}
      <div class="foot">
        <button type="button" class="nav-item hide-rail" data-act="sheet" data-arg="filter">${ico('filter')}<span class="label">All my projects</span>${ico('down', 'chev')}</button>
        ${item('inbox', '#/inbox', 'inbox', 'Inbox', unread)}
        ${item('settings', '#/settings', 'settings', 'Settings')}
        <button type="button" class="nav-item nav-user" data-act="sheet" data-arg="avail" title="Teo · ${avail}" aria-label="Your availability: ${avail}">${me}<span class="who"><b>Teo</b><span>${avail}</span></span>${ico('down', 'chev')}</button>
      </div>
    </nav>
    <div class="shell-main">
      <header class="topbar ${scr.back ? 'detail' : ''}">${scr.back ? `<a class="btn icon" href="${scr.back}" aria-label="Back">${ico('back')}</a>` : ''}<h1>${scr.title}</h1><span class="grow"></span>
        ${scr.back ? '' : `<button type="button" class="btn icon" data-act="palette" aria-label="Search">${ico('search')}</button>
        <button type="button" class="filter-chip" data-act="sheet" data-arg="filter">All projects${ico('down')}</button>`}
        <button type="button" class="btn icon" data-act="sheet" data-arg="avail" aria-label="Your availability: ${avail}">${me}</button></header>
      ${banner()}
      <main class="content" data-scroll="content">${scr.html}</main>
      <div class="toasts"></div>
    </div>
    <nav class="bottombar" aria-label="Main">
      ${[['home', '#/queue', 'home', 'Home'], ['plans', '#/plans', 'plans', 'Plans'], ['calendar', '#/calendar', 'calendar', 'Calendar'], ['inbox', '#/inbox', 'inbox', 'Inbox'], ['more', '#/more', 'more', 'More']]
        .map(([k, h, i, l]) => `<a href="${h}" ${scr.nav === k || (k === 'more' && ['members', 'projects', 'insights', 'team', 'settings'].includes(scr.nav)) ? 'aria-current="page"' : ''}>${ico(i)}${l}${k === 'inbox' && unread ? `<span class="dot">${unread}</span>` : ''}</a>`).join('')}
    </nav>
  </div>`;
}

let lastPath = '', lastOverlay = '', scrollToSel = false;
function render() {
  const app = document.getElementById('app'), keep = {};
  app.querySelectorAll('[data-scroll]').forEach(el => keep[el.dataset.scroll] = el.scrollTop);
  const { r, q } = parse(), scr = (ROUTES[r[0]] || homeScreen)(r, q), path = r.join('/');
  app.innerHTML = shell(scr) + (scr.bare ? '<div class="toasts"></div>' : '') + sheetHtml() + (S.palette ? paletteHtml() : '');
  const samePage = path === lastPath || (r[0] === 'mr' && lastPath.startsWith('mr')) || (['queue', 'mine', 'mr'].includes(r[0]) && ['queue', 'mine'].includes(lastPath.split('/')[0])) || lastPath.startsWith('mr');
  app.querySelectorAll('[data-scroll]').forEach(el => { const k = el.dataset.scroll; if (k in keep && (samePage || k !== 'content') && !(k === 'p' && path !== lastPath)) el.scrollTop = keep[k]; });
  lastPath = path;
  markScrolled();
  paintToasts();
  document.title = (nqTitle() ? `(${nqTitle()}) ` : '') + 'Balto prototype';
  const ov = S.palette ? 'palette' : S.sheet ? S.sheet.kind + (S.sheet.step || '') : '';
  if (ov && ov !== lastOverlay) { const f = app.querySelector('.overlay input, .overlay button, .overlay a'); if (f) f.focus(); }
  lastOverlay = ov;
  if (scrollToSel) { scrollToSel = false; const s = app.querySelector('.row.selected'); if (s) s.scrollIntoView({ block: 'nearest' }); }
  const sel = document.getElementById('p-screen'); if (sel) sel.value = SCREENS.some(([, h]) => h === location.hash) ? location.hash : '';
}
/* The top bar gets a hairline once the content under it has scrolled. */
function markScrolled() {
  const sh = document.querySelector('#app .shell'); if (!sh) return;
  sh.toggleAttribute('data-scrolled', [...sh.querySelectorAll('[data-scroll]')].some(el => el.scrollTop > 4));
}
document.addEventListener('scroll', e => { if (e.target instanceof Element && e.target.closest('#app')) markScrolled(); }, true);
function nqTitle() { return listOf('queue').filter(m => !m.snoozed).length; }

/* --- Events --- */
document.addEventListener('click', e => {
  if (e.target.matches('[data-overlay]')) { ACT.close(); return; }
  const a = e.target.closest('[data-act]');
  if (a) {
    const act = a.dataset.act, arg = a.dataset.arg, href = a.tagName === 'A' ? a.getAttribute('href') : null;
    if (href) e.preventDefault();
    if (S.data === 'offline' && MUTATING.test(act)) { toast('You are offline. Try again when Balto is reachable.'); return; }
    if (ACT[act]) ACT[act](arg, a);
    if (href && href !== '#') { location.hash = href; render(); }
    return;
  }
  const g = e.target.closest('[data-go]');
  if (g && !e.target.closest('a, button, input, select, label')) location.hash = g.dataset.go;
});
document.addEventListener('change', e => {
  const k = e.target.dataset && e.target.dataset.change;
  if (k) { S[k] = e.target.value; render(); }
});
document.addEventListener('input', e => {
  if (e.target.id === 'pal') document.getElementById('pal-list').innerHTML = paletteList(e.target.value);
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    if (S.sheet || S.palette) ACT.close(); else if (currentMrId()) location.hash = S.tab === 'mine' ? '#/mine' : '#/queue';
    return;
  }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); ACT.palette(); return; }
  if (e.target.matches('input, textarea, select') || e.metaKey || e.ctrlKey || e.altKey || S.sheet || S.palette) return;
  if (e.key === 'Enter' && e.target.matches('[data-go]')) { location.hash = e.target.dataset.go; return; }
  if (e.key === '?') { ACT.sheet('keys'); return; }
  if (e.key === 'j' || e.key === 'k') {
    const rows = [...document.querySelectorAll('#app .row[data-mr]')].filter(el => el.offsetParent !== null).map(el => el.dataset.mr);
    if (!rows.length) return;
    const i = rows.indexOf(currentMrId()), n = i < 0 ? 0 : Math.max(0, Math.min(rows.length - 1, i + (e.key === 'j' ? 1 : -1)));
    scrollToSel = true; location.hash = '#/mr/' + rows[n]; return;
  }
  const mr = currentMrId() && MR(currentMrId()); if (!mr) return;
  const offline = S.data === 'offline';
  const sheetIf = (ok, kind, why) => ok ? (offline ? toast('You are offline.') : ACT.sheet(kind + ':' + mr.id)) : toast(why);
  if (e.key === 'o') ACT.gitlab(mr.id);
  if (e.key === 'c') sheetIf(mr.list === 'queue', 'commit', 'Commit to a time: this MR is not waiting on you.');
  if (e.key === 'x') sheetIf(mr.list === 'queue', 'cant', "Can't review: this MR is not waiting on you.");
  if (e.key === 'n') sheetIf(mr.next === 'nudge', 'nudge', mr.list === 'mine' ? `Nudge: ${nextFor(mr).why || "not available for this MR"}.` : 'Nudge: this is not your MR.');
  if (e.key === 'r') sheetIf(mr.list === 'mine' && PEOPLE[mr.holder] && mr.holder !== 'teo', 'reassign', 'Reassign: not available for this MR.');
});
window.addEventListener('hashchange', () => {
  S.sheet = null; S.palette = false;
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (document.startViewTransition && !calm) document.startViewTransition(render); else render();
});

/* --- Mock of an operating-system notification (prototype only) --- */
function notify(id) {
  const n = DB.inbox.find(x => x.id === id), os = document.getElementById('os'); if (!n) return;
  n.unread = !n.done;
  const direct = { n1: [['act-commit', '131|By end of day'], ['open', '']], n2: [['spar-yes', ''], ['spar-no', '']], n5: [['direct-reassign', '133']], n4: [['gitlab', '119']], n6: [['who-anyone', ''], ['open', '']] }[id] || [];
  const buttons = S.push === 'chrome' && n.b.length ? `<div class="acts">${n.b.map((l, i) => `<button type="button" class="btn" data-note="${i}">${l}</button>`).join('')}</div>` : '';
  os.innerHTML = `<div class="os-note" role="alert"><div class="app"><span class="brand sm"><span class="mark">${LOGO}</span></span>Balto · now${S.push === 'safari' ? ' · Safari: no buttons, tap to open' : ''}</div>
    <div class="ttl">${esc(n.title)}</div><div class="bd">${esc(n.body)}</div>${buttons}</div>`;
  const note = os.firstElementChild, close = () => { os.innerHTML = ''; };
  note.addEventListener('click', e => {
    const b = e.target.closest('[data-note]');
    if (b) {
      const [act, arg] = direct[Number(b.dataset.note)] || ['open', ''];
      if (act !== 'open') {
        if (S.data === 'offline') { close(); location.hash = '#/act/' + id; return; }
        ACT[act](arg); close(); return;
      }
    }
    close(); location.hash = '#/act/' + id; render();
  });
  render();
  setTimeout(() => { if (os.firstElementChild === note) close(); }, 15000);
}

/* --- Prototype bar --- */
function initProto() {
  const $ = id => document.getElementById(id);
  $('p-screen').innerHTML = '<option value="">Choose…</option>' + SCREENS.map(([l, h]) => `<option value="${h}">${l}</option>`).join('');
  $('p-screen').addEventListener('change', e => { if (e.target.value) { S.createStep = S.joinStep = S.setupStep = 1; if (e.target.value === '#/session' && !S.session) { location.hash = '#/session'; } else location.hash = e.target.value; render(); } });
  $('p-frame').addEventListener('change', e => { document.getElementById('stage').dataset.frame = e.target.value; });
  $('p-theme').addEventListener('change', e => { e.target.value === 'system' ? document.documentElement.removeAttribute('data-theme') : document.documentElement.setAttribute('data-theme', e.target.value); });
  $('p-role').addEventListener('change', e => { S.role = e.target.value; render(); });
  $('p-data').addEventListener('change', e => { S.data = e.target.value; render(); });
  $('p-push').addEventListener('change', e => { S.push = e.target.value; });
  $('p-note').addEventListener('change', e => { if (e.target.value) notify(e.target.value); e.target.value = ''; });
  $('p-toggle').addEventListener('click', e => { const o = $('proto').classList.toggle('open'); e.target.setAttribute('aria-expanded', o); });
  $('p-reset').addEventListener('click', () => {
    DB = freshData();
    Object.assign(S, { sheet: null, palette: false, toasts: [], session: null, avail: 'available', pushState: 'ready', tokenShown: null, setupStep: 1, createStep: 1, joinStep: 1, gitlabOpened: {}, editorMode: 'Anyone', todayView: 'line', open: { snoozed: false, needs: false, past: false, drafts: false, ended: false } });
    document.getElementById('os').innerHTML = ''; location.hash = '#/queue'; render();
  });
}

if (!location.hash) location.hash = '#/queue';
initProto();
render();
