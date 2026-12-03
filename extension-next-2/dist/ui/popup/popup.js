"use strict";
(() => {
  // extension-next-2/src/content/detect.ts
  function detectInstallation(page = document, location2 = new URL(window.location.href)) {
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
    if (location2.protocol !== "https:" && location2.protocol !== "http:") return null;
    const application = page.querySelector('meta[name="application-name"]');
    if (application && (application.getAttribute("data-name") === "jira" || application.getAttribute("content") === "JIRA")) {
      const stated = meta('meta[name="ajs-base-url"]');
      const contextPath = meta('meta[name="ajs-context-path"]') ?? "";
      const base2 = tidy(stated ?? `${location2.origin}${contextPath}`);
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
      const at = location2.pathname.indexOf(`/${projectPath}/`);
      if (at >= 0) root2 = location2.pathname.slice(0, at);
    }
    if (root2 === null) return null;
    const base = tidy(`${location2.origin}${root2}`);
    if (!base) return null;
    return { kind: "gitlab", base, version: null, projectPath, pageType: body.getAttribute("data-page") || null };
  }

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
  function pill(tone, iconName, words, title) {
    return h("span", { class: `pillx ${tone}`, title: title ?? null }, iconName ? icon(iconName, { size: 12 }) : null, words);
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
    const state2 = view.draft ? "draft" : view.state;
    const [tone, iconName] = STATE_PILL[state2] ?? ["neutral", "eye"];
    return pill(tone, iconName, STATE_WORDS[state2] ?? state2);
  }
  function movePill(view, me) {
    if (view.state === "automated_checks" || view.draft) return null;
    if (view.onMe) return pill("solid", null, "Your move");
    const who = holderWords(view, me);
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

  // extension-next-2/src/gitlab/links.ts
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
    async openFullView(screen = "home") {
      const url = chrome.runtime.getURL(`ui/app.html?view=full#${screen}`);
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
  var send = (message) => host.send(message);
  var openInGitLab = (url) => host.openInGitLab(url);
  var openFullView = (screen = "home") => host.openFullView(screen);
  var openSidePanel = () => host.openSidePanel();

  // extension-next-2/src/ui/life.ts
  var STAGE_WORDS = { draft: "Draft", checks: "Pipeline", review: "Review", author: "Author", ready: "Ready" };
  var STAGE_HINT = { draft: "Draft: no clock runs", checks: "The pipeline holds it", review: "With the reviewers, or waiting for one to be set", author: "Back with its author", ready: "Approved: ready to merge" };
  var whereWords = (steps) => steps.filter((s) => s.count > 0).map((s) => `${s.count} in ${STAGE_WORDS[s.stage]}`).join(", ") || "no open MR";
  function lifeView(steps, label, o) {
    return h(
      "ol",
      { class: o.pick ? "life pickable" : "life", "aria-label": label },
      ...steps.map((step2) => {
        const at = step2.at === "behind" && o.ticks === false ? "ahead" : step2.at;
        const hint = o.counts && step2.count > 0 ? `${step2.count} ${step2.count === 1 ? "MR" : "MRs"} \xB7 ${STAGE_HINT[step2.stage]}` : STAGE_HINT[step2.stage];
        const picked = o.pick !== void 0 && o.selected === step2.stage;
        const parts = [
          h(
            "span",
            { class: `stepdot lvl-${step2.level}` },
            at === "now" ? h("span", { class: "wheel" }, icon("wheel", { size: 22 })) : null,
            at === "behind" ? icon("check", { size: 10 }) : null,
            at === "now" && o.counts ? h("span", { class: "stepcount" }, String(step2.count)) : null
          ),
          h("span", { class: "steplabel" }, STAGE_WORDS[step2.stage])
        ];
        const pick = o.pick;
        return h(
          "li",
          { class: picked ? `step ${at} picked` : `step ${at}`, "aria-current": at === "now" && !o.counts ? "step" : null, title: hint },
          ...pick ? [h("button", { type: "button", class: "stepbtn", "aria-pressed": String(picked), "aria-label": `${STAGE_WORDS[step2.stage]}: ${step2.count} ${step2.count === 1 ? "MR" : "MRs"}`, "data-fid": `stage-${step2.stage}`, disabled: step2.count === 0 && !picked, onclick: () => pick(step2.stage) }, ...parts)] : parts
        );
      })
    );
  }

  // extension-next-2/src/ui/row.ts
  var rowId = (list, key) => `${list}|${key}`;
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
  function menuItems(v, ctx, a) {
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
    const bar = h(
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
        h("div", { class: "rowline" }, h("span", { class: "rowfoot" }, ...foot), bar),
        menuOpen ? menuView(id, menuItems(v, ctx, a), { open: a.open, close: () => a.menu(null) }) : null,
        options.footer ?? null,
        open ? details(v, ctx, a, id) : null
      )
    );
  }

  // extension-next-2/src/ui/popup/view.ts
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
      s.setup === "ready" && s.links ? gitlabLink(s.links.myMrs, { class: "icon", title: "My merge requests in GitLab", "aria-label": "My merge requests in GitLab" }, a.row.open, icon("external")) : null,
      s.setup === "ready" ? iconButton("panel", "Open the side panel", { onclick: () => a.openSidePanel() }) : null,
      s.setup === "ready" ? iconButton("expand", "Open the full view", { onclick: () => a.openFullView() }) : null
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
        append(body, step(1), h("h2", {}, "Open your GitLab, then click the icon again."), h("p", { class: "muted" }, "Balto works with GitLab.com and with your company's own GitLab. It reads only the address you allow."));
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
    const ctx = { me, now: s.now, team: s.mode === "team", busy: st.busy !== null, snoozeUntil: s.commitChoices[s.commitChoices.length - 1]?.by ?? null, openKey: null, menu: st.menu, onTabKey: null };
    const list = (name, views, max) => h("div", { class: `card ${s.unreachableSince ? "dim" : ""}`, role: "list", "aria-label": name }, ...views.slice(0, max).map((v) => mrRow(v, ctx, a.row, { list: name, variant: "popup", showHolder: v.role === "author" })));
    if (st.justSetUp && s.iconOpens === "panel") append(body, h("p", { class: "banner going", role: "status" }, h("b", {}, "Balto is ready. "), "From now on the icon opens the side panel. ", h("button", { class: "link", onclick: () => a.openSidePanel() }, "Open the side panel")));
    const stages = s.queue.stages.team;
    if (stages.some((step2) => step2.count > 0)) append(body, lifeView(stages, `Open MRs: ${whereWords(stages)}`, { counts: true, ticks: false }));
    append(body, h("div", { class: "sect" }, h("h2", {}, "Waiting on me"), h("span", { class: "count" }, String(s.waiting.length))));
    if (s.waiting.length > 0) append(body, list("Waiting on me", s.waiting, MAX_WAITING));
    else {
      append(body, h("p", { class: "banner" }, "Nothing is waiting on you."));
      if (s.needsReviewer.length > 0) append(body, h("p", { class: "small", style: "margin-top:6px" }, `${s.needsReviewer.length} ${s.needsReviewer.length === 1 ? "MR needs" : "MRs need"} a reviewer \xB7 `, h("button", { class: "link", onclick: () => a.openSidePanel("team") }, "Open")));
    }
    const mine = s.mine.filter((v) => v.onMe || v.state === "needs_reviewer" || v.actions.includes("reassign"));
    const mineShown = mine.length > 0 ? mine : s.mine;
    if (mineShown.length > 0) {
      append(body, h("div", { class: "sect" }, h("h2", {}, "My MRs"), h("span", { class: "count" }, String(s.mine.length))));
      append(body, list("My MRs", mineShown, MAX_MINE));
    }
    const more = Math.max(0, s.waiting.length - MAX_WAITING) + Math.max(0, mineShown.length - MAX_MINE);
    const hidden = [more > 0 ? `${more} more` : null, s.snoozed.length > 0 ? `${s.snoozed.length} snoozed` : null, s.dismissed.length > 0 ? `${s.dismissed.length} dismissed` : null].filter(Boolean);
    if (hidden.length > 0) append(body, h("p", { class: "small", style: "margin-top:8px" }, `${hidden.join(" \xB7 ")} \xB7 `, h("button", { class: "link", onclick: () => a.openSidePanel() }, "Open in the side panel")));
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

  // extension-next-2/src/ui/popup/popup.ts
  var root = document.getElementById("root");
  var snapshot = null;
  var state = { detected: null, denied: false, greeted: false, busy: null, error: null, toast: null, menu: null, justSetUp: false };
  var draw = () => {
    applyTheme(snapshot?.theme);
    renderPopup(root, snapshot, state, actions);
  };
  async function run(busy, work, toast) {
    state.busy = busy;
    state.menu = null;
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
    chooseAlone: () => void run("Reading your merge requests\u2026", () => send({ type: "setup:alone" }), "Showing only your merge requests").then((ok) => (state.justSetUp = ok, draw())),
    chooseSpace: (path) => void run(`Reading ${path}\u2026`, () => send({ type: "setup:space", path }), "You are in your team").then((ok) => (state.justSetUp = ok, draw())),
    setUpSpace: () => void openFullView("space").then(() => window.close()),
    row: {
      open: (url) => void openInGitLab(url).then(() => window.close()),
      toggle: () => void 0,
      menu(id) {
        state.menu = id;
        draw();
        if (id) focusMenu(root, id);
      },
      act: (message, said) => void run("Asking GitLab\u2026", () => send(message), said),
      // The popup holds no sheet: what needs one continues in the side panel, on that MR.
      sheet: (key) => void showInSidePanel(key),
      inSidePanel: (key) => void showInSidePanel(key),
      dismiss: (view) => void run(null, () => send({ type: "act", act: "dismiss", key: view.key }), view.onMe && view.role === "reviewer" ? `!${view.iid} is dismissed. You are still its reviewer in GitLab.` : `!${view.iid} is dismissed. Restore it in the side panel.`),
      restore: (view) => void run(null, () => send({ type: "act", act: "restore", key: view.key }), "Back in your list"),
      snooze: (view, until) => void run(null, () => send({ type: "act", act: "snooze", key: view.key, until }), until ? `Hidden until ${dayAndTime(until)}` : "Back in your list"),
      copy: (text, said) => void navigator.clipboard.writeText(text).then(() => (state.toast = said, state.menu = null, draw()), () => (state.error = "Chrome did not allow copying.", draw()))
    },
    openSidePanel: (tab) => void (async () => {
      if (tab) await send({ type: "focus", key: null });
      if (await openSidePanel()) window.close();
      else await openFullView("home");
    })(),
    openFullView: (screen) => void openFullView(screen).then(() => window.close()),
    refresh: () => void run(null, () => send({ type: "refresh" })),
    setAvailability: (value) => void run(null, () => send({ type: "availability", availability: { state: value, until: null } }), snapshot?.mode === "team" ? "Saved for your team" : void 0)
  };
  async function showInSidePanel(key) {
    await send({ type: "focus", key });
    if (await openSidePanel()) window.close();
    else await openFullView("home");
  }
  document.addEventListener("click", (event) => {
    if (!state.menu || event.target.closest?.('[role="menu"], [data-menu-button]')) return;
    state.menu = null;
    draw();
  });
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
