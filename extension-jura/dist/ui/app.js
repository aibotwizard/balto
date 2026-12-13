"use strict";
(() => {
  // extension-jura/src/shared/protocol.ts
  var SECRET = /^[A-Za-z0-9_-]{16,200}$/;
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

  // extension-jura/src/shared/catalogue.ts
  var KEY = "^[A-Z][A-Z0-9_]{0,49}-[1-9][0-9]{0,9}$";
  var PROJECT = "^[A-Z][A-Z0-9_]{0,49}$";
  var ID = "^[1-9][0-9]{0,17}$";
  var TEXT_MAX = 32e3;
  var key = { type: "string", pattern: KEY, description: "An issue key, such as ATK-12" };
  var project = { type: "string", pattern: PROJECT, description: "A project key, such as ATK" };
  var board = { type: "integer", minimum: 1, description: "A board id" };
  var page = { startAt: { type: "integer", minimum: 0, maximum: 1e5 }, maxResults: { type: "integer", minimum: 1, maximum: 50 } };
  var names = (description) => ({ type: "array", items: { type: "string", minLength: 1, maxLength: 255 }, maxItems: 50, description });
  var custom = {
    type: "object",
    properties: {},
    additionalProperties: { type: ["string", "number", "null"], maxLength: TEXT_MAX },
    maxProperties: 20,
    description: "Custom fields by id (customfield_12345); only those the user named under Access"
  };
  var obj = (properties, required = []) => ({ type: "object", properties, required, additionalProperties: false });
  var OPERATIONS = [
    // ---------------------------------------------------------------- read
    { tool: "scope", words: "What am I allowed", group: "read", always: true, description: "Which projects, boards and custom fields you may use, whether this conversation is in Plan or Act, and the mode of every tool. Call it first.", input: obj({}) },
    { tool: "search", words: "Search issues", group: "read", description: "Search issues with JQL. Only issues of the projects in scope are returned; the query is combined with the scope.", input: obj({ jql: { type: "string", minLength: 1, maxLength: 2e3 }, ...page }, ["jql"]) },
    { tool: "get_issue", words: "Read an issue", group: "read", description: "Read one issue: summary, description, type, status, priority, labels, components, versions, people, parent, links, subtasks, dates and the allowed custom fields.", input: obj({ key }, ["key"]) },
    { tool: "list_comments", words: "Read comments", group: "read", description: "Read the comments of an issue, oldest first.", input: obj({ key, ...page }, ["key"]) },
    { tool: "list_transitions", words: "List possible transitions", group: "read", description: "The workflow transitions possible for an issue now, with the status each leads to.", input: obj({ key }, ["key"]) },
    { tool: "project_fields", words: "Issue types and fields of a project", group: "read", description: "The issue types of a project; with issueType (an id), the fields of that type when creating.", input: obj({ project, issueType: { type: "string", pattern: ID } }, ["project"]) },
    { tool: "list_boards", words: "List boards", group: "read", description: "The boards in scope.", input: obj({}) },
    { tool: "list_sprints", words: "List sprints of a board", group: "read", description: "The sprints of a board in scope.", input: obj({ board, state: { type: "string", enum: ["active", "future", "closed"] } }, ["board"]) },
    { tool: "board_issues", words: "Issues of a board, its backlog or a sprint", group: "read", description: "Issues of a board in scope: all of it, its backlog, or one of its sprints.", input: obj({ board, where: { type: "string", enum: ["board", "backlog", "sprint"] }, sprint: { type: "integer", minimum: 1 }, ...page }, ["board"]) },
    { tool: "assignable", words: "Who can be assigned", group: "read", description: "People who can be assigned an issue, optionally matching a name.", input: obj({ key, query: { type: "string", maxLength: 100 } }, ["key"]) },
    // ---------------------------------------------------------------- change
    { tool: "add_comment", words: "Add a comment", group: "change", description: "Add a comment to an issue, in Jira wiki markup.", input: obj({ key, body: { type: "string", minLength: 1, maxLength: TEXT_MAX } }, ["key", "body"]) },
    { tool: "edit_comment", words: "Edit a comment", group: "change", description: "Replace the text of a comment.", input: obj({ key, id: { type: "string", pattern: ID }, body: { type: "string", minLength: 1, maxLength: TEXT_MAX } }, ["key", "id", "body"]) },
    {
      tool: "edit_issue",
      words: "Edit an issue's fields",
      group: "change",
      description: "Set fields of an issue. Lists replace what is there. Only the fields named here can be set.",
      input: obj(
        {
          key,
          fields: obj({
            summary: { type: "string", minLength: 1, maxLength: 255 },
            description: { type: ["string", "null"], maxLength: TEXT_MAX },
            labels: { type: "array", items: { type: "string", pattern: "^[^\\s]{1,255}$" }, maxItems: 50 },
            components: names("Component names"),
            fixVersions: names("Version names"),
            priority: { type: "string", minLength: 1, maxLength: 60 },
            duedate: { type: ["string", "null"], pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
            custom
          })
        },
        ["key", "fields"]
      )
    },
    { tool: "transition", words: "Move an issue through its workflow", group: "change", description: "Move an issue with one of its possible transitions, named by the transition, its id or the status it leads to.", input: obj({ key, to: { type: "string", minLength: 1, maxLength: 100 }, resolution: { type: "string", minLength: 1, maxLength: 60 } }, ["key", "to"]) },
    { tool: "assign", words: "Assign an issue", group: "change", description: "Assign an issue to a person by username, or unassign it with null.", input: obj({ key, user: { type: ["string", "null"], maxLength: 255 } }, ["key", "user"]) },
    {
      tool: "create_issue",
      words: "Create an issue",
      group: "change",
      description: "Create an issue in a project in scope. For a subtask, give its parent.",
      input: obj(
        {
          project,
          type: { type: "string", minLength: 1, maxLength: 60, description: "The issue type name" },
          summary: { type: "string", minLength: 1, maxLength: 255 },
          description: { type: "string", maxLength: TEXT_MAX },
          labels: { type: "array", items: { type: "string", pattern: "^[^\\s]{1,255}$" }, maxItems: 50 },
          components: names("Component names"),
          priority: { type: "string", minLength: 1, maxLength: 60 },
          assignee: { type: "string", minLength: 1, maxLength: 255 },
          parent: key,
          custom
        },
        ["project", "type", "summary"]
      )
    },
    { tool: "link", words: "Link two issues", group: "change", description: "Link two issues with a link type (Blocks, Relates, Duplicate\u2026), as Jira's inward and outward issue.", input: obj({ type: { type: "string", minLength: 1, maxLength: 60 }, inward: key, outward: key }, ["type", "inward", "outward"]) },
    { tool: "add_worklog", words: "Log work", group: "change", description: 'Log time spent on an issue, such as "1h 30m".', input: obj({ key, timeSpent: { type: "string", pattern: "^[1-9][0-9]{0,3}[wdhm]( [1-9][0-9]{0,3}[wdhm]){0,3}$" }, started: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}[+-]\\d{4}$" }, comment: { type: "string", maxLength: 2e3 } }, ["key", "timeSpent"]) },
    { tool: "move_to_sprint", words: "Move issues to a sprint or the backlog", group: "change", description: "Move issues to a sprint of a board in scope, or with sprint null to the backlog.", input: obj({ issues: { type: "array", items: key, minItems: 1, maxItems: 50 }, sprint: { type: ["integer", "null"], minimum: 1 } }, ["issues", "sprint"]) },
    { tool: "rank", words: "Rank issues", group: "change", description: "Rank issues before or after another issue. Give exactly one of before and after.", input: obj({ issues: { type: "array", items: key, minItems: 1, maxItems: 50 }, before: key, after: key }, ["issues"]) },
    // ---------------------------------------------------------------- ask only
    { tool: "delete_comment", words: "Delete a comment", group: "askOnly", description: "Delete a comment. Always asks the user.", input: obj({ key, id: { type: "string", pattern: ID } }, ["key", "id"]) },
    { tool: "delete_link", words: "Delete a link", group: "askOnly", description: "Delete an issue link by its id. Always asks the user.", input: obj({ id: { type: "string", pattern: ID } }, ["id"]) },
    { tool: "delete_issue", words: "Delete an issue", group: "askOnly", description: "Delete an issue. Always asks the user.", input: obj({ key }, ["key"]) },
    {
      tool: "request",
      words: "Any other request",
      group: "askOnly",
      description: "Any other request to Jira's REST API, under /rest/api/2/ or /rest/agile/1.0/. Not for administration. Always asks the user, who sees the whole request. Use the other tools when one fits.",
      input: obj(
        {
          method: { type: "string", enum: ["GET", "POST", "PUT", "DELETE"] },
          path: { type: "string", minLength: 7, maxLength: 500, pattern: "^/rest/" },
          query: { type: "object", properties: {}, additionalProperties: { type: "string", maxLength: 2e3 }, maxProperties: 20 },
          body: { description: "The JSON body" }
        },
        ["method", "path"]
      )
    }
  ];
  var TOOLS = OPERATIONS.map((o) => o.tool);
  var operation = (tool) => OPERATIONS.find((o) => o.tool === tool) ?? null;
  var isChange = (o) => o.group !== "read";

  // extension-jura/src/engine/log.ts
  var KEY_RE = new RegExp(KEY);
  function filtered(log, filter, isChange2) {
    const keep = (l) => filter === "all" ? true : filter === "changes" ? isChange2(l.tool) && l.outcome === "done" : l.outcome !== "done";
    return log.filter(keep).reverse();
  }
  var cell = (v) => /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  function csv(log) {
    const rows = [["time", "conversation", "operation", "issues", "fields", "decided by", "outcome", "error"], ...log.map((l) => [l.at, l.session, l.tool, l.keys.join(" "), l.fields.join(" "), l.by, l.outcome, l.error ?? ""])];
    return `${rows.map((r) => r.map(cell).join(",")).join("\n")}
`;
  }

  // extension-jura/src/policy/policy.ts
  var PRESETS = [
    { id: "read", words: "Read only" },
    { id: "comment", words: "Read and comment" },
    { id: "ask", words: "Ask for every change" }
  ];
  function presetModes(preset) {
    return Object.fromEntries(
      OPERATIONS.map((o) => {
        if (o.group === "read") return [o.tool, "allow"];
        if (o.tool === "request") return [o.tool, "off"];
        if (preset === "ask") return [o.tool, "ask"];
        if (preset === "comment" && o.tool === "add_comment") return [o.tool, "ask"];
        return [o.tool, "off"];
      })
    );
  }
  function presetOf(modes) {
    return PRESETS.find((p) => OPERATIONS.every((o) => presetModes(p.id)[o.tool] === (modes[o.tool] ?? "off")))?.id ?? null;
  }
  var DEFAULT_POLICY = { projects: [], boards: [], fields: [], operations: presetModes("read"), writesPerTurn: 20, approvalMinutes: 10 };
  function modeOf(policy, tool) {
    const o = operation(tool);
    if (!o) return "off";
    if (o.always) return "allow";
    const mode = policy.operations[tool] ?? "off";
    return o.group === "askOnly" && mode === "allow" ? "ask" : mode;
  }
  var modesFor = (o) => o.always ? ["allow"] : o.group === "askOnly" ? ["off", "ask"] : ["off", "ask", "allow"];
  var projectInScope = (policy, projectKey) => policy.projects === "all" || policy.projects.includes(projectKey);
  var boardInScope = (policy, board2) => policy.boards === "all" || policy.boards.includes(board2);
  var hasScope = (policy) => policy.projects === "all" || policy.projects.length > 0;
  function scopeWords(policy) {
    const projects = policy.projects === "all" ? "All projects" : policy.projects.length === 0 ? "No project" : policy.projects.length <= 2 ? policy.projects.join(", ") : `${policy.projects.length} projects`;
    const boards = policy.boards === "all" ? "all boards" : policy.boards.length === 0 ? "no board" : `${policy.boards.length} board${policy.boards.length === 1 ? "" : "s"}`;
    return `${projects} \xB7 ${boards}`;
  }
  var changesAllowed = (policy) => OPERATIONS.some((o) => isChange(o) && modeOf(policy, o.tool) === "allow");

  // extension-jura/src/policy/suggest.ts
  var QUIET = new RegExp(`^(board:[1-9][0-9]{0,9}|project:${PROJECT.replace(/^\^|\$$/g, "")})$`);
  function suggestion(policy, open, known, quiet) {
    if (open.board !== null && !boardInScope(policy, open.board) && !quiet.includes(`board:${open.board}`)) {
      const board2 = known.boards.find((b) => b.id === open.board);
      if (board2) {
        const out = board2.project !== null && !projectInScope(policy, board2.project) ? board2.project : null;
        return { kind: "board", id: `board:${board2.id}`, board: board2.id, name: board2.name || `Board ${board2.id}`, project: out ? { key: out, name: known.projects.find((p) => p.key === out)?.name ?? out } : null };
      }
    }
    const key2 = open.issue?.split("-")[0] ?? null;
    if (open.issue && key2 && !projectInScope(policy, key2) && !quiet.includes(`project:${key2}`)) {
      const project2 = known.projects.find((p) => p.key === key2);
      if (project2) return { kind: "project", id: `project:${key2}`, key: key2, name: project2.name || key2, issue: open.issue };
    }
    return null;
  }
  var withProject = (policy, key2) => policy.projects === "all" || policy.projects.includes(key2) ? policy : { ...policy, projects: [...policy.projects, key2] };
  function accepted(policy, s, both) {
    if (s.kind === "project") return withProject(policy, s.key);
    const next = policy.boards === "all" || policy.boards.includes(s.board) ? policy : { ...policy, boards: [...policy.boards, s.board] };
    return both && s.project ? withProject(next, s.project.key) : next;
  }
  var OFFERS_MAX = 4;
  function boardOffers(policy, open, known) {
    if (policy.boards === "all") return [];
    const free = known.boards.filter((b) => !boardInScope(policy, b.id));
    const first = free.filter((b) => b.id === open.board);
    const rest = free.filter((b) => b.id !== open.board && b.project !== null && policy.projects !== "all" && policy.projects.includes(b.project));
    return [...first, ...rest].slice(0, OFFERS_MAX).map((b) => ({ id: b.id, name: b.name || `Board ${b.id}`, open: b.id === open.board }));
  }

  // extension-jura/src/ui/icons.ts
  var NS = "http://www.w3.org/2000/svg";
  var PATHS = {
    agent: "M4 5h16v11H10l-5 4v-4H4zM8 9h8M8 12h5",
    activity: "M4 6h16M4 12h10M4 18h13",
    shield: "M12 3l8 3v6c0 4.5-3.400 8-8 9-4.600-1-8-4.500-8-9V6z",
    gear: "M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2",
    more: "M5 12h.01M12 12h.01M19 12h.01",
    down: "M6 9l6 6 6-6",
    right: "M9 6l6 6-6 6",
    check: "M5 12l5 5 9-10",
    cross: "M6 6l12 12M18 6L6 18",
    plus: "M12 5v14M5 12h14",
    stop: "M7 7h10v10H7z",
    send: "M12 19V5M5 12l7-7 7 7",
    wheel: "M12 3a9 9 0 1 0 9 9",
    external: "M14 4h6v6M20 4l-9 9M18 14v6H4V6h6",
    issue: "M5 4h14v16H5zM9 9h6M9 13h6",
    board: "M4 5h16v14H4zM9.5 5v14M14.5 5v14",
    hand: "M8 13V6a1.500 1.500 0 0 1 3 0v5M11 11V4.500a1.500 1.500 0 0 1 3 0V11M14 11V6a1.500 1.500 0 0 1 3 0v8a6 6 0 0 1-6 6h-1a6 6 0 0 1-5-2.700L3.500 15a1.500 1.500 0 0 1 2.500-1.700L8 15",
    mountain: "M3 19l6-10 4 6 3-4 5 8z",
    download: "M12 4v11M7 10l5 5 5-5M5 20h14",
    key: "M8 14a4 4 0 1 1 3.500-6H21v3h-2v3h-3v-3h-4.500A4 4 0 0 1 8 14z"
  };
  function icon(name, options = {}) {
    const size = options.size ?? 16;
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", String(size));
    svg.setAttribute("height", String(size));
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", name === "more" ? "2.6" : "2");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("class", `ic ic-${name}`);
    if (options.label) {
      svg.setAttribute("role", "img");
      svg.setAttribute("aria-label", options.label);
    } else svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(NS, "path");
    path.setAttribute("d", PATHS[name]);
    svg.append(path);
    return svg;
  }

  // extension-jura/src/ui/dom.ts
  function h(tag, attrs = {}, ...children) {
    const el = document.createElement(tag);
    for (const [key2, value] of Object.entries(attrs)) {
      if (value === null || value === void 0 || value === false) continue;
      if (typeof value === "function") el.addEventListener(key2.replace(/^on/, "").toLowerCase(), value);
      else if (key2 === "class") el.className = String(value);
      else if (key2 === "value" && (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) el.value = String(value);
      else if (value === true) el.setAttribute(key2, "");
      else el.setAttribute(key2, String(value));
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
  var outLink = (href, attrs, ...children) => h("a", { href, target: "_blank", rel: "noreferrer noopener", ...attrs }, ...children);
  function mount(root, ...children) {
    const scrolls = /* @__PURE__ */ new Map();
    for (const el of root.querySelectorAll("[data-scroll]")) scrolls.set(el.dataset.scroll ?? "", { top: el.scrollTop, atEnd: el.scrollHeight - el.scrollTop - el.clientHeight < 24 });
    const active = root.ownerDocument.activeElement;
    const fid = active instanceof HTMLElement && root.contains(active) ? active.dataset.fid ?? null : null;
    const isField = (el) => el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
    const caret = isField(active) && fid ? [active.selectionStart, active.selectionEnd] : null;
    root.replaceChildren(...children.filter((c) => c !== null));
    for (const el of root.querySelectorAll("[data-scroll]")) {
      const was = scrolls.get(el.dataset.scroll ?? "");
      if (!was || was.atEnd) el.scrollTop = el.scrollHeight;
      else el.scrollTop = was.top;
    }
    if (!fid) return;
    const next = Array.from(root.querySelectorAll("[data-fid]")).find((el) => el.dataset.fid === fid);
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

  // extension-jura/src/ui/access.ts
  var GROUPS = [
    { group: "read", title: "Read" },
    { group: "change", title: "Change" },
    { group: "askOnly", title: "Always asks" }
  ];
  var MODE_WORDS = { off: "Off", ask: "Ask", allow: "Allow" };
  function listWords(policy) {
    return policy.projects === "all" ? "every project you can read" : policy.projects.join(", ");
  }
  function chooser(o) {
    const left2 = o.options.filter((x) => !o.chosen.includes(x.value));
    return h(
      "div",
      { class: "where-row" },
      h("span", { class: "where-label" }, o.label),
      h(
        "div",
        { class: "where-chips" },
        o.all ? h("span", { class: "chip attached" }, o.allWords ?? "All", h("button", { type: "button", class: "chip-x", "aria-label": `Stop allowing ${o.allWords ?? "all"}`, onclick: () => o.set([]) }, "\xD7")) : null,
        ...o.all ? [] : o.chosen.map((v) => h("span", { class: "chip attached" }, o.words(v), h("button", { type: "button", class: "chip-x", "aria-label": `Remove ${o.words(v)}`, onclick: () => o.set(o.chosen.filter((x) => x !== v)) }, "\xD7"))),
        !o.all && o.chosen.length === 0 ? h("span", { class: "muted small" }, o.none) : null,
        ...o.all ? [] : (o.offers ?? []).map((x) => h("button", { type: "button", class: "chip offer", title: x.title, "data-fid": `offer-${o.fid === "boards" ? "board" : o.fid}-${x.value}`, onclick: () => o.set([...o.chosen, x.value]) }, "+ ", x.words)),
        !o.all && left2.length ? h(
          "select",
          { class: "add", "aria-label": `Add to ${o.label}`, "data-fid": `add-${o.fid}`, onchange: (e) => {
            const raw = e.target.value;
            const found = left2.find((x) => String(x.value) === raw);
            if (found) o.set([...o.chosen, found.value]);
          } },
          h("option", { value: "" }, "+ Add"),
          ...left2.map((x) => h("option", { value: String(x.value) }, x.words))
        ) : null,
        !o.all && o.onAll ? h("button", { type: "button", class: "btn ghost small", "data-fid": `all-${o.fid}`, onclick: o.onAll }, o.allWords ?? "All") : null
      )
    );
  }
  function opRow(o, policy, ui, a) {
    const current = modeOf(policy, o.tool);
    const set = (mode) => {
      const next = { ...policy, operations: { ...policy.operations, [o.tool]: mode } };
      if (mode === "allow" && isChange(o)) a.confirm(`Claude will "${o.words.toLowerCase()}" in ${listWords(policy)} without asking you. Each one is made in your name.`, "Allow", () => a.setPolicy(next));
      else a.setPolicy(next);
    };
    return h(
      "div",
      { class: "op-row" },
      h("span", { class: "op-words" }, o.words, o.always ? h("span", { class: "small muted" }, " \xB7 always on") : null),
      h(
        "div",
        { class: "segs", role: "radiogroup", "aria-label": o.words },
        ...["off", "ask", "allow"].map((mode) => {
          const possible = modesFor(o).includes(mode);
          return h(
            "button",
            { type: "button", role: "radio", class: `seg ${mode}${current === mode ? " on" : ""}`, "aria-checked": String(current === mode), disabled: !possible || ui.busy, title: possible ? `${MODE_WORDS[mode]}: ${o.words}` : "This always asks: it cannot be allowed", "data-fid": `mode-${o.tool}-${mode}`, onclick: () => set(mode) },
            MODE_WORDS[mode]
          );
        })
      )
    );
  }
  function accessScreen(ui, a) {
    const s = ui.state;
    if (!s) return h("div", { class: "skeleton" });
    const policy = s.policy;
    const lists = ui.lists;
    const projectName = (key2) => lists?.projects.find((p) => p.key === key2)?.name;
    const boardName = (id) => lists?.boards.find((b) => b.id === id)?.name;
    const fieldName = (id) => lists?.fields.find((f) => f.id === id)?.name;
    const preset = presetOf(policy.operations);
    const limit = (label, fid, value, min, max, set) => h("label", { class: "limit" }, label, h("input", { class: "field num", type: "number", min, max, value, "data-fid": fid, onchange: (e) => {
      const n = Number(e.target.value);
      if (Number.isInteger(n) && n >= min && n <= max) a.setPolicy(set(n));
    } }));
    return append(
      h("div", { class: "screen access", "data-scroll": "access" }),
      h("h2", {}, "Where"),
      h(
        "div",
        { class: "panel" },
        chooser({
          label: "Projects",
          fid: "projects",
          chosen: policy.projects === "all" ? [] : policy.projects,
          all: policy.projects === "all",
          allWords: "All projects",
          options: (lists?.projects ?? []).map((p) => ({ value: p.key, words: `${p.key} \xB7 ${p.name}` })),
          words: (k) => projectName(k) ? `${k} \xB7 ${projectName(k)}` : k,
          set: (next) => a.setPolicy({ ...policy, projects: next }),
          onAll: () => a.confirm("The agent will be able to read every project you can read.", "Allow all projects", () => a.setPolicy({ ...policy, projects: "all" })),
          none: "None: the agent sees nothing."
        }),
        chooser({
          label: "Boards",
          fid: "boards",
          chosen: policy.boards === "all" ? [] : policy.boards,
          all: policy.boards === "all",
          allWords: "All boards",
          options: (lists?.boards ?? []).map((b) => ({ value: b.id, words: `${b.name}${b.project ? ` (${b.project})` : ""}` })),
          words: (id) => boardName(id) ?? `Board ${id}`,
          set: (next) => a.setPolicy({ ...policy, boards: next }),
          onAll: () => a.confirm("The agent will be able to use every board you can see. Issues of projects out of scope are still left out.", "Allow all boards", () => a.setPolicy({ ...policy, boards: "all" })),
          none: "None",
          offers: lists ? boardOffers(policy, ui.context, lists).map((b) => ({ value: b.id, words: b.open ? `${b.name} \xB7 open in your tab` : b.name, title: b.open ? "The board of the open tab" : "A board of a project in scope" })) : []
        }),
        chooser({
          label: "Custom fields",
          fid: "fields",
          chosen: policy.fields,
          all: false,
          options: (lists?.fields ?? []).map((f) => ({ value: f.id, words: `${f.name} (${f.id})` })),
          words: (id) => fieldName(id) ?? id,
          set: (next) => a.setPolicy({ ...policy, fields: next === "all" ? [] : next }),
          none: "None"
        }),
        lists ? null : h("p", { class: "small muted" }, "Reading your projects and boards from Jira\u2026")
      ),
      h("h2", {}, "What"),
      h(
        "div",
        { class: "presets", role: "group", "aria-label": "Presets" },
        ...PRESETS.map((p) => h("button", { type: "button", class: `btn${preset === p.id ? " on" : ""}`, "aria-pressed": String(preset === p.id), "data-fid": `preset-${p.id}`, onclick: () => a.setPolicy({ ...policy, operations: presetModes(p.id) }) }, p.words)),
        h("span", { class: `btn static${preset === null ? " on" : ""}`, "aria-hidden": "true" }, "Custom")
      ),
      ...GROUPS.map((g) => h("div", { class: "panel ops" }, h("div", { class: "ops-head" }, h("h3", {}, g.title), h("span", { class: "small muted" }, "Off \xB7 Ask \xB7 Allow")), ...OPERATIONS.filter((o) => o.group === g.group).map((o) => opRow(o, policy, ui, a)))),
      h("h2", {}, "Limits"),
      h(
        "div",
        { class: "panel" },
        limit("Changes in one turn before every further one asks", "writes", policy.writesPerTurn, 1, 500, (n) => ({ ...policy, writesPerTurn: n })),
        limit("Minutes an approval waits", "minutes", policy.approvalMinutes, 1, 60, (n) => ({ ...policy, approvalMinutes: n })),
        h("p", { class: "small muted" }, "A change here applies to the next call, also in a turn that runs.")
      )
    );
  }

  // extension-jura/src/ui/words.ts
  var WORDS = {
    unreachable: "The bridge does not answer. Is it running in the container, and is its port forwarded? If it was started again, connect with its new code.",
    code_invalid: "The bridge refuses the code. It was started again and printed a new one: connect with that.",
    not_bridge: "Something else answers at this address, not Jura's bridge.",
    bridge_version: "The bridge is older or newer than this extension. Build both from the same version.",
    not_from_jura: "The bridge refused the request.",
    busy: "Claude is still working on the last prompt.",
    too_long: "The prompt is too long.",
    empty: "Write a prompt first.",
    not_found: "The bridge cannot do this.",
    no_conversation: "This conversation is not there any more.",
    too_many: "There are 8 conversations already. Close one to start another.",
    not_connected: "Not connected to the bridge.",
    not_a_code: "This is not a connection code. It starts with http://127.0.0.1: copy it again from the bridge's terminal.",
    not_allowed_local: "Chrome was not allowed to reach 127.0.0.1, this computer, so Jura cannot reach the bridge.",
    not_allowed: "Chrome was not allowed to reach this address.",
    no_scope: "Choose a project under Access first.",
    no_approval: "This call does not wait any more.",
    no_jira: "Set up your Jira first.",
    failed: "Something went wrong."
  };
  var wordsFor = (code, say) => say ?? WORDS[code] ?? `Something went wrong (${code}).`;
  var two = (n) => String(n).padStart(2, "0");
  var timeOf = (iso) => {
    const d = new Date(iso);
    return `${two(d.getHours())}:${two(d.getMinutes())}`;
  };
  var dayOf = (iso) => {
    const d = new Date(iso);
    const today = /* @__PURE__ */ new Date();
    const same = (a, b) => a.toDateString() === b.toDateString();
    if (same(d, today)) return "Today";
    if (same(d, new Date(today.getTime() - 864e5))) return "Yesterday";
    return d.toLocaleDateString(void 0, { weekday: "short", day: "numeric", month: "short" });
  };
  var left = (ms) => {
    const s = Math.max(0, Math.ceil(ms / 1e3));
    return `${Math.floor(s / 60)}:${two(s % 60)}`;
  };

  // extension-jura/src/ui/activity.ts
  var OUTCOME = { done: "done", refused: "refused", denied: "denied", expired: "expired", failed: "failed", withdrawn: "withdrawn" };
  var changeTool = (tool) => {
    const o = operation(tool);
    return o !== null && isChange(o);
  };
  function outcomeWords(l) {
    if (l.outcome === "done") return l.by === "you" ? "approved by you" : "done";
    const why = l.error && l.error !== l.outcome ? `: ${l.error.replace(/_/g, " ")}` : "";
    return `${OUTCOME[l.outcome]}${why}`;
  }
  function activityScreen(ui, a) {
    const log = ui.log;
    const filters = [
      { id: "all", words: "All" },
      { id: "changes", words: "Changes" },
      { id: "refused", words: "Not done" }
    ];
    const head = h(
      "div",
      { class: "activity-head" },
      h("div", { class: "segs", role: "group", "aria-label": "Show" }, ...filters.map((f) => h("button", { type: "button", class: `seg${ui.logFilter === f.id ? " on" : ""}`, "aria-pressed": String(ui.logFilter === f.id), "data-fid": `filter-${f.id}`, onclick: () => a.logFilter(f.id) }, f.words))),
      h("span", { class: "grow" }),
      iconButton("download", "Export as CSV", { "data-fid": "export", disabled: !log?.length, onclick: () => a.exportLog() })
    );
    if (!log) return append(h("div", { class: "screen" }), head, h("div", { class: "skeleton" }));
    const lines = filtered(log, ui.logFilter, changeTool);
    const root = append(h("div", { class: "screen activity", "data-scroll": "activity" }), head);
    if (!lines.length) root.append(h("p", { class: "empty muted" }, log.length ? "Nothing of this kind yet." : "Nothing was asked of Jira yet. Every call Claude makes will be a line here, without its text."));
    let day = "";
    for (const l of lines) {
      const d = dayOf(l.at);
      if (d !== day) {
        day = d;
        root.append(h("h3", { class: "day" }, d));
      }
      root.append(
        h(
          "div",
          { class: `line ${l.outcome}` },
          h("time", { datetime: l.at }, timeOf(l.at)),
          h("div", { class: "line-body" }, h("p", {}, h("b", {}, operation(l.tool)?.words ?? l.tool), l.keys.length ? h("code", {}, l.keys.slice(0, 4).join(", ") + (l.keys.length > 4 ? ` +${l.keys.length - 4}` : "")) : null, l.fields.length ? h("span", { class: "muted" }, ` ${l.fields.join(", ")}`) : null), h("p", { class: "small muted" }, outcomeWords(l)))
        )
      );
    }
    root.append(h("div", { class: "btnrow" }, h("button", { type: "button", class: "btn ghost small", "data-fid": "clear-log", onclick: () => a.confirm("Clear the log in this browser? Jira keeps its own history.", "Clear", () => a.clearLog()) }, "Clear the log")));
    return root;
  }

  // extension-jura/src/ui/markdown.ts
  var KEY2 = /\b([A-Z][A-Z0-9_]{0,49}-[1-9][0-9]{0,9})\b/g;
  function safeHref(href, links) {
    if (!links.jira) return null;
    let u;
    try {
      u = new URL(href);
    } catch {
      return null;
    }
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return u.href === links.jira || u.href.startsWith(`${links.jira}/`) ? u.href : null;
  }
  function linked(text, links) {
    const out = [];
    const parts = text.split(/(https?:\/\/[^\s<>()]+)/g);
    parts.forEach((part, i) => {
      if (i % 2 === 1) {
        const href = safeHref(part, links);
        out.push(href ? outLink(href, {}, part) : document.createTextNode(part));
        return;
      }
      let last = 0;
      for (const m of part.matchAll(KEY2)) {
        const key2 = m[1] ?? "";
        const href = links.issue(key2);
        if (!href) continue;
        if (m.index > last) out.push(document.createTextNode(part.slice(last, m.index)));
        out.push(outLink(href, { class: "key" }, key2));
        last = m.index + key2.length;
      }
      if (last < part.length) out.push(document.createTextNode(part.slice(last)));
    });
    return out;
  }
  function inline(text, links) {
    const out = [];
    const re = /`([^`]+)`|\*\*([^*]+)\*\*|(?<![\w*])\*([^*\s][^*]*)\*(?!\*)|(?<!\w)_([^_\s][^_]*)_(?!\w)|\[([^\]]+)\]\(([^)\s]+)\)/g;
    let last = 0;
    for (const m of text.matchAll(re)) {
      if (m.index > last) out.push(...linked(text.slice(last, m.index), links));
      if (m[1] !== void 0) out.push(h("code", {}, m[1]));
      else if (m[2] !== void 0) out.push(h("strong", {}, ...inline(m[2], links)));
      else if (m[3] !== void 0 || m[4] !== void 0) out.push(h("em", {}, ...inline(m[3] ?? m[4] ?? "", links)));
      else {
        const href = safeHref(m[6] ?? "", links);
        out.push(href ? outLink(href, {}, m[5] ?? "") : document.createTextNode(`${m[5] ?? ""} (${m[6] ?? ""})`));
      }
      last = m.index + m[0].length;
    }
    if (last < text.length) out.push(...linked(text.slice(last), links));
    return out;
  }
  var cells = (row) => row.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
  var isRule = (row) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(row);
  function markdown(text, links) {
    const root = h("div", { class: "md" });
    const lines = text.replace(/\r\n/g, "\n").split("\n");
    let i = 0;
    let para = [];
    const flush = () => {
      if (para.length) root.append(h("p", {}, ...inline(para.join("\n"), links)));
      para = [];
    };
    while (i < lines.length) {
      const line = lines[i] ?? "";
      const fence = /^\s*```/.exec(line);
      if (fence) {
        flush();
        const code = [];
        i += 1;
        while (i < lines.length && !/^\s*```/.test(lines[i] ?? "")) code.push(lines[i++] ?? "");
        i += 1;
        root.append(h("pre", {}, h("code", {}, code.join("\n"))));
        continue;
      }
      const heading = /^(#{1,6})\s+(.*)$/.exec(line);
      if (heading) {
        flush();
        root.append(h((heading[1] ?? "").length <= 2 ? "h4" : "h5", {}, ...inline(heading[2] ?? "", links)));
        i += 1;
        continue;
      }
      if (/^\s*\|/.test(line) && isRule(lines[i + 1] ?? "")) {
        flush();
        const head = cells(line);
        i += 2;
        const body = [];
        while (i < lines.length && /^\s*\|/.test(lines[i] ?? "")) body.push(cells(lines[i++] ?? ""));
        root.append(h("div", { class: "md-table" }, h("table", {}, h("thead", {}, h("tr", {}, ...head.map((c) => h("th", {}, ...inline(c, links))))), h("tbody", {}, ...body.map((r) => h("tr", {}, ...r.map((c) => h("td", {}, ...inline(c, links)))))))));
        continue;
      }
      const bullet = /^\s*([-*+]|\d+[.)])\s+/.exec(line);
      if (bullet) {
        flush();
        const ordered = /\d/.test(bullet[1] ?? "");
        const items = [];
        while (i < lines.length) {
          const m = /^\s*([-*+]|\d+[.)])\s+(.*)$/.exec(lines[i] ?? "");
          if (m && /\d/.test(m[1] ?? "") === ordered) items.push(m[2] ?? "");
          else if (items.length && /^\s{2,}\S/.test(lines[i] ?? "")) items[items.length - 1] += `
${(lines[i] ?? "").trim()}`;
          else break;
          i += 1;
        }
        root.append(h(ordered ? "ol" : "ul", {}, ...items.map((t) => h("li", {}, ...inline(t, links)))));
        continue;
      }
      if (!line.trim()) flush();
      else para.push(line);
      i += 1;
    }
    flush();
    return root;
  }

  // extension-jura/src/ui/menu.ts
  function menuView(id, items, close) {
    let n = 0;
    const entries = items.map((item) => {
      if (item === "sep") return h("div", { class: "menusep", role: "separator" });
      const fid = `${id}:m${n}`;
      n += 1;
      return h(
        "button",
        {
          type: "button",
          class: `menuitem${item.danger ? " danger" : ""}`,
          role: "menuitem",
          tabindex: "-1",
          "data-fid": fid,
          onclick: () => {
            close();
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
          else if (e.key === "Escape") {
            close();
            Array.from(menu.ownerDocument.querySelectorAll("[data-menu-button]")).find((b) => b.dataset.menuButton === id)?.focus();
          } else return;
          e.preventDefault();
          e.stopPropagation();
        }
      },
      ...entries
    );
  }
  function focusMenu(root, id) {
    Array.from(root.querySelectorAll("[data-menu]")).find((m) => m.dataset.menu === id)?.querySelector('[role="menuitem"]')?.focus();
  }

  // extension-jura/src/ui/agent.ts
  var AGENT_MENU = "agent-menu";
  var UNTITLED = "New conversation";
  var KEY3 = /^[A-Z][A-Z0-9_]{0,49}-[1-9][0-9]{0,9}$/;
  var sessionsOf = (s) => s?.link.state === "connected" ? s.link.sessions : [];
  var shown = (ui) => sessionsOf(ui.state).find((x) => x.id === ui.selected) ?? null;
  var modeOfShown = (ui) => ui.selected ? ui.state?.modes[ui.selected] ?? "plan" : ui.newMode;
  function linksOf(s) {
    const jira = s?.jira?.base ?? null;
    return { jira, issue: (key2) => jira && s && KEY3.test(key2) && projectInScope(s.policy, key2.split("-")[0] ?? "") ? `${jira}/browse/${key2}` : null };
  }
  var toolWords = (tool) => operation(tool)?.words ?? tool;
  function card(p, ui, a, links) {
    const pending = ui.state?.pending ?? [];
    const alike = pending.filter((x) => x.session === p.session && x.tool === p.tool);
    const index = alike.findIndex((x) => x.id === p.id) + 1;
    const pv = p.preview;
    const ms = new Date(p.expires).getTime() - ui.now;
    const href = pv?.issue ? links.issue(pv.issue.key) : null;
    const denying = ui.denying === p.id;
    return h(
      "section",
      { class: `approval${p.askOnly ? " ask-only" : ""}`, "aria-label": `Needs your approval: ${p.words}`, "data-approval": p.id },
      h("header", {}, h("span", { class: "approval-kicker" }, icon("hand", { size: 14 }), "Needs your approval"), alike.length > 1 ? h("span", { class: "muted small" }, `${index} of ${alike.length}`) : null),
      h("h4", {}, pv?.title ?? p.words),
      pv?.issue ? h("p", { class: "approval-issue" }, href ? outLink(href, { class: "key" }, pv.issue.key) : h("b", {}, pv.issue.key), " ", pv.issue.summary) : null,
      pv && pv.lines.length ? h(
        "dl",
        { class: "changes" },
        ...pv.lines.flatMap((l) => [
          h("dt", {}, l.label),
          h("dd", {}, l.before !== null ? h("span", { class: "before" }, l.before) : null, l.before !== null ? h("span", { class: "arrow", "aria-label": "becomes" }, "\u2192") : null, h("span", { class: "after" }, l.after))
        ])
      ) : null,
      pv?.text ? h("div", { class: "approval-text" }, h("span", { class: "small muted" }, pv.text.label), h("pre", {}, pv.text.value)) : null,
      pv?.request ? h("div", { class: "approval-text" }, h("span", { class: "small muted" }, "The whole request"), h("pre", {}, `${pv.request.method} ${pv.request.path}${pv.request.query ? `?${pv.request.query}` : ""}${pv.request.body ? `

${pv.request.body}` : ""}`)) : null,
      p.reason === "cap" ? h("p", { class: "small muted" }, "This turn has made as many changes as Access allows without asking, so the rest ask.") : null,
      p.askOnly ? h("p", { class: "small muted" }, "This always asks: it cannot be allowed.") : null,
      denying ? h(
        "div",
        { class: "deny-row" },
        h("input", { class: "field", type: "text", placeholder: "Why not? Claude reads this (optional)", "aria-label": "Reason", "data-fid": `deny-${p.id}`, maxlength: 500, onkeydown: (e) => e.key === "Enter" ? a.deny(p.id, e.target.value) : e.key === "Escape" ? a.denying(null) : void 0 }),
        h("button", { class: "btn danger", type: "button", "data-fid": `deny-send-${p.id}`, onclick: (e) => a.deny(p.id, e.target.closest(".deny-row")?.querySelector("input")?.value ?? "") }, "Deny"),
        h("button", { class: "btn ghost", type: "button", onclick: () => a.denying(null) }, "Back")
      ) : h(
        "div",
        { class: "approval-actions" },
        h("button", { class: "btn primary", type: "button", "data-fid": `approve-${p.id}`, disabled: ui.busy, onclick: () => a.approve(p.id) }, "Approve"),
        h("button", { class: "btn", type: "button", "data-fid": `deny-${p.id}`, onclick: () => a.denying(p.id) }, "Deny"),
        h("span", { class: "grow" }),
        !p.askOnly && alike.length > 1 ? h("button", { class: "btn ghost", type: "button", "data-fid": `approve-all-${p.id}`, disabled: ui.busy, onclick: () => a.approve(p.id, { all: true }) }, `Approve all ${alike.length}`) : null,
        !p.askOnly ? h("button", { class: "btn ghost small", type: "button", title: `Allow "${p.words}" in this conversation without asking, until it is closed`, "data-fid": `trust-${p.id}`, disabled: ui.busy, onclick: () => a.approve(p.id, { trust: true }) }, "Approve, don't ask again here") : null
      ),
      ms < 6e4 ? h("p", { class: "expires small", role: "timer" }, `Expires in ${left(ms)}`) : null
    );
  }
  function callRow(r) {
    const state = r.outcome === null ? "waiting" : r.outcome.ok ? "ok" : "refused";
    return h(
      "p",
      { class: `call ${state}`, "data-call": r.id },
      h("span", { class: "dot", "aria-hidden": "true" }),
      h("b", {}, toolWords(r.tool)),
      r.about ? h("code", {}, r.about) : null,
      r.outcome?.note ? h("span", { class: "note" }, r.outcome.note) : r.outcome === null ? h("span", { class: "note" }, "waiting") : null
    );
  }
  function folded(rows) {
    const first = rows[0];
    return h(
      "details",
      { class: "calls" },
      h("summary", {}, h("span", { class: "dot", "aria-hidden": "true" }), h("b", {}, toolWords(first.tool)), h("span", { class: "note" }, `${rows.length} calls`)),
      ...rows.map(callRow)
    );
  }
  function conversation(ui, a) {
    const links = linksOf(ui.state);
    const pending = (ui.state?.pending ?? []).filter((p) => p.session === ui.selected);
    const root = h("div", { class: "log", role: "log", "aria-label": "The conversation with Claude", "data-scroll": "log" });
    const outcomes = /* @__PURE__ */ new Map();
    for (const e of ui.events) if (e.kind === "outcome") outcomes.set(e.id, { ok: e.ok, note: e.note });
    const placed = /* @__PURE__ */ new Set();
    let text = "";
    let run = [];
    const flushText = () => {
      if (text.trim()) root.append(h("div", { class: "claude-text" }, markdown(text, links)));
      text = "";
    };
    const flushRun = () => {
      let ok = [];
      const flushOk = () => {
        if (ok.length > 2) root.append(folded(ok));
        else ok.forEach((r) => root.append(callRow(r)));
        ok = [];
      };
      for (const r of run) {
        if (r.outcome?.ok) ok.push(r);
        else {
          flushOk();
          root.append(callRow(r));
        }
      }
      flushOk();
      run = [];
    };
    for (const e of ui.events) {
      if (e.kind === "outcome") continue;
      if (e.kind === "text") {
        flushRun();
        text += e.text;
        continue;
      }
      flushText();
      if (e.kind === "call") {
        const row = { kind: "call", id: e.id, tool: e.tool, about: e.about, outcome: outcomes.get(e.id) ?? null };
        const wait = pending.find((p) => p.id === e.id);
        if (run.length && run[0]?.tool !== e.tool) flushRun();
        run.push(row);
        if (wait) {
          flushRun();
          root.append(card(wait, ui, a, links));
          placed.add(wait.id);
        }
        continue;
      }
      flushRun();
      if (e.kind === "prompt") root.append(h("div", { class: "you", "aria-label": "You" }, h("p", {}, e.text)));
      else if (e.kind === "tool") root.append(h("p", { class: "call foreign" }, h("span", { class: "dot", "aria-hidden": "true" }), h("b", {}, e.name), e.about ? h("code", {}, e.about) : null, h("span", { class: "note" }, "not a Jura tool")));
      else if (e.kind === "denied") root.append(h("p", { class: "call refused" }, h("span", { class: "dot", "aria-hidden": "true" }), h("b", {}, e.name), h("span", { class: "note" }, "refused by Claude Code")));
      else if (e.kind === "done" && e.outcome === "failed") root.append(h("p", { class: "failed", role: "alert" }, `Claude Code failed: ${e.error ?? "no reason given"}`));
      else if (e.kind === "done" && e.outcome === "stopped") root.append(h("p", { class: "small muted" }, "Stopped."));
    }
    flushRun();
    flushText();
    for (const p of pending) if (!placed.has(p.id)) root.append(card(p, ui, a, links));
    const s = shown(ui);
    if (ui.events.length === 0) root.append(empty(ui));
    if (s?.running) root.append(h("p", { class: "working", role: "status" }, h("span", { class: "star", "aria-hidden": "true" }, "\u273B"), pending.length ? " Waiting for you\u2026" : " Claude is working\u2026"));
    return root;
  }
  function empty(ui) {
    const plan = modeOfShown(ui) === "plan";
    return h(
      "div",
      { class: "empty" },
      icon("mountain", { size: 28 }),
      h("p", {}, "Ask Claude about your Jira, or ask it to do something there."),
      h("p", { class: "small muted" }, plan ? "This conversation is in Plan: Claude reads and proposes, and changes nothing. Switch to Act below when you want changes." : "This conversation is in Act: changes follow what you set under Access.")
    );
  }
  function switcher(ui, a) {
    const sessions = sessionsOf(ui.state);
    const pending = ui.state?.pending ?? [];
    const s = shown(ui);
    const name = s?.title || UNTITLED;
    const label = (x) => `${x.title || UNTITLED}${pending.some((p) => p.session === x.id) ? " \xB7 waiting for you" : x.running ? " \xB7 working" : ""}`;
    return h(
      "label",
      { class: `chip switch${s?.running ? " working" : ""}`, title: `${name}. Switch to another conversation.` },
      s?.running ? icon("wheel", { size: 12 }) : icon("agent", { size: 12 }),
      h("span", { class: "switch-name" }, name),
      icon("down", { size: 12 }),
      h(
        "select",
        { "aria-label": "Conversation", "data-fid": "switch", onchange: (e) => a.select(e.target.value) },
        ...sessions.map((x) => h("option", { value: x.id, selected: x.id === ui.selected }, label(x))),
        s ? null : h("option", { value: "", selected: true }, UNTITLED)
      )
    );
  }
  function modeSwitch(ui, a) {
    const mode = modeOfShown(ui);
    const option = (m, word, title) => h("button", { type: "button", class: `seg${mode === m ? " on" : ""}`, "aria-pressed": String(mode === m), title, "data-fid": `mode-${m}`, onclick: () => a.setMode(m) }, word);
    return h("div", { class: "segs", role: "group", "aria-label": "Plan or Act" }, option("plan", "Plan", "Plan: Claude reads and proposes; every change is refused"), option("act", "Act", "Act: changes follow what you set under Access"));
  }
  function chipsRow(ui, a) {
    const items = [];
    const attached = (kind, words) => h("span", { class: "chip attached" }, icon(kind, { size: 12 }), words, h("button", { type: "button", class: "chip-x", "aria-label": `Remove ${words}`, onclick: () => a.detach(kind) }, icon("cross", { size: 10 })));
    const offerChip = (kind, words) => h("button", { type: "button", class: "chip offer", "data-fid": `attach-${kind}`, title: `Tell Claude about the ${kind} of the open tab`, onclick: () => a.attach(kind) }, icon("plus", { size: 10 }), words);
    if (ui.chips.issue) items.push(attached("issue", ui.chips.issue));
    else if (ui.context.issue) items.push(offerChip("issue", `This issue ${ui.context.issue}`));
    if (ui.chips.board) items.push(attached("board", `Board ${ui.chips.board}`));
    else if (ui.context.board) items.push(offerChip("board", `This board ${ui.context.board}`));
    return items.length ? h("div", { class: "chips" }, ...items) : null;
  }
  function slashList(ui, a) {
    const draft = ui.drafts[ui.selected ?? ""] ?? "";
    if (!draft.startsWith("/") || draft.includes("\n")) return null;
    const query = draft.slice(1).toLowerCase();
    const prompts = (ui.state?.prompts ?? []).filter((p) => p.name.toLowerCase().includes(query));
    return h(
      "div",
      { class: "slash", role: "listbox", "aria-label": "Kept prompts" },
      prompts.length ? null : h("p", { class: "small muted" }, 'No kept prompt matches. Keep one with \u2026 then "Keep this prompt".'),
      ...prompts.map((p, i) => h("button", { type: "button", role: "option", class: "slash-item", "data-fid": `slash-${i}`, onclick: () => a.usePrompt(p) }, h("b", {}, p.name), h("span", { class: "small muted" }, p.text.slice(0, 90))))
    );
  }
  function menuItems(ui, a) {
    const s = shown(ui);
    return [
      { label: UNTITLED, run: () => a.newConversation() },
      { label: "Keep this prompt", run: () => a.sheet({ kind: "keep" }) },
      ...s ? [{ label: "Close conversation", run: () => a.closeConversation(s.id) }] : [],
      "sep",
      { label: "Disconnect", run: () => a.disconnect(), danger: true }
    ];
  }
  function composer(ui, a) {
    const s = ui.state;
    const policy = s?.policy;
    const running = shown(ui)?.running === true;
    const waiting = (s?.pending ?? []).some((p) => p.session === ui.selected);
    const menuOpen = ui.menu === AGENT_MENU;
    const off = !policy || !hasScope(policy);
    const field = h("textarea", {
      class: "input",
      name: "prompt",
      rows: 2,
      placeholder: off ? "Choose a project under Access first." : "Ask about Jira\u2026  ( / for kept prompts )",
      disabled: off,
      "aria-label": "Prompt for Claude",
      "data-fid": "prompt",
      value: ui.drafts[ui.selected ?? ""] ?? "",
      oninput: (e) => a.draft(e.target.value),
      onkeydown: (e) => {
        const key2 = e;
        if (key2.key !== "Enter" || key2.shiftKey || key2.isComposing) return;
        key2.preventDefault();
        a.send();
      }
    });
    return h(
      "div",
      { class: "composer" },
      slashList(ui, a),
      field,
      chipsRow(ui, a),
      h(
        "div",
        { class: "bar" },
        h(
          "div",
          { class: "bar-start" },
          switcher(ui, a),
          policy ? h("button", { type: "button", class: `scope${changesAllowed(policy) ? " hot" : ""}`, "data-fid": "scope", title: "What the agent may see and do. Click to change it under Access.", onclick: () => a.tab("access") }, icon("shield", { size: 12 }), changesAllowed(policy) ? `${scopeWords(policy).split(" \xB7 ")[0]} \xB7 changes allowed` : scopeWords(policy)) : null
        ),
        h(
          "div",
          { class: "bar-end" },
          modeSwitch(ui, a),
          h(
            "div",
            { class: "menu-at" },
            iconButton("more", "Conversation actions", { class: "icon", "aria-haspopup": "menu", "aria-expanded": String(menuOpen), "data-fid": "agent-more", "data-menu-button": AGENT_MENU, onclick: () => a.menu(menuOpen ? null : AGENT_MENU) }),
            menuOpen ? menuView(AGENT_MENU, menuItems(ui, a), () => a.menu(null)) : null
          ),
          running ? iconButton("stop", waiting ? "Stop. The calls that wait are withdrawn." : "Stop", { class: "send stop", "data-fid": "stop", onclick: () => a.stop() }) : iconButton("send", "Send. Enter sends, Shift with Enter is a new line.", { class: "send", disabled: ui.busy || off, "data-fid": "send", onclick: () => a.send() })
        )
      )
    );
  }
  function suggested(ui, a) {
    const s = ui.state;
    if (!s || !ui.lists) return null;
    const found = suggestion(s.policy, ui.context, ui.lists, s.settings.quiet);
    if (!found) return null;
    const add = (both) => a.setPolicy(accepted(s.policy, found, both));
    const notNow = h("button", { class: "btn ghost", type: "button", "data-fid": "suggest-not-now", title: "Do not suggest this again. You can still add it under Access.", onclick: () => a.settings({ ...s.settings, quiet: [...s.settings.quiet, found.id] }) }, "Not now");
    if (found.kind === "project")
      return h(
        "section",
        { class: "suggest", "aria-label": `Suggestion: add project ${found.key}`, "data-suggest": found.id },
        icon("issue", { size: 16 }),
        h("div", { class: "suggest-words" }, h("p", {}, h("b", {}, found.issue), " is open in your tab. Its project ", h("b", {}, found.name), ` (${found.key}) is not in scope, so Claude cannot read it.`)),
        h("div", { class: "suggest-actions" }, h("button", { class: "btn primary", type: "button", "data-fid": "suggest-add", disabled: ui.busy, onclick: () => add(false) }, `Add ${found.key}`), notNow)
      );
    return h(
      "section",
      { class: "suggest", "aria-label": `Suggestion: add the board ${found.name}`, "data-suggest": found.id },
      icon("board", { size: 16 }),
      h(
        "div",
        { class: "suggest-words" },
        h("p", {}, "The board ", h("b", {}, found.name), " is open in your tab. Claude cannot use it yet."),
        found.project ? h("p", { class: "small muted" }, `Its project ${found.project.name} (${found.project.key}) is not in scope either: without it, Claude sees the board but none of its issues.`) : null
      ),
      h(
        "div",
        { class: "suggest-actions" },
        found.project ? h("button", { class: "btn primary", type: "button", "data-fid": "suggest-add-both", disabled: ui.busy, onclick: () => add(true) }, `Add board and ${found.project.key}`) : null,
        h("button", { class: found.project ? "btn" : "btn primary", type: "button", "data-fid": "suggest-add", disabled: ui.busy, onclick: () => add(false) }, found.project ? "Board only" : "Add board"),
        notNow
      )
    );
  }
  function elsewhere(ui, a) {
    const others = (ui.state?.pending ?? []).filter((p) => p.session !== ui.selected);
    if (!others.length) return null;
    const first = others[0];
    return h("button", { type: "button", class: "banner", "data-fid": "elsewhere", onclick: () => a.select(first.session) }, icon("hand", { size: 14 }), `${others.length} ${others.length === 1 ? "approval waits" : "approvals wait"} in another conversation. Show it`);
  }
  function agentScreen(ui, a) {
    const error = ui.error ? h("p", { class: "error", role: "alert" }, wordsFor(ui.error.code, ui.error.say)) : null;
    return append(h("div", { class: "agent" }), elsewhere(ui, a), conversation(ui, a), suggested(ui, a), error, composer(ui, a));
  }

  // extension-jura/src/ui/setup.ts
  var BRIDGE_COMMAND = "node dist-bridge/bridge.mjs";
  var needsSetup = (ui) => !ui.state?.jira || !hasScope(ui.state.policy) || ui.state.link.state === "none";
  function step(n, title, done, open, ...body) {
    return h("section", { class: `step${done ? " done" : ""}${open ? " open" : ""}` }, h("h3", {}, h("span", { class: "n", "aria-hidden": "true" }, done ? icon("check", { size: 12 }) : String(n)), title), ...open || done ? body : []);
  }
  var fieldOf = (e) => e.target.closest(".btnrow")?.querySelector("input") ?? null;
  function connectRow(ui, a) {
    const go = (e) => {
      const code = fieldOf(e)?.value.trim();
      if (code) a.connect(code);
    };
    return h(
      "div",
      { class: "btnrow" },
      h("input", { class: "field", type: "password", placeholder: "http://127.0.0.1:47816#\u2026", autocomplete: "off", "aria-label": "Connection code", "data-fid": "code", onkeydown: (e) => e.key === "Enter" ? go(e) : void 0 }),
      h("button", { class: "btn primary", type: "button", disabled: ui.busy, "data-fid": "connect", onclick: go }, "Connect")
    );
  }
  function setupScreen(ui, a) {
    const s = ui.state;
    const jira = s?.jira ?? null;
    const scoped = !!s && hasScope(s.policy);
    const linked2 = s?.link.state === "connected";
    const check = (e) => {
      const base = fieldOf(e)?.value.trim();
      if (base) a.checkJira(base);
    };
    const projects = ui.lists?.projects ?? [];
    return append(
      h("div", { class: "screen setup", "data-scroll": "setup" }),
      h("div", { class: "hello" }, icon("mountain", { size: 22 }), h("div", {}, h("h2", {}, "Jura"), h("p", { class: "small muted" }, "Claude Code in your dev container, working in your Jira, inside the bounds you set."))),
      step(
        1,
        "Your Jira",
        !!jira,
        !jira,
        jira ? h("p", { class: "small" }, `Signed in as ${jira.user.displayName} at ${jira.base}`) : h("div", {}, h("div", { class: "btnrow" }, h("input", { class: "field", type: "url", placeholder: "https://example.com/jira", "aria-label": "Jira address", "data-fid": "jira", onkeydown: (e) => e.key === "Enter" ? check(e) : void 0 }), h("button", { class: "btn primary", type: "button", disabled: ui.busy, "data-fid": "jira-check", onclick: check }, "Allow and check")), h("p", { class: "small muted" }, "Chrome asks to allow this one address. Jura uses your own sign-in there; it stores no password."))
      ),
      step(
        2,
        "What the agent may see",
        !!jira && scoped,
        !!jira && !scoped,
        scoped && s ? h("p", { class: "small" }, s.policy.projects === "all" ? "All projects" : s.policy.projects.join(", "), " \xB7 change it under Access") : h(
          "div",
          {},
          h("p", { class: "small muted" }, "Choose one project to start. Boards and more under Access. The agent starts Read only."),
          h("div", { class: "pick" }, ...projects.length ? projects.slice(0, 30).map((p) => h("button", { type: "button", class: "chip offer", "data-fid": `pick-${p.key}`, onclick: () => s && a.setPolicy({ ...s.policy, projects: [p.key] }) }, `${p.key} \xB7 ${p.name}`)) : [h("p", { class: "small muted" }, "Reading your projects\u2026")])
        )
      ),
      step(
        3,
        "Claude Code in your dev container",
        linked2,
        !!jira && scoped && !linked2,
        linked2 && s?.link.state === "connected" ? h("p", { class: "small" }, `Connected to ${s.link.name || "the bridge"} at ${s.link.address}`) : h(
          "div",
          {},
          h("p", { class: "small" }, "In the container's terminal, run the bridge and paste the code it prints:"),
          h("pre", { class: "cmd" }, BRIDGE_COMMAND),
          connectRow(ui, a),
          h("p", { class: "small muted" }, "Chrome asks once to allow 127.0.0.1: that is this computer. VS Code forwards the bridge's port from the container."),
          s?.link.state === "lost" ? h("p", { class: "error" }, wordsFor(s.link.reason)) : null
        )
      ),
      ui.error ? h("p", { class: "error", role: "alert" }, wordsFor(ui.error.code, ui.error.say)) : null
    );
  }

  // extension-jura/src/ui/settings.ts
  function settingsScreen(ui, a) {
    const s = ui.state;
    if (!s) return h("div", { class: "skeleton" });
    const link = s.link;
    return append(
      h("div", { class: "screen settings", "data-scroll": "settings" }),
      h("h2", {}, "Jira"),
      h(
        "div",
        { class: "panel" },
        s.jira ? h("p", {}, h("b", {}, s.jira.base), h("br"), h("span", { class: "small muted" }, `Signed in as ${s.jira.user.displayName} (${s.jira.user.name})`)) : h("p", { class: "muted" }, "No Jira yet."),
        h(
          "label",
          { class: "check" },
          h("input", { type: "checkbox", checked: s.settings.viaTab, "data-fid": "via-tab", onchange: (e) => a.settings({ ...s.settings, viaTab: e.target.checked }) }),
          h("span", {}, "Send requests through an open Jira tab", h("br"), h("span", { class: "small muted" }, "For a Jira that refuses requests from the extension. A tab of your Jira must stay open."))
        ),
        s.settings.quiet.length ? h("p", { class: "small muted" }, `You turned down ${s.settings.quiet.length} ${s.settings.quiet.length === 1 ? "suggestion" : "suggestions"} to add a board or project. `, h("button", { class: "btn ghost small", type: "button", "data-fid": "suggest-again", onclick: () => a.settings({ ...s.settings, quiet: [] }) }, "Suggest again")) : null,
        h("div", { class: "btnrow" }, s.jira ? h("button", { class: "btn", type: "button", "data-fid": "change-jira", onclick: () => a.confirm("Use another Jira? The projects, boards and custom fields you chose, and the log, are forgotten.", "Change address", () => a.changeJira()) }, "Change address") : null)
      ),
      h("h2", {}, "Claude Code"),
      h(
        "div",
        { class: "panel" },
        link.state === "connected" ? h("p", {}, `Connected to ${link.name || "the bridge"} at ${link.address}`) : link.state === "lost" ? h("p", { class: "error" }, wordsFor(link.reason)) : h("p", { class: "muted" }, "Not connected."),
        h("p", { class: "small muted" }, "Start the bridge in the container with ", h("code", {}, BRIDGE_COMMAND), " and paste the code it prints."),
        link.state === "connected" ? h("div", { class: "btnrow" }, h("button", { class: "btn", type: "button", "data-fid": "disconnect", onclick: () => a.disconnect() }, "Disconnect")) : connectRow(ui, a)
      ),
      h("h2", {}, "Kept prompts"),
      h(
        "div",
        { class: "panel" },
        ...s.prompts.length ? s.prompts.map((p) => h("div", { class: "kept" }, h("div", { class: "grow" }, h("b", {}, p.name), h("p", { class: "small muted" }, p.text.slice(0, 120))), h("button", { class: "btn ghost small", type: "button", "data-fid": `remove-${p.id}`, onclick: () => a.removePrompt(p.id) }, "Remove"))) : [h("p", { class: "muted small" }, "None. Keep one from the \u2026 menu under the prompt.")]
      ),
      h("h2", {}, "Appearance"),
      h(
        "div",
        { class: "panel segs", role: "radiogroup", "aria-label": "Theme" },
        ...["system", "light", "dark"].map((t) => h("button", { type: "button", role: "radio", class: `seg${s.settings.theme === t ? " on" : ""}`, "aria-checked": String(s.settings.theme === t), "data-fid": `theme-${t}`, onclick: () => a.settings({ ...s.settings, theme: t }) }, t === "system" ? "As Chrome" : t === "light" ? "Light" : "Dark"))
      ),
      h("h2", {}, "Actions"),
      h("div", { class: "panel" }, h("button", { class: "btn danger", type: "button", "data-fid": "forget", onclick: () => a.confirm("Forget everything Jura keeps in this browser: the Jira address, the access you set, the connection, the log and the kept prompts?", "Forget everything", () => a.forget()) }, "Forget everything in this browser"))
    );
  }

  // extension-jura/src/ui/app.ts
  var INITIAL = { tab: "agent", state: null, selected: null, events: [], next: 0, drafts: {}, newMode: "plan", context: { issue: null, board: null }, chips: { issue: null, board: null }, busy: false, error: null, menu: null, sheet: null, denying: null, lists: null, log: null, logFilter: "all", now: Date.now() };
  var TABS = [
    { id: "agent", words: "Agent", icon: "agent" },
    { id: "activity", words: "Activity", icon: "activity" },
    { id: "access", words: "Access", icon: "shield" },
    { id: "settings", words: "Settings", icon: "gear" }
  ];
  function tabs(ui, a) {
    const waiting = ui.state?.pending.length ?? 0;
    return h(
      "nav",
      { class: "tabs", role: "tablist", "aria-label": "Jura" },
      ...TABS.map(
        (t) => h(
          "button",
          { type: "button", role: "tab", class: `tab${ui.tab === t.id ? " on" : ""}`, "aria-selected": String(ui.tab === t.id), "data-fid": `tab-${t.id}`, onclick: () => a.tab(t.id) },
          icon(t.icon, { size: 14 }),
          t.words,
          t.id === "agent" && waiting ? h("span", { class: "badge", "aria-label": `${waiting} waiting for you` }, String(waiting)) : null
        )
      )
    );
  }
  function sheetView(sheet, ui, a) {
    if (sheet.kind === "confirm") {
      return h(
        "div",
        { class: "scrim", onclick: (e) => e.target === e.currentTarget ? a.sheet(null) : void 0 },
        h("div", { class: "sheet", role: "alertdialog", "aria-modal": "true", "aria-label": sheet.yes }, h("p", {}, sheet.text), h("div", { class: "btnrow end" }, h("button", { type: "button", class: "btn", "data-fid": "sheet-no", onclick: () => a.sheet(null) }, "Cancel"), h("button", { type: "button", class: "btn primary", "data-fid": "sheet-yes", onclick: () => {
          a.sheet(null);
          sheet.run();
        } }, sheet.yes)))
      );
    }
    const draft = ui.drafts[ui.selected ?? ""] ?? "";
    const keep = (e) => {
      const name = e.target.closest(".sheet")?.querySelector("input")?.value.trim();
      if (name) a.keepPrompt(name);
    };
    return h(
      "div",
      { class: "scrim", onclick: (e) => e.target === e.currentTarget ? a.sheet(null) : void 0 },
      h(
        "div",
        { class: "sheet", role: "dialog", "aria-modal": "true", "aria-label": "Keep this prompt" },
        h("h3", {}, "Keep this prompt"),
        draft.trim() ? h("pre", { class: "small" }, draft.slice(0, 400)) : h("p", { class: "small muted" }, "Type a prompt first. {issue} and {board} are filled from the chips when you use it."),
        h("input", { class: "field", type: "text", placeholder: "A name", "aria-label": "Name", "data-fid": "keep-name", maxlength: 120, onkeydown: (e) => e.key === "Enter" ? keep(e) : void 0 }),
        h("div", { class: "btnrow end" }, h("button", { type: "button", class: "btn", onclick: () => a.sheet(null) }, "Cancel"), h("button", { type: "button", class: "btn primary", disabled: !draft.trim(), "data-fid": "keep", onclick: keep }, "Keep"))
      )
    );
  }
  function view(ui, a) {
    const root = h("div", { class: "app" });
    if (!ui.state) return append(root, h("div", { class: "skeleton" }));
    if (needsSetup(ui)) append(root, setupScreen(ui, a));
    else {
      const screen = ui.tab === "agent" ? agentScreen(ui, a) : ui.tab === "activity" ? activityScreen(ui, a) : ui.tab === "access" ? accessScreen(ui, a) : settingsScreen(ui, a);
      append(root, tabs(ui, a), screen);
    }
    if (ui.sheet) root.append(sheetView(ui.sheet, ui, a));
    return root;
  }
  function applyEvents(ui, session, e) {
    const state = ui.state && ui.state.link.state === "connected" ? { ...ui.state, link: { ...ui.state.link, sessions: e.sessions } } : ui.state;
    if (session !== ui.selected) return { ...ui, state };
    if (e.next < ui.next) return { ...ui, state, events: [], next: 0 };
    const held = ui.events.filter((x) => x.n >= e.first);
    const last = held[held.length - 1]?.n ?? -1;
    return { ...ui, state, events: [...held, ...e.events.filter((x) => x.n > last)], next: e.next };
  }
  function fill(prompt, chips) {
    return prompt.text.replace(/\{issue\}/g, chips.issue ?? "{issue}").replace(/\{board\}/g, chips.board ? String(chips.board) : "{board}");
  }
  function start() {
    const root = document.getElementById("root");
    if (!root) return;
    let ui = INITIAL;
    const send = async (message) => await chrome.runtime.sendMessage(message).catch(() => ({ ok: false, error: "failed" })) ?? { ok: false, error: "failed" };
    const render = () => {
      applyTheme(ui.state?.settings.theme);
      mount(root, view(ui, actions));
    };
    const set = (patch) => {
      ui = { ...ui, ...patch };
      render();
    };
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const failed = (r) => r.ok ? null : { code: r.error, ...r.say ? { say: r.say } : {} };
    async function refresh() {
      const r = await send({ type: "jura:state" });
      if (!r.ok) return set({ error: failed(r) });
      const state = r.data;
      const sessions = state.link.state === "connected" ? state.link.sessions : [];
      const selected = ui.selected && sessions.some((s) => s.id === ui.selected) ? ui.selected : sessions[0]?.id ?? null;
      const switched = selected !== ui.selected;
      set({ state, selected, ...switched ? { events: [], next: 0 } : {} });
      if (switched) follow();
      if (state.jira && !ui.lists) void loadLists();
    }
    async function loadLists() {
      const r = await send({ type: "jura:jira:lists" });
      if (r.ok) set({ lists: r.data });
    }
    let following = 0;
    function follow() {
      following += 1;
      const mine = following;
      void (async () => {
        while (mine === following && ui.selected && ui.state?.link.state === "connected") {
          const session = ui.selected;
          const r = await send({ type: "jura:events", session, from: ui.next, wait: true });
          if (mine !== following) return;
          if (r.ok) {
            ui = applyEvents(ui, session, r.data);
            render();
          } else if (r.error === "no_conversation") {
            await refresh();
            return;
          } else await sleep(2e3);
        }
      })();
    }
    void (async () => {
      for (; ; ) {
        if (ui.state?.link.state !== "connected") {
          await sleep(3e3);
          if (ui.state?.link.state === "lost") await refresh();
          continue;
        }
        const r = await send({ type: "jura:pump" });
        if (r.ok) {
          const { pending, changed } = r.data;
          if (changed && ui.state) set({ state: { ...ui.state, pending } });
        } else {
          await sleep(3e3);
          await refresh();
        }
      }
    })();
    setInterval(() => {
      const soon = (ui.state?.pending ?? []).some((p) => new Date(p.expires).getTime() - Date.now() < 61e3);
      if (soon) set({ now: Date.now() });
    }, 1e3);
    const asked = /* @__PURE__ */ new Set();
    const context = async () => {
      const r = await send({ type: "jura:context" });
      if (r.ok) {
        const c = r.data;
        if (c.issue !== ui.context.issue || c.board !== ui.context.board) set({ context: c });
        if (c.board !== null && ui.lists && !ui.lists.boards.some((b) => b.id === c.board) && !asked.has(c.board)) {
          asked.add(c.board);
          void loadLists();
        }
      }
    };
    chrome.tabs.onActivated.addListener(() => void context());
    chrome.tabs.onUpdated.addListener((_id, change) => change.url || change.status === "complete" ? void context() : void 0);
    const busy = async (work) => {
      set({ busy: true, error: null });
      try {
        return await work();
      } finally {
        set({ busy: false });
      }
    };
    const actions = {
      tab(tab) {
        set({ tab, menu: null });
        if (tab === "activity") actions.loadLog();
        if (tab === "access" && ui.state?.jira) void loadLists();
      },
      menu(id) {
        set({ menu: id });
        if (id) focusMenu(root, id);
        else if (id === null) root.querySelector(`[data-menu-button="${AGENT_MENU}"]`)?.focus();
      },
      sheet: (sheet) => set({ sheet }),
      confirm: (text, yes, run) => set({ sheet: { kind: "confirm", text, yes, run } }),
      checkJira(base) {
        void busy(async () => {
          let origin;
          try {
            origin = new URL(base).origin;
          } catch {
            return set({ error: { code: "not_an_address", say: "Type the address of your Jira, such as https://example.com/jira." } });
          }
          const allowed = await chrome.permissions.request({ origins: [`${origin}/*`] }).catch(() => false);
          if (!allowed) return set({ error: { code: "not_allowed" } });
          const r = await send({ type: "jura:jira:check", base });
          if (!r.ok) return set({ error: failed(r) });
          const data = r.data;
          set({ lists: { projects: data.projects, boards: [], fields: [] } });
          await refresh();
          void loadLists();
        });
      },
      changeJira() {
        void busy(async () => {
          await send({ type: "jura:jira:forget" });
          set({ lists: null });
          await refresh();
        });
      },
      loadLists: () => void loadLists(),
      setPolicy(policy) {
        void (async () => {
          const r = await send({ type: "jura:policy:set", policy });
          if (r.ok && ui.state) set({ state: { ...ui.state, policy: r.data } });
          else set({ error: failed(r) });
        })();
      },
      connect(code) {
        void busy(async () => {
          const parsed = parseCode(code);
          if (!parsed) return set({ error: { code: "not_a_code" } });
          const allowed = await chrome.permissions.request({ origins: [parsed.pattern] }).catch(() => false);
          if (!allowed) return set({ error: { code: "not_allowed_local" } });
          const r = await send({ type: "jura:connect", code });
          if (!r.ok) return set({ error: failed(r) });
          await refresh();
        });
      },
      disconnect() {
        void busy(async () => {
          await send({ type: "jura:disconnect" });
          set({ selected: null, events: [], next: 0 });
          await refresh();
        });
      },
      select(id) {
        if (!id || id === ui.selected) return;
        set({ selected: id, events: [], next: 0, menu: null, tab: "agent", denying: null });
        follow();
      },
      newConversation() {
        void busy(async () => {
          const r = await send({ type: "jura:new" });
          if (!r.ok) return set({ error: failed(r) });
          const { session } = r.data;
          await refresh();
          actions.select(session);
        });
      },
      closeConversation(id) {
        const go = () => void busy(async () => {
          const r = await send({ type: "jura:close", session: id });
          if (!r.ok) return set({ error: failed(r) });
          set({ selected: null, events: [], next: 0 });
          await refresh();
        });
        if (shown(ui)?.running) actions.confirm("Claude is working in this conversation. Close it and stop the turn?", "Close", go);
        else go();
      },
      stop() {
        if (ui.selected) void send({ type: "jura:stop", session: ui.selected });
      },
      draft(text) {
        const before = ui.drafts[ui.selected ?? ""] ?? "";
        ui = { ...ui, drafts: { ...ui.drafts, [ui.selected ?? ""]: text } };
        if (before.startsWith("/") !== text.startsWith("/") || text.startsWith("/")) render();
      },
      send() {
        const key2 = ui.selected ?? "";
        const text = (ui.drafts[key2] ?? "").trim();
        if (!text || text.startsWith("/") || ui.busy) return;
        const mode = modeOfShown(ui);
        void busy(async () => {
          const r = await send({ type: "jura:prompt", session: ui.selected, text, mode, chips: ui.chips });
          if (!r.ok) return set({ error: failed(r) });
          const { session } = r.data;
          set({ drafts: { ...ui.drafts, [key2]: "", [session]: "" }, chips: { issue: null, board: null } });
          await refresh();
          if (session !== ui.selected) actions.select(session);
          else follow();
        });
      },
      setMode(mode) {
        if (!ui.selected) return set({ newMode: mode });
        void (async () => {
          const r = await send({ type: "jura:mode", session: ui.selected, mode });
          if (r.ok && ui.state) set({ state: { ...ui.state, modes: r.data } });
        })();
      },
      attach(kind) {
        set({ chips: { ...ui.chips, [kind]: ui.context[kind] } });
      },
      detach(kind) {
        set({ chips: { ...ui.chips, [kind]: null } });
      },
      usePrompt(prompt) {
        const chips = { issue: ui.chips.issue ?? ui.context.issue, board: ui.chips.board ?? ui.context.board };
        const text = fill(prompt, chips);
        set({ drafts: { ...ui.drafts, [ui.selected ?? ""]: text }, chips: { issue: prompt.text.includes("{issue}") ? chips.issue : ui.chips.issue, board: prompt.text.includes("{board}") ? chips.board : ui.chips.board } });
        root.querySelector('[data-fid="prompt"]')?.focus();
      },
      keepPrompt(name) {
        const text = (ui.drafts[ui.selected ?? ""] ?? "").trim();
        if (!text || !ui.state) return;
        const prompts = [...ui.state.prompts, { id: `p${Date.now().toString(36)}`, name, text }];
        void send({ type: "jura:prompts:set", prompts }).then((r) => r.ok && ui.state && set({ sheet: null, state: { ...ui.state, prompts: r.data } }));
      },
      removePrompt(id) {
        if (!ui.state) return;
        void send({ type: "jura:prompts:set", prompts: ui.state.prompts.filter((p) => p.id !== id) }).then((r) => r.ok && ui.state && set({ state: { ...ui.state, prompts: r.data } }));
      },
      approve(id, options = {}) {
        void busy(async () => {
          const r = await send({ type: "jura:approve", id, all: options.all === true, trust: options.trust === true });
          if (!r.ok) {
            set({ error: failed(r) });
            return refresh();
          }
          if (ui.state) set({ state: { ...ui.state, pending: r.data.pending } });
        });
      },
      deny(id, reason) {
        void busy(async () => {
          const r = await send({ type: "jura:deny", id, reason });
          set({ denying: null });
          if (!r.ok) return set({ error: failed(r) });
          if (ui.state) set({ state: { ...ui.state, pending: r.data.pending } });
        });
      },
      denying: (id) => set({ denying: id }),
      loadLog() {
        void send({ type: "jura:log" }).then((r) => r.ok && set({ log: r.data.lines }));
      },
      logFilter: (logFilter) => set({ logFilter }),
      exportLog() {
        if (!ui.log) return;
        const url = URL.createObjectURL(new Blob([csv(ui.log)], { type: "text/csv" }));
        const link = h("a", { href: url, download: `jura-activity-${(/* @__PURE__ */ new Date()).toISOString().slice(0, 10)}.csv` });
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1e3);
      },
      clearLog() {
        void send({ type: "jura:log:clear" }).then(() => set({ log: [] }));
      },
      settings(settings) {
        void send({ type: "jura:settings:set", settings }).then((r) => r.ok && ui.state && set({ state: { ...ui.state, settings: r.data } }));
      },
      forget() {
        void busy(async () => {
          await send({ type: "jura:forget" });
          ui = { ...INITIAL };
          await refresh();
        });
      }
    };
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && ui.sheet) set({ sheet: null });
    });
    render();
    void refresh().then(() => void context());
  }
  if (typeof chrome !== "undefined" && chrome.runtime?.id) start();
})();
