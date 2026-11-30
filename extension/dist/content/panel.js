"use strict";
(() => {
  // extension/src/content/readers/set_reviewer.ts
  var isUser = (value) => typeof value === "object" && value !== null && typeof value.id === "number" && typeof value.username === "string";
  async function setReviewerInGitLab(fetchFn, csrfToken, target) {
    if (!csrfToken) return false;
    const api = `${target.base}/api/v4`;
    const mr = `${api}/projects/${encodeURIComponent(target.projectPath)}/merge_requests/${target.iid}`;
    const get = { method: "GET", headers: { Accept: "application/json" }, credentials: "same-origin" };
    try {
      const found = await fetchFn(`${api}/users?username=${encodeURIComponent(target.username)}`, get);
      const users = found.status === 200 ? await found.json() : [];
      const user = (Array.isArray(users) ? users : []).filter(isUser).find((u) => u.username.toLowerCase() === target.username.toLowerCase());
      if (!user) return false;
      const read = await fetchFn(mr, get);
      if (read.status !== 200) return false;
      const reviewers = (await read.json()).reviewers;
      if (!Array.isArray(reviewers)) return false;
      const ids = reviewers.filter(isUser).map((r) => r.id);
      if (ids.includes(user.id)) return true;
      const written = await fetchFn(mr, {
        method: "PUT",
        headers: { Accept: "application/json", "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
        body: JSON.stringify({ reviewer_ids: [...ids, user.id] }),
        credentials: "same-origin"
      });
      return written.status >= 200 && written.status < 300;
    } catch {
      return false;
    }
  }

  // extension/src/content/readers/gitlab_controls.ts
  var BY_TEST_ID = {
    "approve-button": "approve",
    "submit-review-button": "submit_review",
    "merge-button": "merge",
    "merge-immediately-button": "merge",
    "re-request-review-button": "rerequest_review",
    "mark-as-ready-button": "mark_ready",
    "mark-as-draft-button": "mark_draft"
  };
  var BY_LABEL = {
    "mark as ready": "mark_ready",
    "mark as draft": "mark_draft",
    approve: "approve",
    "approve additionally": "approve",
    "revoke approval": "approve",
    "submit review": "submit_review",
    "submit your review": "submit_review",
    "re-request review": "rerequest_review",
    merge: "merge",
    "merge immediately": "merge",
    "set to auto-merge": "merge",
    "cancel auto-merge": "merge"
  };
  function changingControl(target) {
    const control = target?.closest('button, [role="menuitem"], [role="button"]') ?? null;
    if (!control || control.closest("balto-panel")) return null;
    const byId = BY_TEST_ID[control.getAttribute("data-testid") ?? ""];
    if (byId) return byId;
    const label = (control.getAttribute("aria-label") ?? control.textContent ?? "").replace(/\s+/g, " ").trim().toLowerCase();
    return BY_LABEL[label] ?? null;
  }
  function csrfTokenOf(page) {
    return page.querySelector('meta[name="csrf-token"]')?.getAttribute("content")?.trim() || null;
  }

  // extension/src/content/clicks/clicks.ts
  function watchClicks(doc, onClick) {
    doc.addEventListener(
      "click",
      (event) => {
        const control = event.target instanceof Element ? changingControl(event.target) : null;
        if (control) onClick(control);
      },
      true
    );
  }

  // extension/src/content/panel/styles.ts
  var PANEL_CSS = `
:host { all: initial; position: fixed; bottom: 16px; right: 16px; z-index: 90; }
:host([data-side="left"]) { right: auto; left: 16px; }
.panel { --fg: #1d1f23; --muted: #5c6370; --line: #d8dbe0; --accent: #2f5bd3; --warn: #b45309; --bg: #ffffff; --soft: #f3f5f8;
  box-sizing: border-box; width: 320px; max-width: calc(100vw - 32px); max-height: calc(100vh - 32px); overflow: auto;
  font: 14px/1.45 system-ui, sans-serif; color: var(--fg); background: var(--bg);
  border: 1px solid var(--line); border-radius: 10px; box-shadow: 0 4px 16px rgba(0, 0, 0, 0.18); }
@media (prefers-color-scheme: dark) {
  .panel { --fg: #e7e9ec; --muted: #a3a9b4; --line: #3a3f47; --accent: #8fb0ff; --warn: #f0a24a; --bg: #1b1d21; --soft: #25282e; }
}
.panel:has(> .pill) { width: auto; border-radius: 999px; }
* { box-sizing: border-box; }
header { display: flex; align-items: center; gap: 4px; padding: 8px 12px; border-bottom: 1px solid var(--line); }
.title { flex: 1; font-weight: 600; }
.mark { color: var(--accent); }
.body { padding: 12px; display: grid; gap: 8px; }
p { margin: 0; }
.holder { font-weight: 600; }
.label { font-weight: 600; }
.muted { color: var(--muted); }
.seen { font-size: 12px; }
.warn { color: var(--warn); }
.box { display: grid; gap: 8px; padding: 10px; border: 1px solid var(--line); border-radius: 8px; background: var(--soft); }
.row { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 6px; }
.list { display: grid; gap: 2px; padding-left: 22px; }
.option { display: flex; align-items: center; gap: 6px; }
.field { display: grid; gap: 4px; }
fieldset { margin: 0; padding: 0; border: 0; display: grid; gap: 2px; }
legend { padding: 0; color: var(--muted); }
button, select, a.primary { font: inherit; color: inherit; min-height: 32px; padding: 4px 10px; border: 1px solid var(--line); border-radius: 6px; background: var(--bg); cursor: pointer; }
select { width: 100%; }
button.primary, a.primary { display: block; width: 100%; text-align: center; text-decoration: none; background: var(--accent); border-color: var(--accent); color: var(--bg); }
button.wide { width: 100%; }
button.link { min-height: 0; padding: 0; border: 0; background: none; color: var(--accent); text-decoration: underline; }
.icon { min-height: 28px; min-width: 28px; padding: 0 6px; border: 0; background: none; color: var(--muted); text-decoration: none; text-align: center; line-height: 28px; border-radius: 6px; }
button:disabled { opacity: 0.55; cursor: default; }
button.pill { display: block; min-height: 36px; padding: 6px 14px; border: 0; border-radius: 999px; background: none; white-space: nowrap; }
button:focus-visible, select:focus-visible, a:focus-visible, input:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
@media (prefers-reduced-motion: no-preference) { button, a { transition: background-color 120ms; } }
`;

  // extension/src/content/panel/words.ts
  var BERN = "Europe/Zurich";
  var firstName = (name) => name.trim().split(/\s+/)[0] ?? name;
  function timeInBern(at) {
    return new Intl.DateTimeFormat("en-GB", { timeZone: BERN, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(at));
  }
  var weekdayInBern = (at) => new Intl.DateTimeFormat("en-GB", { timeZone: BERN, weekday: "short" }).format(new Date(at));
  function durationWords(minutes) {
    const whole = Math.abs(Math.round(minutes));
    if (whole < 60) return `${whole} min`;
    const rounded = whole >= 120 ? Math.round(whole / 5) * 5 : whole;
    const rest = rounded % 60;
    return rest === 0 ? `${rounded / 60} h` : `${Math.floor(rounded / 60)} h ${rest} min`;
  }
  function agoWords(at, now) {
    const mins = Math.max(0, Math.floor((Date.parse(now) - Date.parse(at)) / 6e4));
    if (mins < 1) return "just now";
    if (mins < 60) return `${mins} min ago`;
    if (mins < 24 * 60) return `${Math.floor(mins / 60)} h ago`;
    return `${Math.floor(mins / (24 * 60))} days ago`;
  }
  var loadWords = (today, week) => `${today} ${today === 1 ? "review" : "reviews"} today, ${week} this week`;
  var COMMIT = { within_1_hour: "Within 1 hour", end_of_day: "By end of day", tomorrow_morning: "Tomorrow morning" };
  var commitLabel = (choice) => COMMIT[choice];
  function names(list) {
    const first = list.map(firstName);
    return first.length <= 1 ? first[0] ?? "A reviewer" : `${first[0]} +${first.length - 1}`;
  }
  function shortHolder(view) {
    const s = view.mergeRequest.summary;
    if (s.state === "merged") return "Merged";
    if (s.state === "closed") return "Closed";
    if (s.holder.kind === "automation") return "Pipeline";
    if (s.holder.kind === "nobody") return "Nobody";
    if (s.holder.kind === "author") return s.mine ? "You" : firstName(s.holder.names[0] ?? s.authorName);
    if (s.holder.kind === "reviewers") return view.reviewOptions ? "You" : names(s.holder.names);
    return "Balto";
  }
  function holderWords(view) {
    const s = view.mergeRequest.summary;
    if (s.state === "merged") return "Merged";
    if (s.state === "closed") return "Closed";
    if (s.holder.kind === "automation") return "Pipeline holds it \xB7 Checks running";
    if (s.holder.kind === "nobody") return "Nobody holds it \xB7 Needs reviewer";
    if (s.holder.kind === "reviewers") {
      if (view.reviewOptions) return "Waiting on you";
      return `${names(s.holder.names)} ${s.holder.names.length > 1 ? "hold" : "holds"} it`;
    }
    const who = s.mine ? "You hold it" : `${shortHolder(view)} holds it`;
    const open = view.mergeRequest.aiFindings?.open ?? 0;
    const next = s.draft ? "Draft" : s.mine && open > 0 ? `Answer ${open} AI ${open === 1 ? "finding" : "findings"}` : s.mine && s.nextAction === "fix_pipeline" ? "Fix the pipeline" : s.mine && s.nextAction === "merge_in_gitlab" ? "Ready to land in GitLab" : null;
    return next ? `${who} \xB7 ${next}` : who;
  }
  function clockWords(view) {
    const s = view.mergeRequest.summary;
    if (s.state === "merged" || s.state === "closed") return null;
    if (s.draft) return "No clock while it is a draft";
    if (s.commitment) return `${s.commitment.mine ? "You" : s.commitment.by}: by ${timeInBern(s.commitment.promisedFor)}`;
    if (s.responseMinutesLeft !== null) return s.responseMinutesLeft >= 0 ? `${durationWords(s.responseMinutesLeft)} left` : `${durationWords(s.responseMinutesLeft)} past target`;
    if (s.nobodyEligible?.backFirstName && s.nobodyEligible.backAt) return `${s.nobodyEligible.backFirstName} is back ${weekdayInBern(s.nobodyEligible.backAt)}`;
    return null;
  }
  var MODE = { sparring: "Sparring", pool: "Pool", anyone: "Anyone" };
  function planWords(plan) {
    const people = plan.people.join(", ");
    return `Plan: ${MODE[plan.mode]}${people ? ` \xB7 ${people}` : ""}${plan.general ? " (general sparring partner)" : ""}`;
  }

  // extension/src/content/panel/view.ts
  var NO_UI = { plan: null, handOff: null, setReviewerFailed: false, busy: false, narrow: false };
  var MODES = [
    { mode: "sparring", label: "Sparring" },
    { mode: "pool", label: "Pool" },
    { mode: "anyone", label: "Anyone" }
  ];
  var REASONS = [
    { reason: "no_capacity", label: "No capacity" },
    { reason: "wrong_person", label: "Wrong person" },
    { reason: "away", label: "Away" }
  ];
  function renderPanel(doc, state, ui, actions) {
    if (state.kind === "hidden") return null;
    function el(tag, text, className) {
      const node = doc.createElement(tag);
      if (text !== void 0) node.textContent = text;
      if (className) node.className = className;
      return node;
    }
    function button(label, onClick, className = "", disabled = false) {
      const b = el("button", label, className);
      b.type = "button";
      b.disabled = disabled;
      b.addEventListener("click", onClick);
      return b;
    }
    function link(label, href, className) {
      const a = el("a", label, className);
      a.href = href;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      return a;
    }
    function radio(name, value, label, checked, onChoose) {
      const wrap = el("label", void 0, "option");
      const input = el("input");
      input.type = "radio";
      input.name = name;
      input.value = value;
      input.checked = checked;
      input.addEventListener("click", onChoose);
      wrap.append(input, el("span", label));
      return wrap;
    }
    const root = el("section", void 0, "panel");
    root.setAttribute("aria-label", "Balto");
    root.dataset.side = state.prefs.side;
    const view = state.kind === "shown" ? state.view : null;
    const summary = view?.mergeRequest.summary ?? null;
    const over = summary?.state === "merged" || summary?.state === "closed";
    const collapsed = state.prefs.collapsed ?? (ui.narrow || over);
    if (collapsed) {
      const short = view ? [shortHolder(view), clockWords(view)].filter(Boolean).join(" \xB7 ") : state.kind === "not_connected" ? "Connect to Balto" : "Balto";
      const pill = button("", () => actions.setPrefs({ collapsed: false }), "pill");
      pill.append(el("span", "\u25D6", "mark"), el("span", ` ${short}`));
      pill.setAttribute("aria-expanded", "false");
      pill.setAttribute("aria-label", `Balto: ${short}. Expand`);
      root.append(pill);
      return root;
    }
    const header = el("header");
    const title = el("span", void 0, "title");
    title.append(el("span", "\u25D6", "mark"), el("span", " Balto"));
    const other = state.prefs.side === "left" ? "right" : "left";
    const move = button("\u21C4", () => actions.setPrefs({ side: other }), "icon");
    move.setAttribute("aria-label", "Move to the other side");
    const collapse = button("\u2013", () => actions.setPrefs({ collapsed: true }), "icon");
    collapse.setAttribute("aria-label", "Collapse");
    collapse.setAttribute("aria-expanded", "true");
    header.append(title, move, collapse);
    if (state.kind === "shown") {
      const open = link("\u2197", `${state.baltoUrl}/mr/${encodeURIComponent(state.view.mergeRequest.summary.id)}`, "open icon");
      open.setAttribute("aria-label", "Open in Balto");
      header.append(open);
    }
    const body = el("div", void 0, "body");
    root.append(header, body);
    if (state.kind === "not_connected") {
      body.append(el("p", "Connect to Balto to see who holds this MR"));
      if (state.baltoUrl) body.append(link("Connect to Balto", `${state.baltoUrl}/settings/tokens`, "connect primary"));
      else body.append(el("p", "Open the Balto extension from Chrome's toolbar and give it Balto's address.", "muted"));
      return root;
    }
    if (state.kind === "unknown") {
      body.append(el("p", "Balto is reading this merge request\u2026", "muted"));
      return root;
    }
    if (state.kind === "unreachable") {
      body.append(el("p", "Balto cannot be reached", "warn"));
      return root;
    }
    drawShown(state, state.view);
    return root;
    function drawShown(shown, v) {
      const s = v.mergeRequest.summary;
      const off = shown.unreachable || ui.busy;
      if (shown.unreachable) body.append(el("p", `Balto cannot be reached. Showing what it knew at ${timeInBern(shown.at)}.`, "warn"));
      else if (shown.readerOutOfDate) body.append(el("p", `Balto cannot read this page on GitLab${shown.readerOutOfDate.gitlabVersion ? ` ${shown.readerOutOfDate.gitlabVersion}` : ""}. Showing what it knew at ${timeInBern(shown.at)}.`, "warn"));
      body.append(el("p", holderWords(v), "holder"));
      const waitingOnMe = v.reviewOptions !== null;
      const since = v.heldSince !== null && !waitingOnMe && s.holder.kind !== "author" && s.holder.kind !== "none" ? `since ${timeInBern(v.heldSince)}` : null;
      const clock = [since, clockWords(v)].filter(Boolean).join(" \xB7 ");
      if (clock) body.append(el("p", clock, "clock"));
      if (s.reviewerReason) body.append(el("p", s.reviewerReason, "muted"));
      if (v.mergeRequest.aiFindings) body.append(el("p", `AI: ${v.mergeRequest.aiFindings.answered} answered, ${v.mergeRequest.aiFindings.open} open`, "muted"));
      if (ui.handOff && v.reviewOptions) {
        drawHandOff(v, v.reviewOptions, ui.handOff, off);
      } else {
        if (v.setReviewer) drawSetReviewer(v.setReviewer, off);
        if (v.reviewOptions) drawReviewer(v.reviewOptions, s.allowedActions, off);
        if (s.allowedActions.includes("hand_back")) {
          const to = s.answeredBy[0];
          body.append(button(to ? `Hand back to ${to}` : "Hand back", () => actions.act({ action: "hand_back" }), "primary", off));
        }
        drawPlan(v, off);
      }
      if (shown.refused) {
        const alert = el("p", shown.refused, "warn");
        alert.setAttribute("role", "alert");
        body.append(alert);
      }
      body.append(el("p", `Seen ${agoWords(s.lastSeenAt, shown.now)}`, "muted seen"));
    }
    function drawSetReviewer(target, off) {
      const box = el("div", void 0, "box");
      if (ui.setReviewerFailed) {
        box.append(el("p", `Could not set the reviewer in GitLab. ${target.firstName} is still the reviewer in Balto and was already told.`, "warn"), button("Try again", () => actions.setReviewer(), "", off));
      } else {
        box.append(el("p", `GitLab does not show ${target.firstName} as reviewer.`), button(`Set ${target.firstName} as reviewer in GitLab`, () => actions.setReviewer(), "primary", off));
      }
      body.append(box);
    }
    function drawReviewer(options, allowed, off) {
      if (options.commit.choices.length > 0 && allowed.includes("commit")) {
        body.append(el("p", "I'll review", "label"));
        const row = el("div", void 0, "row");
        for (const c of options.commit.choices) row.append(button(commitLabel(c.choice), () => actions.act({ action: "commit", choice: c.choice }), "", off));
        body.append(row);
      }
      if (allowed.includes("cant_review")) {
        body.append(button("Can't review", () => actions.setUi({ handOff: { reason: null, to: options.handOff.proposed?.memberId ?? null } }), "wide", off));
      }
    }
    function drawHandOff(v, options, open, off) {
      const box = el("div", void 0, "box");
      box.append(el("p", "Can't review", "label"));
      const people = [...options.handOff.proposed ? [options.handOff.proposed] : [], ...options.handOff.others];
      const to = people.find((p) => p.memberId === open.to) ?? null;
      const reasons = el("fieldset");
      reasons.append(el("legend", "Reason (optional)"));
      for (const r of REASONS) reasons.append(radio("balto-reason", r.reason, r.label, open.reason === r.reason, () => actions.setUi({ handOff: { reason: r.reason, to: open.to } })));
      box.append(reasons);
      if (to) {
        box.append(el("p", `${firstName(to.name)}: ${loadWords(to.assignedToday, to.assignedLastFiveWorkingDays)}`, "muted"));
        if (people.length > 1) {
          const pick = el("label", void 0, "field");
          const select = el("select");
          for (const p of people) {
            const option = el("option", p.name);
            option.value = p.memberId;
            option.selected = p.memberId === to.memberId;
            select.append(option);
          }
          select.addEventListener("change", () => actions.setUi({ handOff: { reason: open.reason, to: select.value } }));
          pick.append(el("span", "Pick someone else"), select);
          box.append(pick);
        }
        box.append(el("p", `${firstName(to.name)} and ${firstName(v.mergeRequest.summary.authorName)} will be told.`, "muted"));
        box.append(button(`Hand off to ${firstName(to.name)}`, () => actions.act({ action: "hand_off", to: to.memberId, reason: open.reason }), "primary", off));
      } else {
        box.append(el("p", "Nobody else can take this review now."));
        if (options.handOff.canReturn) box.append(button('Return to "Needs reviewer"', () => actions.act({ action: "hand_off", to: null, reason: open.reason }), "primary", off));
      }
      box.append(button("Back", () => actions.setUi({ handOff: null }), "link"));
      body.append(box);
    }
    function drawPlan(v, off) {
      const choice = v.planChoice;
      const chosen = v.plan !== null && !v.plan.general;
      if (v.plan && (chosen || !choice)) {
        const line = el("p", planWords(v.plan), "plan");
        if (choice && ui.plan === null) line.append(" ", button("Change", () => actions.setUi({ plan: { mode: choice.prefilled.mode, people: [...choice.prefilled.people] } }), "link", off));
        body.append(line);
      }
      if (!choice || chosen && ui.plan === null) return;
      const now = ui.plan ?? choice.prefilled;
      const form = el("form", void 0, "box");
      form.addEventListener("submit", (event) => event.preventDefault());
      form.append(el("p", choice.scope === "ticket" && choice.jiraKey ? `Who reviews ${choice.jiraKey}?` : "Who reviews this MR?", "label"));
      if (chosen && v.plan?.label) form.append(el("p", `This overrides the plan of ${v.plan.label} for this MR only.`, "muted"));
      else if (choice.jiraKey === null) form.append(el("p", "No Jira ticket. This plan is for this MR only.", "muted"));
      const proposed = choice.candidates.find((c) => c.proposed) ?? choice.candidates[0];
      const startOf = (mode) => {
        if (mode === "anyone") return [];
        if (mode === now.mode) return [...now.people];
        if (mode === "sparring") return choice.prefilled.mode === "sparring" && choice.prefilled.people[0] ? [choice.prefilled.people[0]] : proposed ? [proposed.username] : [];
        return choice.prefilled.mode === "pool" ? [...choice.prefilled.people] : [];
      };
      const describe = (c) => `${c.name}${c.off ? ` (off ${c.off.from} to ${c.off.until})` : c.atLimit ? " (at the limit of tickets)" : ""}`;
      for (const { mode, label } of MODES) {
        form.append(radio("balto-mode", mode, label, now.mode === mode, () => actions.setUi({ plan: { mode, people: startOf(mode) } })));
        if (mode !== now.mode) continue;
        if (mode === "sparring") {
          const select = el("select");
          select.setAttribute("aria-label", "Sparring partner");
          for (const c of choice.candidates) {
            const option = el("option", describe(c));
            option.value = c.username;
            option.selected = now.people[0] === c.username;
            select.append(option);
          }
          select.addEventListener("change", () => actions.setUi({ plan: { mode: "sparring", people: [select.value] } }));
          form.append(select);
          if (choice.prefilled.mode === "sparring" && !chosen && now.people[0] === choice.prefilled.people[0]) form.append(el("p", "Your general sparring partner", "muted"));
        }
        if (mode === "pool") {
          const list = el("div", void 0, "list");
          for (const c of choice.candidates) {
            const wrap = el("label", void 0, "option");
            const box = el("input");
            box.type = "checkbox";
            box.value = c.username;
            box.checked = now.people.includes(c.username);
            box.addEventListener("change", () => actions.setUi({ plan: { mode: "pool", people: choice.candidates.map((x) => x.username).filter((u) => u === c.username ? box.checked : now.people.includes(u)) } }));
            wrap.append(box, el("span", describe(c)));
            list.append(wrap);
          }
          form.append(list);
        }
      }
      form.append(button("Save review plan", () => actions.savePlan(now.mode, now.mode === "anyone" ? [] : now.mode === "sparring" ? now.people.slice(0, 1) : [...now.people]), "primary", off));
      if (ui.plan !== null && chosen) form.append(button("Cancel", () => actions.setUi({ plan: null }), "link"));
      if (v.mergeRequest.summary.draft) form.append(el("p", `Then click GitLab's "Mark as ready". Balto starts the review.`, "muted"));
      body.append(form);
    }
  }

  // extension/src/content/panel/controller.ts
  var NARROW_PX = 900;
  var ASK_AGAIN_MS = 2500;
  var ASK_AGAIN_TIMES = 6;
  var REFRESH_MS = 6e4;
  var AFTER_CLICK_MS = [2e3, 6e3, 15e3];
  var SKELETON_MS = 300;
  var isState = (answer) => typeof answer === "object" && answer !== null && typeof answer.kind === "string";
  function mountPanel(page) {
    const { doc } = page;
    const host = doc.createElement("balto-panel");
    const root = host.attachShadow({ mode: "closed" });
    const style = doc.createElement("style");
    style.textContent = PANEL_CSS;
    const slot = doc.createElement("div");
    root.append(style, slot);
    let state = null;
    let ui = { ...NO_UI, narrow: page.width() < NARROW_PX };
    let asks = 0;
    function draw() {
      const node = state ? renderPanel(doc, state, ui, actions) : null;
      slot.replaceChildren(...node ? [node] : []);
      if (!node) host.remove();
      else if (doc.body.lastElementChild !== host) doc.body.append(host);
      if (node) host.dataset.side = node.dataset.side ?? "right";
    }
    function show(answer) {
      if (!isState(answer)) return;
      state = answer;
      ui = { ...ui, busy: false };
      draw();
      if (answer.kind === "unknown" && asks < ASK_AGAIN_TIMES) {
        asks += 1;
        page.later(() => void ask({ type: "panel" }), ASK_AGAIN_MS);
      }
    }
    async function ask(message, opening = {}) {
      ui = { ...ui, ...opening, busy: true };
      if (state) draw();
      try {
        show(await page.send(message));
        if (message.type === "panel_clicked") for (const ms of AFTER_CLICK_MS) page.later(() => void quietly(), ms);
      } catch {
        ui = { ...ui, busy: false };
        if (state) draw();
      }
    }
    const quietly = () => ui.busy || ui.plan || ui.handOff ? Promise.resolve() : ask({ type: "panel" });
    const actions = {
      savePlan: (mode, people) => void ask({ type: "panel_plan", mode, people }, { plan: null }),
      act: (action) => void ask({ type: "panel_action", ...action }, { handOff: null }),
      setReviewer: () => {
        if (state?.kind !== "shown" || !state.view.setReviewer) return;
        const target = { ...state.gitlab, username: state.view.setReviewer.username };
        ui = { ...ui, busy: true, setReviewerFailed: false };
        draw();
        void page.setReviewer(csrfTokenOf(doc), target).then((done) => {
          if (done) return ask({ type: "panel_clicked" });
          ui = { ...ui, busy: false, setReviewerFailed: true };
          draw();
          return void 0;
        });
      },
      setPrefs: (prefs) => {
        if (state && state.kind !== "hidden") state = { ...state, prefs: { ...state.prefs, ...prefs } };
        draw();
        void page.send({ type: "panel_prefs", ...prefs }).catch(() => void 0);
      },
      setUi: (change) => {
        ui = { ...ui, ...change };
        draw();
      }
    };
    watchClicks(doc, () => void ask({ type: "panel_clicked" }));
    page.later(() => {
      if (state === null) {
        state = { kind: "unknown", prefs: { collapsed: null, side: "right" } };
        draw();
      }
    }, SKELETON_MS);
    void ask({ type: "panel" });
    return {
      root,
      /** The clock is the server's: the panel asks again, it does not count down by itself. */
      refresh: quietly,
      refreshEveryMs: REFRESH_MS
    };
  }

  // extension/src/content/panel/index.ts
  var flag = "__baltoPanel";
  var marked = window;
  if (!marked[flag]) {
    marked[flag] = true;
    const panel = mountPanel({
      doc: document,
      width: () => window.innerWidth,
      send: (message) => chrome.runtime.sendMessage(message),
      setReviewer: (csrfToken, target) => setReviewerInGitLab((url, init) => fetch(url, init), csrfToken, target),
      later: (run, ms) => void window.setTimeout(run, ms)
    });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") void panel.refresh();
    });
    window.setInterval(() => {
      if (document.visibilityState === "visible") void panel.refresh();
    }, panel.refreshEveryMs);
    window.addEventListener("popstate", () => void panel.refresh());
  }
})();
