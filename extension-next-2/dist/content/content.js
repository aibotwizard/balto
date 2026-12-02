"use strict";
(() => {
  // extension-next-2/src/gitlab/gitlab_url.ts
  function gitlabPageOf(base2, link) {
    let url;
    let root;
    try {
      url = new URL(link);
      root = new URL(base2);
    } catch {
      return null;
    }
    if (url.origin.toLowerCase() !== root.origin.toLowerCase()) return null;
    const prefix = root.pathname.replace(/\/+$/, "");
    const path = url.pathname;
    if (prefix && path.toLowerCase() !== prefix.toLowerCase() && !path.toLowerCase().startsWith(`${prefix.toLowerCase()}/`)) return null;
    const rest = decodeURIComponent(path.slice(prefix.length));
    const mr = /^\/(.+?)\/-\/merge_requests\/(\d+)(?:\/.*)?$/.exec(rest);
    if (mr && Number(mr[2]) >= 1) return { kind: "merge_request", projectPath: mr[1], iid: Number(mr[2]) };
    const list = /^\/(.+?)\/-\/merge_requests\/?$/.exec(rest);
    if (list) return { kind: "overview", projectPath: list[1] };
    return null;
  }

  // extension-next-2/src/gitlab/guard.ts
  var PROJECT = "[^/?#]+";
  var FILE = /^(team\.json|members\/[A-Za-z0-9_.-]+\.json)$/;
  var WRITE_RULES = [
    // UC-25, UC-06 A4, UC-07: the reviewer field, and nothing else of the MR.
    { method: "PUT", path: new RegExp(`^/api/v4/projects/${PROJECT}/merge_requests/\\d+$`), keys: ["reviewer_ids"], required: ["reviewer_ids"] },
    // The team space's files: team.json and one member file.
    { method: "POST", path: new RegExp(`^/api/v4/projects/${PROJECT}/repository/files/[^/?#]+$`), keys: ["branch", "content", "commit_message", "encoding"], required: ["branch", "content", "commit_message"] },
    { method: "PUT", path: new RegExp(`^/api/v4/projects/${PROJECT}/repository/files/[^/?#]+$`), keys: ["branch", "content", "commit_message", "last_commit_id", "encoding"], required: ["branch", "content", "commit_message", "last_commit_id"] },
    // UC-29: the team space itself.
    { method: "POST", path: /^\/api\/v4\/projects$/, keys: ["name", "path", "namespace_id", "topics", "visibility", "initialize_with_readme", "description"], required: ["name", "path", "namespace_id", "topics"] },
    { method: "POST", path: new RegExp(`^/api/v4/projects/${PROJECT}/repository/branches$`), keys: ["branch", "ref"], required: ["branch", "ref"] }
  ];
  function allowedWrite(method, path, body) {
    const rule = WRITE_RULES.find((r) => r.method === method && r.path.test(path));
    if (!rule) return { ok: false, reason: `Balto does not ${method} ${path}` };
    const keys = Object.keys(body);
    const extra = keys.filter((k) => !rule.keys.includes(k));
    if (extra.length > 0) return { ok: false, reason: `Balto does not send ${extra.join(", ")} to ${path}` };
    const missing = rule.required.filter((k) => !keys.includes(k));
    if (missing.length > 0) return { ok: false, reason: `${path} needs ${missing.join(", ")}` };
    const file = /\/repository\/files\/([^/?#]+)$/.exec(path);
    if (file && !FILE.test(decodeURIComponent(file[1] ?? ""))) return { ok: false, reason: `Balto writes only team.json and member files, not ${decodeURIComponent(file[1] ?? "")}` };
    if (rule.keys.includes("reviewer_ids") && (!Array.isArray(body.reviewer_ids) || !body.reviewer_ids.every((id) => Number.isInteger(id)))) return { ok: false, reason: "reviewer_ids must be user ids" };
    return { ok: true };
  }

  // extension-next-2/src/content/bridge.ts
  async function runWrite(request, base2, page = document, doFetch = fetch) {
    const verdict = allowedWrite(request.method, request.path, request.body);
    if (!verdict.ok) return { error: verdict.reason };
    const csrf = page.querySelector('meta[name="csrf-token"]')?.getAttribute("content") ?? "";
    const response = await doFetch(`${base2}${request.path}`, {
      method: request.method,
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", Accept: "application/json", "X-CSRF-Token": csrf, "X-Requested-With": "XMLHttpRequest" },
      body: JSON.stringify(request.body)
    });
    const headers = {};
    response.headers.forEach((value, key) => {
      headers[key.toLowerCase()] = value;
    });
    let body = null;
    try {
      body = await response.json();
    } catch {
      body = null;
    }
    return { status: response.status, headers, body };
  }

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
      const base3 = tidy(stated ?? `${location2.origin}${contextPath}`);
      if (!base3) return null;
      const version = application.getAttribute("data-version") || meta('meta[name="ajs-version-number"]');
      return { kind: "jira", base: base3, version: version || null, projectPath: null, pageType: null };
    }
    const body = page.body;
    if (meta('meta[property="og:site_name"]') !== "GitLab" || !body?.hasAttribute("data-page")) return null;
    const projectPath = body.getAttribute("data-project-full-path") || null;
    let root = null;
    for (const link of Array.from(page.querySelectorAll('link[rel="stylesheet"][href], script[src]'))) {
      const ref = link.getAttribute("href") ?? link.getAttribute("src") ?? "";
      const match = /^(\/[^?#]*?)?\/assets\//.exec(ref);
      if (match) {
        root = match[1] ?? "";
        break;
      }
    }
    if (root === null && projectPath) {
      const at = location2.pathname.indexOf(`/${projectPath}/`);
      if (at >= 0) root = location2.pathname.slice(0, at);
    }
    if (root === null) return null;
    const base2 = tidy(`${location2.origin}${root}`);
    if (!base2) return null;
    return { kind: "gitlab", base: base2, version: null, projectPath, pageType: body.getAttribute("data-page") || null };
  }

  // extension-next-2/src/words.ts
  function duration(minutes) {
    const m = Math.max(0, Math.round(minutes));
    if (m < 60) return `${m} min`;
    const h = Math.floor(m / 60);
    const rest = m % 60;
    return rest === 0 ? `${h} h` : `${h} h ${rest} min`;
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
  var firstName = (name) => name.split(/\s+/)[0] ?? name;

  // extension-next-2/src/content/pill.ts
  function pillText(input2) {
    const v = input2.view;
    if (!v) return null;
    if (v.dismissedAt) return { text: `Dismissed \xB7 ${v.onMe ? "you hold it" : v.holders.length > 0 && v.state !== "needs_reviewer" ? `${v.holders.map((p) => firstName(p.name)).join(", ")} ${v.holders.length > 1 ? "hold" : "holds"} it` : "nobody holds it"}`, late: false };
    if (v.draft || v.state === "draft") return { text: "Draft \xB7 no clock", late: false };
    if (v.state === "automated_checks") return { text: "Pipeline holds it", late: false };
    if (v.state === "needs_reviewer") return { text: `Nobody holds it \xB7 ${v.role === "author" ? "Set one" : v.actions.includes("take") ? "Take it" : "needs a reviewer"}`, late: false };
    if (v.state === "with_author") return { text: v.role === "author" ? "You hold it \xB7 answer the review" : `${firstName(v.author.name)} holds it \xB7 answering the review`, late: false };
    if (v.state === "ready_to_merge") return { text: v.role === "author" ? "You hold it \xB7 ready to merge" : `${firstName(v.author.name)} holds it \xB7 ready to merge`, late: false };
    if (v.state === "waiting_for_review") {
      const who = v.onMe ? "You hold it" : `${v.holders.map((p) => firstName(p.name)).join(", ")} ${v.holders.length > 1 ? "hold" : "holds"} it`;
      if (v.commitment) return { text: `${who} \xB7 committed`, late: false };
      return { text: `${who} \xB7 ${clockText(v.clock)}`, late: v.clock.kind === "late" };
    }
    return null;
  }
  var STYLE = `
:host { all: initial; }
* { box-sizing: border-box; font-family: Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
.dock { position: fixed; right: 18px; bottom: 18px; z-index: 2147483000; color: #1A1A17; font-size: 14px; line-height: 20px; }
.pill { display: flex; align-items: center; gap: 8px; padding: 7px 14px 7px 9px; border: 1px solid #E6E2D9; border-radius: 999px; background: #fff; box-shadow: 0 8px 24px -6px rgba(26,26,23,.14); font: 600 13px/18px inherit; cursor: pointer; color: inherit; }
.pill.late { border-color: #A8221B; color: #A8221B; box-shadow: 0 0 0 3px rgba(217,45,32,.18), 0 8px 24px -6px rgba(217,45,32,.35); }
.pill.soon { border-color: #B54708; color: #B54708; background: #FFFAEB; }
.mark { display: inline-grid; place-items: center; width: 18px; height: 18px; border-radius: 5px; background: #4F46E5; flex: none; }
.mark::after { content: ""; width: 8px; height: 8px; border-radius: 50%; background: #F2A53A; }
.card { width: 320px; border: 1px solid #E6E2D9; border-radius: 16px; background: #F6F4EF; box-shadow: 0 28px 64px -16px rgba(26,26,23,.30); overflow: hidden; }
.head { display: flex; align-items: center; gap: 8px; padding: 8px 12px; border-bottom: 1px solid #E6E2D9; background: #fff; font-weight: 650; }
.grow { flex: 1; }
.icon { border: 0; background: none; font-size: 16px; cursor: pointer; color: #5C584F; width: 28px; height: 28px; border-radius: 8px; }
.icon:hover { background: #ECE9E1; }
.body { padding: 12px; display: flex; flex-direction: column; gap: 10px; }
.muted { color: #5C584F; font-size: 12px; }
.btn { min-height: 34px; padding: 6px 14px; border: 0; border-radius: 10px; background: #ECE9E1; font: 600 13px/18px inherit; cursor: pointer; color: inherit; }
.btn.primary { background: #4F46E5; color: #fff; }
.btn[disabled] { opacity: .55; cursor: wait; }
.link { border: 0; background: none; padding: 0; color: #4F46E5; font-weight: 600; text-decoration: underline; cursor: pointer; align-self: flex-start; font-size: 13px; }
.error { color: #A8221B; font-size: 13px; }
button:focus-visible { outline: 2px solid #4F46E5; outline-offset: 2px; }
@media (prefers-color-scheme: dark) {
  .dock { color: #F2F0EA; }
  .pill, .head { background: #1B1B18; border-color: #302F2B; }
  .card { background: #11110F; border-color: #302F2B; }
  .muted { color: #B5B1A6; }
  .btn { background: #2A2A26; }
  .btn.primary { background: #A9A4FF; color: #15142B; }
  .link { color: #A9A4FF; }
  .pill.late { color: #FF9E8F; border-color: #FF9E8F; }
  .pill.soon { color: #FEC84B; border-color: #FEC84B; background: #2B2414; }
}`;
  function renderPill(host2, input2, state2, actions, redraw2) {
    const words = pillText(input2);
    host2.replaceChildren();
    if (!words) return;
    const style = document.createElement("style");
    style.textContent = STYLE;
    const dock = document.createElement("div");
    dock.className = "dock";
    dock.setAttribute("role", "region");
    dock.setAttribute("aria-label", "Balto");
    host2.append(style, dock);
    const button = (cls, text, onclick, disabled = false) => {
      const b = document.createElement("button");
      b.className = cls;
      b.textContent = text;
      b.disabled = disabled;
      b.addEventListener("click", onclick);
      return b;
    };
    if (!state2.open) {
      const calm = Boolean(input2.view?.dismissedAt);
      const pill = button(`pill ${calm ? "" : words.late || input2.view?.level === "late" ? "late" : input2.view?.level === "soon" ? "soon" : ""}`, "", () => (state2.open = true, redraw2()));
      const mark2 = document.createElement("span");
      mark2.className = "mark";
      mark2.setAttribute("aria-hidden", "true");
      pill.append(mark2, words.text);
      pill.setAttribute("aria-expanded", "false");
      dock.append(pill);
      return;
    }
    const v = input2.view;
    const card = document.createElement("div");
    card.className = "card";
    const head = document.createElement("div");
    head.className = "head";
    const mark = document.createElement("span");
    mark.className = "mark";
    const title = document.createElement("span");
    title.textContent = "Balto";
    const grow = document.createElement("span");
    grow.className = "grow";
    const collapse = button("icon", "\u2013", () => (state2.open = false, redraw2()));
    collapse.setAttribute("aria-label", "Collapse");
    head.append(mark, title, grow, collapse);
    const body = document.createElement("div");
    body.className = "body";
    const line = document.createElement("b");
    line.textContent = words.text;
    body.append(line);
    const run = (act, username) => async () => {
      state2.busy = true;
      state2.message = null;
      redraw2();
      const error = await actions.act(act, username);
      state2.busy = false;
      state2.message = error ?? "Done in GitLab. Reload the page to see it in GitLab's Reviewers.";
      redraw2();
    };
    const hide = (act) => async () => {
      state2.busy = true;
      state2.message = null;
      redraw2();
      const error = await actions.hide(act);
      state2.busy = false;
      state2.message = error;
      redraw2();
    };
    if (v.actions.includes("restore")) body.append(button("btn primary", "Restore", hide("restore"), state2.busy));
    const next = v.suggestion;
    if (next && v.actions.includes("set_reviewer")) {
      const why = document.createElement("p");
      why.className = "muted";
      why.textContent = `${firstName(next.name)} is next: ${next.today} today, ${next.week} this week.`;
      body.append(why, button("btn primary", `Set ${firstName(next.name)} as reviewer in GitLab \u2197`, run("set_reviewer", next.username), state2.busy));
    }
    if (next && v.actions.includes("reassign")) body.append(button("btn primary", `Reassign to ${firstName(next.name)} in GitLab \u2197`, run("reassign", next.username), state2.busy));
    if (v.actions.includes("take")) body.append(button("btn primary", "Take it in GitLab \u2197", run("take", input2.me), state2.busy));
    if (v.actions.includes("commit") || v.actions.includes("cant_review")) {
      const hint = document.createElement("p");
      hint.className = "muted";
      hint.textContent = "Commit to a time or hand it off in the side panel.";
      body.append(hint);
    }
    if (state2.message) {
      const p = document.createElement("p");
      p.className = state2.message.startsWith("Done") ? "muted" : "error";
      p.setAttribute("role", "status");
      p.textContent = state2.message;
      body.append(p);
      if (state2.message.startsWith("Done")) body.append(button("btn", "Reload the page", actions.reload));
    }
    body.append(button("link", "Open in the side panel", actions.openSidePanel));
    if (v.actions.includes("dismiss")) body.append(button("link", "Dismiss: hide from my lists", hide("dismiss"), state2.busy));
    card.append(head, body);
    dock.append(card);
  }

  // extension-next-2/src/content/content.ts
  var base = detectInstallation()?.base ?? location.origin;
  var host = document.createElement("balto-panel");
  var shadow = host.attachShadow({ mode: "open" });
  var state = { open: false, busy: false, message: null };
  var input = { view: null, me: "", mode: null, tracked: false };
  var currentKey = null;
  var redraw = () => renderPill(shadow, input, state, {
    async act(act, username) {
      if (!input.view) return "Balto does not know this MR.";
      const answer = await chrome.runtime.sendMessage({ type: "act", act, key: input.view.key, username });
      await refresh();
      return answer.ok ? null : answer.error ?? "GitLab did not accept this.";
    },
    async hide(act) {
      if (!input.view) return "Balto does not know this MR.";
      const answer = await chrome.runtime.sendMessage({ type: "act", act, key: input.view.key });
      await refresh();
      return answer.ok ? null : answer.error ?? "Balto could not do this.";
    },
    openSidePanel() {
      if (input.view) void chrome.runtime.sendMessage({ type: "page:sidepanel", key: input.view.key });
    },
    reload: () => location.reload()
  }, redraw);
  async function refresh() {
    const page = gitlabPageOf(base, location.href);
    if (!page || page.kind !== "merge_request") {
      currentKey = null;
      input = { view: null, me: "", mode: null, tracked: false };
      redraw();
      return;
    }
    const key = `${page.projectPath}!${page.iid}`;
    if (key !== currentKey) {
      currentKey = key;
      state.open = false;
      state.message = null;
      await chrome.runtime.sendMessage({ type: "page:mr", projectPath: page.projectPath, iid: page.iid }).catch(() => void 0);
    }
    const answer = await chrome.runtime.sendMessage({ type: "page:view", key }).catch(() => null);
    input = answer ?? { view: null, me: "", mode: null, tracked: false };
    if (!document.documentElement.contains(host)) document.documentElement.append(host);
    redraw();
  }
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (sender.id !== chrome.runtime.id) return;
    const m = message;
    if (m.type === "balto:gitlab-write") {
      void runWrite(message, base).then(sendResponse, (error) => sendResponse({ error: String(error) }));
      return true;
    }
    if (m.type === "balto:changed") void refresh();
    return void 0;
  });
  var last = location.href;
  setInterval(() => {
    if (location.href !== last) {
      last = location.href;
      void refresh();
    }
  }, 1e3);
  void refresh();
})();
