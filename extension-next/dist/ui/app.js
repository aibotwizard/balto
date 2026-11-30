"use strict";
(() => {
  // extension-next/src/ui/transport.ts
  async function send(message) {
    return await chrome.runtime.sendMessage(message);
  }
  async function openInGitLab(url) {
    const existing = await chrome.tabs.query({ url: `${url.split("#")[0]}*` }).catch(() => []);
    const tab = existing[0];
    if (tab?.id !== void 0) {
      await chrome.tabs.update(tab.id, { active: true });
      if (tab.windowId !== void 0) await chrome.windows.update(tab.windowId, { focused: true }).catch(() => void 0);
      return;
    }
    await chrome.tabs.create({ url });
  }
  async function openFullView(screen2 = "home") {
    const url = chrome.runtime.getURL(`ui/app.html?view=full#${screen2}`);
    const existing = await chrome.tabs.query({ url: chrome.runtime.getURL("ui/app.html*") }).catch(() => []);
    const tab = existing.find((t) => t.url?.includes("view=full"));
    if (tab?.id !== void 0) {
      await chrome.tabs.update(tab.id, { active: true, url });
      return;
    }
    await chrome.tabs.create({ url });
  }

  // extension-next/src/words.ts
  var ZONE = "Europe/Zurich";
  function duration(minutes) {
    const m = Math.max(0, Math.round(minutes));
    if (m < 60) return `${m} min`;
    const h2 = Math.floor(m / 60);
    const rest = m % 60;
    return rest === 0 ? `${h2} h` : `${h2} h ${rest} min`;
  }
  function clockText(clock) {
    switch (clock.kind) {
      case "left":
        return `${duration(clock.minutes)} left`;
      case "late":
        return `${duration(clock.minutes)} past target`;
      case "since":
        return `for ${duration(clock.minutes)}`;
      default:
        return "";
    }
  }
  function timeOfDay(instant) {
    return new Intl.DateTimeFormat("en-GB", { timeZone: ZONE, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(instant));
  }
  function dayAndTime(instant) {
    const day = new Intl.DateTimeFormat("en-GB", { timeZone: ZONE, weekday: "short" }).format(new Date(instant));
    return `${day} ${timeOfDay(instant)}`;
  }
  function dateText(instant) {
    return new Intl.DateTimeFormat("en-GB", { timeZone: ZONE, day: "numeric", month: "short" }).format(new Date(instant));
  }
  function ago(instant, now) {
    if (!instant) return "never";
    const minutes = Math.floor((Date.parse(now) - Date.parse(instant)) / 6e4);
    if (minutes < 1) return "just now";
    if (minutes < 60) return `${minutes} min ago`;
    if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h ago`;
    return `on ${dateText(instant)}`;
  }
  var firstName = (name) => name.split(/\s+/)[0] ?? name;
  function hostOf(base) {
    if (!base) return "";
    try {
      const url = new URL(base);
      return `${url.host}${url.pathname.replace(/\/$/, "")}`;
    } catch {
      return base;
    }
  }

  // extension-next/src/ui/dom.ts
  function h(tag, attrs = {}, ...children) {
    const el = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
      if (value === null || value === void 0 || value === false) continue;
      if (typeof value === "function") el.addEventListener(key.replace(/^on/, "").toLowerCase(), value);
      else if (key === "class") el.className = String(value);
      else if (value === true) el.setAttribute(key, "");
      else el.setAttribute(key, String(value));
    }
    for (const child of children.flat()) {
      if (child === null || child === void 0 || child === false) continue;
      el.append(typeof child === "string" ? document.createTextNode(child) : child);
    }
    return el;
  }
  var PALETTE = ["av1", "av2", "av3", "av4", "av5"];
  function avatar(person, size = "") {
    if (!person) return h("span", { class: `av nobody ${size}`, "aria-hidden": "true" }, "!");
    let hash = 0;
    for (const c of person.username) hash = hash * 31 + c.charCodeAt(0) >>> 0;
    return h("span", { class: `av ${PALETTE[hash % PALETTE.length]} ${size}`, "aria-hidden": "true" }, (person.name.trim()[0] ?? "?").toUpperCase());
  }
  function chip(view) {
    const tone = LEVEL_CHIP[view.level];
    if (view.commitment) return h("span", { class: `chip committed ${view.level === "ok" ? "" : tone}` }, `You: by ${timeOfDay(view.commitment)}`);
    if (view.draft) return h("span", { class: "chip none" }, "Draft \xB7 no clock");
    if (view.state === "needs_reviewer") return h("span", { class: "chip warn" }, "Nobody \xB7 needs a reviewer");
    if (view.state === "automated_checks") return h("span", { class: "chip none" }, "Pipeline holds it");
    if (view.clock.kind === "left" || view.clock.kind === "late") return h("span", { class: `chip ${tone}`, title: LEVEL_WORDS[view.level] }, clockText(view.clock));
    return h("span", { class: "chip none" }, clockText(view.clock));
  }
  var LEVEL_CHIP = { none: "none", ok: "ontime", soon: "half", late: "late" };
  var LEVEL_WORDS = { none: "", ok: "On time under the working agreement", soon: "Due soon: the response target is near", late: "Past the response target" };
  var STATE_WORDS = {
    draft: "Draft",
    automated_checks: "Checks running",
    needs_reviewer: "Needs reviewer",
    waiting_for_review: "Waiting for review",
    with_author: "With the author",
    ready_to_merge: "Ready to merge",
    merged: "Merged",
    awaiting_verification: "Awaiting verification",
    closed: "Closed"
  };
  function holderWords(view, me2) {
    if (view.holderKind === "nobody" || view.state === "needs_reviewer") return "Nobody";
    if (view.holderKind === "automation") return "Pipeline";
    if (view.holderKind === "none") return "Nobody";
    const names = view.holders.map((p) => p.username === me2 ? "You" : p.name.split(" ")[0] ?? p.name);
    return names.join(", ") || "Nobody";
  }
  function metaLine(view) {
    return [view.author.name.split(" ")[0], view.projectPath, view.ticket].filter(Boolean).join(" \xB7 ");
  }
  function mrRow(view, options) {
    const who = view.role === "reviewer" ? view.author : view.holders[0] ?? null;
    return h(
      "div",
      { class: `row lvl-${view.level}`, role: "listitem" },
      avatar(view.state === "needs_reviewer" ? null : who),
      h(
        "div",
        { class: "rowtext" },
        h("button", { class: "link rowlink", style: "text-decoration:none;color:inherit;text-align:left", onclick: options.onOpen }, h("span", { class: "rowtitle" }, h("b", {}, `!${view.iid} `), view.title)),
        h("span", { class: "small muted" }, options.showHolder ? `${holderWords(view, options.me)} \xB7 ${view.projectPath}` : metaLine(view)),
        h("span", { class: "rowfoot" }, chip(view), view.pipeline === "success" ? h("span", { class: "pipe", title: "Pipeline passed" }, "\u2713") : view.pipeline === "failed" ? h("span", { class: "pipe", style: "color:var(--color-late-text)", title: "Pipeline failed" }, "\u2715") : null, view.urgent ? h("i", { class: "flag" }, "urgent") : null),
        options.action ? h("span", { class: "rowact" }, options.action) : null
      )
    );
  }
  function mount(root2, ...children) {
    root2.replaceChildren(...children.filter((c) => c !== null));
  }
  function append(el, ...children) {
    for (const c of children) if (c !== null && c !== void 0 && c !== false) el.append(c);
    return el;
  }
  function applyTheme(theme) {
    if (!theme || theme === "system") delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = theme;
  }

  // extension-next/src/ui/app/agreement.ts
  var EMPTY_AGREEMENT_FORM = { draft: null, base: null, touched: false, check: null, confirm: false, history: null };
  function draftOf(t) {
    return {
      responseTargetHours: String(t.responseTargetHours),
      escalationBufferHours: String(t.escalationBufferHours),
      reminderCapPerDay: String(t.reminderCapPerDay),
      sparringLimit: String(t.sparringLimit),
      hintSizeLines: String(t.hintSizeLines),
      openReviewLimit: String(t.openReviewLimit),
      authorLimitOn: t.authorOpenMrLimit !== null && t.authorOpenMrLimit !== void 0,
      authorOpenMrLimit: t.authorOpenMrLimit ? String(t.authorOpenMrLimit) : "",
      digestTime: t.digestTime,
      preWeekendTime: t.preWeekendTime,
      urgentLabel: t.urgentLabel,
      projects: Object.fromEntries((t.projectTargets ?? []).map((p) => [p.path, String(p.responseTargetHours)]))
    };
  }
  var num = (text) => text.trim() === "" || !Number.isFinite(Number(text)) ? null : Number(text);
  function inputOf(d) {
    const fields = [
      ["responseTargetHours", "Response target"],
      ["escalationBufferHours", "Escalation buffer"],
      ["reminderCapPerDay", "Reminder cap"],
      ["sparringLimit", "Sparring partner on at most"],
      ["hintSizeLines", "Suggest a sparring partner above"],
      ["openReviewLimit", "Open reviews per person"]
    ];
    const values = {};
    for (const [field2, label] of fields) {
      const value = num(d[field2]);
      if (value === null) return { missing: label };
      values[field2] = value;
    }
    const authorOpenMrLimit = d.authorLimitOn ? num(d.authorOpenMrLimit) : null;
    if (d.authorLimitOn && authorOpenMrLimit === null) return { missing: "Open MRs per author" };
    if (!d.digestTime) return { missing: "Daily digest" };
    if (!d.preWeekendTime) return { missing: "List before the weekend" };
    const projectTargets = [];
    for (const [path, text] of Object.entries(d.projects)) {
      if (text.trim() === "") continue;
      const value = num(text);
      if (value === null) return { missing: `${path}: response target` };
      projectTargets.push({ path, responseTargetHours: value });
    }
    return {
      input: {
        responseTargetHours: values.responseTargetHours,
        escalationBufferHours: values.escalationBufferHours,
        reminderCapPerDay: values.reminderCapPerDay,
        sparringLimit: values.sparringLimit,
        hintSizeLines: values.hintSizeLines,
        openReviewLimit: values.openReviewLimit,
        authorOpenMrLimit,
        digestTime: d.digestTime,
        preWeekendTime: d.preWeekendTime,
        urgentLabel: d.urgentLabel,
        projectTargets
      }
    };
  }
  var hoursWords = (hours) => duration(hours * 60);
  function valueRows(t) {
    return [
      ["Response target", `${hoursWords(t.responseTargetHours)} of working time`],
      ["Escalation buffer", `${hoursWords(t.escalationBufferHours)} of working time`],
      ["Reminder cap per person", `${t.reminderCapPerDay} a day`],
      ["Sparring partner on at most", `${t.sparringLimit} ${t.sparringLimit === 1 ? "ticket" : "tickets"} at once`],
      ["Suggest a sparring partner above", `${t.hintSizeLines} changed lines`],
      ["Open reviews per person, at most", String(t.openReviewLimit)],
      ["Open MRs awaiting review per author", t.authorOpenMrLimit ? `At most ${t.authorOpenMrLimit}` : "No limit"],
      ["Daily digest", t.digestTime],
      ["List before the weekend", `${t.preWeekendTime} on the last working day`],
      ["GitLab label for urgent MRs", t.urgentLabel],
      ...(t.projectTargets ?? []).map((p) => [`${p.path}: response target`, `${hoursWords(p.responseTargetHours)} of working time`])
    ];
  }
  var WHO_REVIEWS = "Who reviews a ticket is the lead's choice, per ticket. Anyone is the default. Every duration here is working time, in each person's own hours.";
  function field(id, label, value, onInput, options = {}) {
    const type = options.type ?? "number";
    return [
      h("label", { for: id }, label, options.unit ? h("span", { class: "small muted" }, ` ${options.unit}`) : null),
      h("input", {
        id,
        class: "field",
        type,
        value,
        ...type === "number" ? { inputmode: "decimal", step: options.step ?? 1, min: options.min, max: options.max } : {},
        ...options.placeholder ? { placeholder: options.placeholder } : {},
        style: type === "text" ? "width:140px;text-align:left" : void 0,
        oninput: (e) => onInput(e.target.value)
      })
    ];
  }
  function section(title, ...children) {
    return h("section", { class: "agsect" }, h("h3", {}, title), ...children);
  }
  function agreementAside(s, ui2, a) {
    const form = ui2.agreement;
    const t = s.teamFile?.agreement;
    const parsed = form.draft ? inputOf(form.draft) : null;
    const missing = parsed && "missing" in parsed ? parsed.missing : null;
    const changes = form.check?.changes ?? [];
    const refusal = form.check?.refusal ?? null;
    const blocked = !form.touched || missing !== null || refusal !== null || changes.length === 0 || form.check === null || ui2.busy !== null;
    return h(
      "div",
      { class: "panel", id: "ag-aside", "aria-label": "Publish" },
      h("h3", {}, "Changes in this draft"),
      changes.length > 0 ? h("ul", { class: "changes", "aria-label": "Changes in this draft" }, ...changes.map((c) => h("li", {}, c))) : h("p", { class: "small muted" }, "None yet. Change a value to start a draft."),
      missing && form.touched ? h("p", { class: "error", role: "alert" }, `${missing}: enter a number.`) : null,
      refusal ? h("p", { class: "banner late", role: "alert" }, refusal.message) : null,
      h("div", { class: "stack", style: "gap:8px;margin-top:12px" }, h("button", { class: "btn primary", disabled: blocked, onclick: () => a.agreementConfirm(true) }, `Publish version ${(t?.version ?? 0) + 1}\u2026`), form.touched ? h("button", { class: "btn", onclick: a.agreementDiscard }, "Discard the draft") : null),
      h("p", { class: "small muted", style: "margin-top:10px" }, "The draft stays in this window until you publish it. Only you see it."),
      h("p", { class: "small muted", style: "margin-top:6px" }, "The preview against the last 30 days needs the history of finished reviews. This browser does not read it yet.")
    );
  }
  function confirmSheet(s, ui2, a) {
    const t = s.teamFile?.agreement;
    if (!ui2.agreement.confirm || !t) return null;
    const changes = ui2.agreement.check?.changes ?? [];
    const members = s.people.length;
    return h(
      "div",
      { class: "sheet-scrim", onclick: (e) => e.target === e.currentTarget && a.agreementConfirm(false) },
      h(
        "div",
        { class: "sheet", role: "dialog", "aria-label": `Publish version ${t.version + 1}` },
        h("h3", {}, `Publish version ${t.version + 1}`),
        h("ul", { class: "changes", "aria-label": "What changes" }, ...changes.map((c) => h("li", {}, c))),
        h("p", { class: "small", style: "margin-top:10px" }, `Saves team.json in ${s.space?.path ?? "the team space"}. Everyone's Balto uses it within 5 minutes, for reviews requested from now. ${members === 1 ? "The one member reads" : `All ${members} members read`} it here; Balto does not notify them about it.`),
        h("div", { class: "btnrow", style: "margin-top:14px" }, h("button", { class: "btn", onclick: () => a.agreementConfirm(false) }, "Cancel"), h("button", { class: "btn primary", disabled: ui2.busy !== null, onclick: a.agreementPublish }, ui2.busy ?? "Publish"))
      )
    );
  }
  function historyPanel(ui2, a) {
    const history2 = ui2.agreement.history;
    const panel = h("div", { class: "panel", "aria-label": "History of the agreement" }, h("h3", {}, "History"));
    if (history2 === null) return append(panel, h("p", { class: "small muted" }, "Who published which version, and what it changed. Read from the commits of team.json."), h("button", { class: "btn", onclick: a.agreementHistory }, "Show the history"));
    if (history2 === "loading") return append(panel, h("div", { class: "skeleton" }));
    if (history2.length === 0) return append(panel, h("p", { class: "small muted" }, "GitLab shows no version yet."));
    for (const v of history2) {
      append(
        panel,
        h(
          "section",
          { class: "version" },
          h("b", {}, `Version ${v.version}`),
          h("span", { class: "small muted" }, ` \xB7 published ${dateText(v.publishedAt)} by ${v.publishedBy}`),
          v.changes.length > 0 ? h("ul", { class: "changes" }, ...v.changes.map((c) => h("li", {}, c))) : h("p", { class: "small muted" }, v.first ? "The first version." : "Older changes are in GitLab's history of team.json.")
        )
      );
    }
    return panel;
  }
  function readOnly(t) {
    return h("div", { class: "panel", "aria-label": "The agreement in force" }, h("dl", { class: "values" }, ...valueRows(t).flatMap(([label, value]) => [h("dt", {}, label), h("dd", {}, value)])), h("p", { class: "small muted", style: "margin-top:10px" }, WHO_REVIEWS));
  }
  function editor(s, ui2, a) {
    const d = ui2.agreement.draft;
    const set = (change) => a.agreementDraft(change);
    const tracked = s.teamFile?.projects.map((p) => p.path) ?? [];
    const fields = h(
      "div",
      { class: "panel" },
      section("Response", h("div", { class: "kv" }, ...field("ag-responseTargetHours", "Response target", d.responseTargetHours, (v) => set({ responseTargetHours: v }), { unit: "working hours", step: 0.5, min: 0.5, max: 40 }), ...field("ag-escalationBufferHours", "Escalation buffer, after a missed target", d.escalationBufferHours, (v) => set({ escalationBufferHours: v }), { unit: "working hours", step: 0.5, min: 0, max: 40 }), ...field("ag-reminderCapPerDay", "Reminder cap per person", d.reminderCapPerDay, (v) => set({ reminderCapPerDay: v }), { unit: "a day", min: 1, max: 20 }))),
      section("Review plans", h("div", { class: "kv" }, ...field("ag-sparringLimit", "Sparring partner on at most", d.sparringLimit, (v) => set({ sparringLimit: v }), { unit: "tickets at once", min: 1, max: 10 }), ...field("ag-hintSizeLines", "Suggest a sparring partner above", d.hintSizeLines, (v) => set({ hintSizeLines: v }), { unit: "changed lines", step: 50, min: 50, max: 5e3 }))),
      section(
        "Load",
        h("div", { class: "kv" }, ...field("ag-openReviewLimit", "Open reviews per person, at most", d.openReviewLimit, (v) => set({ openReviewLimit: v }), { min: 1, max: 50 })),
        h("label", { class: "check" }, h("input", { type: "checkbox", checked: d.authorLimitOn, onchange: (e) => {
          const on = e.target.checked;
          set({ authorLimitOn: on, authorOpenMrLimit: on && d.authorOpenMrLimit === "" ? "5" : d.authorOpenMrLimit });
          a.agreementRedraw();
        } }), "Limit open MRs awaiting review per author"),
        d.authorLimitOn ? h("div", { class: "kv" }, ...field("ag-authorOpenMrLimit", "Open MRs per author, at most", d.authorOpenMrLimit, (v) => set({ authorOpenMrLimit: v }), { min: 1, max: 50 })) : null,
        d.authorLimitOn ? h("p", { class: "small muted" }, 'A prompt, not a block: the author sees "Review before requesting more". Untested on agentic teams.') : null
      ),
      section("Times, in Bern time", h("div", { class: "kv" }, ...field("ag-digestTime", "Daily digest at", d.digestTime, (v) => set({ digestTime: v }), { type: "time" }), ...field("ag-preWeekendTime", "List before the weekend at", d.preWeekendTime, (v) => set({ preWeekendTime: v }), { type: "time" })), h("p", { class: "small muted" }, "The list before the weekend comes on the last working day of each person's week.")),
      tracked.length > 0 ? section("Per project", h("p", { class: "small muted" }, "A project can have its own response target, for example a slower one for an archive. Leave it empty to use the team target."), h("div", { class: "kv" }, ...tracked.flatMap((path) => field(`ag-project-${path}`, path, d.projects[path] ?? "", (v) => set({ projects: { ...d.projects, [path]: v } }), { unit: "working hours", step: 0.5, placeholder: `Team: ${d.responseTargetHours || "?"}` })))) : null,
      section("GitLab", h("div", { class: "kv" }, ...field("ag-urgentLabel", "Label that marks an MR urgent", d.urgentLabel, (v) => set({ urgentLabel: v }), { type: "text" })), h("p", { class: "small muted" }, "An urgent review passes the reminder cap and a review session, never the working hours.")),
      h("p", { class: "small muted" }, WHO_REVIEWS)
    );
    return ui2.view === "full" ? h("div", { class: "agcols" }, fields, h("div", {}, agreementAside(s, ui2, a))) : h("div", {}, fields, agreementAside(s, ui2, a));
  }
  function ownWay(s, ui2, a) {
    const o = s.own;
    const panel = h(
      "div",
      { class: "panel" },
      section("Response", h("div", { class: "kv" }, ...field("own-responseTargetHours", "Response target", String(o.responseTargetHours), () => void 0, { unit: "working hours", step: 0.5, min: 0.5, max: 40 }), ...field("own-escalationBufferHours", "Escalation buffer, after a missed target", String(o.escalationBufferHours), () => void 0, { unit: "working hours", step: 0.5, min: 0, max: 40 }), ...field("own-reminderCapPerDay", "Reminders a day, at most", String(o.reminderCapPerDay), () => void 0, { min: 1, max: 20 }))),
      section("Times, in Bern time", h("div", { class: "kv" }, ...field("own-digestTime", "Daily digest at", o.digestTime, () => void 0, { type: "time" }), ...field("own-preWeekendTime", "List before the weekend at", o.preWeekendTime, () => void 0, { type: "time" }))),
      section("GitLab", h("div", { class: "kv" }, ...field("own-urgentLabel", "Label that marks an MR urgent", o.urgentLabel, () => void 0, { type: "text" })))
    );
    const save = () => {
      const value = (id) => panel.querySelector(`#own-${id}`).value;
      const own = { responseTargetHours: Number(value("responseTargetHours")), escalationBufferHours: Number(value("escalationBufferHours")), reminderCapPerDay: Number(value("reminderCapPerDay")), digestTime: value("digestTime"), preWeekendTime: value("preWeekendTime"), urgentLabel: value("urgentLabel") };
      a.act({ type: "settings", own }, "Kept in this browser");
    };
    return h(
      "div",
      { class: "stack" },
      h("h2", {}, "My way of working"),
      h("p", { class: "muted" }, "Only my merge requests: these values are kept in this browser. When you join a team, its working agreement replaces them."),
      panel,
      h("div", { class: "btnrow" }, h("button", { class: "btn primary", style: "flex:none", disabled: ui2.busy !== null, onclick: save }, "Save"), h("button", { class: "btn", style: "flex:none", onclick: () => a.act({ type: "settings", own: null }, "Back to the defaults") }, "Use the defaults")),
      h("p", { class: "small muted" }, "Your working hours, time off and availability are under Days."),
      ui2.error ? h("p", { class: "error", role: "alert" }, ui2.error) : null
    );
  }
  function agreementScreen(s, ui2, a) {
    const t = s.teamFile?.agreement;
    if (s.mode !== "team") return ownWay(s, ui2, a);
    if (!t) return h("div", { class: "stack" }, h("h2", {}, "Working agreement"), h("p", { class: "banner" }, s.spaceFailure ?? "team.json has not been read from GitLab yet."));
    const admin = Boolean(s.space?.admin);
    return h(
      "div",
      { class: "stack" },
      h("h2", {}, "Working agreement"),
      h("p", { class: "muted" }, `Version ${t.version} \xB7 published ${dateText(t.publishedAt)} by ${t.publishedBy}`),
      ui2.note ? h("p", { class: "banner", role: "status" }, ui2.note) : null,
      admin && ui2.agreement.draft ? editor(s, ui2, a) : readOnly(t),
      admin ? null : h("p", { class: "small muted" }, "Admins of the team space, its Maintainers and Owners in GitLab, change the agreement."),
      historyPanel(ui2, a),
      ui2.error ? h("p", { class: "error", role: "alert" }, ui2.error) : null,
      confirmSheet(s, ui2, a)
    );
  }

  // extension-next/src/ui/app/screens.ts
  var NAV = [
    { route: "home", icon: "\u2302", label: "Home" },
    { route: "inbox", icon: "\u2709", label: "Inbox" },
    { route: "days", icon: "\u25A6", label: "Days" },
    { route: "team", icon: "\u263A", label: "Team", team: true },
    { route: "projects", icon: "\u25A4", label: "Projects", team: true },
    { route: "agreement", icon: "\xA7", label: "Agreement" },
    { route: "settings", icon: "\u2699", label: "Settings" }
  ];
  var allViews = (s) => [...s.waiting, ...s.mine, ...s.needsReviewer, ...s.team];
  var me = (s) => s.me?.username ?? "";
  function readLine(s, a) {
    return h("p", { class: "small muted", style: "margin-top:12px" }, `Read from ${hostOf(s.base)} ${ago(s.readAt, s.now)} \xB7 `, h("button", { class: "link", onclick: a.refresh }, "Refresh"));
  }
  function list(s, views, a, empty, showHolder = false) {
    if (views.length === 0) return h("p", { class: "banner" }, empty);
    return h("div", { class: "card", role: "list" }, ...views.map((v) => mrRow(v, { me: me(s), onOpen: () => a.openCard(v.key), showHolder })));
  }
  function home(s, ui2, a) {
    const root2 = h("div", { class: "stack" });
    if (s.unreachableSince) append(root2, h("p", { class: "banner late" }, `GitLab cannot be reached. Showing what was read ${ago(s.readAt, s.now)}.`));
    if (s.spaceFailure) append(root2, h("p", { class: "banner" }, `${s.spaceFailure} Showing only your MRs.`));
    if (s.offUntil) append(root2, h("p", { class: "small muted" }, `You are off until ${dayAndTime(s.offUntil)}. Clocks are paused.`));
    if (s.authorLimit) append(root2, h("p", { class: "banner", role: "status" }, h("b", {}, "Review before requesting more. "), `${s.authorLimit.open} of your MRs wait for review; your team agreed on at most ${s.authorLimit.limit}. `, ui2.view === "panel" ? h("button", { class: "link", onclick: () => a.tab("waiting") }, "See what waits on you") : null));
    const onTab = ui2.onTabKey ? allViews(s).find((v) => v.key === ui2.onTabKey) : void 0;
    if (onTab && ui2.view === "panel") append(root2, h("p", { class: "banner" }, `You are on !${onTab.iid} \xB7 `, h("button", { class: "link", onclick: () => a.openCard(onTab.key) }, "Open its card")));
    const needs = s.needsReviewer;
    if (ui2.view === "full") {
      append(
        root2,
        h("div", { class: "cols" }, h("div", {}, h("div", { class: "sect" }, h("h2", {}, "Waiting on me"), h("span", { class: "count" }, String(s.waiting.length))), list(s, s.waiting, a, "Nothing is waiting on you.")), h("div", {}, h("div", { class: "sect" }, h("h2", {}, "My MRs"), h("span", { class: "count" }, String(s.mine.length))), list(s, s.mine, a, "You have no open MRs.", true))),
        s.mode === "team" ? h("div", {}, h("div", { class: "sect" }, h("h2", {}, "Needs reviewer"), h("span", { class: "count" }, String(needs.length))), list(s, needs, a, "Every MR has a reviewer.")) : null,
        s.mode === "team" ? h("div", {}, h("div", { class: "sect" }, h("h2", {}, "The team's other MRs"), h("span", { class: "count" }, String(s.team.length))), list(s, s.team, a, "Nothing else is open.", true)) : null
      );
    } else {
      const tabs = [["waiting", "Waiting", s.waiting.length], ["mine", "Mine", s.mine.length]];
      if (s.mode === "team") tabs.push(["team", "Team", needs.length + s.team.length]);
      append(root2, h("div", { class: "seg", role: "tablist" }, ...tabs.map(([k, label, n]) => h("button", { role: "tab", "aria-selected": String(ui2.tab === k), onclick: () => a.tab(k) }, `${label} ${n}`))));
      if (ui2.tab === "waiting") {
        append(root2, list(s, s.waiting, a, "Nothing is waiting on you."));
        if (s.waiting.length === 0 && needs.length > 0) append(root2, h("div", { class: "sect" }, h("h3", {}, "Needs reviewer"), h("span", { class: "count" }, String(needs.length))), list(s, needs, a, ""));
      } else if (ui2.tab === "mine") append(root2, list(s, s.mine, a, "You have no open MRs.", true));
      else append(root2, h("div", { class: "sect" }, h("h3", {}, "Needs reviewer"), h("span", { class: "count" }, String(needs.length))), list(s, needs, a, "Every MR has a reviewer."), h("div", { class: "sect" }, h("h3", {}, "Everything else"), h("span", { class: "count" }, String(s.team.length))), list(s, s.team, a, "Nothing else is open.", true));
    }
    append(
      root2,
      s.session ? h("p", { class: "banner" }, `Review session until ${timeOfDay(s.session.until)}. Reminders are held. `, h("button", { class: "link", onclick: () => a.act({ type: "session", minutes: null }, "Session ended") }, "End session")) : s.waiting.length > 0 ? h("button", { class: "link", style: "align-self:flex-start", onclick: () => a.act({ type: "session", minutes: 90 }, "Reminders are held for 90 minutes") }, "Start a review session") : null,
      readLine(s, a)
    );
    return root2;
  }
  function primaryButtons(s, v, ui2, a) {
    const busy = ui2.busy !== null;
    const out = [];
    const next = v.suggestion ? firstName(v.suggestion.name) : null;
    for (const action of v.actions) {
      if (action === "review") out.push(h("button", { class: "btn primary full gitlab-mark", onclick: () => a.openMr(v) }, "Review in GitLab"));
      if (action === "answer") out.push(h("button", { class: "btn primary full gitlab-mark", onclick: () => a.openMr(v) }, "Answer the review in GitLab"));
      if (action === "open") out.push(h("button", { class: "btn full gitlab-mark", onclick: () => a.openMr(v) }, "Open in GitLab"));
      if (action === "take") out.push(h("button", { class: "btn primary full gitlab-mark", disabled: busy, onclick: () => a.act({ type: "act", act: "take", key: v.key, username: me(s) }, `You are the reviewer of !${v.iid} in GitLab now`) }, "Take it in GitLab"));
      if (action === "set_reviewer" && v.suggestion) {
        const who = v.suggestion.username;
        out.push(h("button", { class: "btn primary full gitlab-mark", disabled: busy, onclick: () => a.act({ type: "act", act: "set_reviewer", key: v.key, username: who }, `${next} is the reviewer of !${v.iid} in GitLab now`) }, `Set ${next} as reviewer in GitLab`));
        if (s.mode === "team") out.push(h("button", { class: "link", style: "align-self:flex-start", onclick: () => a.sheet("someone") }, "Someone else"));
      }
      if (action === "reassign" && v.suggestion) out.push(h("button", { class: "btn primary full gitlab-mark", disabled: busy, onclick: () => a.sheet("reassign") }, `Reassign to ${next}`));
    }
    const second = [];
    if (v.actions.includes("commit")) second.push(h("button", { class: "btn", onclick: () => a.sheet("commit") }, "Commit to a time"));
    if (v.actions.includes("cant_review")) second.push(h("button", { class: "btn", onclick: () => a.sheet("cant") }, "Can't review"));
    if (second.length > 0) out.push(h("div", { class: "btnrow" }, ...second));
    if (v.actions.includes("snooze")) {
      const later = s.commitChoices[s.commitChoices.length - 1];
      if (v.snoozedUntil) out.push(h("button", { class: "link", style: "align-self:flex-start", onclick: () => a.act({ type: "act", act: "snooze", key: v.key, until: null }, "Back in your list") }, `Snoozed until ${dayAndTime(v.snoozedUntil)} \xB7 Undo`));
      else if (later) out.push(h("button", { class: "link", style: "align-self:flex-start", onclick: () => a.act({ type: "act", act: "snooze", key: v.key, until: later.by }, `Hidden until ${dayAndTime(later.by)}`) }, `Snooze until ${dayAndTime(later.by)}`));
    }
    return out;
  }
  function sheetView(s, v, ui2, a) {
    if (!ui2.sheet) return null;
    const body = h("div", { class: "sheet", role: "dialog", "aria-label": "Balto" });
    const close = h("button", { class: "btn", onclick: () => a.sheet(null) }, "Cancel");
    const next = v.suggestion;
    if (ui2.sheet === "commit") {
      append(body, h("h3", {}, `When will you answer !${v.iid}?`), ...s.commitChoices.map((c) => h("button", { class: "opt", disabled: ui2.busy !== null, onclick: () => a.act({ type: "act", act: "commit", key: v.key, by: c.by }, s.mode === "team" ? "Saved for your team" : "Kept in this browser") }, c.label, h("span", {}, dayAndTime(c.by)))), close);
    } else if (ui2.sheet === "cant") {
      const reasons = h("div", { class: "radio", role: "radiogroup", "aria-label": "Why, optional" }, ...[["no_capacity", "No time"], ["wrong_person", "Wrong person for it"], ["away", "I am away"]].map(([value, label]) => h("label", {}, h("input", { type: "radio", name: "reason", value: value ?? "" }), h("span", {}, label ?? ""))));
      const wrong = () => body.querySelector('input[name="reason"]:checked')?.value === "wrong_person";
      append(
        body,
        h("h3", {}, `Hand off !${v.iid}`),
        h("p", { class: "small muted" }, 'Why, optional. Only "Wrong person" is kept, so Balto does not name you for it again.'),
        reasons,
        next ? h("p", {}, `${firstName(next.name)} is next: ${next.today} ${next.today === 1 ? "review" : "reviews"} today, ${next.week} this week.`) : h("p", { class: "small muted" }, s.mode === "team" ? "Nobody else can take it now." : "Balto has no team to suggest from."),
        next ? h("button", { class: "btn primary full gitlab-mark", disabled: ui2.busy !== null, onclick: () => a.act({ type: "act", act: "hand_off", key: v.key, username: next.username, wrongPerson: wrong() }, `${firstName(next.name)} is the reviewer of !${v.iid} in GitLab now`) }, `Hand off to ${firstName(next.name)} in GitLab`) : h("button", { class: "btn primary full gitlab-mark", disabled: ui2.busy !== null, onclick: () => a.act({ type: "act", act: "hand_off", key: v.key, username: null, wrongPerson: wrong() }, `You are no longer a reviewer of !${v.iid}`) }, "Remove me as reviewer in GitLab"),
        close
      );
    } else if (ui2.sheet === "reassign" && next) {
      const holder = v.holders[0] ? firstName(v.holders[0].name) : "The reviewer";
      append(body, h("h3", {}, `Reassign !${v.iid} to ${firstName(next.name)}?`), h("p", {}, `${holder}'s Balto will show that ${firstName(next.name)} took over.`), h("button", { class: "btn primary full gitlab-mark", disabled: ui2.busy !== null, onclick: () => a.act({ type: "act", act: "reassign", key: v.key, username: next.username }, `${firstName(next.name)} is the reviewer of !${v.iid} in GitLab now`) }, `Reassign to ${firstName(next.name)} in GitLab`), close);
    } else if (ui2.sheet === "someone") {
      const people = s.people.filter((p) => p.role !== "other" && p.username !== v.author.username);
      append(body, h("h3", {}, `Who reviews !${v.iid}?`), ...people.map((p) => h("button", { class: "opt", disabled: ui2.busy !== null, onclick: () => a.act({ type: "act", act: "set_reviewer", key: v.key, username: p.username }, `${firstName(p.name)} is the reviewer of !${v.iid} in GitLab now`) }, p.name, h("span", {}, `${p.openReviews} open \xB7 ${availabilityWords(p)}`))), close);
    } else return null;
    if (ui2.error) append(body, h("p", { class: "error", role: "alert" }, ui2.error));
    return h("div", { class: "sheet-scrim", onclick: (e) => e.target === e.currentTarget && a.sheet(null) }, body);
  }
  function card(s, ui2, a) {
    const v = allViews(s).find((x) => x.key === ui2.cardKey);
    const back = h("button", { class: "link", onclick: a.back }, "\u2039 Back");
    if (!v) return h("div", { class: "stack" }, back, h("p", { class: "banner" }, "This MR is no longer open, or Balto no longer shows it."));
    const holderIsMe = v.onMe;
    const why = v.state === "needs_reviewer" ? v.suggestion ? `${firstName(v.suggestion.name)} is next: ${v.suggestion.today} ${v.suggestion.today === 1 ? "review" : "reviews"} today, ${v.suggestion.week} this week.` : "Nobody holds it." : v.state === "with_author" && v.role === "author" ? "When you are done, re-request the review in GitLab's Reviewers list." : null;
    const root2 = h(
      "div",
      { class: "stack mrcard" },
      back,
      h("h2", {}, h("b", {}, `!${v.iid} `), v.title),
      h("p", { class: "small muted" }, metaLine(v), v.pipeline === "success" ? " \xB7 \u2713 pipeline" : v.pipeline === "failed" ? " \xB7 \u2715 pipeline" : "", ` \xB7 Round ${v.round}`, v.urgent ? " \xB7 urgent" : ""),
      h("div", { class: "holder" }, avatar(v.holders[0] && v.state !== "needs_reviewer" ? v.holders[0] : null), h("div", { class: "grow" }, h("b", {}, holderIsMe ? "You hold it" : `${holderWords(v, me(s))} ${v.holders.length > 1 ? "hold" : "holds"} it`), h("span", { class: "small muted" }, STATE_WORDS[v.state] ?? v.state)), chip(v)),
      why ? h("p", {}, why) : null,
      ...primaryButtons(s, v, ui2, a),
      v.heldMinutes > 0 ? h("p", { class: "small muted" }, `Held for ${duration(v.heldMinutes)} of working time.`) : null,
      h("p", { class: "small muted" }, `Last changed in GitLab ${ago(v.readAt, s.now)}.`)
    );
    if (ui2.error && !ui2.sheet) append(root2, h("p", { class: "error", role: "alert" }, ui2.error));
    return root2;
  }
  function inbox(s, a) {
    if (s.inbox.length === 0) return h("div", { class: "stack" }, h("h2", {}, "Inbox"), h("p", { class: "banner" }, "Nothing was shown in the last 14 days."));
    const views = allViews(s);
    return h(
      "div",
      { class: "stack" },
      h("h2", {}, "Inbox"),
      h("p", { class: "small muted" }, "What Balto showed you in the last 14 days, kept in this browser."),
      h(
        "div",
        { class: "card list" },
        ...s.inbox.map((e) => {
          const v = e.mr ? views.find((x) => x.key === e.mr) : void 0;
          return h("button", { class: "item", onclick: () => v ? a.openCard(v.key) : a.go("home") }, h("span", { class: "grow" }, h("b", {}, e.title), h("span", { class: "small muted" }, `${e.message} \xB7 ${ago(e.at, s.now)}${v ? ` \xB7 now: ${STATE_WORDS[v.state] ?? v.state}` : e.mr ? " \xB7 no longer open" : ""}`)), e.read ? null : h("span", { class: "tag" }, "new"));
        })
      )
    );
  }
  var DAYS = [["mon", "Mon"], ["tue", "Tue"], ["wed", "Wed"], ["thu", "Thu"], ["fri", "Fri"], ["sat", "Sat"], ["sun", "Sun"]];
  function bernMidnight(date) {
    const guess = /* @__PURE__ */ new Date(`${date}T00:00:00+01:00`);
    const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Zurich", hour: "2-digit", hour12: false }).format(guess));
    return new Date(guess.getTime() - hour % 24 * 36e5).toISOString();
  }
  function days(s, ui2, a) {
    const saved = s.mode === "team" ? "Saved for your team" : "Kept in this browser";
    const hours = h("div", { class: "panel" }, h("h3", {}, "My working hours, Bern time"));
    for (const [day, label] of DAYS) {
      const value = s.myFile.workingHours[day];
      append(hours, h("div", { class: "hourrow" }, h("label", { class: "line" }, h("input", { type: "checkbox", name: `on-${day}`, checked: Boolean(value) }), label), h("input", { class: "field time", type: "time", name: `from-${day}`, value: value?.from ?? "08:00", "aria-label": `${label} from` }), h("span", { class: "muted" }, "to"), h("input", { class: "field time", type: "time", name: `to-${day}`, value: value?.to ?? "17:00", "aria-label": `${label} to` })));
    }
    append(
      hours,
      h(
        "button",
        {
          class: "btn",
          disabled: ui2.busy !== null,
          onclick: (e) => {
            const panel = e.target.closest(".panel");
            const val = (name) => panel.querySelector(`[name="${name}"]`).value;
            const workingHours = {};
            for (const [day] of DAYS) if (panel.querySelector(`[name="on-${day}"]`).checked) workingHours[day] = { from: val(`from-${day}`), to: val(`to-${day}`) };
            a.act({ type: "hours", workingHours }, saved);
          }
        },
        "Save hours"
      )
    );
    const timeOff = h("div", { class: "panel" }, h("h3", {}, "Time off"), h("p", { class: "small muted" }, "No reason is asked or kept. Your team sees only that you are off."));
    const list2 = h("div", { class: "list" });
    s.myFile.timeOff.forEach((t, i) => append(list2, h("div", { class: "item" }, h("span", { class: "grow" }, h("b", {}, `${dateText(t.from)} \u2013 ${dateText(new Date(Date.parse(t.to) - 1).toISOString())}`)), h("button", { class: "btn sm", onclick: () => a.act({ type: "timeoff:remove", index: i }, saved) }, "Remove"))));
    if (s.myFile.timeOff.length === 0) append(list2, h("p", { class: "small muted" }, "None planned."));
    append(
      timeOff,
      list2,
      h(
        "div",
        { class: "btnrow", style: "margin-top:8px;align-items:center" },
        h("label", { class: "line small" }, "From", h("input", { class: "field", type: "date", name: "off-from", style: "width:auto" })),
        h("label", { class: "line small" }, "to", h("input", { class: "field", type: "date", name: "off-to", style: "width:auto" })),
        h(
          "button",
          {
            class: "btn",
            style: "flex:none",
            disabled: ui2.busy !== null,
            onclick: (e) => {
              const panel = e.target.closest(".panel");
              const from = panel.querySelector('[name="off-from"]').value;
              const to = panel.querySelector('[name="off-to"]').value || from;
              if (!from) return;
              const end = new Date(Date.parse(`${to}T12:00:00Z`) + 24 * 36e5).toISOString().slice(0, 10);
              a.act({ type: "timeoff:add", from: bernMidnight(from), to: bernMidnight(end) }, saved);
            }
          },
          "Add time off"
        )
      )
    );
    const av = s.myFile.availability;
    const availability = h(
      "div",
      { class: "panel" },
      h("h3", {}, "Availability"),
      h(
        "div",
        { class: "radio" },
        ...[["available", "Available"], ["at_capacity", "At capacity"], ["away", "Away"]].map(([value, label]) => h("label", {}, h("input", { type: "radio", name: "availability", value, checked: av.state === value, onchange: () => a.act({ type: "availability", availability: { state: value, until: null } }, saved) }), h("span", {}, label)))
      ),
      h("p", { class: "small muted", style: "margin-top:6px" }, av.state === "at_capacity" ? "Balto does not suggest you for new reviews." : av.state === "away" ? "No clock runs and nothing is sent to you." : "Balto may suggest you for reviews.")
    );
    return h("div", { class: "stack" }, h("h2", {}, "Days"), hours, timeOff, availability, ui2.error ? h("p", { class: "error", role: "alert" }, ui2.error) : null);
  }
  function availabilityWords(p) {
    if (!p.usesBalto) return "Not yet: gets no reminders";
    if (p.availability === "away") return p.awayUntil ? `Away until ${dateText(p.awayUntil)}` : "Away";
    if (p.availability === "at_capacity") return "At capacity";
    return "Available";
  }
  function team(s) {
    if (s.mode !== "team") return h("div", { class: "stack" }, h("h2", {}, "Team"), h("p", { class: "banner" }, "Only my merge requests: there is no team. Add a team space in Settings."));
    return h(
      "div",
      { class: "stack" },
      h("h2", {}, "Team"),
      h("p", { class: "small muted" }, `The people of ${s.space?.path} in GitLab. Maintainers and owners are Balto's admins.`),
      h(
        "div",
        { class: "card list" },
        ...s.people.map(
          (p) => h(
            "div",
            { class: "item" },
            avatar(p),
            h("span", { class: "grow" }, h("b", {}, `${p.name}${p.username === me(s) ? " \xB7 you" : ""}`), h("span", { class: "small muted" }, `${p.role === "admin" ? "Admin" : p.role === "developer" ? "Developer" : "Cannot review"} \xB7 ${p.openReviews} open ${p.openReviews === 1 ? "review" : "reviews"}${p.fileError ? " \xB7 their Balto file cannot be read" : ""}`)),
            h("span", { class: `tag ${p.usesBalto ? "" : "no"}` }, availabilityWords(p))
          )
        )
      ),
      s.base && s.space ? h("a", { class: "link gitlab-mark", href: `${s.base}/${s.space.path}/-/project_members`, target: "_blank", rel: "noreferrer" }, "Manage people in GitLab") : null
    );
  }
  function projects(s, ui2, a) {
    if (s.mode !== "team") return h("div", { class: "stack" }, h("h2", {}, "Projects"), h("p", { class: "banner" }, "Alone, Balto shows the MRs of every project where you review or wrote one."));
    const tracked = s.teamFile?.projects.map((p) => p.path) ?? [];
    const views = allViews(s);
    const root2 = h(
      "div",
      { class: "stack" },
      h("h2", {}, "Projects"),
      h("div", { class: "card list" }, ...tracked.length ? tracked.map((path) => h("div", { class: "item" }, h("span", { class: "grow" }, h("b", {}, path), h("span", { class: "small muted" }, `${views.filter((v) => v.projectPath === path).length} open MRs`)), h("span", { class: "tag" }, "Tracked"))) : [h("p", { class: "item muted" }, "No project is tracked yet.")])
    );
    if (!s.space?.admin) return append(root2, h("p", { class: "small muted" }, "Only admins change this list. It is saved in team.json."));
    const form = ui2.trackForm;
    const panel = h("div", { class: "panel" }, h("h3", {}, "Track a project"));
    if (!form.groups) append(panel, h("button", { class: "btn", onclick: () => a.loadGroups("track") }, "Choose from my GitLab groups"));
    else {
      append(panel, h("select", { class: "field", "aria-label": "GitLab group", onchange: (e) => a.pickGroup("track", Number(e.target.value)) }, h("option", { value: "" }, "Choose a group"), ...form.groups.map((g) => h("option", { value: String(g.id), selected: g.id === form.groupId }, g.fullPath))));
      const chosen = form.chosen ?? tracked;
      for (const p of form.projects ?? []) append(panel, h("label", { class: "check" }, h("input", { type: "checkbox", checked: chosen.includes(p.path), onchange: (e) => a.setTrack(e.target.checked ? [...chosen, p.path] : chosen.filter((x) => x !== p.path)) }), p.path));
      if (form.projects) append(panel, h("button", { class: "btn primary", disabled: ui2.busy !== null, onclick: () => a.act({ type: "team:projects", paths: chosen }, "Saved for your team") }, "Save the projects"));
    }
    return append(root2, panel, ui2.error ? h("p", { class: "error", role: "alert" }, ui2.error) : null);
  }
  var THEMES = [["system", "Like the system"], ["light", "Light"], ["dark", "Dark"]];
  function notificationsPanel(s, a) {
    const n = s.notifications;
    const denied = n.permission !== "granted";
    const times = s.teamFile?.agreement ?? { digestTime: s.own.digestTime, preWeekendTime: s.own.preWeekendTime };
    const pref = (key, label, hint) => h("label", { class: "check" }, h("input", { type: "checkbox", name: `pref-${key}`, checked: n.prefs[key], onchange: (e) => a.act({ type: "settings", prefs: { [key]: e.target.checked } }, "Saved in this browser") }), h("span", {}, label, hint ? h("span", { class: "small muted", style: "display:block" }, hint) : null));
    return h(
      "div",
      { class: "panel", "aria-label": "Notifications" },
      h("h3", {}, "Notifications on the desktop"),
      h("p", { class: "small muted" }, "Balto's reminders are your computer's own notifications: Chrome hands them to macOS, Windows or Linux. They come while Chrome runs, also with no Chrome window open, and only within your working hours."),
      denied ? h("p", { class: "banner late", style: "margin-top:8px" }, "Chrome blocks Balto's notifications. Allow them for Chrome in your system settings, then reload Balto in chrome://extensions. The icon's number and the inbox keep working.") : h("p", { style: "margin-top:8px" }, h("span", { class: "tag" }, "Chrome allows them")),
      h("p", { class: `banner ${n.status.going ? "going" : ""}`, role: "status", "aria-label": "Right now", style: "margin-top:8px" }, h("b", {}, "Right now: "), n.status.words),
      n.status.lastFailure ? h("p", { class: "banner late", style: "margin-top:6px" }, `Chrome refused a notification on ${dayAndTime(n.status.lastFailure.at)}: ${n.status.lastFailure.detail} It is in the Inbox.`) : null,
      h("label", { class: "check", style: "margin-top:8px" }, h("input", { type: "checkbox", name: "notifications", checked: n.enabled, onchange: (e) => a.act({ type: "settings", notifications: e.target.checked }, "Saved in this browser") }), h("b", {}, "Show reminders on the desktop")),
      h(
        "fieldset",
        { class: "plain", disabled: !n.enabled },
        h("legend", {}, "About"),
        pref("reviews", "Reviews waiting on me", "Asked for my review, due soon, past the response target, my commitment missed"),
        pref("myMrs", "My own MRs", "No reviewer yet, no answer, changes asked, approved"),
        pref("digest", `The daily digest at ${times.digestTime}`),
        pref("weekend", `The list before the weekend at ${times.preWeekendTime}`)
      ),
      h("fieldset", { class: "plain", disabled: !n.enabled }, h("legend", {}, "How"), pref("sound", "Play the system's sound", "On a Mac, also allow sounds for Google Chrome in System Settings, Notifications"), pref("keep", "Keep each one on screen until I act on it")),
      h("p", { class: "small muted", style: "margin-top:6px" }, "Turned off, a reminder still goes to the Inbox and the icon's number. The working agreement caps them at " + (s.teamFile?.agreement.reminderCapPerDay ?? s.own.reminderCapPerDay) + " a day; urgent ones pass the cap."),
      h("div", { class: "btnrow", style: "margin-top:8px" }, h("button", { class: "btn", style: "flex:none", onclick: () => a.act({ type: "notify:test" }, "A test notification was sent") }, "Show a test notification")),
      h("p", { class: "small muted", style: "margin-top:8px" }, "Nothing appears after the test? On a Mac: System Settings, Notifications, Google Chrome, allow notifications and choose Alerts to keep them on screen. On Windows: Settings, System, Notifications, Google Chrome. Focus or Do Not Disturb also hides them.")
    );
  }
  function settings(s, ui2, a) {
    const team2 = s.mode === "team";
    return h(
      "div",
      { class: "stack" },
      h("h2", {}, "Settings"),
      h("p", { class: "muted" }, "This browser"),
      h("div", { class: "panel" }, h("h3", {}, "GitLab"), h("p", {}, `${hostOf(s.base)} \xB7 signed in as @${s.me?.username ?? "?"} `, h("span", { class: "tag" }, "Allowed")), h("p", { class: "small muted", style: "margin-top:6px" }, `Balto uses your GitLab sign-in${s.tokenSet ? " and the access token you gave" : ""}. ${s.gitlabVersion ? `GitLab ${s.gitlabVersion}.` : ""}`)),
      h(
        "div",
        { class: "panel" },
        h("h3", {}, "Team space"),
        h("p", {}, s.space ? `${s.space.name} \xB7 ${s.space.path}${s.space.admin ? " \xB7 you are an admin" : ""}` : "None: only my merge requests."),
        h("div", { class: "btnrow", style: "margin-top:10px" }, h("button", { class: "btn", style: "flex:none", onclick: () => a.act({ type: "setup:switch" }, "Click the Balto icon to choose your team") }, "Switch team"), h("button", { class: "btn", style: "flex:none", onclick: () => a.openFull("space") }, "Set up a team space"))
      ),
      notificationsPanel(s, a),
      h(
        "div",
        { class: "panel", "aria-label": "Way of working" },
        h("h3", {}, "Way of working"),
        h(
          "div",
          { class: "list" },
          h("button", { class: "item", onclick: () => a.go("days") }, h("span", { class: "grow" }, h("b", {}, "Working hours, time off, availability"), h("span", { class: "small muted" }, team2 ? "Saved for your team in your member file" : "Kept in this browser")), "\u203A"),
          h("button", { class: "item", onclick: () => a.go("agreement") }, h("span", { class: "grow" }, h("b", {}, team2 ? "Working agreement" : "My way of working"), h("span", { class: "small muted" }, team2 ? `Version ${s.teamFile?.agreement.version ?? "?"} \xB7 response target ${duration((s.teamFile?.agreement.responseTargetHours ?? 4) * 60)}` : `Response target ${duration(s.own.responseTargetHours * 60)} \xB7 at most ${s.own.reminderCapPerDay} reminders a day`)), "\u203A")
        )
      ),
      h("div", { class: "panel", "aria-label": "Appearance" }, h("h3", {}, "Appearance"), h("div", { class: "radio themes" }, ...THEMES.map(([value, label]) => h("label", {}, h("input", { type: "radio", name: "theme", value, checked: s.theme === value, onchange: () => a.act({ type: "settings", theme: value }, "Saved in this browser") }), h("span", {}, label))))),
      h(
        "div",
        { class: "panel" },
        h("h3", {}, "GitLab access token"),
        h("p", { class: "small muted" }, "Only if your GitLab does not accept Balto with your sign-in. Create a personal access token with the scope api, and paste it here. It stays in this browser."),
        h("div", { class: "btnrow", style: "margin-top:8px" }, h("input", { class: "field", type: "password", name: "token", placeholder: s.tokenSet ? "A token is set" : "glpat-\u2026", autocomplete: "off", "aria-label": "GitLab access token" }), h("button", { class: "btn", style: "flex:none", onclick: (e) => a.act({ type: "settings", token: (e.target.parentElement?.querySelector("input")).value }, "Saved in this browser") }, "Use this token"), s.tokenSet ? h("button", { class: "btn", style: "flex:none", onclick: () => a.act({ type: "settings", token: null }, "The token is removed") }, "Remove") : null)
      ),
      h("div", { class: "panel" }, h("h3", {}, "Data in this browser"), h("p", { class: "small muted" }, "A cache of merge request titles, people and states you can already see in GitLab. Nothing leaves your company's GitLab."), h("div", { class: "btnrow", style: "margin-top:10px" }, h("button", { class: "btn", style: "flex:none", onclick: () => confirm("Forget everything Balto keeps in this browser?") && a.act({ type: "forget" }, "Balto forgot everything in this browser") }, "Forget everything in this browser"))),
      ui2.error ? h("p", { class: "error", role: "alert" }, ui2.error) : null
    );
  }
  function spaceSetup(s, ui2, a) {
    const f = ui2.space;
    const root2 = h("div", { class: "stack" }, h("h2", {}, "Set up a team space"), h("p", { class: "muted" }, "One small GitLab project that holds your team's Balto settings."));
    if (f.created) {
      return append(root2, h("div", { class: "panel" }, h("h3", {}, "Created in GitLab"), h("ul", {}, ...f.created.map((c) => h("li", {}, c))), h("p", { style: "margin-top:10px" }, h("b", {}, "Tell your team: "), `add your teammates to ${s.space?.path ?? "balto-team"} in GitLab. Their Balto finds it by itself.`), h("div", { class: "btnrow", style: "margin-top:12px" }, h("button", { class: "btn primary", style: "flex:none", onclick: () => a.go("team") }, "See the team"), s.base && s.space ? h("a", { class: "btn gitlab-mark", style: "flex:none", href: `${s.base}/${s.space.path}/-/project_members`, target: "_blank", rel: "noreferrer" }, "Add people in GitLab") : null)));
    }
    if (s.spaces && s.spaces.length > 0) append(root2, h("p", { class: "banner" }, `You already belong to ${s.spaces.map((x) => x.path).join(", ")}. Choose it in Settings, Switch team.`));
    if (!f.groups) return append(root2, h("button", { class: "btn", onclick: () => a.loadGroups("space") }, "Choose a GitLab group"), ui2.error ? h("p", { class: "error", role: "alert" }, ui2.error) : null);
    append(
      root2,
      h(
        "div",
        { class: "panel" },
        h("div", { class: "kv" }, h("label", { for: "sp-group" }, "GitLab group"), h("select", { id: "sp-group", class: "field", style: "width:auto", onchange: (e) => a.pickGroup("space", Number(e.target.value)) }, h("option", { value: "" }, f.groups.length ? "Choose" : "You maintain no group"), ...f.groups.map((g) => h("option", { value: String(g.id), selected: g.id === f.groupId }, g.fullPath))), h("label", { for: "sp-name" }, "Team name"), h("input", { id: "sp-name", class: "field", style: "width:auto", value: f.name, oninput: (e) => a.setSpaceForm({ name: e.target.value }) }))
      )
    );
    if (f.projects) {
      append(root2, h("div", { class: "panel" }, h("h3", {}, "Projects this team tracks"), ...f.projects.map((p) => h("label", { class: "check" }, h("input", { type: "checkbox", checked: f.chosen.includes(p.path), onchange: (e) => a.setSpaceForm({ chosen: e.target.checked ? [...f.chosen, p.path] : f.chosen.filter((x) => x !== p.path) }) }), p.path))));
      const group = f.groups.find((g) => g.id === f.groupId);
      append(root2, h("button", { class: "btn primary gitlab-mark", disabled: ui2.busy !== null || !f.name.trim() || f.groupId === null, onclick: a.createSpace }, ui2.busy ?? "Create the team space in GitLab"), h("p", { class: "small muted" }, `Creates the project ${group?.fullPath ?? "\u2026"}/balto-team. Nothing else in GitLab is changed.`));
    }
    return append(root2, ui2.error ? h("p", { class: "error", role: "alert" }, ui2.error) : null);
  }
  function more(s, a) {
    const team2 = s.mode === "team";
    const items = [["team", "Team", "The people of the team space"], ["projects", "Projects", "What the team tracks"], ["agreement", team2 ? "Agreement" : "My way of working", team2 ? "The working agreement" : "Response target, reminders, digest"], ["settings", "Settings", "Notifications, appearance, this browser"]];
    return h(
      "div",
      { class: "stack" },
      h("h2", {}, "More"),
      h("div", { class: "card list" }, ...items.filter(([r]) => team2 || r === "settings" || r === "agreement").map(([route, label, hint]) => h("button", { class: "item", onclick: () => a.go(route) }, h("span", { class: "grow" }, h("b", {}, label), h("span", { class: "small muted" }, hint)), "\u203A"))),
      s.mode !== "team" ? h("p", { class: "small" }, h("button", { class: "link", onclick: () => a.openFull("space") }, "Add a team space")) : null,
      h("button", { class: "link", style: "align-self:flex-start", onclick: () => a.openFull("home") }, "Open the full view")
    );
  }
  function screen(s, ui2, a) {
    switch (ui2.route) {
      case "card":
        return card(s, ui2, a);
      case "inbox":
        return inbox(s, a);
      case "days":
        return days(s, ui2, a);
      case "more":
        return more(s, a);
      case "team":
        return team(s);
      case "projects":
        return projects(s, ui2, a);
      case "agreement":
        return agreementScreen(s, ui2, a);
      case "settings":
        return settings(s, ui2, a);
      case "space":
        return spaceSetup(s, ui2, a);
      default:
        return home(s, ui2, a);
    }
  }
  function notReady(s) {
    return h("div", { class: "setup" }, h("h2", {}, s.setup === "signin" ? "You are not signed in to GitLab." : "Finish setting up Balto"), h("p", {}, "Click the Balto icon in Chrome's toolbar to continue."));
  }
  function renderApp(root2, s, ui2, a) {
    applyTheme(s?.theme);
    if (!s) {
      mount(root2, h("div", { class: "sidepanel balto" }, h("div", { class: "sp-scroll" }, h("div", { class: "skeleton" }), h("div", { class: "skeleton" }))));
      return;
    }
    const ready = s.setup === "ready" || ui2.route === "space" && s.me !== null;
    const v = ui2.route === "card" ? allViews(s).find((x) => x.key === ui2.cardKey) : void 0;
    const content = ready ? screen(s, ui2, a) : notReady(s);
    const toast = ui2.toast ? h("p", { class: "toast", role: "status" }, ui2.toast) : null;
    const sheet = v ? sheetView(s, v, ui2, a) : null;
    const nav = NAV.filter((n) => !n.team || s.mode === "team");
    if (ui2.view === "full") {
      mount(
        root2,
        h(
          "div",
          { class: "fullview balto" },
          h("nav", { class: "fv-side", "aria-label": "Balto" }, h("div", { class: "fv-brand" }, h("span", { class: "mark", "aria-hidden": "true" }), "Balto"), h("p", { class: "small muted", style: "padding:0 10px 8px" }, s.space?.name ?? "My merge requests"), ...nav.map((n) => h("button", { class: "nav-item", "aria-current": ui2.route === n.route || n.route === "home" && ui2.route === "card" ? "page" : null, onclick: () => a.go(n.route) }, h("span", { "aria-hidden": "true" }, n.icon), n.route === "agreement" && s.mode !== "team" ? "Way of working" : n.label, n.route === "inbox" && s.unread > 0 ? h("span", { class: "tag", style: "margin-left:auto" }, String(s.unread)) : null)), s.me ? h("div", { class: "me" }, avatar({ username: s.me.username, name: s.me.name }), h("span", {}, h("b", { style: "display:block;font-weight:650" }, firstName(s.me.name)), h("span", { class: "small muted" }, s.myFile.availability.state === "available" ? "Available" : s.myFile.availability.state === "away" ? "Away" : "At capacity"))) : null),
          h("main", { class: "fv-main", style: "position:relative" }, content, sheet, toast)
        )
      );
      return;
    }
    const bottom = [["home", "\u2302", "Home"], ["inbox", "\u2709", "Inbox"], ["days", "\u25A6", "Days"], ["more", "\u22EF", "More"]];
    mount(
      root2,
      h(
        "div",
        { class: "sidepanel balto" },
        h("div", { class: "head" }, h("span", { class: "mark", "aria-hidden": "true" }), h("span", { class: "name" }, s.space?.name ?? "Balto"), h("span", { class: "grow" }), h("button", { class: "icon", title: "Open the full view", "aria-label": "Open the full view", onclick: () => a.openFull(ui2.route === "card" ? "home" : ui2.route) }, "\u2922")),
        h("main", { class: "sp-scroll" }, content, sheet, toast),
        ready ? h("nav", { class: "sp-nav", "aria-label": "Balto" }, ...bottom.map(([route, icon, label]) => h("button", { "aria-current": ui2.route === route || route === "home" && ui2.route === "card" || route === "more" && ["team", "projects", "agreement", "settings", "space"].includes(ui2.route) ? "page" : null, onclick: () => a.go(route) }, h("span", { "aria-hidden": "true" }, icon), label, route === "inbox" && s.unread > 0 ? h("i", { class: "dot", "aria-label": "unread" }) : null))) : null
      )
    );
  }

  // extension-next/src/ui/app/app.ts
  var root = document.getElementById("root");
  var params = new URLSearchParams(location.search);
  var ROUTES = ["home", "card", "inbox", "days", "more", "team", "projects", "agreement", "settings", "space"];
  var initial = location.hash.slice(1) || "home";
  var snapshot = null;
  var ui = {
    view: params.get("view") === "full" ? "full" : "panel",
    route: ROUTES.includes(initial) ? initial : "home",
    tab: "waiting",
    cardKey: null,
    sheet: null,
    busy: null,
    error: null,
    toast: null,
    onTabKey: null,
    space: { groups: null, groupId: null, projects: null, chosen: [], name: "", created: null },
    trackForm: { groups: null, groupId: null, projects: null, chosen: null },
    agreement: EMPTY_AGREEMENT_FORM,
    note: null
  };
  function syncDraft() {
    const t = snapshot?.teamFile?.agreement;
    if (!t || !snapshot?.space?.admin) {
      ui.agreement = { ...ui.agreement, draft: null, base: null, touched: false };
      return;
    }
    if (ui.agreement.touched || ui.agreement.base === t.version) return;
    ui.agreement = { ...ui.agreement, draft: draftOf(t), base: t.version, check: null };
  }
  var draw = () => {
    syncDraft();
    renderApp(root, snapshot, ui, actions);
  };
  function drawAside() {
    const aside = document.getElementById("ag-aside");
    if (aside && snapshot) aside.replaceWith(agreementAside(snapshot, ui, actions));
    else draw();
  }
  var checkTimer;
  var checkSeq = 0;
  function scheduleCheck() {
    clearTimeout(checkTimer);
    checkTimer = setTimeout(async () => {
      const draft = ui.agreement.draft;
      const parsed = draft ? inputOf(draft) : null;
      if (!parsed || "missing" in parsed) {
        ui.agreement = { ...ui.agreement, check: null };
        drawAside();
        return;
      }
      const mine = checkSeq += 1;
      const answer = await send({ type: "agreement:check", agreement: parsed.input });
      if (mine !== checkSeq) return;
      ui.agreement = { ...ui.agreement, check: answer.ok ? answer.data : null };
      drawAside();
    }, 250);
  }
  var toastTimer;
  function say(text) {
    ui.toast = text;
    clearTimeout(toastTimer);
    if (text) toastTimer = setTimeout(() => (ui.toast = null, draw()), 4e3);
  }
  async function call(message, toast) {
    ui.busy = "Asking GitLab\u2026";
    ui.error = null;
    draw();
    const answer = await send(message);
    snapshot = answer.snapshot;
    ui.busy = null;
    if (answer.ok) {
      ui.sheet = null;
      say(toast);
    } else ui.error = answer.error;
    draw();
    return answer.ok ? answer.data ?? true : null;
  }
  var actions = {
    go(route) {
      ui.route = route;
      ui.sheet = null;
      ui.error = null;
      ui.note = null;
      if (ui.view === "full") history.replaceState(null, "", `#${route}`);
      if (route === "inbox" && snapshot && snapshot.unread > 0) void send({ type: "inbox:read" }).then((a) => (snapshot = a.snapshot, draw()));
      draw();
    },
    tab(tab) {
      ui.tab = tab;
      draw();
    },
    openCard(key, sheet = null) {
      ui.route = "card";
      ui.cardKey = key;
      ui.sheet = sheet;
      ui.error = null;
      draw();
    },
    back() {
      ui.route = "home";
      ui.sheet = null;
      ui.error = null;
      draw();
    },
    sheet(sheet) {
      ui.sheet = sheet;
      ui.error = null;
      draw();
    },
    openMr: (view) => void openInGitLab(view.webUrl),
    openUrl: (url) => void chrome.tabs.create({ url }),
    openFull: (route) => void openFullView(route),
    refresh: () => void call({ type: "refresh" }, "Read from GitLab just now"),
    act: (message, toast) => void call(message, toast),
    async loadGroups(form) {
      const groups = await call({ type: "space:groups" }, null);
      if (form === "space") ui.space = { ...ui.space, groups: groups ?? [] };
      else ui.trackForm = { ...ui.trackForm, groups: groups ?? [] };
      draw();
    },
    async pickGroup(form, groupId) {
      const projects2 = await call({ type: "space:projects", groupId }, null);
      if (form === "space") ui.space = { ...ui.space, groupId, projects: projects2 ?? [], chosen: [] };
      else ui.trackForm = { ...ui.trackForm, groupId, projects: projects2 ?? [] };
      draw();
    },
    setSpaceForm(change) {
      ui.space = { ...ui.space, ...change };
      if (!("name" in change)) draw();
    },
    setTrack(chosen) {
      ui.trackForm = { ...ui.trackForm, chosen };
      draw();
    },
    agreementDraft(change) {
      if (!ui.agreement.draft) return;
      ui.agreement = { ...ui.agreement, draft: { ...ui.agreement.draft, ...change }, touched: true, check: null };
      ui.note = null;
      drawAside();
      scheduleCheck();
    },
    agreementRedraw: () => draw(),
    agreementConfirm(open) {
      ui.agreement = { ...ui.agreement, confirm: open };
      draw();
    },
    agreementDiscard() {
      clearTimeout(checkTimer);
      ui.agreement = { ...ui.agreement, draft: null, base: null, touched: false, check: null, confirm: false };
      ui.error = null;
      draw();
    },
    async agreementPublish() {
      const parsed = ui.agreement.draft ? inputOf(ui.agreement.draft) : null;
      if (!parsed || "missing" in parsed) return;
      const published = await call({ type: "team:agreement", agreement: parsed.input }, null);
      ui.agreement = published ? { ...EMPTY_AGREEMENT_FORM } : { ...ui.agreement, confirm: false };
      if (published) ui.note = `Version ${published.version} is published and saved for your team. It applies to reviews requested from now.`;
      draw();
    },
    async agreementHistory() {
      ui.agreement = { ...ui.agreement, history: "loading" };
      draw();
      const history2 = await call({ type: "agreement:history" }, null);
      ui.agreement = { ...ui.agreement, history: history2 ?? null };
      draw();
    },
    async createSpace() {
      if (ui.space.groupId === null) return;
      const created = await call({ type: "space:create", groupId: ui.space.groupId, name: ui.space.name, projects: ui.space.chosen }, "Created in GitLab");
      if (created) ui.space = { ...ui.space, created };
      draw();
    }
  };
  async function followTab() {
    if (ui.view !== "panel" || !snapshot) return;
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }).catch(() => []);
    const url = tab?.url?.split(/[?#]/)[0] ?? "";
    const all = [...snapshot.waiting, ...snapshot.mine, ...snapshot.needsReviewer, ...snapshot.team];
    const key = all.find((v) => url === v.webUrl || url.startsWith(`${v.webUrl}/`))?.key ?? null;
    if (key !== ui.onTabKey) {
      ui.onTabKey = key;
      draw();
    }
  }
  async function load() {
    const answer = await send({ type: "snapshot" });
    snapshot = answer.snapshot;
    if (snapshot.focus) {
      if (snapshot.focus.key) actions.openCard(snapshot.focus.key, snapshot.focus.sheet ?? null);
      await send({ type: "focus", key: null });
    }
    if (ui.route === "space" && snapshot.spaces === null && snapshot.me) ui.space = { ...ui.space, name: ui.space.name };
    draw();
    void followTab();
  }
  var pending;
  chrome.storage.onChanged.addListener(() => {
    clearTimeout(pending);
    pending = setTimeout(() => void load(), 300);
  });
  chrome.tabs.onActivated.addListener(() => void followTab());
  chrome.tabs.onUpdated.addListener((_id, change) => {
    if (change.url || change.status === "complete") void followTab();
  });
  draw();
  void load();
})();
