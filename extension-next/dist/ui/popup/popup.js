"use strict";
(() => {
  // extension-next/src/content/detect.ts
  function detectInstallation(page = document, location = new URL(window.location.href)) {
    const meta = (selector, attribute = "content") => page.querySelector(selector)?.getAttribute(attribute)?.trim() || null;
    const tidy = (address) => {
      try {
        const url = new URL(address);
        if (url.protocol !== "https:" && url.protocol !== "http:") return null;
        return `${url.protocol}//${url.host}${url.pathname.replace(/\/+$/, "")}`;
      } catch {
        return null;
      }
    };
    if (location.protocol !== "https:" && location.protocol !== "http:") return null;
    const application = page.querySelector('meta[name="application-name"]');
    if (application && (application.getAttribute("data-name") === "jira" || application.getAttribute("content") === "JIRA")) {
      const stated = meta('meta[name="ajs-base-url"]');
      const contextPath = meta('meta[name="ajs-context-path"]') ?? "";
      const base2 = tidy(stated ?? `${location.origin}${contextPath}`);
      if (!base2) return null;
      const version = application.getAttribute("data-version") || meta('meta[name="ajs-version-number"]');
      return { kind: "jira", base: base2, version: version || null, projectPath: null, pageType: null };
    }
    const body = page.body;
    if (meta('meta[property="og:site_name"]') !== "GitLab" || !body?.hasAttribute("data-page")) return null;
    const projectPath = body.getAttribute("data-project-full-path") || null;
    let root2 = null;
    for (const link of Array.from(page.querySelectorAll('link[rel="stylesheet"][href], script[src]'))) {
      const ref = link.getAttribute("href") ?? link.getAttribute("src") ?? "";
      const match = /^(\/[^?#]*?)?\/assets\//.exec(ref);
      if (match) {
        root2 = match[1] ?? "";
        break;
      }
    }
    if (root2 === null && projectPath) {
      const at = location.pathname.indexOf(`/${projectPath}/`);
      if (at >= 0) root2 = location.pathname.slice(0, at);
    }
    if (root2 === null) return null;
    const base = tidy(`${location.origin}${root2}`);
    if (!base) return null;
    return { kind: "gitlab", base, version: null, projectPath, pageType: body.getAttribute("data-page") || null };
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
  function holderWords(view, me) {
    if (view.holderKind === "nobody" || view.state === "needs_reviewer") return "Nobody";
    if (view.holderKind === "automation") return "Pipeline";
    if (view.holderKind === "none") return "Nobody";
    const names = view.holders.map((p) => p.username === me ? "You" : p.name.split(" ")[0] ?? p.name);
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
  async function openFullView(screen = "home") {
    const url = chrome.runtime.getURL(`ui/app.html?view=full#${screen}`);
    const existing = await chrome.tabs.query({ url: chrome.runtime.getURL("ui/app.html*") }).catch(() => []);
    const tab = existing.find((t) => t.url?.includes("view=full"));
    if (tab?.id !== void 0) {
      await chrome.tabs.update(tab.id, { active: true, url });
      return;
    }
    await chrome.tabs.create({ url });
  }
  async function openSidePanel() {
    try {
      const win = await chrome.windows.getCurrent();
      if (win.id === void 0) return false;
      await chrome.sidePanel.open({ windowId: win.id });
      return true;
    } catch {
      return false;
    }
  }

  // extension-next/src/ui/popup/view.ts
  var MAX_WAITING = 5;
  var MAX_MINE = 3;
  function header(s, a) {
    return h(
      "div",
      { class: "head" },
      h("span", { class: "mark", "aria-hidden": "true" }),
      h("span", { class: "name" }, "Balto"),
      s.space ? h("span", { class: "team" }, `\xB7 ${s.space.name}`) : s.mode === "alone" ? h("span", { class: "team" }, "\xB7 My merge requests") : null,
      h("span", { class: "grow" }),
      s.setup === "ready" ? h("button", { class: "icon", title: "Open the side panel", "aria-label": "Open the side panel", onclick: () => a.openSidePanel() }, "\u25A3") : null,
      s.setup === "ready" ? h("button", { class: "icon", title: "Open the full view", "aria-label": "Open the full view", onclick: () => a.openFullView() }, "\u2922") : null
    );
  }
  function step(n) {
    return h("p", { class: "small muted" }, `Step ${n} of 3`);
  }
  function setupView(s, st, a) {
    const body = h("div", { class: "setup" });
    if (s.setup === "address") {
      if (st.detected && "base" in st.detected) {
        const base = st.detected.base;
        append(
          body,
          step(1),
          h("h2", {}, `Use Balto on ${hostOf(base)}?`),
          h("p", {}, "Balto reads your merge requests here: titles, people and states. Never code, diffs or comments."),
          st.denied ? h("p", { class: "banner" }, "Balto is off for this address. Click Use this GitLab to be asked again.") : null,
          !st.denied && s.base === base ? h("p", { class: "banner" }, `Chrome no longer allows Balto on ${hostOf(base)}.`) : null,
          h("button", { class: "btn primary full", onclick: () => a.useGitLab(base), disabled: st.busy !== null }, st.busy ?? "Use this GitLab"),
          h("p", { class: "small muted" }, "Chrome will ask you to confirm.")
        );
      } else {
        append(body, step(1), h("h2", {}, "Open your GitLab, then click the icon again."), h("p", { class: "muted" }, "Balto works with your company's own GitLab. It reads only the address you allow."));
      }
    } else if (s.setup === "signin") {
      append(
        body,
        step(2),
        h("h2", {}, "You are not signed in to GitLab."),
        h("p", {}, `Balto cannot read your MRs. Sign in to ${hostOf(s.base)}, then reopen this.`),
        h("div", { class: "btnrow" }, h("button", { class: "btn primary", onclick: a.openGitLab }, "Open GitLab"), h("button", { class: "btn", onclick: a.retrySignIn }, "I signed in"))
      );
    } else if (s.setup === "team" && !st.greeted && s.me) {
      append(
        body,
        step(2),
        h("div", { class: "holder" }, avatar({ username: s.me.username, name: s.me.name }, "lg"), h("div", { class: "grow" }, h("b", {}, `Hello, ${firstName(s.me.name)}`), h("span", { class: "small muted" }, `@${s.me.username} on ${hostOf(s.base)}`))),
        h("p", {}, "Balto uses your GitLab sign-in. There is no account and no password."),
        h("button", { class: "btn primary full", onclick: a.greet }, "Continue"),
        h("p", { class: "small muted" }, "Not you? Sign in to GitLab as someone else and reopen this.")
      );
    } else if (s.setup === "team") {
      append(
        body,
        step(3),
        h("h2", {}, "Your team"),
        ...(s.spaces ?? []).map((space) => h("button", { class: "choice", onclick: () => a.chooseSpace(space.path), disabled: st.busy !== null }, h("span", { class: "grow" }, h("b", {}, space.name), h("span", { class: "small muted" }, space.path)), "\u203A")),
        h("button", { class: "choice", onclick: a.chooseAlone, disabled: st.busy !== null }, h("span", { class: "grow" }, h("b", {}, "Only my merge requests"), h("span", { class: "small muted" }, "No team. You can add one later.")), "\u203A"),
        h("button", { class: "link", onclick: a.setUpSpace }, "Set up a team space\u2026"),
        st.busy ? h("p", { class: "small muted" }, st.busy) : null
      );
    }
    if (st.error) append(body, h("p", { class: "error", role: "alert" }, st.error));
    return body;
  }
  function banners(s) {
    const out = [];
    if (s.failure?.kind === "reader_out_of_date") out.push(h("p", { class: "banner" }, `Balto cannot read GitLab ${s.gitlabVersion ?? ""} yet. Nothing is guessed.`.replace("  ", " ")));
    if (s.unreachableSince) out.push(h("p", { class: "banner late" }, `GitLab cannot be reached. Showing what was read ${ago(s.readAt, s.now)}.`));
    if (s.spaceFailure) out.push(h("p", { class: "banner" }, `${s.spaceFailure} Showing only your MRs.`));
    if (s.offUntil) out.push(h("p", { class: "small muted" }, `You are off until ${dayAndTime(s.offUntil)}. Clocks are paused.`));
    return out;
  }
  function readyView(s, st, a) {
    const me = s.me?.username ?? "";
    const body = h("div", { class: `body ${s.unreachableSince ? "" : ""}` });
    append(body, ...banners(s));
    const list = (views, max, action) => h("div", { class: `card ${s.unreachableSince ? "dim" : ""}`, role: "list" }, ...views.slice(0, max).map((v) => mrRow(v, { me, onOpen: () => a.openMr(v), action: action?.(v) ?? null, showHolder: v.role === "author" })));
    append(body, h("div", { class: "sect" }, h("h2", {}, "Waiting on me"), h("span", { class: "count" }, String(s.waiting.length))));
    if (s.waiting.length > 0) append(body, list(s.waiting, MAX_WAITING));
    else {
      append(body, h("p", { class: "banner" }, "Nothing is waiting on you."));
      if (s.needsReviewer.length > 0) append(body, h("p", { class: "small", style: "margin-top:6px" }, `${s.needsReviewer.length} ${s.needsReviewer.length === 1 ? "MR needs" : "MRs need"} a reviewer \xB7 `, h("button", { class: "link", onclick: () => a.openSidePanel("team") }, "Open")));
    }
    const mine = s.mine.filter((v) => v.onMe || v.state === "needs_reviewer" || v.actions.includes("reassign"));
    const mineShown = mine.length > 0 ? mine : s.mine;
    if (mineShown.length > 0) {
      append(body, h("div", { class: "sect" }, h("h2", {}, "My MRs"), h("span", { class: "count" }, String(s.mine.length))));
      append(
        body,
        list(
          mineShown,
          MAX_MINE,
          (v) => v.suggestion && (v.actions.includes("set_reviewer") || v.actions.includes("reassign")) ? h("button", { class: "btn sm gitlab-mark", onclick: () => a.setReviewer(v, v.suggestion?.username ?? ""), disabled: st.busy !== null }, `${v.actions.includes("reassign") ? "Reassign to" : "Set"} ${firstName(v.suggestion.name)}${v.actions.includes("reassign") ? "" : " as reviewer"}`) : null
        )
      );
    }
    const more = Math.max(0, s.waiting.length - MAX_WAITING) + Math.max(0, mineShown.length - MAX_MINE);
    if (more > 0) append(body, h("p", { class: "small", style: "margin-top:8px" }, `${more} more \xB7 `, h("button", { class: "link", onclick: () => a.openSidePanel() }, "Open in the side panel")));
    if (st.error) append(body, h("p", { class: "error", role: "alert" }, st.error));
    if (st.toast) append(body, h("p", { class: "toast", role: "status" }, st.toast));
    return body;
  }
  function footer(s, a) {
    const availability = s.myFile.availability;
    const select = h(
      "select",
      { class: "status", "aria-label": "Your availability", onchange: (e) => a.setAvailability(e.target.value) },
      h("option", { value: "available", selected: availability.state === "available" }, "Available"),
      h("option", { value: "at_capacity", selected: availability.state === "at_capacity" }, "At capacity"),
      h("option", { value: "away", selected: availability.state === "away" }, availability.state === "away" && availability.until ? `Away until ${dayAndTime(availability.until)}` : "Away")
    );
    return h(
      "div",
      { class: "foot" },
      s.me ? avatar({ username: s.me.username, name: s.me.name }, "sm") : null,
      select,
      h("span", { class: "grow", style: "flex:1" }),
      h("span", { class: "small muted" }, s.readAt ? `Read ${ago(s.readAt, s.now)}` : "Reading GitLab\u2026"),
      h("button", { class: "btn sm", onclick: a.refresh }, "Refresh")
    );
  }
  function renderPopup(root2, s, st, a) {
    if (!s) {
      mount(root2, h("div", { class: "popup balto" }, h("div", { class: "head" }, h("span", { class: "mark", "aria-hidden": "true" }), h("span", { class: "name" }, "Balto")), h("div", { class: "body" }, h("div", { class: "skeleton" }), h("div", { class: "skeleton" }), h("div", { class: "skeleton" })), h("div", { class: "foot" }, h("span", { class: "small muted" }, "Reading GitLab\u2026"))));
      return;
    }
    if (s.setup !== "ready") {
      mount(root2, h("div", { class: "popup balto short" }, header(s, a), setupView(s, st, a)));
      return;
    }
    mount(root2, h("div", { class: "popup balto" }, header(s, a), readyView(s, st, a), footer(s, a)));
    const first = root2.querySelector(".rowlink");
    first?.focus();
  }

  // extension-next/src/ui/popup/popup.ts
  var root = document.getElementById("root");
  var snapshot = null;
  var state = { detected: null, denied: false, greeted: false, busy: null, error: null, toast: null };
  var draw = () => {
    applyTheme(snapshot?.theme);
    renderPopup(root, snapshot, state, actions);
  };
  async function run(busy, work, toast) {
    state.busy = busy;
    state.error = null;
    state.toast = null;
    draw();
    const answer = await work();
    snapshot = answer.snapshot;
    state.busy = null;
    if (!answer.ok) state.error = answer.error;
    else if (toast) state.toast = toast;
    draw();
    return answer.ok;
  }
  async function detect() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id === void 0) return { notGitLab: true };
    try {
      const [result] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: detectInstallation });
      const found = result?.result;
      return found && found.kind === "gitlab" ? { base: found.base } : { notGitLab: true };
    } catch {
      return { notGitLab: true };
    }
  }
  var actions = {
    async useGitLab(base) {
      const granted = await chrome.permissions.request({ origins: [`${base}/*`] });
      if (!granted) {
        state.denied = true;
        draw();
        return;
      }
      state.denied = false;
      await run("Reading GitLab\u2026", () => send({ type: "setup:use", base }));
    },
    retrySignIn: () => void run("Reading GitLab\u2026", () => send({ type: "setup:signin" })),
    openGitLab: () => void (snapshot?.base ? chrome.tabs.create({ url: snapshot.base }) : void 0),
    greet() {
      state.greeted = true;
      draw();
    },
    chooseAlone: () => void run("Reading your merge requests\u2026", () => send({ type: "setup:alone" }), "Showing only your merge requests"),
    chooseSpace: (path) => void run(`Reading ${path}\u2026`, () => send({ type: "setup:space", path }), "You are in your team"),
    setUpSpace: () => void openFullView("space").then(() => window.close()),
    openMr: (view) => void openInGitLab(view.webUrl).then(() => window.close()),
    setReviewer: (view, username) => void run("Setting the reviewer in GitLab\u2026", () => send({ type: "act", act: view.actions.includes("reassign") ? "reassign" : "set_reviewer", key: view.key, username }), "Set in GitLab"),
    openSidePanel: (tab) => void (async () => {
      if (tab) await send({ type: "focus", key: null });
      if (await openSidePanel()) window.close();
      else await openFullView("home");
    })(),
    openFullView: (screen) => void openFullView(screen).then(() => window.close()),
    refresh: () => void run(null, () => send({ type: "refresh" })),
    setAvailability: (value) => void run(null, () => send({ type: "availability", availability: { state: value, until: null } }), snapshot?.mode === "team" ? "Saved for your team" : void 0)
  };
  async function start() {
    draw();
    const answer = await send({ type: "snapshot" });
    snapshot = answer.snapshot;
    if (snapshot.setup === "address") state.detected = await detect();
    draw();
    if (snapshot.setup === "ready") {
      const fresh = await send({ type: "refresh" });
      snapshot = fresh.snapshot;
      draw();
    }
  }
  void start();
})();
