"use strict";
(() => {
  // extension-next-2/src/gitlab/links.ts
  function ticketLink(key, jiraBase) {
    return key && jiraBase ? `${jiraBase.replace(/\/+$/, "")}/browse/${encodeURIComponent(key)}` : null;
  }
  function mrRootOf(url) {
    const match = /^(.*\/-\/merge_requests\/\d+)(?:[/?#].*)?$/.exec(url);
    return match ? match[1] : null;
  }
  function sameMr(tabUrl, link) {
    const root2 = mrRootOf(link);
    return root2 !== null && tabUrl !== void 0 && mrRootOf(tabUrl) === root2;
  }

  // extension-next-2/src/ui/transport.ts
  async function openTab(url) {
    const root2 = mrRootOf(url);
    const target = url.split("#")[0] ?? url;
    const tabs = await chrome.tabs.query({ url: `${root2 ?? target}*` }).catch(() => []);
    const tab = tabs.find((t) => root2 ? sameMr(t.url, url) : (t.url ?? "").split(/[?#]/)[0] === target);
    if (tab?.id !== void 0) {
      const shown = (tab.url ?? "").split(/[?#]/)[0]?.replace(/\/+$/, "");
      await chrome.tabs.update(tab.id, shown === target ? { active: true } : { active: true, url });
      if (tab.windowId !== void 0) await chrome.windows.update(tab.windowId, { focused: true }).catch(() => void 0);
      return;
    }
    await chrome.tabs.create({ url });
  }
  var chromeHost = {
    send: async (message) => await chrome.runtime.sendMessage(message),
    openInGitLab: openTab,
    async openFullView(screen2 = "home") {
      const url = chrome.runtime.getURL(`ui/app.html?view=full#${screen2}`);
      const existing = await chrome.tabs.query({ url: chrome.runtime.getURL("ui/app.html*") }).catch(() => []);
      const tab = existing.find((t) => t.url?.includes("view=full"));
      if (tab?.id !== void 0) {
        await chrome.tabs.update(tab.id, { active: true, url });
        return;
      }
      await chrome.tabs.create({ url });
    },
    async openSidePanel() {
      try {
        const win = await chrome.windows.getCurrent();
        if (win.id === void 0) return false;
        await chrome.sidePanel.open({ windowId: win.id });
        return true;
      } catch {
        return false;
      }
    },
    start: () => ({ view: new URLSearchParams(location.search).get("view") === "full" ? "full" : "panel", route: location.hash.slice(1) || "home" }),
    routeChanged: (route) => history.replaceState(null, "", `#${route}`),
    onChanged: (listener) => chrome.storage.onChanged.addListener(listener),
    async activeMrUrl() {
      const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }).catch(() => []);
      return tab?.url ?? null;
    },
    onActiveMr(listener) {
      chrome.tabs.onActivated.addListener(listener);
      chrome.tabs.onUpdated.addListener((_id, change) => {
        if (change.url || change.status === "complete") listener();
      });
    },
    onGo: () => void 0,
    copy: (text) => navigator.clipboard.writeText(text),
    confirm: async (question) => confirm(question),
    claude: async (message) => await chrome.runtime.sendMessage(message) ?? { ok: false, error: "not_connected" },
    allowAddress: (pattern) => chrome.permissions.request({ origins: [pattern] })
  };
  var host = chromeHost;
  function setHost(next) {
    host = next;
  }
  var send = (message) => host.send(message);
  var openInGitLab = (url) => host.openInGitLab(url);
  var openFullView = (screen2 = "home") => host.openFullView(screen2);
  var viewStart = () => host.start();
  var routeChanged = (route) => host.routeChanged(route);
  var onChanged = (listener) => host.onChanged(listener);
  var activeMrUrl = () => host.activeMrUrl();
  var onActiveMr = (listener) => host.onActiveMr(listener);
  var onGo = (listener) => host.onGo(listener);
  var copyText = (text) => host.copy(text);
  var confirmIt = (question) => host.confirm(question);
  var claude = (message) => host.claude(message);
  var allowAddress = (pattern) => host.allowAddress(pattern);
  var askGitLabToken = (action) => host.gitlabToken ? host.gitlabToken(action) : Promise.resolve(null);

  // extension-next-2/src/vscode/webview/install.ts
  var api = acquireVsCodeApi();
  var page = document.documentElement;
  var waiting = /* @__PURE__ */ new Map();
  var listeners = { changed: [], branch: [], go: [] };
  var seq = 0;
  var tell = (message) => api.postMessage(message);
  var ask = (message) => new Promise((resolve) => {
    const id = seq += 1;
    waiting.set(id, resolve);
    tell({ ...message, id });
  });
  window.addEventListener("message", (event) => {
    const message = event.data;
    if (!message || typeof message !== "object") return;
    if (message.kind === "answer" || message.kind === "done") {
      const resolve = waiting.get(message.id);
      waiting.delete(message.id);
      resolve?.(message.kind === "answer" ? message.answer : message.value);
    } else if (message.kind === "changed") listeners.changed.forEach((l) => l());
    else if (message.kind === "branch") listeners.branch.forEach((l) => l());
    else if (message.kind === "go") listeners.go.forEach((l) => l(message.route));
  });
  var scheme = () => void (page.dataset.scheme = document.body.classList.contains("vscode-light") || document.body.classList.contains("vscode-high-contrast-light") ? "light" : "dark");
  scheme();
  new MutationObserver(scheme).observe(document.body, { attributes: true, attributeFilter: ["class"] });
  var host2 = {
    send: (message) => ask({ kind: "call", message }),
    openInGitLab: async (url) => tell({ kind: "open", url }),
    openFullView: async (screen2 = "home") => tell({ kind: "full", route: screen2 }),
    openSidePanel: () => ask({ kind: "panel" }),
    start: () => ({ view: page.dataset.view === "full" ? "full" : "panel", route: api.getState()?.route ?? page.dataset.route ?? "home" }),
    routeChanged: (route) => api.setState({ route }),
    onChanged: (listener) => void listeners.changed.push(listener),
    activeMrUrl: () => ask({ kind: "branch" }),
    onActiveMr: (listener) => void listeners.branch.push(listener),
    onGo: (listener) => void listeners.go.push(listener),
    async copy(text) {
      if (!await ask({ kind: "copy", text })) throw new Error("VS Code did not copy it.");
    },
    confirm: (question) => ask({ kind: "confirm", question }),
    // The Claude tab is Chrome's: in VS Code, Claude Code is beside Balto.
    claude: async () => ({ ok: false, error: "not_connected" }),
    allowAddress: async () => false,
    gitlabToken: (action) => ask({ kind: "token", action })
  };
  setHost(host2);

  // extension-next-2/src/claude/protocol.ts
  var SESSIONS_MAX = 8;
  var SECRET = /^[A-Za-z0-9_-]{1,200}$/;
  var LOOPBACK = /* @__PURE__ */ new Set(["127.0.0.1", "localhost"]);
  function parseCode(code) {
    let url;
    try {
      url = new URL(code.trim());
    } catch {
      return null;
    }
    const secret = url.hash.slice(1);
    if (url.protocol !== "http:" || !LOOPBACK.has(url.hostname) || url.username || url.password || url.pathname !== "/" || url.search || !SECRET.test(secret)) return null;
    return { base: url.origin, secret, pattern: `http://${url.hostname}/*` };
  }

  // extension-next-2/src/engine/tree.ts
  var STAGE_OF = { draft: "draft", automated_checks: "checks", needs_reviewer: "review", waiting_for_review: "review", with_author: "author", ready_to_merge: "ready" };
  var stageOf = (view) => view.draft ? "draft" : STAGE_OF[view.state] ?? null;

  // extension-next-2/src/words.ts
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

  // extension-next-2/src/ui/icons.ts
  var NS = "http://www.w3.org/2000/svg";
  var PATHS = {
    home: "M3 11l9-8 9 8M5 10v10h14V10",
    inbox: "M4 13l2-8h12l2 8M4 13v6h16v-6M4 13h5l1 2h4l1-2h5",
    calendar: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
    more: "M5 12h.01M12 12h.01M19 12h.01",
    chat: "M4 5h16v11H10l-5 4v-4H4zM8 9h8M8 12h5",
    external: "M14 4h6v6M20 4l-9 9M18 14v6H4V6h6",
    panel: "M3 5h18v14H3zM15 5v14",
    expand: "M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7",
    down: "M6 9l6 6 6-6",
    up: "M6 15l6-6 6 6",
    right: "M9 6l6 6-6 6",
    left: "M15 6l-6 6 6 6",
    hide: "M3 3l18 18M10 6.200A9 9 0 0 1 12 6c5 0 8.5 4 9.5 6a13 13 0 0 1-2.5 3.300M6.5 7.600A13 13 0 0 0 2.5 12c1 2 4.5 6 9.5 6 1.5 0 3-.4 4.2-1M10 10a3 3 0 0 0 4 4",
    eye: "M2.5 12c1-2 4.5-6 9.5-6s8.5 4 9.5 6c-1 2-4.5 6-9.5 6s-8.5-4-9.5-6zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
    clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2",
    alarm: "M12 5a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 9v4l2.5 2M4 5l3-3M20 5l-3-3",
    copy: "M9 9h11v11H9zM5 15H4V4h11v1",
    merge: "M6 6v12M6 8c0 5 4 6 9 6M17 12a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM6 2a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM6 18a2 2 0 1 0 0 4 2 2 0 0 0 0-4z",
    nobody: "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21c0-4 3-6 7-6 1.5 0 2.8.3 4 .8M17 10.500a2.5 2.5 0 1 1 3.5 2.300c-.7.4-1 .9-1 1.700M19.5 18.500h.01",
    pencil: "M4 20h4L19 9l-4-4L4 16zM13 7l4 4",
    half: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 3v18M12 7l5 2M12 12h8M12 17l5-2",
    draft: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z",
    tray: "M12 3v9M8 8l4 4 4-4M4 14v6h16v-6M4 14h5l1 2h4l1-2h5",
    flag: "M5 21V4M5 4h12l-2 4 2 4H5",
    swap: "M4 8h14M14 4l4 4-4 4M20 16H6M10 12l-4 4 4 4",
    check: "M5 12l5 5 9-10",
    list: "M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01",
    cross: "M6 6l12 12M18 6L6 18",
    people: "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21c0-4 3-6 7-6s7 2 7 6M16 3.500a4 4 0 0 1 0 7.500M18 15c2.5.5 4 2.3 4 6",
    folder: "M3 6h6l2 2h10v11H3z",
    doc: "M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h7",
    gear: "M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2",
    search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l5 5",
    undo: "M4 9h10a6 6 0 0 1 0 12h-4M4 9l4-4M4 9l4 4",
    wheel: "M12 3a9 9 0 1 0 9 9",
    bell: "M6 16V11a6 6 0 1 1 12 0v5l2 2H4zM10 21h4",
    plus: "M12 5v14M5 12h14",
    stop: "M7 7h10v10H7z",
    branch: "M6 3v12M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 9a9 9 0 0 1-9 9",
    send: "M12 19V5M5 12l7-7 7 7"
  };
  function icon(name, options = {}) {
    const size = options.size ?? 16;
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", String(size));
    svg.setAttribute("height", String(size));
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", name === "more" || name === "list" ? "2.6" : "2");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("class", `ic ic-${name}`);
    if (name === "draft") svg.setAttribute("stroke-dasharray", "3 3.5");
    if (options.label) {
      svg.setAttribute("role", "img");
      svg.setAttribute("aria-label", options.label);
    } else svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(NS, "path");
    path.setAttribute("d", PATHS[name]);
    svg.append(path);
    return svg;
  }

  // extension-next-2/src/ui/dom.ts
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
  function iconButton(name, label, attrs = {}) {
    return h("button", { type: "button", class: "icon", title: label, "aria-label": label, ...attrs }, icon(name));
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
  function pill(tone, iconName, words2, title) {
    return h("span", { class: `pillx ${tone}`, title: title ?? null }, iconName ? icon(iconName, { size: 12 }) : null, words2);
  }
  var STATE_PILL = {
    waiting_for_review: ["primary", "eye"],
    ready_to_merge: ["ok", "merge"],
    needs_reviewer: ["warn", "nobody"],
    with_author: ["neutral", "pencil"],
    automated_checks: ["neutral", "half"],
    draft: ["neutral", "draft"],
    merged: ["neutral", "merge"],
    closed: ["neutral", "cross"],
    awaiting_verification: ["neutral", "check"]
  };
  function statePill(view) {
    const state = view.draft ? "draft" : view.state;
    const [tone, iconName] = STATE_PILL[state] ?? ["neutral", "eye"];
    return pill(tone, iconName, STATE_WORDS[state] ?? state);
  }
  function movePill(view, me2) {
    if (view.state === "automated_checks" || view.draft) return null;
    if (view.onMe) return pill("solid", null, "Your move");
    const who = holderWords(view, me2);
    const first = view.holders[0];
    return h("span", { class: "pillx neutral" }, first && who !== "Nobody" ? avatar(first, "xs") : null, who);
  }
  function clockPill(view) {
    const tone = view.level === "late" ? "late" : view.level === "soon" ? "warn" : "ok";
    if (view.commitment) return pill(view.level === "ok" ? "primary" : tone, "flag", `by ${timeOfDay(view.commitment)}`, LEVEL_WORDS[view.level]);
    if (view.clock.kind === "left") return pill(tone, "clock", `${duration(view.clock.minutes)} left`, LEVEL_WORDS[view.level]);
    if (view.clock.kind === "late") return pill("late", "alarm", `${duration(view.clock.minutes)} late`, LEVEL_WORDS[view.level]);
    return null;
  }
  function gitlabLink(url, attrs, open, ...children) {
    return h(
      "a",
      {
        href: url,
        target: "_blank",
        rel: "noreferrer",
        ...attrs,
        onclick: (event) => {
          const e = event;
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
          e.preventDefault();
          open(url);
        }
      },
      ...children
    );
  }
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
  function agentTag(view) {
    return view.byAgent ? h("i", { class: "flag agent", title: "Opened by an agent: GitLab marks the account as a bot" }, "agent") : null;
  }
  function mount(root2, ...children) {
    const scrolls = /* @__PURE__ */ new Map();
    for (const el of root2.querySelectorAll("[data-scroll]")) scrolls.set(el.dataset.scroll ?? "", el.scrollTop);
    const active = root2.ownerDocument.activeElement;
    const fid = active instanceof HTMLElement && root2.contains(active) ? active.dataset.fid ?? null : null;
    const isField = (el) => el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
    const caret = isField(active) && fid ? [active.selectionStart, active.selectionEnd] : null;
    root2.replaceChildren(...children.filter((c) => c !== null));
    for (const el of root2.querySelectorAll("[data-scroll]")) {
      const top = scrolls.get(el.dataset.scroll ?? "");
      if (top) el.scrollTop = top;
    }
    if (!fid) return;
    const next = Array.from(root2.querySelectorAll("[data-fid]")).find((el) => el.dataset.fid === fid);
    if (!next) return;
    next.focus({ preventScroll: true });
    if (caret && isField(next)) {
      try {
        next.setSelectionRange(caret[0] ?? null, caret[1] ?? null);
      } catch {
      }
    }
  }
  function append(el, ...children) {
    for (const c of children) if (c !== null && c !== void 0 && c !== false) el.append(c);
    return el;
  }
  function applyTheme(theme) {
    if (!theme || theme === "system") delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = theme;
  }

  // extension-next-2/src/ui/menu.ts
  function menuView(id, items, a) {
    let n = 0;
    const entries = items.map((item) => {
      if (item === "sep") return h("div", { class: "menusep", role: "separator" });
      if ("heading" in item) return h("div", { class: "menuhead", role: "presentation" }, item.heading);
      const fid = `${id}:m${n}`;
      n += 1;
      if ("href" in item) {
        return gitlabLink(
          item.href,
          { class: "menuitem", role: "menuitem", tabindex: "-1", "data-fid": fid },
          (url) => {
            a.close();
            a.open(url);
          },
          h("span", { class: "grow" }, item.label),
          icon("external", { size: 12 })
        );
      }
      return h(
        "button",
        {
          type: "button",
          class: "menuitem",
          role: "menuitem",
          tabindex: "-1",
          "data-fid": fid,
          onclick: () => {
            a.close();
            item.run();
          }
        },
        item.label
      );
    });
    return h(
      "div",
      {
        class: "menu",
        role: "menu",
        "data-menu": id,
        onkeydown: (event) => {
          const e = event;
          const menu = e.currentTarget;
          const all = Array.from(menu.querySelectorAll('[role="menuitem"]'));
          const at = all.indexOf(menu.ownerDocument.activeElement);
          const go = (index) => all[(index + all.length) % all.length]?.focus();
          if (e.key === "ArrowDown") go(at + 1);
          else if (e.key === "ArrowUp") go(at - 1);
          else if (e.key === "Home") go(0);
          else if (e.key === "End") go(all.length - 1);
          else if (e.key === "Escape" || e.key === "Tab") {
            const button = Array.from(menu.ownerDocument.querySelectorAll("[data-menu-button]")).find((b) => b.dataset.menuButton === id);
            a.close();
            Array.from(menu.ownerDocument.querySelectorAll("[data-menu-button]")).find((b) => b.dataset.menuButton === id)?.focus();
            void button;
            if (e.key === "Tab") return;
          } else return;
          e.preventDefault();
          e.stopPropagation();
        }
      },
      ...entries
    );
  }
  function focusMenu(root2, id) {
    Array.from(root2.querySelectorAll("[data-menu]")).find((m) => m.dataset.menu === id)?.querySelector('[role="menuitem"]')?.focus();
  }

  // extension-next-2/src/ui/host.ts
  var WORDS = {
    chrome: { app: "Chrome", here: "this browser" },
    vscode: { app: "VS Code", here: "this VS Code" }
  };
  var appName = (s) => WORDS[s.host].app;
  var here = (s) => WORDS[s.host].here;
  var keptHere = (s) => `Kept in ${here(s)}`;
  var savedHere = (s) => `Saved in ${here(s)}`;
  var inVsCode = (s) => s.host === "vscode";

  // extension-next-2/src/ui/app/agreement.ts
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
      h("p", { class: "small muted", style: "margin-top:6px" }, `The preview against the last 30 days needs the history of finished reviews. Balto in ${appName(s)} does not read it yet.`)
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
      a.act({ type: "settings", own }, keptHere(s));
    };
    return h(
      "div",
      { class: "stack" },
      h("h2", {}, "My way of working"),
      h("p", { class: "muted" }, `Only my merge requests: these values are kept in ${here(s)}. When you join a team, its working agreement replaces them.`),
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

  // extension-next-2/src/ui/app/claude.ts
  var EMPTY_CLAUDE = { link: null, selected: null, events: [], next: 0, draft: "", busy: false, error: null };
  var CLAUDE_MENU = "claude-menu";
  var WORDS2 = {
    unreachable: "VS Code does not answer. Is the workspace open in VS Code, and is Claude Code still shared there? If VS Code gave the port another number, connect with a new code.",
    code_invalid: "VS Code refuses the code. A newer code replaced it, or the sharing was stopped there. Connect with a new code.",
    not_bridge: "Something else answers at this address, not Balto in VS Code.",
    not_from_balto: "VS Code refused the request.",
    busy: "Claude is still working on the last prompt.",
    too_long: "The prompt is too long.",
    empty: "Write a prompt first.",
    not_found: "Balto in VS Code is older than this Balto and cannot do this yet.",
    no_conversation: "This conversation is not there any more, or nothing was asked in it yet.",
    no_claude_panel: "The Claude Code extension is not installed in that VS Code window.",
    too_many: `There are ${SESSIONS_MAX} conversations already. Close one to start another.`,
    bridge_old: "Balto in VS Code is older than this Balto and has to be updated. Update Balto in that VS Code window, then try again.",
    not_connected: "Not connected to VS Code.",
    not_a_code: "This is not a connection code. Copy it again in VS Code: it starts with http://127.0.0.1.",
    not_allowed: "Chrome was not allowed to reach this computer's own address, so Balto cannot reach VS Code.",
    off: "The Claude tab is turned off. Turn it on in Settings."
  };
  var sessionsOf = (c) => c.link?.state === "connected" ? c.link.sessions : [];
  var openOf = (c) => c.link?.state === "connected" ? c.link.open : [];
  var shownSession = (c) => sessionsOf(c).find((s) => s.id === c.selected) ?? null;
  var shownOpen = (c) => openOf(c).find((s) => s.id === c.selected) ?? null;
  function selectSession(c, id) {
    return id === c.selected ? c : { ...c, selected: id, events: [], next: 0, error: null };
  }
  function applySessions(c, sessions, open) {
    if (c.link?.state !== "connected") return c;
    const held = { ...c, link: { ...c.link, sessions, open: open ?? c.link.open } };
    const there = sessions.some((s) => s.id === c.selected) || held.link.open.some((s) => s.id === c.selected);
    return there ? held : { ...held, selected: sessions[0]?.id ?? null, events: [], next: 0 };
  }
  function applyEvents(c, session, e) {
    const listed = applySessions(c, e.sessions, e.open);
    if (session !== c.selected || listed.selected !== session) return listed;
    if (e.next < c.next) return { ...listed, events: [], next: 0 };
    const held = c.events.filter((event) => event.n >= e.first);
    const last = held[held.length - 1]?.n ?? -1;
    return { ...listed, events: [...held, ...e.events.filter((event) => event.n > last)], next: e.next };
  }
  function applyTranscript(c, session, t) {
    const listed = applySessions(c, t.sessions, t.open);
    if (session !== c.selected || listed.selected !== session) return listed;
    return { ...listed, events: t.events, next: t.events.length };
  }
  function words(text) {
    const block = h("div", { class: "cl-text" });
    text.split("```").forEach((part, i) => {
      if (i % 2 === 1) append(block, h("pre", {}, part.replace(/^[^\n]*\n/, "")));
      else if (part.trim()) append(block, h("p", {}, part.trim()));
    });
    return block;
  }
  var working = () => h("p", { class: "cl-working", role: "status" }, h("span", { class: "cl-star", "aria-hidden": "true" }, "\u273B"), " Claude is working\u2026");
  function log(c) {
    const root2 = h("div", { id: "claude-log", class: "claude-log", role: "log", "aria-label": "The conversation with Claude Code" });
    let text = "";
    const flush = () => {
      if (text) append(root2, words(text));
      text = "";
    };
    let denied = false;
    for (const event of c.events) {
      if (event.kind === "text") {
        text += event.text;
        continue;
      }
      flush();
      if (event.kind === "prompt") append(root2, h("div", { class: "cl-prompt", "aria-label": "You" }, h("p", {}, event.text)));
      else if (event.kind === "tool") append(root2, h("p", { class: "cl-tool" }, h("b", {}, event.name), event.about ? h("code", {}, event.about) : null));
      else if (event.kind === "denied") {
        denied = true;
        append(root2, h("p", { class: "cl-denied small" }, `Not allowed: ${[event.name, event.about].filter(Boolean).join(" ")}`));
      } else if (event.outcome === "failed") append(root2, h("p", { class: "cl-failed error" }, `Claude Code failed: ${event.error ?? "no reason given"}`));
      else if (event.outcome === "stopped") append(root2, h("p", { class: "cl-stopped small muted" }, "Stopped."));
    }
    flush();
    if (denied) append(root2, h("p", { class: "cl-hint small muted" }, "What Claude Code may do without asking is set in Claude Code's own settings in the workspace. Balto changes none of it."));
    const open = shownOpen(c);
    if (c.events.length === 0) append(root2, h("p", { class: "cl-empty muted" }, open ? "Nothing to show of this session yet." : "Nothing yet. Ask Claude Code about the workspace, or ask it to do something there."));
    if (shownSession(c)?.running || open?.running) append(root2, working());
    return root2;
  }
  var UNTITLED = "New conversation";
  var WHERE = { vscode: "VS Code", terminal: "Terminal", other: "Claude Code" };
  var projectWords = (p) => p.branch ? `${p.name} \u2387 ${p.branch}` : p.name;
  var workingWord = (running) => running ? " \xB7 working" : "";
  function switcher(c, a) {
    const sessions = sessionsOf(c);
    const open = openOf(c);
    const shown = shownSession(c) ?? shownOpen(c);
    const option = (id, label) => h("option", { value: id, selected: id === c.selected }, label);
    const groups = [];
    if (sessions.length > 0 || !shown) {
      groups.push(
        h(
          "optgroup",
          { label: "In Balto" },
          ...sessions.map((s) => option(s.id, `${s.title || UNTITLED}${workingWord(s.running)}`)),
          // With nothing shown, the prompt starts a conversation: the switcher says so.
          shown ? null : option("", UNTITLED)
        )
      );
    }
    const byProject = /* @__PURE__ */ new Map();
    for (const s of open) {
      const key = s.project ? projectWords(s.project) : "Other folders";
      byProject.set(key, [...byProject.get(key) ?? [], s]);
    }
    for (const [label, list2] of byProject) groups.push(h("optgroup", { label }, ...list2.map((s) => option(s.id, `${s.title || UNTITLED} \xB7 ${WHERE[s.where]}${workingWord(s.running)}`))));
    const name = shown?.title || UNTITLED;
    const running = shown?.running === true;
    return h(
      "label",
      { class: `cc-chip cc-switch${running ? " working" : ""}`, title: `${name}${running ? ": Claude is working" : ""}. Switch to another conversation or session.` },
      running ? icon("wheel", { size: 12 }) : icon("chat", { size: 12 }),
      h("span", { class: "cc-switch-name" }, name),
      icon("down", { size: 12 }),
      h(
        "select",
        {
          "aria-label": "Conversation",
          "data-fid": "claude-switch",
          onchange: (e) => {
            const id = e.target.value;
            if (id) a.claudeSelect(id);
          }
        },
        ...groups
      )
    );
  }
  function projectChip(c) {
    const link = c.link;
    if (link?.state !== "connected") return null;
    const project = shownOpen(c)?.project ?? shownSession(c)?.project ?? link.project;
    const name = project?.name ?? link.workspace;
    if (!name) return null;
    return h(
      "span",
      { class: "cc-project", "data-fid": "claude-project", title: project?.branch ? `Git repository ${name}, branch ${project.branch}` : `Folder ${name}` },
      icon("folder", { size: 12 }),
      h("span", { class: "cc-project-name" }, name),
      project?.branch ? h("span", { class: "cc-branch" }, icon("branch", { size: 12 }), project.branch) : null
    );
  }
  function menuItems(c, a) {
    const shown = shownSession(c);
    const items = [{ label: UNTITLED, run: () => a.claudeNew() }];
    if (shown && shown.next > 0) items.push({ label: "Open in VS Code", run: () => a.claudeOpen() });
    if (shown) items.push({ label: "Close conversation", run: () => a.claudeClose(shown.id) });
    if (c.link?.state === "connected") items.push("sep", { label: "Disconnect", run: () => a.claudeDisconnect() });
    return items;
  }
  function bar(c, ui2, a) {
    const running = shownSession(c)?.running === true;
    const menuOpen = ui2.menu === CLAUDE_MENU;
    const link = c.link;
    return h(
      "div",
      { id: "claude-bar", class: "cc-bar" },
      h("div", { class: "cc-bar-start" }, switcher(c, a), projectChip(c)),
      h(
        "div",
        { class: "cc-bar-end" },
        h(
          "div",
          { class: "cc-menu-at" },
          iconButton("more", "Conversation actions", { class: "icon cc-icon", "aria-haspopup": "menu", "aria-expanded": String(menuOpen), "data-fid": "claude-more", "data-menu-button": CLAUDE_MENU, title: link?.state === "connected" ? `Conversation actions. Connected to ${link.address}` : "Conversation actions", onclick: () => a.menu(menuOpen ? null : CLAUDE_MENU) }),
          menuOpen ? menuView(CLAUDE_MENU, menuItems(c, a), { open: () => void 0, close: () => a.menu(null) }) : null
        ),
        running ? iconButton("stop", "Stop", { class: "cc-send stop", "data-fid": "claude-stop", title: "Stop. Claude goes on when this panel is closed, until you stop it.", onclick: () => a.claudeStop() }) : iconButton("send", "Send", { class: "cc-send", disabled: c.busy, "data-fid": "claude-send", title: "Send. Enter sends, Shift with Enter is a new line.", onclick: () => a.claudeSend() })
      )
    );
  }
  function notice(c) {
    const open = shownOpen(c);
    if (!open) return null;
    return h("p", { id: "claude-notice", class: "cc-notice" }, h("b", {}, `Open in ${WHERE[open.where]}`), " \xB7 what you send continues it here as a copy; the session there is left as it is.");
  }
  function claudeParts(_s, ui2, a) {
    return { log: log(ui2.claude), bar: bar(ui2.claude, ui2, a), notice: notice(ui2.claude) ?? h("p", { id: "claude-notice", hidden: true }) };
  }
  function connectPanel(c, a) {
    const connect = (from) => {
      const code = from.closest(".btnrow")?.querySelector("input")?.value.trim() ?? "";
      if (code) a.claudeConnect(code);
    };
    return h(
      "div",
      { class: "panel", "aria-label": "Connect to VS Code" },
      h("h3", {}, "Connect to VS Code"),
      h("p", {}, "Send prompts to Claude Code in your workspace, for example in a dev container, and read its answers here. Claude Code runs there, with its own settings and its own sign-in."),
      h("ol", { class: "steps" }, h("li", {}, "In VS Code, in the window of the workspace, run the command ", h("b", {}, "Balto: Connect Chrome to Claude Code"), ". It copies a connection code."), h("li", {}, "Paste the code here.")),
      h(
        "div",
        { class: "btnrow", style: "margin-top:8px" },
        h("input", { class: "field", type: "password", name: "code", placeholder: "http://127.0.0.1:\u2026", autocomplete: "off", "aria-label": "Connection code", "data-fid": "claude-code", onkeydown: (e) => e.key === "Enter" ? connect(e.target) : void 0 }),
        h("button", { class: "btn primary", style: "flex:none", disabled: c.busy, "data-fid": "claude-connect", onclick: (e) => connect(e.target) }, "Connect")
      ),
      h("p", { class: "small muted", style: "margin-top:8px" }, "Chrome asks once to allow 127.0.0.1: that is this computer. The code is kept in this browser; nothing of a conversation is.")
    );
  }
  function claudeScreen(s, ui2, a) {
    const c = ui2.claude;
    const link = c.link;
    const error = c.error ? h("p", { class: "error", role: "alert" }, WORDS2[c.error]) : null;
    if (!link) return h("div", { class: "stack claude" }, h("h2", {}, "Claude"), h("div", { class: "skeleton" }));
    if (link.state === "none") return append(h("div", { class: "stack claude" }, h("h2", {}, "Claude")), connectPanel(c, a), error);
    if (link.state === "lost") {
      const said = link.reason === "unreachable" ? WORDS2.unreachable.replace("VS Code does not answer.", `VS Code does not answer at ${link.address}.`) : WORDS2[link.reason];
      return append(
        h("div", { class: "stack claude" }, h("h2", {}, "Claude")),
        h("p", { class: "banner late", role: "alert" }, said),
        h("div", { class: "btnrow" }, h("button", { class: "btn primary", style: "flex:none", disabled: c.busy, "data-fid": "claude-retry", onclick: () => a.claudeRetry() }, "Try again"), h("button", { class: "btn", style: "flex:none", "data-fid": "claude-disconnect", onclick: () => a.claudeDisconnect() }, "Connect with a new code"))
      );
    }
    const parts = claudeParts(s, ui2, a);
    const open = shownOpen(c);
    const field2 = h(
      "textarea",
      {
        class: "cc-input",
        name: "prompt",
        rows: 2,
        placeholder: open ? "Continue this session here\u2026" : "Ask Claude Code\u2026",
        "aria-label": "Prompt for Claude Code",
        "data-fid": "claude-prompt",
        oninput: (e) => a.claudeDraft(e.target.value),
        onkeydown: (e) => {
          const key = e;
          if (key.key !== "Enter" || key.shiftKey || key.isComposing) return;
          key.preventDefault();
          a.claudeSend();
        }
      },
      c.draft
    );
    return append(h("div", { class: "stack claude connected" }), parts.log, h("div", { class: "cc-composer" }, parts.notice, field2, parts.bar), error);
  }

  // extension-next-2/src/engine/queue.ts
  var PRESSING = ["none", "ok", "soon", "late"];
  var left = (v) => v.clock.kind === "late" ? -v.clock.minutes : v.clock.kind === "left" ? v.clock.minutes : Number.MAX_SAFE_INTEGER;
  function byPressing(a, b) {
    const level = (v) => v.level === "late" ? 0 : v.level === "soon" ? 1 : 2;
    return level(a) - level(b) || Number(b.urgent) - Number(a.urgent) || left(a) - left(b) || b.heldMinutes - a.heldMinutes || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
  }
  function byTicket(views2, jiraBase) {
    const items = [];
    const known = /* @__PURE__ */ new Map();
    for (const view of views2) {
      const found = view.ticket ? known.get(view.ticket) : void 0;
      if (found) {
        found.views.push(view);
        if (PRESSING.indexOf(view.level) > PRESSING.indexOf(found.level)) found.level = view.level;
        continue;
      }
      const item = { id: view.ticket ?? view.key, ticket: view.ticket, url: ticketLink(view.ticket, jiraBase), views: [view], level: view.level };
      items.push(item);
      if (view.ticket) known.set(view.ticket, item);
    }
    return items;
  }

  // extension-next-2/src/ui/life.ts
  var STAGE_WORDS = { draft: "Draft", checks: "Pipeline", review: "Review", author: "Author", ready: "Ready" };
  var STAGE_HINT = { draft: "Draft: no clock runs", checks: "The pipeline holds it", review: "With the reviewers, or waiting for one to be set", author: "Back with its author", ready: "Approved: ready to merge" };
  var whereWords = (steps) => steps.filter((s) => s.count > 0).map((s) => `${s.count} in ${STAGE_WORDS[s.stage]}`).join(", ") || "no open MR";
  function lifeView(steps, label, o) {
    return h(
      "ol",
      { class: o.pick ? "life pickable" : "life", "aria-label": label },
      ...steps.map((step) => {
        const at = step.at === "behind" && o.ticks === false ? "ahead" : step.at;
        const hint = o.counts && step.count > 0 ? `${step.count} ${step.count === 1 ? "MR" : "MRs"} \xB7 ${STAGE_HINT[step.stage]}` : STAGE_HINT[step.stage];
        const picked = o.pick !== void 0 && o.selected === step.stage;
        const parts = [
          h(
            "span",
            { class: `stepdot lvl-${step.level}` },
            at === "now" ? h("span", { class: "wheel" }, icon("wheel", { size: 22 })) : null,
            at === "behind" ? icon("check", { size: 10 }) : null,
            at === "now" && o.counts ? h("span", { class: "stepcount" }, String(step.count)) : null
          ),
          h("span", { class: "steplabel" }, STAGE_WORDS[step.stage])
        ];
        const pick = o.pick;
        return h(
          "li",
          { class: picked ? `step ${at} picked` : `step ${at}`, "aria-current": at === "now" && !o.counts ? "step" : null, title: hint },
          ...pick ? [h("button", { type: "button", class: "stepbtn", "aria-pressed": String(picked), "aria-label": `${STAGE_WORDS[step.stage]}: ${step.count} ${step.count === 1 ? "MR" : "MRs"}`, "data-fid": `stage-${step.stage}`, disabled: step.count === 0 && !picked, onclick: () => pick(step.stage) }, ...parts)] : parts
        );
      })
    );
  }

  // extension-next-2/src/ui/row.ts
  var rowId = (list2, key) => `${list2}|${key}`;
  function nextAction(v, ctx, a, id, long = false) {
    const next = v.suggestion ? firstName(v.suggestion.name) : null;
    const cls = `btn sm primary${long ? " full" : ""}`;
    if (v.actions.includes("review")) return gitlabLink(v.links.changes, { class: `${cls} gitlab-mark`, "data-fid": `${id}:next` }, a.open, long ? "Review in GitLab" : "Review");
    if (v.actions.includes("answer")) return gitlabLink(v.links.overview, { class: `${cls} gitlab-mark`, "data-fid": `${id}:next` }, a.open, long ? "Answer the review in GitLab" : "Answer");
    if (v.actions.includes("take")) return h("button", { class: `${cls} gitlab-mark`, "data-fid": `${id}:next`, disabled: ctx.busy, onclick: () => a.act({ type: "act", act: "take", key: v.key, username: ctx.me }, `You are the reviewer of !${v.iid} in GitLab now`) }, long ? "Take it in GitLab" : "Take it");
    if (v.actions.includes("set_reviewer") && v.suggestion) {
      const who = v.suggestion.username;
      return h("button", { class: `${cls} gitlab-mark`, "data-fid": `${id}:next`, disabled: ctx.busy, onclick: () => a.act({ type: "act", act: "set_reviewer", key: v.key, username: who }, `${next} is the reviewer of !${v.iid} in GitLab now`) }, long ? `Set ${next} as reviewer in GitLab` : `Set ${next} as reviewer`);
    }
    if (v.actions.includes("reassign")) return h("button", { class: `${cls} gitlab-mark`, "data-fid": `${id}:next`, disabled: ctx.busy, onclick: () => a.inSidePanel ? a.inSidePanel(v.key) : a.sheet(v.key, "reassign") }, next ? `Reassign to ${next}\u2026` : "Reassign\u2026");
    return null;
  }
  function menuItems2(v, ctx, a) {
    const items = [{ heading: "In GitLab" }, { label: "Overview", href: v.links.overview }, { label: "Changes", href: v.links.changes }];
    if (v.links.pipeline) items.push({ label: "Pipeline", href: v.links.pipeline });
    if (v.links.ticket && v.ticket) items.push({ label: `${v.ticket} in Jira`, href: v.links.ticket });
    items.push({ label: `${v.projectPath}: all MRs`, href: v.links.projectMrs });
    items.push("sep", { label: "Copy link", run: () => a.copy(v.links.overview, "Copied the link") }, { label: "Copy reference", run: () => a.copy(`${v.projectPath}!${v.iid}`, "Copied the reference") });
    const own = [];
    const sheet = (name) => () => a.inSidePanel ? a.inSidePanel(v.key) : a.sheet(v.key, name);
    if (v.actions.includes("commit")) own.push({ label: "Commit to a time\u2026", run: sheet("commit") });
    if (v.actions.includes("cant_review")) own.push({ label: "Can't review\u2026", run: sheet("cant") });
    if (v.actions.includes("reassign")) own.push({ label: "Reassign\u2026", run: sheet("reassign") });
    if (v.actions.includes("set_reviewer") && ctx.team) own.push({ label: "Choose the reviewer\u2026", run: sheet("someone") });
    if (v.actions.includes("snooze")) {
      if (v.snoozedUntil) own.push({ label: "Wake now", run: () => a.snooze(v, null) });
      else if (ctx.snoozeUntil) own.push({ label: `Snooze until ${dayAndTime(ctx.snoozeUntil)}`, run: () => a.snooze(v, ctx.snoozeUntil) });
    }
    if (v.actions.includes("dismiss")) own.push({ label: "Dismiss", run: () => a.dismiss(v) });
    if (v.actions.includes("restore")) own.push({ label: "Restore", run: () => a.restore(v) });
    if (own.length > 0) items.push("sep", ...own);
    return items;
  }
  function details(v, ctx, a, id) {
    const next = v.suggestion;
    const why = v.state === "needs_reviewer" ? next ? `${firstName(next.name)} is next: ${next.today} ${next.today === 1 ? "review" : "reviews"} today, ${next.week} this week.` : "Nobody holds it." : v.state === "with_author" && v.role === "author" ? "When you are done, re-request the review in GitLab's Reviewers list." : v.actions.includes("reassign") ? `${holderWords(v, ctx.me)} ${v.holders.length > 1 ? "have" : "has"} not answered. You can reassign the review.` : null;
    const holder = v.onMe ? "You hold it" : `${holderWords(v, ctx.me)} ${v.holders.length > 1 ? "hold" : "holds"} it`;
    const second = [];
    if (v.actions.includes("commit")) second.push(h("button", { class: "btn sm", "data-fid": `${id}:commit`, onclick: () => a.sheet(v.key, "commit") }, "Commit to a time"));
    if (v.actions.includes("cant_review")) second.push(h("button", { class: "btn sm", "data-fid": `${id}:cant`, onclick: () => a.sheet(v.key, "cant") }, "Can't review"));
    if (v.actions.includes("reassign")) second.push(h("button", { class: "btn sm", "data-fid": `${id}:choose`, onclick: () => a.sheet(v.key, "reassign") }, "Choose who reviews"));
    if (v.actions.includes("set_reviewer") && ctx.team) second.push(h("button", { class: "btn sm", "data-fid": `${id}:someone`, onclick: () => a.sheet(v.key, "someone") }, "Someone else"));
    const hide = [];
    if (v.actions.includes("snooze") && !v.snoozedUntil && ctx.snoozeUntil) hide.push(h("button", { class: "link", "data-fid": `${id}:snooze`, onclick: () => a.snooze(v, ctx.snoozeUntil) }, `Snooze until ${dayAndTime(ctx.snoozeUntil)}`));
    if (v.actions.includes("dismiss")) hide.push(h("button", { class: "link", "data-fid": `${id}:dismiss2`, onclick: () => a.dismiss(v) }, "Dismiss"));
    const shortcut = (label, url, part) => url ? gitlabLink(url, { class: "link", "data-fid": `${id}:l-${part}` }, a.open, label) : null;
    const facts = [v.heldMinutes > 0 ? `Held for ${duration(v.heldMinutes)} of working time` : null, `Round ${v.round}`, `changed in GitLab ${ago(v.readAt, ctx.now)}`].filter(Boolean).join(" \xB7 ");
    const long = nextAction(v, ctx, a, `${id}:d`, true);
    return h(
      "div",
      { class: "rowdetails", role: "group", "aria-label": `Details of !${v.iid}` },
      h("p", { class: "dline" }, h("b", {}, holder), h("span", { class: "muted" }, ` \xB7 ${STATE_WORDS[v.state] ?? v.state}`), v.urgent ? h("i", { class: "flag" }, "urgent") : null),
      why ? h("p", { class: "small" }, why) : null,
      long && (v.actions.includes("take") || v.actions.includes("set_reviewer")) ? long : null,
      second.length > 0 ? h("div", { class: "btnrow" }, ...second) : null,
      h("p", { class: "small shortcuts" }, h("span", { class: "muted gitlab-mark" }, "In GitLab"), shortcut("Overview", v.links.overview, "overview"), shortcut("Changes", v.links.changes, "changes"), shortcut("Pipeline", v.links.pipeline, "pipeline"), v.ticket ? shortcut(v.ticket, v.links.ticket, "ticket") : null),
      hide.length > 0 ? h("p", { class: "small shortcuts" }, ...hide) : null,
      h("p", { class: "small muted" }, `${metaLine(v)} \xB7 ${facts}.`)
    );
  }
  function mrRow(v, ctx, a, options) {
    const id = rowId(options.list, v.key);
    const who = v.role === "reviewer" ? v.author : v.holders[0] ?? null;
    const open = options.variant !== "popup" && ctx.openKey === v.key;
    const menuOpen = ctx.menu === id;
    const title = gitlabLink(v.links.overview, { class: "rowlink rowtitle", "data-fid": `${id}:title`, title: "Open in GitLab" }, a.open, h("b", {}, `!${v.iid} `), v.title);
    const pipeline = v.pipeline === "failed" && v.links.pipeline ? gitlabLink(v.links.pipeline, { class: "pillx late", title: "Pipeline failed: open it in GitLab", "data-fid": `${id}:pipe` }, a.open, icon("cross", { size: 12 }), "Pipeline") : v.pipeline === "success" ? h("span", { class: "pipe", title: "Pipeline passed" }, icon("check", { size: 12, label: "Pipeline passed" })) : null;
    const foot = options.pills ? [statePill(v), movePill(v, ctx.me), clockPill(v)] : [chip(v)];
    foot.push(agentTag(v), pipeline, v.urgent ? h("i", { class: "flag" }, "urgent") : null, v.returned ? h("i", { class: "flag back" }, "Back: asked again") : null, ctx.onTabKey === v.key ? h("i", { class: "flag" }, ctx.onTabWords ?? "open in this tab") : null);
    const bar2 = h(
      "span",
      { class: "rowbar" },
      nextAction(v, ctx, a, id),
      h("span", { class: "grow" }),
      options.variant !== "popup" ? iconButton(open ? "up" : "down", open ? `Hide the details of !${v.iid}` : `Details of !${v.iid}`, { "aria-expanded": String(open), "data-fid": `${id}:details`, onclick: () => a.toggle(v.key) }) : null,
      iconButton("more", `More for !${v.iid}`, { "aria-haspopup": "menu", "aria-expanded": String(menuOpen), "data-fid": `${id}:more`, "data-menu-button": id, onclick: () => a.menu(menuOpen ? null : id) }),
      v.actions.includes("dismiss") ? iconButton("hide", "Dismiss: hide from my lists", { class: "icon quiet", "data-fid": `${id}:dismiss`, onclick: () => a.dismiss(v) }) : null
    );
    return h(
      "div",
      { class: `row lvl-${v.level} ${open ? "open" : ""} ${options.dim ? "dimrow" : ""} ${options.variant}`, role: "listitem", "data-row": v.key, "data-rowid": id },
      avatar(v.state === "needs_reviewer" ? null : who),
      h(
        "div",
        { class: "rowtext" },
        options.header ?? null,
        title,
        h("span", { class: "small muted" }, options.showHolder ? `${holderWords(v, ctx.me)} \xB7 ${v.projectPath}` : metaLine(v)),
        h("div", { class: "rowline" }, h("span", { class: "rowfoot" }, ...foot), bar2),
        menuOpen ? menuView(id, menuItems2(v, ctx, a), { open: a.open, close: () => a.menu(null) }) : null,
        options.footer ?? null,
        open ? details(v, ctx, a, id) : null
      )
    );
  }
  function hiddenRow(v, ctx, a, list2) {
    const id = rowId(list2, v.key);
    const holder = v.onMe ? "You hold it" : `${holderWords(v, ctx.me)} ${v.holders.length > 1 ? "hold" : "holds"} it`;
    const back = list2 === "dismissed" ? h("button", { class: "btn sm", "data-fid": `${id}:restore`, disabled: ctx.busy, onclick: () => a.restore(v) }, "Restore") : h("button", { class: "btn sm", "data-fid": `${id}:wake`, disabled: ctx.busy, onclick: () => a.snooze(v, null) }, "Wake now");
    return h(
      "div",
      { class: "row dimrow", role: "listitem", "data-row": v.key, "data-rowid": id },
      avatar(v.state === "needs_reviewer" ? null : v.role === "reviewer" ? v.author : v.holders[0] ?? null),
      h(
        "div",
        { class: "rowtext" },
        gitlabLink(v.links.overview, { class: "rowlink rowtitle", "data-fid": `${id}:title`, title: "Open in GitLab" }, a.open, h("b", {}, `!${v.iid} `), v.title),
        h("span", { class: "small muted" }, `${holder} \xB7 ${STATE_WORDS[v.state] ?? v.state} \xB7 ${v.projectPath}`),
        h("div", { class: "rowline" }, h("span", { class: "rowfoot small muted" }, list2 === "dismissed" ? `Dismissed ${ago(v.dismissedAt, ctx.now)}` : `until ${dayAndTime(v.snoozedUntil ?? ctx.now)}`), h("span", { class: "rowbar" }, h("span", { class: "grow" }), back))
      )
    );
  }

  // extension-next-2/src/ui/app/home.ts
  var FILTER_FROM = 7;
  function rowContext(s, ui2) {
    return { me: s.me?.username ?? "", now: s.now, team: s.mode === "team", busy: ui2.busy !== null, snoozeUntil: s.commitChoices[s.commitChoices.length - 1]?.by ?? null, openKey: ui2.openKey, menu: ui2.menu, onTabKey: ui2.view === "panel" ? ui2.onTabKey : null, ...inVsCode(s) ? { onTabWords: "your branch" } : {} };
  }
  function matches(v, filter) {
    const words2 = filter.toLowerCase().split(/\s+/).filter(Boolean);
    if (words2.length === 0) return true;
    const text = `!${v.iid} ${v.title} ${v.projectPath} ${v.author.name} ${v.author.username} ${v.ticket ?? ""} ${v.sourceBranch}`.toLowerCase();
    return words2.every((w) => text.includes(w));
  }
  function readLine(s, a) {
    return h("p", { class: "small muted", style: "margin-top:12px" }, `Read from ${hostOf(s.base)} ${ago(s.readAt, s.now)} \xB7 `, h("button", { class: "link", "data-fid": "refresh", onclick: a.refresh }, "Refresh"), " \xB7 ", h("button", { class: "link", "data-fid": "keys", onclick: () => a.keys(true) }, "Keys"));
  }
  var CAP = 7;
  var SCOPE = { waiting: "needs", mine: "mine", team: "team" };
  var SCOPE_WORDS = { waiting: "Needs me", mine: "Mine", team: "Team" };
  var scopeWords = (s, tab) => tab === "team" && s.mode !== "team" ? "Open MRs" : SCOPE_WORDS[tab];
  function scopeViews(s, tab) {
    if (tab === "waiting") return s.queue.decisions;
    if (tab === "mine") return s.mine;
    return [...s.waiting, ...s.mine, ...s.needsReviewer, ...s.team].sort(byPressing);
  }
  function ticketItem(item, name, ui2, a, ctx, row) {
    const id = `${name}|${item.id}`;
    const ticket = item.ticket ?? "";
    const n = item.views.length;
    const open = ui2.openTickets.includes(id) || ui2.filter !== "" || item.views.some((v) => v.key === ui2.openKey);
    const lead = item.views.find((v) => v.level === item.level) ?? item.views[0];
    const reviews = item.views.filter((v) => v.actions.includes("snooze") && !v.snoozedUntil).length;
    return h(
      "div",
      { class: `tix lvl-${item.level} ${open ? "open" : ""}`, role: "listitem", "data-ticket": item.id },
      h(
        "div",
        { class: "tixhead" },
        h("button", { type: "button", class: "tixbtn", "aria-expanded": String(open), "data-fid": `${id}:open`, onclick: () => a.ticket(id) }, icon(open ? "down" : "right"), h("b", {}, ticket), h("span", { class: "count" }, `${n} MRs`)),
        clockPill(lead),
        h("span", { class: "grow" }),
        item.url ? gitlabLink(item.url, { class: "icon quiet", title: `Open ${ticket} in Jira`, "aria-label": `Open ${ticket} in Jira`, "data-fid": `${id}:jira` }, a.openUrl, icon("external")) : null,
        reviews > 0 && ctx.snoozeUntil ? iconButton("clock", `Snooze ${ticket}: hide its ${reviews === 1 ? "review" : `${reviews} reviews`} until ${dayAndTime(ctx.snoozeUntil)}`, { class: "icon quiet", "data-fid": `${id}:snooze`, disabled: ctx.busy, onclick: () => a.ticketAct(item, "snooze") }) : null,
        item.views.some((v) => v.actions.includes("dismiss")) ? iconButton("hide", `Dismiss ${ticket}: hide its ${n} MRs from my lists`, { class: "icon quiet", "data-fid": `${id}:dismiss`, disabled: ctx.busy, onclick: () => a.ticketAct(item, "dismiss") }) : null
      ),
      open ? null : h("span", { class: "small muted tixhint" }, item.views.map((v) => `!${v.iid} ${v.title}`).join(" \xB7 ")),
      open ? h("div", { class: "tixrows", role: "list", "aria-label": `${name}: ${ticket}` }, ...item.views.map(row)) : null
    );
  }
  function list(s, ui2, a, name, views2, empty, options = {}) {
    if (views2.length === 0) return empty ? [h("p", { class: "banner" }, empty)] : [];
    const shown = views2.filter((v) => matches(v, ui2.filter));
    if (shown.length === 0) return [h("p", { class: "banner" }, `Nothing here matches "${ui2.filter}".`)];
    const ctx = rowContext(s, ui2);
    const items = byTicket(shown, s.jira.url);
    const at = items.findIndex((item) => item.views.some((v) => v.key === ui2.openKey));
    const visible = ui2.more.includes(name) || ui2.filter !== "" || at >= CAP ? items : items.slice(0, CAP);
    const rest = items.length - visible.length;
    const row = (v) => mrRow(v, ctx, a, { list: name, variant: "compact", showHolder: v.role === "author", pills: v.role !== "reviewer", ...options });
    return [
      h("div", { class: "card", role: "list", "aria-label": name }, ...visible.map((item) => item.views.length === 1 ? row(item.views[0]) : ticketItem(item, name, ui2, a, ctx, row))),
      rest > 0 ? h("button", { class: "link more", "data-fid": `more-${name}`, onclick: () => a.showMore(name) }, `Show ${rest} more`) : null
    ];
  }
  var ELSEWHERE = {
    draft: (n) => `${n} ${n === 1 ? "draft" : "drafts"}`,
    checks: (n) => `Pipeline holds ${n}`,
    review: (n) => `${n} in review`,
    author: (n) => `${n} with ${n === 1 ? "its author" : "authors"}`,
    ready: (n) => `${n} ready to merge`
  };
  function elsewhere(s, a) {
    const parts = s.queue.elsewhere.filter((step) => step.count > 0);
    if (parts.length === 0) return null;
    return h("section", { class: "elsewhere", "aria-label": "Not your move" }, h("h3", {}, "Not your move"), h("div", { class: "pillrow" }, ...parts.map((step) => h("button", { type: "button", class: "pillx neutral pick", "data-fid": `else-${step.stage}`, title: `List them: ${STAGE_WORDS[step.stage]}`, onclick: () => a.stage(step.stage, "team") }, ELSEWHERE[step.stage](step.count)))));
  }
  function decisions(s, ui2, a) {
    const all = s.queue.decisions;
    if (all.length === 0) return [h("p", { class: "banner" }, "Nothing is your move."), elsewhere(s, a)];
    const shown = all.filter((v) => matches(v, ui2.filter));
    if (shown.length === 0) return [h("p", { class: "banner" }, `Nothing here matches "${ui2.filter}".`)];
    const order = [...shown.filter((v) => !ui2.later.includes(v.key)), ...ui2.later.flatMap((key) => shown.filter((v) => v.key === key))];
    const next = order[0];
    const rest = order.slice(1);
    const ctx = rowContext(s, ui2);
    const later = rest.length > 0 ? h("p", { class: "small nextfoot" }, h("button", { class: "link", "data-fid": "later", title: "To the end of the queue, until you close this view. Key: N", onclick: () => a.later(next.key) }, "Later"), next.ticket ? h("span", { class: "muted" }, ` \xB7 ${next.ticket}`) : null) : null;
    return [
      h(
        "section",
        { class: `nextcard lvl-${next.level}`, "aria-label": "Your next decision" },
        h("div", { class: "sect" }, h("h2", {}, "Your next decision"), h("span", { class: "count" }, `1 of ${shown.length}`)),
        h("div", { class: "card", role: "list", "aria-label": "Your next decision" }, mrRow(next, ctx, a, { list: "Your next decision", variant: "compact", pills: next.role !== "reviewer", showHolder: next.role === "author", footer: later }))
      ),
      rest.length > 0 ? section2("Then", rest.length) : null,
      ...list(s, ui2, a, "Then", rest, ""),
      elsewhere(s, a)
    ];
  }
  function section2(title, count, level = "h3") {
    return h("div", { class: "sect" }, h(level, {}, title), h("span", { class: "count" }, String(count)));
  }
  function hidden(s, ui2, a, which) {
    const views2 = which === "snoozed" ? s.snoozed : s.dismissed;
    if (views2.length === 0 && (which === "snoozed" || !ui2.showDismissed)) return null;
    const open = which === "snoozed" ? ui2.showSnoozed : ui2.showDismissed;
    const title = which === "snoozed" ? "Snoozed" : "Dismissed";
    const ctx = rowContext(s, ui2);
    return h(
      "section",
      { class: "hidden-sect", "aria-label": title },
      h("button", { class: "disclosure", "aria-expanded": String(open), "data-fid": `sect-${which}`, onclick: () => a.section(which, !open) }, icon(open ? "down" : "right"), h("span", {}, title), h("span", { class: "count" }, String(views2.length))),
      open ? views2.length > 0 ? h("div", { class: "card", role: "list", "aria-label": title }, ...views2.map((v) => hiddenRow(v, ctx, a, which))) : h("p", { class: "small muted" }, "Nothing is dismissed.") : null
    );
  }
  function undoLine(ui2, a) {
    if (!ui2.undo) return null;
    return h(
      "div",
      { class: "undo", role: "status" },
      h("span", { class: "grow" }, ui2.undo.text),
      ui2.undo.handOffKey ? h("button", { class: "link", "data-fid": "undo-handoff", onclick: a.handOffInstead }, "Hand off instead") : null,
      h("button", { class: "btn sm", "data-fid": "undo", onclick: a.undo }, "Undo")
    );
  }
  var KEYS = [
    ["\u2193 \u2191 or J K", "Next and previous row"],
    ["Enter or O", "Open the MR in GitLab"],
    ["C", "Open its changes in GitLab"],
    ["\u2192 and \u2190", "Open and close the details"],
    ["M", 'The "More" menu'],
    ["S", "Snooze"],
    ["X", "Dismiss"],
    ["N", "Later: the next decision"],
    ["Z", "Undo the last Snooze or Dismiss"],
    ["/", "The filter"],
    ["?", "This list"]
  ];
  function keysHelp(a) {
    return h(
      "div",
      { class: "sheet-scrim", onclick: (e) => e.target === e.currentTarget && a.keys(false) },
      h("div", { class: "sheet", role: "dialog", "aria-label": "Keys" }, h("h3", {}, "Keys"), h("p", { class: "small muted" }, "They work while a row has the focus, never while you type."), h("dl", { class: "values" }, ...KEYS.flatMap(([key, does]) => [h("dt", {}, does), h("dd", {}, h("kbd", {}, key))])), h("button", { class: "btn", "data-fid": "keys-close", onclick: () => a.keys(false) }, "Close"))
    );
  }
  function filterField(s, ui2, a) {
    const longest = Math.max(s.queue.decisions.length, s.mine.length, s.needsReviewer.length + s.team.length);
    if (ui2.view === "panel" && longest <= FILTER_FROM && !ui2.filter) return null;
    return h("label", { class: "filter" }, icon("search"), h("input", { class: "field", type: "search", placeholder: "Filter: !131, title, project, author, ticket", "aria-label": "Filter the lists", value: ui2.filter, "data-fid": "filter", oninput: (e) => a.setFilter(e.target.value) }));
  }
  function home(s, ui2, a) {
    const root2 = h("div", { class: "stack" });
    if (s.failure?.kind === "reader_out_of_date") append(root2, h("p", { class: "banner" }, `Balto cannot read GitLab ${s.gitlabVersion ?? ""} fully: ${s.failure.detail} Nothing is guessed.`.replace("  ", " ")));
    if (s.unreachableSince) append(root2, h("p", { class: "banner late" }, `GitLab cannot be reached. Showing what was read ${ago(s.readAt, s.now)}.`));
    if (s.spaceFailure) append(root2, h("p", { class: "banner" }, `${s.spaceFailure} Showing only your MRs.`));
    if (s.offUntil) append(root2, h("p", { class: "small muted" }, `You are off until ${dayAndTime(s.offUntil)}. Clocks are paused.`));
    if (s.authorLimit) append(root2, h("p", { class: "banner", role: "status" }, h("b", {}, "Review before requesting more. "), `${s.authorLimit.open} of your MRs wait for review; your team agreed on at most ${s.authorLimit.limit}. `, ui2.view === "panel" ? h("button", { class: "link", onclick: () => a.tab("waiting") }, "See what waits on you") : null));
    const all = [...s.waiting, ...s.mine, ...s.needsReviewer, ...s.team, ...s.snoozed, ...s.dismissed];
    const onTab = ui2.onTabKey ? all.find((v) => v.key === ui2.onTabKey) : void 0;
    if (onTab && ui2.view === "panel" && ui2.openKey !== onTab.key) append(root2, h("p", { class: "banner" }, inVsCode(s) ? `Your branch is !${onTab.iid} \xB7 ` : `You are on !${onTab.iid} \xB7 `, h("button", { class: "link", "data-fid": "ontab", onclick: () => a.show(onTab.key) }, "Show it")));
    const needs = s.needsReviewer;
    const tabs = [["waiting", s.queue.decisions.length], ["mine", s.mine.length]];
    if (s.mode === "team") tabs.push(["team", s.waiting.length + s.mine.length + needs.length + s.team.length]);
    const tab = tabs.some(([k]) => k === ui2.tab) || ui2.tab === "team" && ui2.stage !== null ? ui2.tab : "waiting";
    const steps = s.queue.stages[SCOPE[tab]];
    append(
      root2,
      lifeView(steps, `${scopeWords(s, tab)}: ${whereWords(steps)}`, { counts: true, ticks: false, selected: ui2.stage, pick: (stage) => a.stage(ui2.stage === stage ? null : stage) }),
      h("div", { class: "seg", role: "tablist" }, ...tabs.map(([k, n]) => h("button", { role: "tab", "aria-selected": String(tab === k), "data-fid": `tab-${k}`, onclick: () => a.tab(k) }, `${SCOPE_WORDS[k]} ${n}`))),
      filterField(s, ui2, a)
    );
    if (ui2.stage) {
      const stage = ui2.stage;
      const views2 = scopeViews(s, tab).filter((v) => stageOf(v) === stage);
      const name = STAGE_WORDS[stage];
      append(root2, h("div", { class: "sect" }, h("h2", {}, `${name} \xB7 ${scopeWords(s, tab)}`), h("span", { class: "count" }, String(views2.length)), h("button", { class: "link small", "data-fid": "stage-all", onclick: () => a.stage(null) }, "All stages")), ...list(s, ui2, a, name, views2, `No MR is in "${name}" here.`, { pills: true }));
    } else if (tab === "waiting") append(root2, ...decisions(s, ui2, a));
    else if (tab === "mine") append(root2, section2("My MRs", s.mine.length, "h2"), ...list(s, ui2, a, "My MRs", s.mine, "You have no open MRs.", { showHolder: true, pills: true }));
    else append(root2, section2("Needs reviewer", needs.length), ...list(s, ui2, a, "Needs reviewer", needs, "Every MR has a reviewer.", { pills: true }), section2("Everything else", s.team.length), ...list(s, ui2, a, "Everything else", s.team, "Nothing else is open.", { showHolder: true, pills: true }));
    append(root2, hidden(s, ui2, a, "snoozed"), hidden(s, ui2, a, "dismissed"));
    append(
      root2,
      s.session ? h("p", { class: "banner" }, `Review session until ${timeOfDay(s.session.until)}. Reminders are held. `, h("button", { class: "link", onclick: () => a.act({ type: "session", minutes: null }, "Session ended") }, "End session")) : s.waiting.length > 0 ? h("button", { class: "link", style: "align-self:flex-start", "data-fid": "session", onclick: () => a.act({ type: "session", minutes: 90 }, "Reminders are held for 90 minutes") }, "Start a review session") : null,
      readLine(s, a)
    );
    return root2;
  }
  function myMrsLink(s, open) {
    if (!s.links) return null;
    return gitlabLink(s.links.myMrs, { class: "icon", title: "My merge requests in GitLab", "aria-label": "My merge requests in GitLab", "data-fid": "my-mrs" }, open, icon("external"));
  }

  // extension-next-2/src/ui/app/inbox.ts
  var MOMENT = {
    assigned: "tray",
    urgent: "flag",
    due_soon: "clock",
    target_missed: "alarm",
    nudged: "alarm",
    commitment_missed: "flag",
    needs_reviewer: "nobody",
    reassign_offer: "swap",
    changes_requested: "pencil",
    approved: "check",
    author_idle: "clock",
    unmerged: "merge",
    digest: "list",
    weekend: "calendar",
    comments: "chat"
  };
  var sentence = (e) => e.event ?? e.title;
  var groupId = (g) => g.id;
  var openTag = (n) => h("span", { class: `tag${n === 0 ? " no" : ""}` }, n === 0 ? "All resolved" : `${n} unresolved`);
  function eventLine(e, s, unread, extra = null) {
    return h("span", { class: "evline" }, h("span", { class: "evicon" }, icon(MOMENT[e.kind ?? ""] ?? "bell", { size: 14 })), h("b", { class: "grow" }, sentence(e)), extra, h("span", { class: "small muted" }, ago(e.at, s.now)), unread ? h("i", { class: "dot", role: "img", "aria-label": "unread" }) : null);
  }
  function earlier(g, s, ui2, a) {
    const rest = g.entries.slice(1);
    if (rest.length === 0) return null;
    const id = groupId(g);
    const open = ui2.inboxEarlier === id;
    return h(
      "div",
      { class: "earlier" },
      h("button", { class: "link small", "aria-expanded": String(open), "data-fid": `earlier|${id}`, onclick: () => a.inboxEarlier(open ? null : id) }, `${rest.length} earlier`, icon(open ? "up" : "down", { size: 12 })),
      open ? h("ul", { class: "evlist" }, ...rest.map((e) => h("li", { class: "small" }, h("span", { class: "evicon" }, icon(MOMENT[e.kind ?? ""] ?? "bell", { size: 12 })), h("span", { class: "grow" }, sentence(e)), h("span", { class: "muted" }, ago(e.at, s.now))))) : null
    );
  }
  function entry(g, s, ui2, a) {
    const first = g.entries[0];
    const header = eventLine(first, s, g.unread, g.comments === null ? null : openTag(g.comments));
    if (g.view) {
      return mrRow(g.view, rowContext(s, ui2), a, { list: g.comments === null ? "inbox" : "comments", variant: "compact", pills: true, header, footer: earlier(g, s, ui2, a), dim: g.view.dismissedAt !== null || g.settled });
    }
    const about = g.mr ? h("span", { class: "small muted" }, `${first.mrTitle ?? g.mr} \xB7 ${first.message} \xB7 no longer open`) : h("span", { class: "small muted" }, first.message);
    const queue = g.mr === null ? h("span", { class: "rowbar" }, h("button", { class: "btn sm", "data-fid": `inbox|${groupId(g)}:queue`, onclick: () => a.go("home") }, "Open the queue")) : null;
    return h("div", { class: `row ${g.settled ? "dimrow" : ""}`, role: "listitem" }, h("div", { class: "rowtext" }, header, about, queue, earlier(g, s, ui2, a)));
  }
  function commentsFilter(s, ui2, a) {
    const n = s.comments.open;
    return h(
      "button",
      { class: "btn sm toggle", "aria-pressed": String(ui2.inboxComments === true), "aria-label": `Comments, ${n} unresolved${s.comments.unread ? ", new" : ""}`, "data-fid": "inbox-comments", onclick: () => a.inboxComments(ui2.inboxComments !== true) },
      icon("chat", { size: 14 }),
      "Comments",
      h("span", { class: `tag${n === 0 ? " no" : ""}` }, String(n)),
      s.comments.unread ? h("i", { class: "dot", role: "img", "aria-label": "unread" }) : null
    );
  }
  function inbox(s, ui2, a) {
    const root2 = h("div", { class: "stack" }, h("h2", {}, "Inbox"));
    const comments = ui2.inboxComments === true;
    const shown = s.inbox.filter((g) => g.comments !== null === comments);
    const groups = ui2.inboxOnlyMine ? shown.filter((g) => g.needsMe) : shown;
    const about = comments ? "Comments others started on your MRs that can be resolved, in the last 14 days. The number is how many are unresolved now; Balto keeps no text of them." : `What Balto showed you in the last 14 days, kept in ${here(s)}. Each entry shows the MR as it stands now.`;
    const empty = comments ? "Nobody started a comment on your MRs in the last 14 days." : "Nothing was shown in the last 14 days.";
    append(
      root2,
      h("div", { class: "inboxhead" }, h("p", { class: "small muted grow" }, about), h("span", { class: "filters" }, h("button", { class: `btn sm toggle`, "aria-pressed": String(ui2.inboxOnlyMine), "data-fid": "only-mine", onclick: () => a.inboxOnlyMine(!ui2.inboxOnlyMine) }, "Only what needs me"), commentsFilter(s, ui2, a))),
      shown.length === 0 ? h("p", { class: "banner" }, empty) : groups.length > 0 ? h("div", { class: "card inbox", role: "list", "aria-label": comments ? "Comments" : "Inbox" }, ...groups.map((g) => entry(g, s, ui2, a))) : h("p", { class: "banner" }, "Nothing in the Inbox needs you now.")
    );
    return root2;
  }

  // extension-next-2/src/ui/app/setup.ts
  var TOKEN_KEPT = "The token is kept in VS Code";
  function addressField(a, ui2, label) {
    const use = (from) => {
      const base = from.closest(".btnrow")?.querySelector("input")?.value.trim() ?? "";
      if (base) a.act({ type: "setup:use", base }, "Asked GitLab");
    };
    return h(
      "div",
      { class: "btnrow" },
      h("input", { class: "field", type: "url", name: "gitlab", placeholder: "https://your-gitlab.example", autocomplete: "off", "aria-label": "GitLab address", "data-fid": "gitlab-address", onkeydown: (e) => e.key === "Enter" ? use(e.target) : void 0 }),
      h("button", { class: "btn primary", style: "flex:none", disabled: ui2.busy !== null, "data-fid": "gitlab-use", onclick: (e) => use(e.target) }, label)
    );
  }
  function setupScreen(s, ui2, a) {
    const body = h("div", { class: "setup" });
    if (s.setup === "address") {
      append(
        body,
        h("h2", {}, "Where is your GitLab?"),
        h("p", {}, "Balto did not find the address in this workspace: not in the setting ", h("code", {}, "balto.gitlabUrl"), ", not in the environment, and not in a git remote."),
        addressField(a, ui2, "Use this GitLab"),
        h("p", { class: "small muted" }, "Balto reads your merge requests there: titles, people and states. Never code, diffs or comments.")
      );
    } else if (s.setup === "signin") {
      append(
        body,
        h("h2", {}, "GitLab did not say who you are."),
        h("p", {}, `${hostOf(s.base)} named no user, so Balto cannot read your merge requests.`),
        h("p", {}, "GitLab.com, and a GitLab that asks for a sign-in, need a personal access token with the scope api. You type it in VS Code's own box; VS Code keeps it in its secret storage, and Balto sends it only to this address."),
        h(
          "div",
          { class: "btnrow" },
          h("button", { class: "btn primary", style: "flex:none", disabled: ui2.busy !== null, "data-fid": "signin-token", onclick: () => a.gitlabToken("set", TOKEN_KEPT) }, "Use an access token\u2026"),
          h("button", { class: "btn", style: "flex:none", disabled: ui2.busy !== null, "data-fid": "signin-retry", onclick: () => a.act({ type: "setup:signin" }, "Asked GitLab again") }, ui2.busy ?? "Try again")
        ),
        h("p", { class: "small muted", style: "margin-top:8px" }, 'A workspace that reaches GitLab without a sign-in needs no token: then "Try again".'),
        h("p", { class: "small muted", style: "margin-top:8px" }, "Is this the wrong address?"),
        addressField(a, ui2, "Use this address")
      );
    } else if (s.setup === "team" && s.me) {
      append(
        body,
        h("div", { class: "holder" }, avatar({ username: s.me.username, name: s.me.name }, "lg"), h("div", { class: "grow" }, h("b", {}, `Hello, ${firstName(s.me.name)}`), h("span", { class: "small muted" }, `@${s.me.username} on ${hostOf(s.base)}`))),
        h("h2", {}, "Your team"),
        ...(s.spaces ?? []).map((space) => h("button", { class: "choice", disabled: ui2.busy !== null, onclick: () => a.act({ type: "setup:space", path: space.path }, "You are in your team") }, h("span", { class: "grow" }, h("b", {}, space.name), h("span", { class: "small muted" }, space.path)), "\u203A")),
        h("button", { class: "choice", disabled: ui2.busy !== null, "data-fid": "setup-alone", onclick: () => a.act({ type: "setup:alone" }, "Showing only your merge requests") }, h("span", { class: "grow" }, h("b", {}, "Only my merge requests"), h("span", { class: "small muted" }, "No team. You can add one later.")), "\u203A"),
        h("button", { class: "link", onclick: () => a.openFull("space") }, "Set up a team space\u2026"),
        ui2.busy ? h("p", { class: "small muted" }, ui2.busy) : null
      );
    } else {
      append(body, h("h2", {}, "Reading GitLab\u2026"));
    }
    if (ui2.error) append(body, h("p", { class: "error", role: "alert" }, ui2.error));
    return body;
  }

  // extension-next-2/src/ui/app/sheets.ts
  function availabilityWords(p) {
    if (!p.usesBalto) return "Not yet: gets no reminders";
    if (p.availability === "away") return p.awayUntil ? `Away until ${dateText(p.awayUntil)}` : "Away";
    if (p.off) return "Off today";
    if (p.availability === "at_capacity") return "At capacity";
    return "Available";
  }
  function candidates(s, v, without) {
    const next = v.suggestion?.username;
    return s.people.filter((p) => p.role !== "other" && p.username !== v.author.username && !without.includes(p.username)).sort((a, b) => Number(b.username === next) - Number(a.username === next) || Number(a.off) - Number(b.off) || a.openReviews - b.openReviews || (a.name < b.name ? -1 : 1));
  }
  function personOption(p, v, busy, onclick) {
    const next = v.suggestion?.username === p.username && v.suggestion ? ` \xB7 next: ${v.suggestion.today} today, ${v.suggestion.week} this week` : "";
    return h("button", { class: "opt", disabled: busy || p.off, title: p.off ? "Balto does not assign a review to someone who is off." : null, onclick }, h("b", {}, p.name), h("span", {}, `${p.openReviews} open \xB7 ${availabilityWords(p)}${next}`));
  }
  function sheetView(s, v, ui2, a) {
    if (!ui2.sheet) return null;
    const me2 = s.me?.username ?? "";
    const busy = ui2.busy !== null;
    const saved = s.mode === "team" ? "Saved for your team" : keptHere(s);
    const body = h("div", { class: "sheet", role: "dialog", "aria-label": "Balto" });
    const close = h("button", { class: "btn", onclick: a.closeSheet }, "Cancel");
    const next = v.suggestion;
    const holders = v.holders.map((p) => p.username);
    if (ui2.sheet === "commit") {
      append(body, h("h3", {}, `When will you answer !${v.iid}?`), ...s.commitChoices.map((c) => h("button", { class: "opt", disabled: busy, onclick: () => a.act({ type: "act", act: "commit", key: v.key, by: c.by }, saved) }, c.label, h("span", {}, dayAndTime(c.by)))), close);
    } else if (ui2.sheet === "cant") {
      const reasons = h("div", { class: "radio", role: "radiogroup", "aria-label": "Why, optional" }, ...[["no_capacity", "No time"], ["wrong_person", "Wrong person for it"], ["away", "I am away"]].map(([value, label]) => h("label", {}, h("input", { type: "radio", name: "reason", value: value ?? "" }), h("span", {}, label ?? ""))));
      const wrong = () => body.querySelector('input[name="reason"]:checked')?.value === "wrong_person";
      const others = candidates(s, v, [me2, ...holders]);
      append(
        body,
        h("h3", {}, `Hand off !${v.iid}`),
        h("p", { class: "small muted" }, 'Why, optional. Only "Wrong person" is kept, so Balto does not name you for it again.'),
        reasons,
        others.length > 0 ? h("p", { class: "small muted" }, "Hand it off in GitLab to:") : h("p", { class: "small muted" }, s.mode === "team" ? "Nobody else can take it now." : "Balto has no team to suggest from."),
        h("div", { class: "optlist", role: "list", "aria-label": "Who takes the review" }, ...others.map((p) => personOption(p, v, busy, () => a.act({ type: "act", act: "hand_off", key: v.key, username: p.username, wrongPerson: wrong() }, `${firstName(p.name)} is the reviewer of !${v.iid} in GitLab now`)))),
        h("button", { class: "btn full gitlab-mark", disabled: busy, onclick: () => a.act({ type: "act", act: "hand_off", key: v.key, username: null, wrongPerson: wrong() }, `You are no longer a reviewer of !${v.iid}`) }, "Remove me as reviewer in GitLab"),
        close
      );
    } else if (ui2.sheet === "reassign") {
      const holder = v.holders[0] ? firstName(v.holders[0].name) : "The reviewer";
      const people = candidates(s, v, holders);
      append(
        body,
        h("h3", {}, `Reassign !${v.iid}`),
        h("p", {}, `${holder} has not answered. Choose who reviews it; ${holder}'s Balto will show that they took over.`),
        people.length > 0 ? null : h("p", { class: "small muted" }, "Nobody else can take it now."),
        h("div", { class: "optlist", role: "list", "aria-label": "Who takes the review" }, ...people.map((p) => personOption(p, v, busy, () => a.act({ type: "act", act: "reassign", key: v.key, username: p.username }, `${firstName(p.name)} is the reviewer of !${v.iid} in GitLab now`)))),
        h("p", { class: "small muted gitlab-mark" }, "A choice sets the reviewer in GitLab"),
        close
      );
    } else if (ui2.sheet === "someone") {
      const act = v.actions.includes("reassign") ? "reassign" : "set_reviewer";
      const people = candidates(s, v, act === "reassign" ? holders : []);
      append(body, h("h3", {}, `Who reviews !${v.iid}?`), people.length > 0 ? null : h("p", { class: "small muted" }, next ? null : "Nobody can take it now."), h("div", { class: "optlist", role: "list", "aria-label": "Who takes the review" }, ...people.map((p) => personOption(p, v, busy, () => a.act({ type: "act", act, key: v.key, username: p.username }, `${firstName(p.name)} is the reviewer of !${v.iid} in GitLab now`)))), h("p", { class: "small muted gitlab-mark" }, "A choice sets the reviewer in GitLab"), close);
    } else return null;
    if (ui2.error) append(body, h("p", { class: "error", role: "alert" }, ui2.error));
    return h("div", { class: "sheet-scrim", onclick: (e) => e.target === e.currentTarget && a.closeSheet() }, body);
  }

  // extension-next-2/src/ui/app/tree.ts
  var keeps = (node, filter) => matches(node.view, filter) || node.children.some((c) => keeps(c, filter));
  function nodeView(node, s, ui2, a) {
    const v = node.view;
    const me2 = s.me?.username ?? "";
    const children = node.children.filter((c) => keeps(c, ui2.filter));
    const open = ui2.openKey === v.key;
    const now = node.steps.findIndex((step) => step.at === "now");
    return h(
      "li",
      { class: "tnode", role: "treeitem", "aria-expanded": children.length > 0 ? "true" : null },
      h(
        "div",
        { class: `tcard lvl-${v.level}` },
        h("div", { class: "thead" }, gitlabLink(v.links.overview, { class: "rowlink rowtitle", "data-fid": `tree|${v.key}:title`, title: `${v.title} \xB7 open in GitLab` }, a.open, h("b", {}, `!${v.iid} `), v.title), h("button", { class: "link small", "data-fid": `tree|${v.key}:show`, onclick: () => a.show(v.key) }, "Actions")),
        h("span", { class: "small muted branch", title: `${v.sourceBranch} \u2192 ${v.targetBranch} \xB7 ${v.projectPath}` }, icon("merge", { size: 12 }), h("code", {}, v.sourceBranch), " \u2192 ", h("code", {}, v.targetBranch), h("span", { class: "proj" }, ` \xB7 ${v.projectPath}`)),
        h(
          "span",
          { class: "rowfoot" },
          h("button", { type: "button", class: "statebtn", "aria-expanded": open ? "true" : "false", title: open ? "Hide the stages" : "Show the stages", "data-fid": `tree|${v.key}:state`, onclick: () => a.toggle(v.key) }, statePill(v), icon(open ? "up" : "down", { size: 12 })),
          movePill(v, me2),
          // How long it has been in this state, with this holder, in working time.
          v.heldMinutes > 0 ? pill("neutral", "clock", `for ${duration(v.heldMinutes)}`, "Working time in this state, with this holder") : null,
          clockPill(v),
          agentTag(v),
          v.pipeline === "failed" && v.links.pipeline ? gitlabLink(v.links.pipeline, { class: "pillx late", title: "Pipeline failed: open it in GitLab" }, a.open, icon("cross", { size: 12 }), "Pipeline") : null
        ),
        open && now >= 0 ? lifeView(node.steps, `!${v.iid}: stage ${now + 1} of ${node.steps.length}, ${STAGE_WORDS[node.steps[now].stage]}`, { counts: false }) : null
      ),
      children.length > 0 ? h("ul", { class: "tbranch", role: "group" }, ...children.map((c) => nodeView(c, s, ui2, a))) : null
    );
  }
  function groupView(group, s, ui2, a) {
    const nodes = group.nodes.filter((n) => keeps(n, ui2.filter));
    if (nodes.length === 0) return null;
    const name = group.ticket ?? "No ticket";
    const title = group.ticket && group.url ? gitlabLink(group.url, { class: "link ticket", "data-fid": `ticket|${group.ticket}`, title: `Open ${group.ticket} in Jira` }, a.openUrl, group.ticket, icon("external", { size: 12 })) : h("span", { class: "ticket" }, name);
    return h("section", { class: "tgroup", "aria-label": name }, h("div", { class: "sect" }, h("h3", {}, title), h("span", { class: "count" }, `${group.count} ${group.count === 1 ? "MR" : "MRs"}`)), lifeView(group.steps, `${name}: ${whereWords(group.steps)}`, { counts: true }), h("ul", { class: "tree", role: "tree", "aria-label": `Merge requests of ${name}` }, ...nodes.map((n) => nodeView(n, s, ui2, a))));
  }
  function treeScreen(s, ui2, a) {
    const root2 = h("div", { class: "stack" }, h("h2", {}, "Overview"), h("p", { class: "small muted" }, "Your own open MRs, under their Jira ticket. A branch that follows another hangs under it."));
    const total = s.tree.reduce((n, g) => n + g.count, 0);
    if (total === 0) return append(root2, h("p", { class: "banner" }, "You have no open MRs."));
    append(root2, h("label", { class: "filter" }, icon("search"), h("input", { class: "field", type: "search", placeholder: "Filter: ticket, !131, title, branch, project, author", "aria-label": "Filter the overview", value: ui2.filter, "data-fid": "filter", oninput: (e) => a.setFilter(e.target.value) })));
    const groups = s.tree.map((g) => groupView(g, s, ui2, a)).filter((g) => g !== null);
    if (groups.length === 0) append(root2, h("p", { class: "banner" }, `Nothing here matches "${ui2.filter}".`));
    append(root2, ...groups);
    if (!s.jira.url && s.tree.some((g) => g.ticket)) append(root2, h("p", { class: "small muted" }, "Tickets become links once a Jira address is set. ", h("button", { class: "link", "data-fid": "set-jira", onclick: () => a.go("settings") }, "Set it in Settings")));
    return root2;
  }

  // extension-next-2/src/ui/app/screens.ts
  var NAV = [
    { route: "home", icon: "home", label: "Home" },
    { route: "tree", icon: "merge", label: "Overview" },
    { route: "inbox", icon: "inbox", label: "Inbox" },
    { route: "days", icon: "calendar", label: "Days" },
    // UC-37: Claude Code in the member's workspace. In VS Code, Claude Code is beside Balto.
    { route: "claude", icon: "chat", label: "Claude", claude: true },
    { route: "team", icon: "people", label: "Team", team: true },
    { route: "projects", icon: "folder", label: "Projects", team: true },
    { route: "agreement", icon: "doc", label: "Agreement" },
    { route: "settings", icon: "gear", label: "Settings" }
  ];
  var claudeShown = (s) => !inVsCode(s) && s.claudeTab;
  var allViews = (s) => [...s.waiting, ...s.mine, ...s.needsReviewer, ...s.team, ...s.snoozed, ...s.dismissed];
  var me = (s) => s.me?.username ?? "";
  var DAYS = [["mon", "Mon"], ["tue", "Tue"], ["wed", "Wed"], ["thu", "Thu"], ["fri", "Fri"], ["sat", "Sat"], ["sun", "Sun"]];
  function bernMidnight(date) {
    const guess = /* @__PURE__ */ new Date(`${date}T00:00:00+01:00`);
    const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Zurich", hour: "2-digit", hour12: false }).format(guess));
    return new Date(guess.getTime() - hour % 24 * 36e5).toISOString();
  }
  function days(s, ui2, a) {
    const saved = s.mode === "team" ? "Saved for your team" : keptHere(s);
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
  function team(s, a) {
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
      s.links?.members ? gitlabLink(s.links.members, { class: "link gitlab-mark" }, a.openUrl, "Manage people in GitLab") : null
    );
  }
  function projects(s, ui2, a) {
    if (s.mode !== "team") return h("div", { class: "stack" }, h("h2", {}, "Projects"), h("p", { class: "banner" }, "Alone, Balto shows the MRs of every project where you review or wrote one."));
    const tracked = s.teamFile?.projects.map((p) => p.path) ?? [];
    const views2 = allViews(s);
    const root2 = h(
      "div",
      { class: "stack" },
      h("h2", {}, "Projects"),
      h("div", { class: "card list" }, ...tracked.length ? tracked.map((path) => h("div", { class: "item" }, h("span", { class: "grow" }, h("b", {}, path), h("span", { class: "small muted" }, s.archivedProjects.includes(path) ? "Archived in GitLab \xB7 not read" : `${views2.filter((v) => v.projectPath === path).length} open MRs`)), s.archivedProjects.includes(path) ? h("span", { class: "tag no" }, "Archived in GitLab") : h("span", { class: "tag" }, "Tracked"), s.archivedProjects.includes(path) && s.space?.admin ? h("button", { class: "btn sm", disabled: ui2.busy !== null, onclick: () => a.act({ type: "team:projects", paths: tracked.filter((x) => x !== path) }, "Saved for your team") }, "Stop tracking") : null)) : [h("p", { class: "item muted" }, "No project is tracked yet.")])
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
    const vscode = inVsCode(s);
    const denied = n.permission !== "granted";
    const times = s.teamFile?.agreement ?? { digestTime: s.own.digestTime, preWeekendTime: s.own.preWeekendTime };
    const pref = (key, label, hint) => h("label", { class: "check" }, h("input", { type: "checkbox", name: `pref-${key}`, checked: n.prefs[key], onchange: (e) => a.act({ type: "settings", prefs: { [key]: e.target.checked } }, savedHere(s)) }), h("span", {}, label, hint ? h("span", { class: "small muted", style: "display:block" }, hint) : null));
    return h(
      "div",
      { class: "panel", "aria-label": "Notifications" },
      h("h3", {}, vscode ? "Notifications in VS Code" : "Notifications on the desktop"),
      vscode ? h("p", { class: "small muted" }, "Balto's reminders are VS Code's own notifications: they appear in this window, bottom right, and stay in the bell's list. They come while VS Code runs, and only within your working hours.") : h("p", { class: "small muted" }, "Balto's reminders are your computer's own notifications: Chrome hands them to macOS, Windows or Linux. They come while Chrome runs, also with no Chrome window open, and only within your working hours."),
      vscode ? null : denied ? h("p", { class: "banner late", style: "margin-top:8px" }, "Chrome blocks Balto's notifications. Allow them for Chrome in your system settings, then reload Balto in chrome://extensions. The icon's number and the inbox keep working.") : h("p", { style: "margin-top:8px" }, h("span", { class: "tag" }, "Chrome allows them")),
      h("p", { class: `banner ${n.status.going ? "going" : ""}`, role: "status", "aria-label": "Right now", style: "margin-top:8px" }, h("b", {}, "Right now: "), n.status.words),
      n.status.lastFailure ? h("p", { class: "banner late", style: "margin-top:6px" }, `${appName(s)} refused a notification on ${dayAndTime(n.status.lastFailure.at)}: ${n.status.lastFailure.detail} It is in the Inbox.`) : null,
      h("label", { class: "check", style: "margin-top:8px" }, h("input", { type: "checkbox", name: "notifications", checked: n.enabled, onchange: (e) => a.act({ type: "settings", notifications: e.target.checked }, savedHere(s)) }), h("b", {}, vscode ? "Show reminders as notifications" : "Show reminders on the desktop")),
      h(
        "fieldset",
        { class: "plain", disabled: !n.enabled },
        h("legend", {}, "About"),
        pref("reviews", "Reviews waiting on me", "Asked for my review, due soon, past the response target, my commitment missed"),
        pref("myMrs", "My own MRs", "No reviewer yet, no answer, changes asked, approved"),
        pref("digest", `The daily digest at ${times.digestTime}`),
        pref("weekend", `The list before the weekend at ${times.preWeekendTime}`)
      ),
      // VS Code's notifications have no sound of their own and stay in the bell's list.
      vscode ? null : h("fieldset", { class: "plain", disabled: !n.enabled }, h("legend", {}, "How"), pref("sound", "Play the system's sound", "On a Mac, also allow sounds for Google Chrome in System Settings, Notifications"), pref("keep", "Keep each one on screen until I act on it")),
      h("p", { class: "small muted", style: "margin-top:6px" }, `Turned off, a reminder still goes to the Inbox and ${vscode ? "the number in the status bar" : "the icon's number"}. The working agreement caps them at ` + (s.teamFile?.agreement.reminderCapPerDay ?? s.own.reminderCapPerDay) + " a day; urgent ones pass the cap."),
      h("div", { class: "btnrow", style: "margin-top:8px" }, h("button", { class: "btn", style: "flex:none", onclick: () => a.act({ type: "notify:test" }, "A test notification was sent") }, "Show a test notification")),
      h("p", { class: "small muted", style: "margin-top:8px" }, vscode ? "Nothing appears after the test? VS Code's Do Not Disturb hides notifications: click the bell at the right end of the status bar." : "Nothing appears after the test? On a Mac: System Settings, Notifications, Google Chrome, allow notifications and choose Alerts to keep them on screen. On Windows: Settings, System, Notifications, Google Chrome. Focus or Do Not Disturb also hides them.")
    );
  }
  function vscodeGitLab(s, a) {
    const host3 = hostOf(s.base);
    const version = s.gitlabVersion ? ` GitLab ${s.gitlabVersion}.` : "";
    return h(
      "div",
      { class: "panel", "aria-label": "GitLab" },
      h("h3", {}, "GitLab"),
      h("p", {}, `${host3} \xB7 you are @${s.me?.username ?? "?"} `, h("span", { class: "tag" }, s.tokenSet ? "Access token" : "No sign-in needed")),
      s.tokenSet ? h("p", { class: "small muted", style: "margin-top:6px" }, `Balto calls GitLab from this workspace with your access token, kept in VS Code's secret storage and sent only to ${host3}. To use another address, set balto.gitlabUrl in VS Code's settings.${version}`) : h("p", { class: "small muted", style: "margin-top:6px" }, `Balto calls GitLab from this workspace and keeps no token and no password. GitLab.com, and a GitLab that asks for a sign-in, need an access token. To use another address, set balto.gitlabUrl in VS Code's settings.${version}`),
      h(
        "div",
        { class: "btnrow", style: "margin-top:10px" },
        h("button", { class: "btn", style: "flex:none", "data-fid": "token-set", onclick: () => a.gitlabToken("set", TOKEN_KEPT) }, s.tokenSet ? "Use another token\u2026" : "Use an access token\u2026"),
        s.tokenSet ? h("button", { class: "btn", style: "flex:none", "data-fid": "token-remove", onclick: () => a.gitlabToken("remove", "The token is removed") }, "Remove the token") : null
      )
    );
  }
  function actionBar(s, ui2, a) {
    if (ui2.view === "full") return null;
    return h(
      "div",
      { class: "actionbar", role: "group", "aria-label": "Actions" },
      h("h3", {}, "Actions"),
      h("div", { class: "icons" }, myMrsLink(s, a.openUrl), iconButton("expand", "Open the full view", { "data-fid": "full", onclick: () => a.openFull("home") }))
    );
  }
  function settings(s, ui2, a) {
    const team2 = s.mode === "team";
    const vscode = inVsCode(s);
    const place = here(s);
    return h(
      "div",
      { class: "stack" },
      h("h2", {}, "Settings"),
      actionBar(s, ui2, a),
      h("p", { class: "muted" }, `${place[0]?.toUpperCase()}${place.slice(1)}`),
      vscode ? vscodeGitLab(s, a) : h("div", { class: "panel" }, h("h3", {}, "GitLab"), h("p", {}, `${hostOf(s.base)} \xB7 signed in as @${s.me?.username ?? "?"} `, h("span", { class: "tag" }, "Allowed")), h("p", { class: "small muted", style: "margin-top:6px" }, `Balto uses your GitLab sign-in${s.tokenSet ? " and the access token you gave" : ""}. ${s.gitlabVersion ? `GitLab ${s.gitlabVersion}.` : ""}`)),
      h(
        "div",
        { class: "panel" },
        h("h3", {}, "Team space"),
        h("p", {}, s.space ? `${s.space.name} \xB7 ${s.space.path}${s.space.admin ? " \xB7 you are an admin" : ""}` : "None: only my merge requests."),
        h("div", { class: "btnrow", style: "margin-top:10px" }, h("button", { class: "btn", style: "flex:none", onclick: () => a.act({ type: "setup:switch" }, vscode ? "Choose your team" : "Click the Balto icon to choose your team") }, "Switch team"), h("button", { class: "btn", style: "flex:none", onclick: () => a.openFull("space") }, "Set up a team space"))
      ),
      // VS Code has no popup: the icon in the activity bar opens the view.
      vscode ? null : h(
        "div",
        { class: "panel", "aria-label": "The Balto icon opens" },
        h("h3", {}, "The Balto icon opens"),
        h("div", { class: "radio" }, ...[["panel", "The side panel"], ["popup", "The popup"]].map(([value, label]) => h("label", {}, h("input", { type: "radio", name: "iconOpens", value, checked: s.iconOpens === value, onchange: () => a.act({ type: "settings", iconOpens: value }, savedHere(s)) }), h("span", {}, label)))),
        h("p", { class: "small muted", style: "margin-top:6px" }, "Chrome shows its side panel on the right. To move it: Chrome's settings, Appearance, Side panel position.")
      ),
      h(
        "div",
        { class: "panel", "aria-label": "Jira" },
        h("h3", {}, "Jira"),
        h("p", { class: "small muted" }, `Where a ticket such as ATK-102 opens. Balto only opens the page; it reads nothing from Jira.${!s.jira.own && s.jira.url ? ` Your team set ${hostOf(s.jira.url)}.` : ""}`),
        h("div", { class: "btnrow", style: "margin-top:8px" }, h("input", { class: "field", type: "url", name: "jira", placeholder: "https://your-jira.example", value: s.jira.own ? s.jira.url ?? "" : "", autocomplete: "off", "aria-label": "Jira address", "data-fid": "jira" }), h("button", { class: "btn", style: "flex:none", onclick: (e) => a.act({ type: "settings", jiraUrl: (e.target.parentElement?.querySelector("input")).value }, savedHere(s)) }, "Use this address"), s.jira.own ? h("button", { class: "btn", style: "flex:none", onclick: () => a.act({ type: "settings", jiraUrl: null }, "The address is removed") }, "Remove") : null)
      ),
      notificationsPanel(s, a),
      h(
        "div",
        { class: "panel", "aria-label": "Way of working" },
        h("h3", {}, "Way of working"),
        h(
          "div",
          { class: "list" },
          h("button", { class: "item", onclick: () => a.go("days") }, h("span", { class: "grow" }, h("b", {}, "Working hours, time off, availability"), h("span", { class: "small muted" }, team2 ? "Saved for your team in your member file" : keptHere(s))), "\u203A"),
          h("button", { class: "item", onclick: () => a.go("agreement") }, h("span", { class: "grow" }, h("b", {}, team2 ? "Working agreement" : "My way of working"), h("span", { class: "small muted" }, team2 ? `Version ${s.teamFile?.agreement.version ?? "?"} \xB7 response target ${duration((s.teamFile?.agreement.responseTargetHours ?? 4) * 60)}` : `Response target ${duration(s.own.responseTargetHours * 60)} \xB7 at most ${s.own.reminderCapPerDay} reminders a day`)), "\u203A")
        )
      ),
      // In VS Code the view follows VS Code's colour theme, and a token is given in VS Code's own box, not in a field here (UC-36 A5).
      vscode ? null : h("div", { class: "panel", "aria-label": "Appearance" }, h("h3", {}, "Appearance"), h("div", { class: "radio themes" }, ...THEMES.map(([value, label]) => h("label", {}, h("input", { type: "radio", name: "theme", value, checked: s.theme === value, onchange: () => a.act({ type: "settings", theme: value }, savedHere(s)) }), h("span", {}, label))))),
      vscode ? null : h(
        "div",
        { class: "panel" },
        h("h3", {}, "GitLab access token"),
        h("p", { class: "small muted" }, "Only if your GitLab does not accept Balto with your sign-in. Create a personal access token with the scope api, and paste it here. It stays in this browser."),
        h("div", { class: "btnrow", style: "margin-top:8px" }, h("input", { class: "field", type: "password", name: "token", placeholder: s.tokenSet ? "A token is set" : "glpat-\u2026", autocomplete: "off", "aria-label": "GitLab access token" }), h("button", { class: "btn", style: "flex:none", onclick: (e) => a.act({ type: "settings", token: (e.target.parentElement?.querySelector("input")).value }, savedHere(s)) }, "Use this token"), s.tokenSet ? h("button", { class: "btn", style: "flex:none", onclick: () => a.act({ type: "settings", token: null }, "The token is removed") }, "Remove") : null)
      ),
      // UC-37 A10: only Chrome has the Claude tab; in VS Code, Claude Code is beside Balto.
      vscode ? null : h(
        "div",
        { class: "panel", "aria-label": "Claude Code" },
        h("h3", {}, "Claude Code"),
        h("label", { class: "check" }, h("input", { type: "checkbox", name: "claudeTab", checked: s.claudeTab, "data-fid": "claude-tab", onchange: (e) => a.act({ type: "settings", claudeTab: e.target.checked }, savedHere(s)) }), h("b", {}, "Show the Claude tab")),
        h("p", { class: "small muted", style: "margin-top:6px" }, "The Claude tab sends prompts to Claude Code in your workspace in VS Code and shows its answers. While it is off, Balto asks nothing of this computer, and the connection to VS Code is forgotten.")
      ),
      h("div", { class: "panel", "aria-label": "Data" }, h("h3", {}, `Data in ${place}`), h("p", { class: "small muted" }, `A cache of merge request titles, people and states you can already see in GitLab. Nothing leaves your GitLab.${vscode ? " In a dev container it is kept inside the container: rebuilding the container forgets it, unless balto.dataFolder names a folder that stays." : ""}`), h("div", { class: "btnrow", style: "margin-top:10px" }, h("button", { class: "btn", style: "flex:none", "data-fid": "forget", onclick: () => a.forget(`Forget everything Balto keeps in ${place}?`, `Balto forgot everything in ${place}`) }, `Forget everything in ${place}`))),
      ui2.error ? h("p", { class: "error", role: "alert" }, ui2.error) : null
    );
  }
  function spaceSetup(s, ui2, a) {
    const f = ui2.space;
    const root2 = h("div", { class: "stack" }, h("h2", {}, "Set up a team space"), h("p", { class: "muted" }, "One small GitLab project that holds your team's Balto settings."));
    if (f.created) {
      return append(root2, h("div", { class: "panel" }, h("h3", {}, "Created in GitLab"), h("ul", {}, ...f.created.map((c) => h("li", {}, c))), h("p", { style: "margin-top:10px" }, h("b", {}, "Tell your team: "), `add your teammates to ${s.space?.path ?? "balto-team"} in GitLab. Their Balto finds it by itself.`), h("div", { class: "btnrow", style: "margin-top:12px" }, h("button", { class: "btn primary", style: "flex:none", onclick: () => a.go("team") }, "See the team"), s.links?.members ? gitlabLink(s.links.members, { class: "btn gitlab-mark", style: "flex:none" }, a.openUrl, "Add people in GitLab") : null)));
    }
    if (s.spaces && s.spaces.length > 0) append(root2, h("p", { class: "banner" }, `You already belong to ${s.spaces.map((x) => x.path).join(", ")}. Choose it in Settings, Switch team.`));
    if (!f.groups) return append(root2, h("button", { class: "btn", onclick: () => a.loadGroups("space") }, "Choose a GitLab group"), ui2.error ? h("p", { class: "error", role: "alert" }, ui2.error) : null);
    append(
      root2,
      h(
        "div",
        { class: "panel" },
        h("div", { class: "kv" }, h("label", { for: "sp-group" }, "GitLab group"), h("select", { id: "sp-group", class: "field", style: "width:auto", onchange: (e) => a.pickGroup("space", Number(e.target.value)) }, h("option", { value: "" }, f.groups.length ? "Choose" : "You maintain no group"), ...f.groups.map((g) => h("option", { value: String(g.id), selected: g.id === f.groupId }, g.fullPath))), h("label", { for: "sp-name" }, "Team name"), h("input", { id: "sp-name", class: "field", style: "width:auto", value: f.name, "data-fid": "sp-name", oninput: (e) => a.setSpaceForm({ name: e.target.value }) }))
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
    const items = [["team", "Team", "The people of the team space"], ["projects", "Projects", "What the team tracks"], ["agreement", team2 ? "Agreement" : "My way of working", team2 ? "The working agreement" : "Response target, reminders, digest"], ["settings", "Settings", inVsCode(s) ? "Notifications, Jira, this VS Code" : "Notifications, appearance, this browser"]];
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
      case "tree":
        return treeScreen(s, ui2, a);
      case "inbox":
        return inbox(s, ui2, a);
      case "days":
        return days(s, ui2, a);
      case "claude":
        return claudeShown(s) ? claudeScreen(s, ui2, a) : home(s, ui2, a);
      case "more":
        return more(s, a);
      case "team":
        return team(s, a);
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
  var UNDER_MORE = ["team", "projects", "agreement", "settings", "space"];
  function renderApp(root2, s, ui2, a) {
    applyTheme(s?.theme);
    if (!s) {
      mount(root2, h("div", { class: "sidepanel balto" }, h("div", { class: "sp-scroll" }, h("div", { class: "skeleton" }), h("div", { class: "skeleton" }))));
      return;
    }
    const ready = s.setup === "ready" || ui2.route === "space" && s.me !== null;
    const v = ui2.sheet && ui2.sheetKey ? allViews(s).find((x) => x.key === ui2.sheetKey) : void 0;
    const back = ready && ui2.view === "panel" && UNDER_MORE.includes(ui2.route) ? h("button", { class: "link backline", "data-fid": "back-more", onclick: () => a.go("more") }, icon("left", { size: 14 }), "More") : null;
    const content = ready ? screen(s, ui2, a) : inVsCode(s) ? setupScreen(s, ui2, a) : notReady(s);
    const toast = ui2.toast ? h("p", { class: "toast", role: "status" }, ui2.toast) : null;
    const sheet = v ? sheetView(s, v, ui2, a) : ui2.keysHelp ? keysHelp(a) : null;
    const undo = undoLine(ui2, a);
    const nav = NAV.filter((n) => (!n.team || s.mode === "team") && (!n.claude || claudeShown(s)));
    if (ui2.view === "full") {
      mount(
        root2,
        h(
          "div",
          { class: "fullview balto" },
          h(
            "nav",
            { class: "fv-side", "aria-label": "Balto" },
            h("div", { class: "fv-brand" }, h("span", { class: "mark", "aria-hidden": "true" }), "Balto"),
            h("p", { class: "small muted", style: "padding:0 10px 8px" }, s.space?.name ?? "My merge requests"),
            ...nav.map((n) => h("button", { class: "nav-item", "aria-current": ui2.route === n.route ? "page" : null, "data-fid": `nav-${n.route}`, onclick: () => a.go(n.route) }, icon(n.icon), n.route === "agreement" && s.mode !== "team" ? "Way of working" : n.label, n.route === "inbox" && s.unread > 0 ? h("span", { class: "tag", style: "margin-left:auto" }, String(s.unread)) : null)),
            s.links ? gitlabLink(s.links.myMrs, { class: "nav-item navlink", "data-fid": "my-mrs" }, a.openUrl, icon("external"), "My MRs in GitLab") : null,
            s.me ? h("div", { class: "me" }, avatar({ username: s.me.username, name: s.me.name }), h("span", {}, h("b", { style: "display:block;font-weight:650" }, firstName(s.me.name)), h("span", { class: "small muted" }, s.myFile.availability.state === "available" ? "Available" : s.myFile.availability.state === "away" ? "Away" : "At capacity"))) : null
          ),
          h("main", { class: "fv-main", style: "position:relative" }, content, undo, sheet, toast)
        )
      );
      return;
    }
    const bottom = [["home", "home", "Home"], ["tree", "merge", "Overview"], ["inbox", "inbox", "Inbox"], ["days", "calendar", "Days"], ...claudeShown(s) ? [["claude", "chat", "Claude"]] : [], ["more", "more", "More"]];
    mount(
      root2,
      h(
        "div",
        { class: "sidepanel balto" },
        h("main", { class: "sp-scroll", "data-scroll": "main" }, back, content, undo, toast),
        sheet,
        ready ? h("nav", { class: "sp-nav", "aria-label": "Balto" }, ...bottom.map(([route, name, label]) => h("button", { "aria-current": ui2.route === route || route === "more" && UNDER_MORE.includes(ui2.route) ? "page" : null, "data-fid": `nav-${route}`, onclick: () => a.go(route) }, icon(name, { size: 18 }), h("span", {}, label), route === "inbox" && s.unread > 0 ? h("i", { class: "dot", role: "img", "aria-label": "unread" }) : null))) : null
      )
    );
  }

  // extension-next-2/src/ui/app/app.ts
  var root = document.getElementById("root");
  var start = viewStart();
  var ROUTES = ["home", "tree", "inbox", "days", "claude", "more", "team", "projects", "agreement", "settings", "space"];
  var initial = start.route;
  var UNDO_MS = 8e3;
  var snapshot = null;
  var ui = {
    view: start.view,
    route: ROUTES.includes(initial) ? initial : "home",
    tab: "waiting",
    stage: null,
    later: [],
    more: [],
    openTickets: [],
    openKey: null,
    menu: null,
    sheet: null,
    sheetKey: null,
    showSnoozed: false,
    showDismissed: false,
    filter: "",
    undo: null,
    keysHelp: false,
    inboxOnlyMine: false,
    inboxComments: false,
    inboxEarlier: null,
    busy: null,
    error: null,
    toast: null,
    onTabKey: null,
    space: { groups: null, groupId: null, projects: null, chosen: [], name: "", created: null },
    trackForm: { groups: null, groupId: null, projects: null, chosen: null },
    agreement: EMPTY_AGREEMENT_FORM,
    note: null,
    claude: { ...EMPTY_CLAUDE }
  };
  var claudeWasOn = false;
  var claudeReading = 0;
  var views = () => snapshot ? [...snapshot.waiting, ...snapshot.mine, ...snapshot.needsReviewer, ...snapshot.team, ...snapshot.snoozed, ...snapshot.dismissed] : [];
  function syncDraft() {
    const t = snapshot?.teamFile?.agreement;
    if (!t || !snapshot?.space?.admin) {
      ui.agreement = { ...ui.agreement, draft: null, base: null, touched: false };
      return;
    }
    if (ui.agreement.touched || ui.agreement.base === t.version) return;
    ui.agreement = { ...ui.agreement, draft: draftOf(t), base: t.version, check: null };
  }
  function syncClaude() {
    if (!snapshot) return;
    if (claudeWasOn && !snapshot.claudeTab) {
      ui.claude = { ...EMPTY_CLAUDE };
      claudeReading += 1;
    }
    claudeWasOn = snapshot.claudeTab;
  }
  var drawn = "";
  var signature = () => JSON.stringify(snapshot, (key, value) => key === "now" || key === "commitChoices" ? void 0 : value);
  var draw = () => {
    syncDraft();
    syncClaude();
    drawn = signature();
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
  var undoTimer;
  function offerUndo(undo) {
    ui.undo = undo;
    clearTimeout(undoTimer);
    if (undo) undoTimer = setTimeout(() => (ui.undo = null, draw()), UNDO_MS);
  }
  async function call(message, toast) {
    return through(() => send(message), toast);
  }
  async function through(asked, toast) {
    ui.busy = "Asking GitLab\u2026";
    ui.error = null;
    ui.menu = null;
    offerUndo(null);
    draw();
    const answer = await asked();
    if (!answer) {
      ui.busy = null;
      draw();
      return null;
    }
    snapshot = answer.snapshot;
    ui.busy = null;
    if (answer.ok) {
      ui.sheet = null;
      ui.sheetKey = null;
      say(toast);
    } else ui.error = answer.error;
    draw();
    return answer.ok ? answer.data ?? true : null;
  }
  function reveal(key) {
    const row = Array.from(root.querySelectorAll("[data-row]")).find((r) => r.dataset.row === key);
    row?.scrollIntoView?.({ block: "nearest" });
    row?.querySelector(".rowlink")?.focus({ preventScroll: true });
  }
  var claudeScroller = () => root.querySelector(".claude")?.closest("[data-scroll], .fv-main") ?? null;
  var claudeToEnd = () => {
    const scroller = claudeScroller();
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
  };
  function drawClaude() {
    if (!snapshot || ui.route !== "claude") return;
    const old = { log: document.getElementById("claude-log"), bar: document.getElementById("claude-bar"), notice: document.getElementById("claude-notice") };
    if (!old.log || !old.bar || !old.notice) return draw();
    const scroller = claudeScroller();
    const atEnd = scroller ? scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 80 : false;
    const active = document.activeElement;
    const fid = active instanceof HTMLElement && old.bar.contains(active) ? active.dataset.fid ?? null : null;
    const parts = claudeParts(snapshot, ui, actions);
    old.log.replaceWith(parts.log);
    old.bar.replaceWith(parts.bar);
    old.notice.replaceWith(parts.notice);
    if (fid) Array.from(parts.bar.querySelectorAll("[data-fid]")).find((el) => el.dataset.fid === fid)?.focus({ preventScroll: true });
    if (atEnd) claudeToEnd();
  }
  var claudeIsLost = (error) => error === "unreachable" || error === "code_invalid" || error === "bridge_old";
  async function claudeState() {
    const answer = await claude({ type: "claude:state" });
    const link = answer.ok ? answer.data : { state: "none" };
    ui.claude = { ...ui.claude, link, busy: false };
    if (link.state === "connected") ui.claude = applySessions(ui.claude, link.sessions, link.open);
    draw();
  }
  var CLAUDE_LIST_EVERY_MS = 3e3;
  async function claudeFollow() {
    const mine = claudeReading += 1;
    const current = () => mine === claudeReading && ui.route === "claude" && snapshot?.claudeTab === true && ui.claude.link?.state === "connected";
    let failed = false;
    try {
      for (; ; ) {
        if (!current()) return;
        const session = ui.claude.selected;
        if (session === null) {
          const answer2 = await claude({ type: "claude:sessions" });
          if (!current()) return;
          if (!answer2.ok) return void (failed = true);
          const lists = answer2.data;
          ui.claude = applySessions(ui.claude, lists.sessions, lists.open);
          drawClaude();
          if (ui.claude.selected === null) await new Promise((resolve) => setTimeout(resolve, CLAUDE_LIST_EVERY_MS));
          continue;
        }
        if (shownOpen(ui.claude)) {
          const first = ui.claude.events.length === 0;
          const answer2 = await claude({ type: "claude:transcript", session });
          if (!current()) return;
          if (!answer2.ok) {
            if (answer2.error !== "no_conversation") return void (failed = true);
            const lists = await claude({ type: "claude:sessions" });
            if (!current()) return;
            if (!lists.ok) return void (failed = true);
            const both = lists.data;
            ui.claude = applySessions(ui.claude, both.sessions, both.open.filter((s) => s.id !== session));
            drawClaude();
            continue;
          }
          ui.claude = applyTranscript(ui.claude, session, answer2.data);
          drawClaude();
          if (first && ui.claude.selected === session) claudeToEnd();
          await new Promise((resolve) => setTimeout(resolve, CLAUDE_LIST_EVERY_MS));
          continue;
        }
        const from = ui.claude.next;
        const answer = await claude({ type: "claude:events", session, from, wait: true });
        if (!current()) return;
        if (!answer.ok) {
          const list2 = answer.error === "no_conversation" ? await claude({ type: "claude:sessions" }) : answer;
          if (!current()) return;
          if (!list2.ok) return void (failed = true);
          const lists = list2.data;
          ui.claude = applySessions(ui.claude, lists.sessions, lists.open);
          if (ui.claude.selected === session) return void (failed = true);
          drawClaude();
          continue;
        }
        ui.claude = applyEvents(ui.claude, session, answer.data);
        drawClaude();
        if (from === 0 && ui.claude.selected === session) claudeToEnd();
      }
    } finally {
      if (failed && mine === claudeReading) void claudeState().then(() => mine === claudeReading && ui.claude.link?.state === "connected" ? setTimeout(() => mine === claudeReading ? void claudeFollow() : void 0, 2e3) : void 0);
    }
  }
  async function claudeLoad() {
    if (!snapshot?.claudeTab) return;
    await claudeState();
    claudeToEnd();
    void claudeFollow();
  }
  var unreadKept = null;
  function keepUnread() {
    if (!snapshot || !unreadKept || ui.route !== "inbox") return;
    for (const group of snapshot.inbox) if (unreadKept.has(group.id)) group.unread = true;
  }
  function readInbox() {
    if (!snapshot) return;
    const comments = ui.inboxComments === true;
    if (comments ? !snapshot.comments.unread : snapshot.unread === 0) return;
    unreadKept = /* @__PURE__ */ new Set([...unreadKept ?? [], ...snapshot.inbox.filter((g) => g.unread && g.comments !== null === comments).map((g) => g.id)]);
    void send({ type: "inbox:read", ...comments ? { comments: true } : {} }).then((a) => (snapshot = a.snapshot, keepUnread(), draw()));
  }
  var actions = {
    go(route) {
      ui.route = route;
      ui.sheet = null;
      ui.sheetKey = null;
      ui.menu = null;
      ui.error = null;
      ui.note = null;
      unreadKept = null;
      if (ui.view === "full") routeChanged(route);
      if (route === "claude") void claudeLoad();
      if (route === "inbox") readInbox();
      draw();
    },
    tab(tab) {
      ui.tab = tab;
      ui.menu = null;
      draw();
    },
    stage(stage, scope) {
      ui.stage = stage;
      if (scope) ui.tab = scope;
      ui.menu = null;
      draw();
    },
    later(key) {
      ui.later = [...ui.later.filter((k) => k !== key), key];
      if (ui.openKey === key) ui.openKey = null;
      ui.menu = null;
      draw();
    },
    showMore(list2) {
      ui.more = [...ui.more, list2];
      draw();
    },
    ticket(id) {
      ui.openTickets = ui.openTickets.includes(id) ? ui.openTickets.filter((t) => t !== id) : [...ui.openTickets, id];
      draw();
    },
    async ticketAct(item, act) {
      const name = item.ticket ?? "The ticket";
      if (act === "dismiss") {
        const views2 = item.views.filter((v) => v.actions.includes("dismiss"));
        const keys = views2.map((v) => v.key);
        if (keys.length === 0 || !await call({ type: "ticket", act: "dismiss", keys }, null)) return;
        const held = views2.some((v) => v.onMe && v.role === "reviewer");
        offerUndo({ text: `${name}: ${keys.length} ${keys.length === 1 ? "MR is" : "MRs are"} dismissed.${held ? " You are still the reviewer in GitLab." : ""}`, undo: { type: "ticket", act: "restore", keys }, said: "Back in your list", handOffKey: null });
      } else {
        const until = snapshot?.commitChoices[snapshot.commitChoices.length - 1]?.by;
        const keys = item.views.filter((v) => v.actions.includes("snooze") && !v.snoozedUntil).map((v) => v.key);
        if (!until || keys.length === 0 || !await call({ type: "ticket", act: "snooze", keys, until }, null)) return;
        offerUndo({ text: `${name}: ${keys.length} ${keys.length === 1 ? "review is" : "reviews are"} hidden until ${dayAndTime(until)}.`, undo: { type: "ticket", act: "snooze", keys, until: null }, said: "Back in your list", handOffKey: null });
      }
      draw();
    },
    show(key, sheet = null) {
      if (!snapshot) return;
      if (snapshot.snoozed.some((v) => v.key === key)) ui.showSnoozed = true;
      else if (snapshot.dismissed.some((v) => v.key === key)) ui.showDismissed = true;
      else if (snapshot.waiting.some((v) => v.key === key)) ui.tab = "waiting";
      else if (snapshot.mine.some((v) => v.key === key)) ui.tab = "mine";
      else ui.tab = "team";
      ui.route = "home";
      ui.filter = "";
      const other = snapshot.mode === "team" || ui.tab !== "team" ? void 0 : [...snapshot.needsReviewer, ...snapshot.team].find((v) => v.key === key);
      ui.stage = other ? stageOf(other) : null;
      ui.openKey = key;
      ui.menu = null;
      ui.sheet = sheet;
      ui.sheetKey = sheet ? key : null;
      ui.error = null;
      if (ui.view === "full") routeChanged("home");
      draw();
      reveal(key);
    },
    toggle(key) {
      ui.openKey = ui.openKey === key ? null : key;
      ui.menu = null;
      ui.error = null;
      draw();
    },
    menu(id) {
      ui.menu = id;
      draw();
      if (id) focusMenu(root, id);
    },
    sheet(key, sheet) {
      ui.sheet = sheet;
      ui.sheetKey = key;
      ui.menu = null;
      ui.error = null;
      draw();
    },
    closeSheet() {
      ui.sheet = null;
      ui.sheetKey = null;
      ui.error = null;
      draw();
    },
    section(which, open) {
      if (which === "snoozed") ui.showSnoozed = open;
      else ui.showDismissed = open;
      draw();
    },
    setFilter(text) {
      ui.filter = text;
      draw();
    },
    keys(open) {
      ui.keysHelp = open;
      draw();
    },
    inboxOnlyMine(on) {
      ui.inboxOnlyMine = on;
      draw();
    },
    inboxComments(on) {
      ui.inboxComments = on;
      ui.inboxEarlier = null;
      if (ui.route === "inbox") readInbox();
      draw();
    },
    inboxEarlier(id) {
      ui.inboxEarlier = id;
      draw();
    },
    async dismiss(view) {
      const held = view.onMe && view.role === "reviewer";
      if (ui.openKey === view.key) ui.openKey = null;
      if (!await call({ type: "act", act: "dismiss", key: view.key }, null)) return;
      offerUndo({ text: held ? `!${view.iid} is dismissed. You are still its reviewer in GitLab.` : `!${view.iid} is dismissed.`, undo: { type: "act", act: "restore", key: view.key }, said: "Back in your list", handOffKey: held && view.actions.includes("cant_review") ? view.key : null });
      draw();
    },
    restore: (view) => void call({ type: "act", act: "restore", key: view.key }, "Back in your list"),
    async snooze(view, until) {
      if (!await call({ type: "act", act: "snooze", key: view.key, until }, until ? null : "Back in your list")) return;
      if (!until) return;
      if (ui.openKey === view.key) ui.openKey = null;
      offerUndo({ text: `!${view.iid} is hidden until ${dayAndTime(until)}.`, undo: { type: "act", act: "snooze", key: view.key, until: null }, said: "Back in your list", handOffKey: null });
      draw();
    },
    undo() {
      const undo = ui.undo;
      if (undo) void call(undo.undo, undo.said);
    },
    async handOffInstead() {
      const key = ui.undo?.handOffKey;
      if (!key || !ui.undo) return;
      if (await call(ui.undo.undo, null)) actions.show(key, "cant");
    },
    copy(text, said) {
      void copyText(text).then(
        () => (say(said), draw()),
        () => (ui.error = `${snapshot ? appName(snapshot) : "The host"} did not allow copying. The link is still under the title.`, draw())
      );
    },
    open: (url) => void openInGitLab(url),
    openMr: (view) => void openInGitLab(view.links.overview),
    openUrl: (url) => void openInGitLab(url),
    openFull: (route) => void openFullView(route),
    refresh: () => void call({ type: "refresh" }, "Read from GitLab just now"),
    forget(question, said) {
      void confirmIt(question).then((yes) => yes ? call({ type: "forget" }, said) : null);
    },
    act: (message, toast) => void call(message, toast),
    gitlabToken: (action, said) => void through(() => askGitLabToken(action), said),
    async loadGroups(form) {
      const groups = await call({ type: "space:groups" }, null);
      if (form === "space") ui.space = { ...ui.space, groups: groups ?? [] };
      else ui.trackForm = { ...ui.trackForm, groups: groups ?? [] };
      draw();
    },
    async pickGroup(form, groupId2) {
      const projects2 = await call({ type: "space:projects", groupId: groupId2 }, null);
      if (form === "space") ui.space = { ...ui.space, groupId: groupId2, projects: projects2 ?? [], chosen: [] };
      else ui.trackForm = { ...ui.trackForm, groupId: groupId2, projects: projects2 ?? [] };
      draw();
    },
    setSpaceForm(change) {
      ui.space = { ...ui.space, ...change };
      draw();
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
    async claudeConnect(code) {
      const parsed = parseCode(code);
      if (!parsed) {
        ui.claude = { ...ui.claude, error: "not_a_code" };
        return draw();
      }
      const allowed = await allowAddress(parsed.pattern).catch(() => false);
      if (!allowed) {
        ui.claude = { ...ui.claude, error: "not_allowed" };
        return draw();
      }
      ui.claude = { ...ui.claude, busy: true, error: null };
      draw();
      const answer = await claude({ type: "claude:connect", code });
      const link = answer.ok ? answer.data : null;
      ui.claude = link ? link.state === "connected" ? applySessions({ ...EMPTY_CLAUDE, link }, link.sessions, link.open) : { ...EMPTY_CLAUDE, link } : { ...ui.claude, busy: false, error: answer.ok ? null : answer.error };
      draw();
      void claudeFollow();
    },
    async claudeDisconnect() {
      await claude({ type: "claude:disconnect" });
      ui.claude = { ...EMPTY_CLAUDE, link: { state: "none" } };
      draw();
    },
    claudeRetry() {
      ui.claude = { ...ui.claude, busy: true, error: null };
      draw();
      void claudeLoad();
    },
    // Not drawn again: the field already shows what was typed.
    claudeDraft: (text) => void (ui.claude.draft = text),
    async claudeSend() {
      const text = ui.claude.draft.trim();
      const shown = ui.claude.selected;
      if (!text || ui.claude.busy || ui.claude.link?.state !== "connected" || shownSession(ui.claude)?.running) return;
      const elsewhere2 = shownOpen(ui.claude);
      ui.claude = { ...ui.claude, busy: true, error: null };
      drawClaude();
      const answer = await claude(elsewhere2 ? { type: "claude:copy", from: elsewhere2.id, text } : { type: "claude:prompt", session: shown, text });
      if (!answer.ok) {
        ui.claude = { ...ui.claude, busy: false, error: answer.error };
        if (claudeIsLost(answer.error)) return void claudeState();
        draw();
        return void claudeFollow();
      }
      const taken = answer.data;
      const sent = { ...ui.claude, busy: false, draft: "" };
      ui.claude = applySessions(sent.selected === shown ? selectSession(sent, taken.session) : sent, taken.sessions);
      draw();
      claudeToEnd();
      void claudeFollow();
    },
    async claudeStop() {
      const session = ui.claude.selected;
      if (session === null) return;
      const answer = await claude({ type: "claude:stop", session });
      if (answer.ok) return;
      ui.claude = { ...ui.claude, error: answer.error };
      draw();
    },
    async claudeNew() {
      const answer = await claude({ type: "claude:new" });
      if (!answer.ok) {
        ui.claude = { ...ui.claude, error: answer.error };
        return claudeIsLost(answer.error) ? void claudeState() : draw();
      }
      const added = answer.data;
      ui.claude = applySessions(selectSession({ ...ui.claude, error: null }, added.session), added.sessions);
      draw();
      root.querySelector('[data-fid="claude-prompt"]')?.focus();
      void claudeFollow();
    },
    async claudeOpen() {
      const session = ui.claude.selected;
      if (session === null) return;
      const answer = await claude({ type: "claude:open", session });
      ui.claude = { ...ui.claude, error: answer.ok ? null : answer.error };
      if (answer.ok) say("Shown in VS Code");
      draw();
    },
    claudeSelect(session) {
      if (session === ui.claude.selected) return;
      ui.claude = selectSession(ui.claude, session);
      draw();
      void claudeFollow();
    },
    async claudeClose(session) {
      const closing = sessionsOf(ui.claude).find((s) => s.id === session);
      if (!closing) return;
      if (closing.running && !await confirmIt("Close this conversation? Claude is working in it and will be stopped.")) return;
      const closed = await claude({ type: "claude:close", session });
      const answer = !closed.ok && closed.error === "no_conversation" ? await claude({ type: "claude:sessions" }) : closed;
      if (!answer.ok) {
        ui.claude = { ...ui.claude, error: answer.error };
        return claudeIsLost(answer.error) ? void claudeState() : draw();
      }
      const lists = answer.data;
      ui.claude = applySessions({ ...ui.claude, error: null }, lists.sessions, lists.open);
      draw();
      root.querySelector('[data-fid="claude-prompt"]')?.focus({ preventScroll: true });
      void claudeFollow();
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
    const url = await activeMrUrl().catch(() => null);
    const key = views().find((v) => sameMr(url ?? void 0, v.links.overview))?.key ?? null;
    if (key !== ui.onTabKey) {
      ui.onTabKey = key;
      draw();
    }
  }
  async function load() {
    const answer = await send({ type: "snapshot" });
    snapshot = answer.snapshot;
    keepUnread();
    if (snapshot.focus) {
      const focus = snapshot.focus;
      await send({ type: "focus", key: null });
      if (focus.key) {
        actions.show(focus.key, focus.sheet ?? null);
        void followTab();
        return;
      }
    }
    if (signature() !== drawn) draw();
    void followTab();
  }
  document.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || !snapshot) return;
    const target = e.target;
    if (target.closest('[role="menu"], [role="dialog"]')) return;
    const field2 = target.closest("input, textarea, select");
    if (field2) {
      if (e.key === "Escape" && field2 instanceof HTMLInputElement && field2.dataset.fid === "filter") actions.setFilter("");
      return;
    }
    const rows = Array.from(root.querySelectorAll("[data-row]"));
    const row = target.closest("[data-row]");
    const focusRow = (r) => r?.querySelector(".rowlink")?.focus();
    const done = () => (e.preventDefault(), void 0);
    if (e.key === "/") {
      const filter = root.querySelector('[data-fid="filter"]');
      if (filter) return done(), filter.focus();
      return;
    }
    if (e.key === "?") return done(), actions.keys(true);
    if (e.key === "z" || e.key === "Z") return ui.undo ? (done(), actions.undo()) : void 0;
    if ((e.key === "n" || e.key === "N") && ui.route === "home") {
      const later = root.querySelector('[data-fid="later"]');
      if (later) return done(), later.click();
    }
    if (!row) {
      if ((e.key === "j" || e.key === "ArrowDown") && target === document.body) return done(), focusRow(rows[0]);
      return;
    }
    const at = rows.indexOf(row);
    const key = row.dataset.row ?? "";
    const view = views().find((v) => v.key === key);
    if (e.key === "ArrowDown" || e.key === "j" || e.key === "J") return done(), focusRow(rows[Math.min(rows.length - 1, at + 1)]);
    if (e.key === "ArrowUp" || e.key === "k" || e.key === "K") return done(), focusRow(rows[Math.max(0, at - 1)]);
    if (!view) return;
    const again = () => reveal(key);
    if (e.key === "o" || e.key === "O") return done(), actions.open(view.links.overview);
    if (e.key === "c" || e.key === "C") return done(), actions.open(view.links.changes);
    if (e.key === "ArrowRight" && ui.openKey !== key && !view.dismissedAt) return done(), actions.toggle(key), again();
    if ((e.key === "ArrowLeft" || e.key === "Escape") && ui.openKey === key) return done(), actions.toggle(key), again();
    if ((e.key === "m" || e.key === "M") && row.dataset.rowid && row.querySelector("[data-menu-button]")) return done(), actions.menu(row.dataset.rowid);
    if ((e.key === "s" || e.key === "S") && view.actions.includes("snooze") && !view.snoozedUntil) {
      const until = snapshot.commitChoices[snapshot.commitChoices.length - 1]?.by;
      if (until) return done(), void actions.snooze(view, until);
    }
    if ((e.key === "x" || e.key === "X") && view.actions.includes("dismiss")) return done(), void actions.dismiss(view);
    return void 0;
  });
  document.addEventListener("click", (event) => {
    if (!ui.menu) return;
    const target = event.target;
    if (target.closest?.('[role="menu"], [data-menu-button]')) return;
    ui.menu = null;
    draw();
  });
  var pending;
  onChanged(() => {
    clearTimeout(pending);
    pending = setTimeout(() => void load(), 300);
  });
  setInterval(() => void load(), 3e4);
  onActiveMr(() => void followTab());
  onGo((route) => ROUTES.includes(route) ? actions.go(route) : void 0);
  draw();
  void load().then(() => ui.route === "claude" ? void claudeLoad() : void 0);
})();
