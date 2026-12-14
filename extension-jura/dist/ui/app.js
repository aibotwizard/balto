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
  function tabProject(open, known) {
    const key2 = open.project ?? open.issue?.split("-")[0] ?? known.boards.find((b) => b.id === open.board)?.project ?? null;
    return key2 && known.projects.find((p) => p.key === key2) || null;
  }
  function findProjects(projects, typed) {
    const q = typed.trim().toLowerCase();
    if (!q) return [...projects];
    const rank = (p) => p.key.toLowerCase().startsWith(q) ? 0 : p.name.toLowerCase().startsWith(q) ? 1 : p.key.toLowerCase().includes(q) || p.name.toLowerCase().includes(q) ? 2 : 3;
    return projects.map((p, i) => ({ p, i, r: rank(p) })).filter((x) => x.r < 3).sort((a, b) => a.r - b.r || a.i - b.i).map((x) => x.p);
  }

  // extension-jura/src/shared/op_words.ts
  var W = {
    scope: { one: "look at the bounds", many: "looks at the bounds" },
    search: { one: "search", many: "searches" },
    get_issue: { one: "issue", many: "issues" },
    list_comments: { one: "comment list", many: "comment lists" },
    list_transitions: { one: "transition list", many: "transition lists" },
    project_fields: { one: "field list", many: "field lists" },
    list_boards: { one: "board list", many: "board lists" },
    list_sprints: { one: "sprint list", many: "sprint lists" },
    board_issues: { one: "board read", many: "board reads" },
    assignable: { one: "people lookup", many: "people lookups" },
    add_comment: { one: "comment", many: "comments", act: "Post comment", title: "Add a comment to {key}" },
    edit_comment: { one: "comment edit", many: "comment edits", act: "Save comment", title: "Edit a comment on {key}" },
    edit_issue: { one: "edit", many: "edits", act: "Save changes", title: "Edit {key}" },
    transition: { one: "move", many: "moves", act: "Move issue", title: "Move {key} through its workflow" },
    assign: { one: "assignment", many: "assignments", act: "Assign issue", title: "Assign {key}" },
    create_issue: { one: "new issue", many: "new issues", act: "Create issue" },
    link: { one: "link", many: "links", act: "Link issues", title: "Link {key}" },
    add_worklog: { one: "work log", many: "work logs", act: "Log work", title: "Log work on {key}" },
    move_to_sprint: { one: "sprint move", many: "sprint moves", act: "Move issues" },
    rank: { one: "ranking", many: "rankings", act: "Rank issues" },
    delete_comment: { one: "comment delete", many: "comment deletes", act: "Delete comment", title: "Delete a comment on {key}" },
    delete_link: { one: "link delete", many: "link deletes", act: "Delete link" },
    delete_issue: { one: "issue delete", many: "issue deletes", act: "Delete issue", title: "Delete {key}" },
    request: { one: "other request", many: "other requests", act: "Send request" }
  };
  var of = (tool) => Object.hasOwn(W, tool) ? W[tool] ?? null : null;
  var nounOf = (tool, n) => {
    const w = of(tool);
    return w ? n === 1 ? w.one : w.many : n === 1 ? "call" : "calls";
  };
  var countOf = (tool, n) => `${n} ${nounOf(tool, n)}`;
  var actOf = (tool) => of(tool)?.act ?? "Allow";
  var actAllOf = (tool, n) => `${actOf(tool).split(" ")[0]} all ${n}`;
  var titleOf = (tool, key2, words2) => {
    const title = of(tool)?.title;
    return title && key2 ? title.replace("{key}", key2) : words2;
  };

  // extension-jura/src/policy/summary.ts
  var plain = (text) => ({ text });
  var strong = (text) => ({ text, strong: true });
  function whereOf(policy) {
    const projects = policy.projects === "all" ? "All projects" : policy.projects.length === 0 ? "No project" : policy.projects.length <= 2 ? policy.projects.join(", ") : `${policy.projects.length} projects`;
    const boards = policy.boards === "all" ? "all boards" : policy.boards.length === 0 ? "" : policy.boards.length === 1 ? `board ${policy.boards[0]}` : `${policy.boards.length} boards`;
    return boards ? `${projects} \xB7 ${boards}` : projects;
  }
  var kinds = (ops) => ops.length <= 2 ? ops.map((o) => nounOf(o.tool, 2)).join(" and ") : `${ops.length} kinds of change`;
  function boundary(policy, mode, trusted) {
    const where = whereOf(policy);
    const reads = OPERATIONS.some((o) => o.group === "read" && !o.always && modeOf(policy, o.tool) !== "off") ? "reads" : "reads nothing";
    if (mode === "plan") return { where, what: [plain(`${reads} \xB7 changes nothing in Plan`)], heat: "cold" };
    const changes = OPERATIONS.filter(isChange);
    const free = changes.filter((o) => modeOf(policy, o.tool) === "allow" || modeOf(policy, o.tool) === "ask" && o.group === "change" && trusted.includes(o.tool));
    const asking = changes.filter((o) => modeOf(policy, o.tool) === "ask" && !free.includes(o));
    if (free.length) return { where, what: [plain(`${reads} \xB7 ${kinds(free)} `), strong("without asking"), ...asking.length ? [plain(` \xB7 ${kinds(asking)} ask`)] : []], heat: "hot" };
    if (asking.length) return { where, what: [plain(`${reads} \xB7 ${kinds(asking)} ask you`)], heat: "asks" };
    return { where, what: [plain(`${reads} \xB7 changes nothing`)], heat: "cold" };
  }
  function listed(items) {
    return items.flatMap((item, i) => [...i === 0 ? [] : [plain(i === items.length - 1 ? " and " : ", ")], strong(item)]);
  }
  var lower = (o) => o.words.charAt(0).toLowerCase() + o.words.slice(1);
  var acts = (ops, others) => ops.length <= 3 ? [plain("It may "), ...listed(ops.map(lower))] : [plain("It may make "), strong(`${ops.length} ${others ? "other " : ""}kinds of change`)];
  function sum(policy, names2) {
    if (policy.projects !== "all" && policy.projects.length === 0) return [[plain("Claude sees nothing: no project is chosen.")]];
    const projects = policy.projects === "all" ? ["every project you can read"] : policy.projects.map((k) => names2.projects.find((p) => p.key === k)?.name || k);
    const boards = policy.boards === "all" ? ["every board"] : policy.boards.map((id) => names2.boards.find((b) => b.id === id)?.name || `board ${id}`);
    const shown2 = projects.length + boards.length > 5 ? [`${projects.length} projects`, ...boards.length ? [`${boards.length} boards`] : []] : [...projects, ...boards];
    const out = [[plain("Claude reads "), ...listed(shown2), plain(".")]];
    const changes = OPERATIONS.filter(isChange);
    const free = changes.filter((o) => modeOf(policy, o.tool) === "allow");
    const asking = changes.filter((o) => modeOf(policy, o.tool) === "ask");
    if (!free.length && !asking.length) return [...out, [plain("It changes nothing.")]];
    if (free.length) out.push([...acts(free, false), plain(" without asking you.")]);
    if (asking.length) out.push([...acts(asking, free.length > 0), plain(asking.length > 3 ? " when you approve each." : " when you approve it.")]);
    if (free.length + asking.length < changes.length) out.push([plain("Everything else is off.")]);
    return out;
  }
  function cells(policy) {
    return OPERATIONS.map((o) => {
      const mode = modeOf(policy, o.tool);
      return { tool: o.tool, group: o.group, cell: mode === "off" ? "off" : mode === "ask" ? "ask" : isChange(o) ? "hot" : "read" };
    });
  }
  var countsOf = (all) => ({ read: all.filter((c) => c.cell === "read").length, ask: all.filter((c) => c.cell === "ask").length, hot: all.filter((c) => c.cell === "hot").length, off: all.filter((c) => c.cell === "off").length });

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
    key: "M8 14a4 4 0 1 1 3.500-6H21v3h-2v3h-3v-3h-4.500A4 4 0 0 1 8 14z",
    back: "M15 6l-6 6 6 6",
    lock: "M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3",
    find: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4",
    copy: "M9 9h11v11H9zM5 15H4V4h11v1",
    peaks: "M2.500 19l6.500-11 4 6.500 3-4.500 5.500 9z",
    up: "M12 19V5M5 12l7-7 7 7"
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
    const typed = /* @__PURE__ */ new Map();
    for (const el of root.querySelectorAll("input[data-keep][data-fid]")) typed.set(el.dataset.fid ?? "", el.value);
    root.replaceChildren(...children.filter((c) => c !== null));
    for (const el of root.querySelectorAll("input[data-keep][data-fid]")) {
      const was = typed.get(el.dataset.fid ?? "");
      if (was !== void 0) el.value = was;
    }
    for (const el of root.querySelectorAll("[data-scroll]")) {
      const was = scrolls.get(el.dataset.scroll ?? "");
      const follows = el.dataset.follow !== void 0;
      if (follows && (!was || was.atEnd)) el.scrollTop = el.scrollHeight;
      else el.scrollTop = was?.top ?? 0;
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

  // extension-jura/src/shared/steps.ts
  var STEPS = ["catalogue", "policy", "scope", "approval", "guard", "jira"];
  var WORDS = { catalogue: "Catalogue", policy: "Policy", scope: "Scope", approval: "Approval", guard: "Guard", jira: "Jira" };
  var stepWords = (step) => WORDS[step];
  var AT = {
    unknown_tool: "catalogue",
    bad_arguments: "catalogue",
    off: "policy",
    plan_mode: "policy",
    out_of_scope: "scope",
    field_not_allowed: "scope",
    denied: "approval",
    expired: "approval",
    refused_by_guard: "guard",
    jira_refused: "jira",
    not_signed_in: "jira",
    unreachable: "jira",
    no_jira_tab: "jira"
  };
  var stepOf = (code) => code && Object.hasOwn(AT, code) ? AT[code] ?? null : null;

  // extension-jura/src/ui/marks.ts
  var node = (kind) => h("span", { class: `node ${kind}`, "aria-hidden": "true" });
  function trace(code) {
    const at = stepOf(code);
    if (!at) return null;
    const index = STEPS.indexOf(at);
    return h("span", { class: "trace", role: "img", "aria-label": `stopped at step ${index + 1} of ${STEPS.length}, ${stepWords(at)}` }, ...STEPS.map((_, i) => h("i", { class: i < index ? "" : i === index ? "at" : "un" })));
  }
  function passage(code) {
    const at = stepOf(code);
    if (!at) return null;
    const index = STEPS.indexOf(at);
    return h("div", { class: "passage" }, ...STEPS.map((s, i) => h("div", { class: i < index ? "" : i === index ? "at" : "un" }, stepWords(s))));
  }
  var CELL_WORDS = { read: "read", ask: "asks", hot: "without asking", off: "off" };
  function fingerprint(policy, big = false) {
    const all = cells(policy);
    const n = countsOf(all);
    const out = [];
    all.forEach((c, i) => {
      if (i > 0 && all[i - 1]?.group !== c.group) out.push(h("i", { class: "gap" }));
      out.push(h("i", { class: `is-${c.cell}` }));
    });
    return h("span", { class: `fp${big ? " big" : ""}`, role: "img", "aria-label": `${n.read} read, ${n.ask} ask, ${n.hot} without asking, ${n.off} off` }, ...out);
  }
  function legend(policy) {
    const n = countsOf(cells(policy));
    return h("div", { class: "legend" }, ...["read", "ask", "hot", "off"].map((c) => h("span", {}, h("i", { class: `is-${c}`, "aria-hidden": "true" }), `${n[c]} ${CELL_WORDS[c]}`)));
  }
  function linksOf(s) {
    const jira = s.health === "ok" || s.health === "unknown" ? "ok" : "bad";
    const bridge = s.link.state === "connected" ? "ok" : "bad";
    const words2 = `Jira: ${jira === "ok" ? "answers" : s.health === "not_signed_in" ? "not signed in" : "does not answer"}. The gate: this browser. Claude Code: ${bridge === "ok" ? "connected" : "not connected"}.`;
    return { jira, bridge, words: words2 };
  }
  function chain(l) {
    return h("span", { class: "chain", "aria-hidden": "true" }, h("i", { class: l.jira }), h("u", { class: l.jira }), h("i", { class: "me" }), h("u", { class: l.bridge }), h("i", { class: l.bridge }));
  }

  // extension-jura/src/ui/types.ts
  var isOpen = (ui, id, byDefault = false) => ui.toggled.includes(id) !== byDefault;

  // extension-jura/src/ui/access.ts
  var GROUPS = [
    { group: "read", title: "Read", open: false },
    { group: "change", title: "Change", open: true },
    { group: "askOnly", title: "Always asks", open: true }
  ];
  var MODE_WORDS = { off: "Off", ask: "Ask", allow: "Allow" };
  var PRESET_WORDS = { read: "Claude looks and proposes. Nothing changes.", comment: "It may also comment, one approval at a time.", ask: "Every change and every delete waits for your click." };
  function listWords(policy) {
    return policy.projects === "all" ? "every project you can read" : policy.projects.join(", ");
  }
  function chooser(ui, a, o) {
    const menuId = `add-${o.fid}`;
    const open = ui.menu === menuId;
    const left2 = o.options.filter((x) => !o.chosen.includes(x.value));
    const query = ui.query.trim().toLowerCase();
    const found = left2.filter((x) => !query || `${x.code} ${x.words}`.toLowerCase().includes(query)).slice(0, 50);
    const token = (x) => h("span", { class: "tok" }, h("code", {}, x.code), x.words, h("button", { type: "button", class: "chip-x", "aria-label": `Remove ${x.code} ${x.words}`.trim(), "data-fid": `remove-${o.fid}-${x.value}`, onclick: () => o.set(o.chosen.filter((v) => v !== x.value)) }, icon("cross", { size: 10 })));
    return h(
      "div",
      { class: "where-row" },
      h("span", { class: "where-label" }, o.label),
      h(
        "div",
        { class: "tokens" },
        o.all ? h("span", { class: "tok" }, o.allWords ?? "All", h("button", { type: "button", class: "chip-x", "aria-label": `Stop allowing ${o.allWords ?? "all"}`, onclick: () => o.set([]) }, icon("cross", { size: 10 }))) : null,
        ...o.all ? [] : o.chosen.map((v) => token(o.options.find((x) => x.value === v) ?? { value: v, code: String(v), words: "" })),
        !o.all && o.chosen.length === 0 ? h("span", { class: "none" }, o.none) : null,
        ...o.all ? [] : (o.offers ?? []).map((x) => h("button", { type: "button", class: "chip offer", title: x.title, "data-fid": `offer-${o.fid === "boards" ? "board" : o.fid}-${x.value}`, onclick: () => o.set([...o.chosen, x.value]) }, icon("plus", { size: 10 }), x.words)),
        !o.all && (left2.length || o.onAll) ? h(
          "div",
          { class: "menu-at" },
          h("button", { type: "button", class: "chip offer", "aria-haspopup": "listbox", "aria-expanded": String(open), "data-fid": menuId, "data-menu-button": menuId, onclick: () => a.menu(open ? null : menuId) }, icon("plus", { size: 10 }), "Add"),
          open ? h(
            "div",
            { class: "pop list", "data-menu": menuId, role: "dialog", "aria-label": `Add to ${o.label}` },
            left2.length > 6 ? h("input", { class: "field", type: "text", placeholder: "Find\u2026", "aria-label": `Find in ${o.label}`, "data-fid": `${menuId}-filter`, value: ui.query, oninput: (e) => a.query(e.target.value) }) : null,
            h(
              "div",
              { class: "pop-items", role: "listbox" },
              ...found.map((x) => h("button", { type: "button", role: "option", class: "menuitem", "data-fid": `${menuId}-${x.value}`, onclick: () => {
                a.menu(null);
                o.set([...o.chosen, x.value]);
              } }, h("code", {}, x.code), h("span", { class: "menuitem-label" }, x.words))),
              found.length ? null : h("p", { class: "note" }, "Nothing by that name.")
            ),
            o.onAll ? h("button", { type: "button", class: "menuitem all", "data-fid": `all-${o.fid}`, onclick: () => {
              a.menu(null);
              o.onAll?.();
            } }, `${o.allWords ?? "All"}\u2026`) : null
          ) : null
        ) : null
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
    const cell2 = (mode) => {
      const possible = modesFor(o).includes(mode);
      const on = current === mode;
      if (!possible && mode === "allow" && o.group === "askOnly") return h("span", { class: "c" }, h("button", { type: "button", role: "radio", class: "dot-btn", "aria-checked": "false", "aria-label": `${MODE_WORDS[mode]}: this always asks, it cannot be allowed`, disabled: true, "data-fid": `mode-${o.tool}-${mode}` }, icon("lock", { size: 12 })));
      const colour = !on ? "" : mode === "off" ? " is-off" : mode === "ask" ? " is-ask" : isChange(o) ? " is-hot" : " is-read";
      return h("span", { class: "c" }, h("button", { type: "button", role: "radio", class: "dot-btn", "aria-checked": String(on), "aria-label": MODE_WORDS[mode], title: possible ? `${MODE_WORDS[mode]}: ${o.words}` : "Always on", disabled: !possible || ui.busy, "data-fid": `mode-${o.tool}-${mode}`, onclick: () => set(mode) }, h("span", { class: `dot${colour}` })));
    };
    return [h("span", { class: "n", id: `op-${o.tool}` }, o.words, o.always ? h("span", { class: "note" }, " \xB7 always on") : null), h("div", { class: "cs", role: "radiogroup", "aria-labelledby": `op-${o.tool}` }, cell2("off"), cell2("ask"), cell2("allow"))];
  }
  function groupHead(g, policy, ui, a) {
    const id = `group-${g.group}`;
    const open = isOpen(ui, id, g.open);
    const ops = OPERATIONS.filter((o) => o.group === g.group);
    const n = (mode) => ops.filter((o) => modeOf(policy, o.tool) === mode).length;
    const said = g.group === "read" ? n("allow") === ops.length ? "all allowed" : `${n("allow")} allowed${n("ask") ? ` \xB7 ${n("ask")} ask` : ""}` : [n("ask") ? `${n("ask")} ${n("ask") === 1 ? "asks" : "ask"}` : "", n("allow") ? `${n("allow")} without asking` : ""].filter(Boolean).join(" \xB7 ") || "all off";
    return { open, head: h("button", { type: "button", class: "g", "aria-expanded": String(open), "data-fid": id, onclick: () => a.toggle(id) }, g.title, h("span", {}, `${ops.length} \xB7 ${said}`), icon(open ? "down" : "right", { size: 11 })) };
  }
  function accessScreen(ui, a) {
    const s = ui.state;
    if (!s) return h("div", { class: "skeleton" });
    const policy = s.policy;
    const lists = ui.lists;
    const preset = presetOf(policy.operations);
    const number = (fid, value, min, max, set, label) => h("input", { class: "num", type: "number", min, max, value, "aria-label": label, "data-fid": fid, onchange: (e) => {
      const n = Number(e.target.value);
      if (Number.isInteger(n) && n >= min && n <= max) a.setPolicy(set(n));
    } });
    const sentences = sum(policy, { projects: lists?.projects ?? [], boards: lists?.boards ?? [] });
    return append(
      h("div", { class: "screen access", "data-scroll": "access" }),
      // JA-06.8: the policy in sum.
      h("p", { class: "sum", "data-fid-text": "sum" }, ...sentences.flatMap((parts, i) => [...i ? [" "] : [], ...parts.map((p) => p.strong ? h("b", {}, p.text) : p.text)])),
      fingerprint(policy, true),
      legend(policy),
      h("h3", {}, "Where"),
      h(
        "div",
        { class: "card" },
        chooser(ui, a, {
          label: "Projects",
          fid: "projects",
          chosen: policy.projects === "all" ? [] : policy.projects,
          all: policy.projects === "all",
          allWords: "All projects",
          options: (lists?.projects ?? []).map((p) => ({ value: p.key, code: p.key, words: p.name })),
          set: (next) => a.setPolicy({ ...policy, projects: next }),
          onAll: () => a.confirm("The agent will be able to read every project you can read.", "Allow all projects", () => a.setPolicy({ ...policy, projects: "all" })),
          none: "None: the agent sees nothing."
        }),
        chooser(ui, a, {
          label: "Boards",
          fid: "boards",
          chosen: policy.boards === "all" ? [] : policy.boards,
          all: policy.boards === "all",
          allWords: "All boards",
          options: (lists?.boards ?? []).map((b) => ({ value: b.id, code: String(b.id), words: `${b.name}${b.project ? ` (${b.project})` : ""}` })),
          set: (next) => a.setPolicy({ ...policy, boards: next }),
          onAll: () => a.confirm("The agent will be able to use every board you can see. Issues of projects out of scope are still left out.", "Allow all boards", () => a.setPolicy({ ...policy, boards: "all" })),
          none: "None",
          offers: lists ? boardOffers(policy, ui.context, lists).map((b) => ({ value: b.id, words: b.open ? `${b.name} \xB7 open in your tab` : b.name, title: b.open ? "The board of the open tab" : "A board of a project in scope" })) : []
        }),
        chooser(ui, a, {
          label: "Custom fields",
          fid: "fields",
          chosen: policy.fields,
          all: false,
          options: (lists?.fields ?? []).map((f) => ({ value: f.id, code: f.id.replace("customfield_", ""), words: f.name })),
          set: (next) => a.setPolicy({ ...policy, fields: next === "all" ? [] : next }),
          none: "None"
        }),
        lists ? null : h("p", { class: "note pad" }, "Reading your projects and boards from Jira\u2026")
      ),
      h("h3", {}, "What, to start from"),
      h(
        "div",
        { class: "card", role: "radiogroup", "aria-label": "Presets" },
        ...PRESETS.map(
          (p) => h(
            "button",
            { type: "button", role: "radio", class: "preset", "aria-checked": String(preset === p.id), "data-fid": `preset-${p.id}`, onclick: () => a.setPolicy({ ...policy, operations: presetModes(p.id) }) },
            h("span", { class: `radio${preset === p.id ? " on" : ""}`, "aria-hidden": "true" }),
            h("b", {}, p.words),
            fingerprint({ ...policy, operations: presetModes(p.id) }),
            h("span", { class: "note" }, PRESET_WORDS[p.id])
          )
        )
      ),
      h("h3", {}, "What, line by line", preset === null ? h("span", { class: "custom" }, " \xB7 Custom") : null),
      h(
        "div",
        { class: "card mx" },
        h("div", { class: "mx-head" }, h("span", {}, "Operation"), h("span", {}, "Off"), h("span", {}, "Ask"), h("span", {}, "Allow")),
        ...GROUPS.flatMap((g) => {
          const { head, open } = groupHead(g, policy, ui, a);
          return [head, ...open ? OPERATIONS.filter((o) => o.group === g.group).flatMap((o) => opRow(o, policy, ui, a)) : []];
        })
      ),
      h("h3", {}, "Limits"),
      h(
        "div",
        { class: "card" },
        h("p", { class: "limit" }, "After ", number("writes", policy.writesPerTurn, 1, 500, (n) => ({ ...policy, writesPerTurn: n }), "Changes in one turn before every further one asks"), " changes in one turn, every further one asks."),
        h("p", { class: "limit" }, "An approval waits ", number("minutes", policy.approvalMinutes, 1, 60, (n) => ({ ...policy, approvalMinutes: n }), "Minutes an approval waits"), " minutes for you.")
      ),
      h("p", { class: "note" }, "A change here applies to the next call, also in a turn that runs.")
    );
  }

  // extension-jura/src/ui/diff.ts
  var DIFF_MAX = 1200;
  var words = (text) => text.match(/^\s+|\S+\s*/g) ?? [];
  function wordDiff(before, after) {
    const a = words(before);
    const b = words(after);
    if (a.length > DIFF_MAX || b.length > DIFF_MAX) return null;
    const width = b.length + 1;
    const table = new Uint16Array((a.length + 1) * width);
    for (let i2 = a.length - 1; i2 >= 0; i2 -= 1) for (let j2 = b.length - 1; j2 >= 0; j2 -= 1) table[i2 * width + j2] = a[i2] === b[j2] ? (table[(i2 + 1) * width + j2 + 1] ?? 0) + 1 : Math.max(table[(i2 + 1) * width + j2] ?? 0, table[i2 * width + j2 + 1] ?? 0);
    const out = [];
    const push = (kind, text) => {
      const last = out[out.length - 1];
      if (last && last.kind === kind) last.text += text;
      else out.push({ kind, text });
    };
    let i = 0;
    let j = 0;
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) {
        push("same", b[j] ?? "");
        i += 1;
        j += 1;
      } else if ((table[(i + 1) * width + j] ?? 0) >= (table[i * width + j + 1] ?? 0)) {
        push("out", a[i] ?? "");
        i += 1;
      } else {
        push("in", b[j] ?? "");
        j += 1;
      }
    }
    for (; i < a.length; i += 1) push("out", a[i] ?? "");
    for (; j < b.length; j += 1) push("in", b[j] ?? "");
    return out;
  }
  function changed(pieces) {
    const count2 = (kind) => pieces.filter((p) => p.kind === kind).reduce((n, p) => n + p.text.split(/\s+/).filter(Boolean).length, 0);
    return { out: count2("out"), in: count2("in") };
  }

  // extension-jura/src/ui/menu.ts
  function menuView(id, items, close, options = {}) {
    let n = 0;
    const entries = items.map((item) => {
      if (item === "sep") return h("div", { class: "menusep", role: "separator" });
      const fid = `${id}:m${n}`;
      n += 1;
      return h(
        "button",
        {
          type: "button",
          class: `menuitem${item.danger ? " danger" : ""}${item.current ? " current" : ""}`,
          role: "menuitem",
          "aria-current": item.current ? "true" : null,
          tabindex: "-1",
          "data-fid": fid,
          onclick: () => {
            close();
            item.run();
          }
        },
        item.mark ?? null,
        h("span", { class: "menuitem-label" }, item.label),
        item.hint ? h("span", { class: "menuitem-hint" }, item.hint) : null
      );
    });
    return h(
      "div",
      {
        class: `menu${options.down ? " down" : ""}`,
        role: "menu",
        "aria-label": options.label ?? null,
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

  // extension-jura/src/ui/words.ts
  var WORDS2 = {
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
  var wordsFor = (code, say) => say ?? WORDS2[code] ?? `Something went wrong (${code}).`;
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
  var spanOf = (ms) => {
    const s = Math.max(0, Math.round(ms / 1e3));
    return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
  };
  var dayLong = (iso) => {
    const d = new Date(iso);
    const full = d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
    const near = dayOf(iso);
    return near === "Today" || near === "Yesterday" ? `${near} \xB7 ${full}` : full;
  };
  var STOPPED = {
    unknown_tool: "Not a tool of the catalogue.",
    bad_arguments: "The arguments did not fit the tool.",
    off: "This operation is off under Access.",
    plan_mode: "The conversation was in Plan: no change is made there.",
    out_of_scope: "Outside the projects and boards you allow. Nothing was passed to Claude.",
    field_not_allowed: "A custom field you did not allow.",
    denied: "You denied it.",
    expired: "Nobody answered in time.",
    refused_by_guard: "Not one of the requests Jura makes.",
    jira_refused: "Jira refused it.",
    not_signed_in: "Jira asked you to sign in.",
    unreachable: "Jira did not answer.",
    no_jira_tab: "No tab of your Jira was open."
  };
  var stoppedWords = (code) => code && STOPPED[code] || "It did not go through.";
  var modKey = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform ?? "") ? "\u2318" : "Ctrl";

  // extension-jura/src/ui/card.ts
  var REASONS = ["Not now", "Wrong issue", "Say it differently"];
  var SHORT = 48;
  var isLong = (before, after) => after.length > SHORT || (before ?? "").length > SHORT || /\n/.test(`${before ?? ""}${after}`);
  var isDelete = (p) => p.tool.startsWith("delete_");
  function textChange(p, i, label, before, after, ui, a) {
    const id = `new-${p.id}-${i}`;
    const pieces = before === null ? null : wordDiff(before, after);
    const alone = isOpen(ui, id);
    const n = pieces ? changed(pieces) : null;
    const swap = pieces ? h("button", { type: "button", class: "link", "data-fid": `whole-${p.id}-${i}`, "aria-pressed": String(alone), onclick: () => a.toggle(id) }, alone ? "Show what changed" : "Show the new text alone") : null;
    if (pieces && !alone)
      return h(
        "div",
        { class: "ask-text" },
        h("div", { class: "lab" }, h("span", {}, `${label} \xB7 ${n?.out ?? 0} ${n?.out === 1 ? "word" : "words"} out, ${n?.in ?? 0} in`), swap),
        h("div", { class: "to-jira", "data-text": "diff" }, ...pieces.map((x) => x.kind === "same" ? x.text : h(x.kind === "out" ? "del" : "ins", {}, x.text)))
      );
    return h(
      "div",
      { class: "ask-text" },
      h("div", { class: "lab" }, h("span", {}, before === null ? label : `${label} \xB7 the new text`), swap),
      // Too long to compare: the two texts, one under the other.
      before !== null && !pieces ? h("div", { class: "to-jira out", "data-text": "before" }, before) : null,
      h("div", { class: "to-jira", "data-text": "after" }, after)
    );
  }
  function card(p, ui, a, links) {
    const pending = ui.state?.pending ?? [];
    const alike = pending.filter((x) => x.session === p.session && x.tool === p.tool);
    const index = alike.findIndex((x) => x.id === p.id) + 1;
    const pv = p.preview;
    const { ms, part } = partLeft(p.at, p.expires, ui.now);
    const key2 = pv?.issue?.key ?? null;
    const href = key2 ? links.issue(key2) : null;
    const denying = ui.denying === p.id;
    const menuId = `card-${p.id}`;
    const menuOpen = ui.menu === menuId;
    const act = actOf(p.tool);
    const short = (pv?.lines ?? []).filter((l) => !isLong(l.before, l.after));
    const long = (pv?.lines ?? []).map((l, i) => ({ l, i })).filter(({ l }) => isLong(l.before, l.after));
    return h(
      "section",
      {
        class: `ask${p.askOnly ? " gone" : ""}${ms < 6e4 ? " late" : ""}`,
        role: "region",
        tabindex: "-1",
        "aria-label": `Claude asks: ${pv?.title ?? p.words}`,
        "data-approval": p.id,
        "data-at": p.at,
        "data-expires": p.expires,
        style: `--left: ${(part * 100).toFixed(1)}%`,
        // JA-08.12: the keys act only with the focus in the card, and never Enter alone.
        onkeydown: (event) => {
          const e = event;
          if (!(e.metaKey || e.ctrlKey) || ui.busy) return;
          if (e.key === "Enter") a.approve(p.id);
          else if (e.key === "Backspace" && !(e.target instanceof HTMLInputElement)) a.denying(p.id);
          else return;
          e.preventDefault();
        }
      },
      h(
        "div",
        { class: "ask-head" },
        h("span", { class: "kick" }, icon("hand", { size: 13 }), isDelete(p) ? "Claude asks to delete" : "Claude asks"),
        h("span", { class: "ask-time", role: "timer", "data-prefix": alike.length > 1 ? `${index} of ${alike.length} \xB7 ` : "" }, alike.length > 1 ? `${index} of ${alike.length} \xB7 ` : "", `${left(ms)} left`)
      ),
      h("h4", {}, titleOf(p.tool, key2, pv?.title ?? p.words)),
      pv?.issue ? h("p", { class: "about" }, href ? outLink(href, { class: "key" }, pv.issue.key) : h("span", { class: "key" }, pv.issue.key), " ", pv.issue.summary) : null,
      short.length ? h(
        "dl",
        { class: "fields" },
        ...short.flatMap((l) => [h("dt", {}, l.label), h("dd", {}, l.before !== null ? h("span", { class: "loz was" }, l.before) : null, l.before !== null ? h("span", { class: "arrow", "aria-label": "becomes" }, "\u2192") : null, h("span", { class: `loz${l.before === null ? " add" : ""}` }, l.after))])
      ) : null,
      ...long.map(({ l, i }) => textChange(p, i, l.label, l.before, l.after, ui, a)),
      pv?.text ? h("div", { class: "ask-text" }, h("div", { class: "lab" }, h("span", {}, isDelete(p) ? pv.text.label : `${pv.text.label} \xB7 goes to Jira as written, in your name`)), h("div", { class: `to-jira${isDelete(p) ? " out" : ""}`, "data-text": "whole" }, pv.text.value)) : null,
      pv?.request ? h("div", { class: "ask-text" }, h("div", { class: "lab" }, h("span", {}, "The whole request")), h("pre", { class: "to-jira mono" }, `${pv.request.method} ${pv.request.path}${pv.request.query ? `?${pv.request.query}` : ""}${pv.request.body ? `

${pv.request.body}` : ""}`)) : null,
      p.reason === "cap" ? h("p", { class: "note" }, "This turn has made as many changes as Access allows without asking, so the rest ask.") : null,
      p.askOnly ? h("p", { class: "note" }, isDelete(p) ? "Jira cannot bring it back. Deleting always asks." : "This always asks: it cannot be allowed.") : null,
      denying ? h(
        "div",
        { class: "deny" },
        h("div", { class: "reasons", role: "group", "aria-label": "A reason to start from" }, ...REASONS.map((r, i) => h("button", { type: "button", class: "chip offer", "data-fid": `why-${p.id}-${i}`, onclick: (e) => {
          const f = e.target.closest(".deny")?.querySelector("input");
          if (f) {
            f.value = r;
            f.focus();
          }
        } }, r))),
        h(
          "div",
          { class: "acts" },
          h("input", { class: "field", type: "text", placeholder: "Why not? Claude reads this (optional)", "aria-label": "Reason", "data-fid": `reason-${p.id}`, "data-keep": true, maxlength: 500, onkeydown: (e) => e.key === "Enter" && !e.metaKey && !e.ctrlKey ? a.deny(p.id, e.target.value) : e.key === "Escape" ? a.denying(null) : void 0 }),
          h("button", { class: "btn danger", type: "button", "data-fid": `deny-send-${p.id}`, onclick: (e) => a.deny(p.id, e.target.closest(".deny")?.querySelector("input")?.value ?? "") }, "Deny"),
          h("button", { class: "btn quiet", type: "button", onclick: () => a.denying(null) }, "Back")
        )
      ) : h(
        "div",
        { class: "acts" },
        // JA-08.9: the button says what will happen in Jira.
        h("button", { class: `btn ${p.askOnly && isDelete(p) ? "del" : "go"}`, type: "button", "data-fid": `approve-${p.id}`, disabled: ui.busy, onclick: () => a.approve(p.id) }, act, h("kbd", { "aria-hidden": "true" }, `${modKey()} \u21B5`)),
        h("button", { class: "btn", type: "button", "data-fid": `deny-${p.id}`, onclick: () => a.denying(p.id) }, "Deny\u2026"),
        h("span", { class: "grow" }),
        !p.askOnly && alike.length > 1 ? h("button", { class: "btn quiet", type: "button", "data-fid": `approve-all-${p.id}`, disabled: ui.busy, onclick: () => a.approve(p.id, { all: true }) }, actAllOf(p.tool, alike.length)) : null,
        !p.askOnly ? h(
          "div",
          { class: "menu-at" },
          iconButton("down", "More ways to answer", { class: "btn sq", "aria-haspopup": "menu", "aria-expanded": String(menuOpen), "data-fid": `more-${p.id}`, "data-menu-button": menuId, onclick: () => a.menu(menuOpen ? null : menuId) }),
          menuOpen ? menuView(menuId, [{ label: `${act}, and don't ask again in this conversation`, run: () => a.approve(p.id, { trust: true }) }], () => a.menu(null)) : null
        ) : null
      )
    );
  }
  var partLeft = (at, expires, now) => {
    const started = new Date(at).getTime();
    const ends = new Date(expires).getTime();
    const ms = ends - now;
    return { ms, part: ends > started ? Math.max(0, Math.min(1, ms / (ends - started))) : 0 };
  };
  function tick(root, now) {
    for (const el of root.querySelectorAll("[data-approval][data-expires]")) {
      const { ms, part } = partLeft(el.dataset.at ?? "", el.dataset.expires ?? "", now);
      el.style.setProperty("--left", `${(part * 100).toFixed(1)}%`);
      el.classList.toggle("late", ms < 6e4);
      const time = el.querySelector(".ask-time");
      if (time) time.textContent = `${time.dataset.prefix ?? ""}${left(ms)} left`;
    }
    for (const el of root.querySelectorAll("[data-since]")) el.textContent = `${el.dataset.prefix ?? ""}${left(now - Number(el.dataset.since))}`;
  }
  function mayFocusCard(active) {
    if (active instanceof HTMLTextAreaElement || active instanceof HTMLInputElement) return active.value === "";
    return !(active instanceof HTMLElement && active.isContentEditable);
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
  var cells2 = (row) => row.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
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
        const head = cells2(line);
        i += 2;
        const body = [];
        while (i < lines.length && /^\s*\|/.test(lines[i] ?? "")) body.push(cells2(lines[i++] ?? ""));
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

  // extension-jura/src/ui/agent.ts
  var UNTITLED = "New conversation";
  var KEY3 = new RegExp(KEY);
  var sessionsOf = (s) => s?.link.state === "connected" ? s.link.sessions : [];
  var shown = (ui) => sessionsOf(ui.state).find((x) => x.id === ui.selected) ?? null;
  var modeOfShown = (ui) => ui.selected ? ui.state?.modes[ui.selected] ?? "plan" : ui.newMode;
  function linksOf2(s) {
    const jira = s?.jira?.base ?? null;
    return { jira, issue: (key2) => jira && s && KEY3.test(key2) && projectInScope(s.policy, key2.split("-")[0] ?? "") ? `${jira}/browse/${key2}` : null };
  }
  var op = (tool) => operation(tool);
  var toolWords = (tool) => op(tool)?.words ?? tool;
  var isRead = (tool) => op(tool)?.group === "read";
  function stoppedWords2(o) {
    if (o.code === "denied") return `you ${o.note || "denied"}`;
    if (o.code === "expired") return "nobody answered";
    const step = stepOf(o.code);
    if (!step) return o.note || "stopped";
    if (step === "jira") return o.note || "Jira said no";
    return `stopped at ${stepWords(step)}${o.code === "plan_mode" ? " \xB7 Plan" : o.code === "off" ? " \xB7 off" : ""}`;
  }
  function about(r, links) {
    if (!r.about) return null;
    const href = KEY3.test(r.about) ? links.issue(r.about) : null;
    return href ? outLink(href, { class: "key" }, r.about) : h("code", {}, r.about);
  }
  function callRow(r, links, waits) {
    const change = !isRead(r.tool);
    const o = r.outcome;
    const state = o === null ? "waits" : o.ok ? change ? "change" : "read" : "stopped";
    const end = o === null ? waits ? "waits for you" : "on its way" : o.ok ? o.note === "approved" ? "you approved" : o.note || (change ? "allowed" : "") : stoppedWords2(o);
    return h(
      "p",
      { class: `step ${state}`, "data-call": r.id, title: o && !o.ok && o.note ? o.note : null },
      node(o === null ? "wait" : o.ok ? change ? "change" : "read" : "stop"),
      h("span", { class: "what" }, h("b", {}, toolWords(r.tool)), about(r, links)),
      h("span", { class: "end" }, end, o && !o.ok ? trace(o.code) : null)
    );
  }
  function folded(rows, ui, a, links) {
    const id = `fold-${rows[0]?.id ?? ""}`;
    const open = isOpen(ui, id);
    const policy = ui.state?.policy;
    const where = policy && policy.projects !== "all" && policy.projects.length === 1 ? ` in ${policy.projects[0]}` : "";
    const tools = [...new Set(rows.map((r) => r.tool))];
    const counts = tools.length <= 2 ? tools.map((t) => countOf(t, rows.filter((r) => r.tool === t).length)).join(" \xB7 ") : `${tools.length} kinds`;
    const head = h(
      "button",
      { type: "button", class: "step read fold", "aria-expanded": String(open), "data-fid": id, "data-fold": String(rows.length), onclick: () => a.toggle(id) },
      node("read"),
      h("span", { class: "what" }, h("b", {}, `Read ${rows.length} things${where}`)),
      h("span", { class: "end" }, counts, icon(open ? "down" : "right", { size: 11 }))
    );
    return open ? [head, h("div", { class: "steps in" }, ...rows.map((r) => callRow(r, links, false)))] : [head];
  }
  var count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  function receipt(turn, done) {
    const words2 = turn.reads + turn.changes + turn.stopped === 0 ? "no call to Jira" : [count(turn.reads, "read", "reads"), count(turn.changes, "change", "changes"), ...turn.stopped ? [`${turn.stopped} stopped`] : []].join(" \xB7 ");
    const took = done.at && turn.at ? new Date(done.at).getTime() - new Date(turn.at).getTime() : null;
    return h("p", { class: "receipt" }, h("span", {}, done.outcome === "stopped" ? `Stopped \xB7 ${words2}` : words2), done.at ? h("span", {}, took !== null ? `${timeOf(done.at)} \xB7 ${spanOf(took)}` : timeOf(done.at)) : null);
  }
  function conversation(ui, a) {
    const links = linksOf2(ui.state);
    const pending = (ui.state?.pending ?? []).filter((p) => p.session === ui.selected);
    const root = h("div", { class: "stream", role: "log", "aria-label": "The conversation with Claude", "data-scroll": "log", "data-follow": true });
    const outcomes = /* @__PURE__ */ new Map();
    for (const e of ui.events) if (e.kind === "outcome") outcomes.set(e.id, { ok: e.ok, note: e.note, code: e.code ?? null });
    const placed = /* @__PURE__ */ new Set();
    let text = "";
    let run = [];
    let turn = { at: null, reads: 0, changes: 0, stopped: 0 };
    const flushText = () => {
      if (text.trim()) root.append(h("div", { class: "claude" }, markdown(text, links)));
      text = "";
    };
    const flushRun = () => {
      const steps = h("div", { class: "steps" });
      let reads = [];
      const flushReads = () => {
        if (reads.length > 1) steps.append(...folded(reads, ui, a, links));
        else reads.forEach((r) => steps.append(callRow(r, links, false)));
        reads = [];
      };
      for (const r of run) {
        if (r.outcome?.ok && isRead(r.tool)) {
          reads.push(r);
          continue;
        }
        flushReads();
        const wait = pending.find((p) => p.id === r.id);
        steps.append(callRow(r, links, !!wait));
        if (wait) {
          steps.append(card(wait, ui, a, links));
          placed.add(wait.id);
        }
      }
      flushReads();
      if (run.length) root.append(steps);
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
        const outcome = outcomes.get(e.id) ?? null;
        const o = op(e.tool);
        if (outcome?.ok && o && isChange(o)) turn.changes += 1;
        else if (outcome?.ok) turn.reads += 1;
        else if (outcome) turn.stopped += 1;
        run.push({ id: e.id, tool: e.tool, about: e.about, outcome });
        continue;
      }
      flushRun();
      if (e.kind === "prompt") {
        turn = { at: e.at ?? null, reads: 0, changes: 0, stopped: 0 };
        root.append(h("p", { class: "you", "aria-label": "You" }, e.text));
      } else if (e.kind === "tool") root.append(h("p", { class: "step stopped" }, node("stop"), h("span", { class: "what" }, h("b", {}, e.name), e.about ? h("code", {}, e.about) : null), h("span", { class: "end" }, "not a Jura tool")));
      else if (e.kind === "denied") root.append(h("p", { class: "step stopped" }, node("stop"), h("span", { class: "what" }, h("b", {}, e.name)), h("span", { class: "end" }, "refused by Claude Code")));
      else if (e.kind === "done") {
        if (e.outcome === "failed") root.append(h("p", { class: "turn-failed", role: "alert" }, `Claude Code failed: ${e.error ?? "no reason given"}`));
        root.append(receipt(turn, e));
      }
    }
    flushRun();
    flushText();
    for (const p of pending) if (!placed.has(p.id)) root.append(card(p, ui, a, links));
    const s = shown(ui);
    if (ui.events.length === 0) root.append(empty(ui, a));
    if (s?.running) root.append(working(ui, pending));
    return root;
  }
  function working(ui, pending) {
    if (pending.length) {
      const since = Math.min(...pending.map((p) => new Date(p.at).getTime()));
      return h("p", { class: "working", role: "status" }, h("span", { class: "spark", "aria-hidden": "true" }), "Waiting for you", h("span", { class: "t", "data-since": String(since), "data-prefix": `${pending.length > 1 ? `${pending.length} cards \xB7 ` : ""}Claude holds \xB7 ` }, pending.length > 1 ? `${pending.length} cards \xB7 ` : "", `Claude holds \xB7 ${left(ui.now - since)}`));
    }
    const ended = new Set(ui.events.filter((e) => e.kind === "outcome").map((e) => e.id));
    const open = [...ui.events].reverse().find((e) => e.kind === "call" && !ended.has(e.id));
    const last = ui.events[ui.events.length - 1];
    const words2 = open ? `${toolWords(open.tool)}\u2026` : last?.kind === "text" ? "Claude is writing\u2026" : "Claude is working\u2026";
    return h("p", { class: "working shimmer", role: "status" }, h("span", { class: "spark", "aria-hidden": "true" }), words2);
  }
  function empty(ui, a) {
    const s = ui.state;
    const plan = modeOfShown(ui) === "plan";
    const policy = s?.policy;
    const one = policy && policy.projects !== "all" && policy.projects.length === 1 ? policy.projects[0] : null;
    const where = !policy ? "your Jira" : one ? ui.lists?.projects.find((p) => p.key === one)?.name ?? one : policy.projects === "all" ? "your Jira" : `your ${policy.projects.length} projects`;
    const open = s && ui.context.issue && linksOf2(s).issue(ui.context.issue) ? ui.context.issue : null;
    return h(
      "div",
      { class: "hello" },
      h("h3", {}, `What should Claude look at in ${where}?`),
      h("p", {}, plan ? "This conversation is in Plan. Claude reads and proposes; nothing changes in Jira." : "This conversation is in Act. Changes follow what you set under Access."),
      open && !ui.chips.issue ? h("div", { class: "open-tab" }, h("span", { class: "key" }, open), h("span", { class: "note" }, "is open in your tab"), h("button", { type: "button", class: "btn", "data-fid": "ask-open", onclick: () => a.attach("issue") }, "Ask about it")) : null,
      s?.prompts.length ? h("div", { class: "starters", role: "group", "aria-label": "Kept prompts" }, ...s.prompts.slice(0, 6).map((p, i) => h("button", { type: "button", class: "starter", "data-fid": `starter-${i}`, onclick: () => a.usePrompt(p) }, h("code", { "aria-hidden": "true" }, "/"), h("span", {}, p.name), icon("right", { size: 12 })))) : null
    );
  }
  function suggested(ui, a) {
    const s = ui.state;
    if (!s || !ui.lists) return null;
    const found = suggestion(s.policy, ui.context, ui.lists, s.settings.quiet);
    if (!found) return null;
    const add = (both) => a.setPolicy(accepted(s.policy, found, both));
    const notNow = h("button", { class: "btn quiet", type: "button", "data-fid": "suggest-not-now", title: "Do not suggest this again. You can still add it under Access.", onclick: () => a.settings({ ...s.settings, quiet: [...s.settings.quiet, found.id] }) }, "Not now");
    if (found.kind === "project")
      return h(
        "section",
        { class: "suggest", "aria-label": `Suggestion: add project ${found.key}`, "data-suggest": found.id },
        icon("issue", { size: 16 }),
        h("div", { class: "suggest-words" }, h("p", {}, h("b", {}, found.issue), " is open in your tab. Its project ", h("b", {}, found.name), ` (${found.key}) is not in scope, so Claude cannot read it.`)),
        h("div", { class: "acts" }, h("button", { class: "btn go", type: "button", "data-fid": "suggest-add", disabled: ui.busy, onclick: () => add(false) }, `Add ${found.key}`), notNow)
      );
    return h(
      "section",
      { class: "suggest", "aria-label": `Suggestion: add the board ${found.name}`, "data-suggest": found.id },
      icon("board", { size: 16 }),
      h(
        "div",
        { class: "suggest-words" },
        h("p", {}, "The board ", h("b", {}, found.name), " is open in your tab. Claude cannot use it yet."),
        found.project ? h("p", { class: "small" }, `Its project ${found.project.name} (${found.project.key}) is not in scope either: without it, Claude sees the board but none of its issues.`) : null
      ),
      h(
        "div",
        { class: "acts" },
        found.project ? h("button", { class: "btn go", type: "button", "data-fid": "suggest-add-both", disabled: ui.busy, onclick: () => add(true) }, `Add board and ${found.project.key}`) : null,
        h("button", { class: found.project ? "btn" : "btn go", type: "button", "data-fid": "suggest-add", disabled: ui.busy, onclick: () => add(false) }, found.project ? "Board only" : "Add board"),
        notNow
      )
    );
  }
  function modeSwitch(ui, a) {
    const mode = modeOfShown(ui);
    const option = (m, word, title) => h("button", { type: "button", class: mode === m ? "on" : "", "aria-pressed": String(mode === m), title, "data-fid": `mode-${m}`, onclick: () => a.setMode(m) }, word);
    return h("div", { class: "mode", role: "group", "aria-label": "Plan or Act" }, option("plan", "Plan", "Plan: Claude reads and proposes; every change is refused. Shift with Tab switches."), option("act", "Act", "Act: changes follow what you set under Access. Shift with Tab switches."));
  }
  function chips(ui, a) {
    const items = [];
    const attached = (kind, words2) => h("span", { class: "chip" }, icon(kind, { size: 12 }), words2, h("button", { type: "button", class: "chip-x", "aria-label": `Remove ${words2}`, onclick: () => a.detach(kind) }, icon("cross", { size: 10 })));
    const offer = (kind, words2, value) => h("button", { type: "button", class: "chip offer", "data-fid": `attach-${kind}`, title: `Tell Claude about the ${kind} of the open tab`, onclick: () => a.attach(kind) }, icon("plus", { size: 10 }), words2, " ", h("code", {}, value));
    if (ui.chips.issue) items.push(attached("issue", ui.chips.issue));
    else if (ui.context.issue) items.push(offer("issue", "This issue", ui.context.issue));
    if (ui.chips.board) items.push(attached("board", `Board ${ui.chips.board}`));
    else if (ui.context.board) items.push(offer("board", "This board", String(ui.context.board)));
    return items;
  }
  function slashList(ui, a) {
    const draft = ui.drafts[ui.selected ?? ""] ?? "";
    if (!draft.startsWith("/") || draft.includes("\n")) return null;
    const query = draft.slice(1).toLowerCase();
    const prompts = (ui.state?.prompts ?? []).filter((p) => p.name.toLowerCase().includes(query));
    return h(
      "div",
      { class: "slash", role: "listbox", "aria-label": "Kept prompts" },
      prompts.length ? null : h("p", { class: "note" }, 'No kept prompt matches. Keep one with \u2026 then "Keep this prompt".'),
      ...prompts.map((p, i) => h("button", { type: "button", role: "option", class: "slash-item", "data-fid": `slash-${i}`, onclick: () => a.usePrompt(p) }, h("b", {}, p.name), h("span", { class: "note" }, p.text.slice(0, 90))))
    );
  }
  function boundaryLine(ui, a) {
    const s = ui.state;
    if (!s) return null;
    const b = boundary(s.policy, modeOfShown(ui), ui.selected ? s.trusted[ui.selected] ?? [] : []);
    return h(
      "button",
      { type: "button", class: `bound ${b.heat}`, "data-fid": "scope", "data-heat": b.heat, title: "What Claude may see and do now. Click to change it under Access.", onclick: () => a.go("access") },
      h("span", { class: "heat", "aria-hidden": "true" }),
      h("span", { class: "where" }, b.where),
      h("span", { class: "what" }, ...b.what.map((p) => p.strong ? h("b", {}, p.text) : p.text)),
      icon("right", { size: 12 })
    );
  }
  function composer(ui, a) {
    const s = ui.state;
    const policy = s?.policy;
    const running = shown(ui)?.running === true;
    const waiting = (s?.pending ?? []).filter((p) => p.session === ui.selected).length;
    const off = !policy || !hasScope(policy);
    const field = h("textarea", {
      class: "input",
      name: "prompt",
      rows: 2,
      placeholder: off ? "Choose a project under Access first." : waiting ? waiting > 1 ? "Answer the cards, or stop the turn." : "Answer the card, or stop the turn." : running ? "Claude is working. Write the next prompt meanwhile." : "Ask about Jira, or type / for a kept prompt",
      disabled: off,
      "aria-label": "Prompt for Claude",
      "data-fid": "prompt",
      value: ui.drafts[ui.selected ?? ""] ?? "",
      oninput: (e) => a.draft(e.target.value),
      onkeydown: (e) => {
        const key2 = e;
        if (key2.key === "Tab" && key2.shiftKey) {
          key2.preventDefault();
          a.setMode(modeOfShown(ui) === "plan" ? "act" : "plan");
          return;
        }
        if (key2.key !== "Enter" || key2.shiftKey || key2.isComposing || key2.metaKey || key2.ctrlKey) return;
        key2.preventDefault();
        a.send();
      }
    });
    return h(
      "div",
      { class: "composer" },
      slashList(ui, a),
      boundaryLine(ui, a),
      field,
      h(
        "div",
        { class: "bar" },
        h("div", { class: "bar-start" }, ...chips(ui, a)),
        modeSwitch(ui, a),
        running ? iconButton("stop", waiting ? "Stop. The calls that wait are withdrawn." : "Stop", { class: "send stop", "data-fid": "stop", onclick: () => a.stop() }) : iconButton("up", "Send. Enter sends, Shift with Enter is a new line.", { class: "send", disabled: ui.busy || off, "data-fid": "send", onclick: () => a.send() })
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

  // extension-jura/src/ui/activity.ts
  var changeTool = (tool) => {
    const o = operation(tool);
    return o !== null && isChange(o);
  };
  var BY = { policy: "Access allowed it.", you: "You decided.", gate: "The gate decided." };
  function outcomeWords(l) {
    if (l.outcome === "done") return l.by === "you" ? "you approved" : "allowed";
    if (l.outcome === "denied") return "you denied";
    if (l.outcome === "expired") return "nobody answered";
    if (l.outcome === "withdrawn") return "withdrawn";
    const step = stepOf(l.error);
    if (step) return `stopped at ${stepWords(step)}${l.error === "plan_mode" ? " \xB7 Plan" : ""}`;
    return l.outcome === "failed" ? "failed" : "stopped";
  }
  var codeOf = (l) => l.outcome === "denied" || l.outcome === "expired" ? l.outcome : l.error;
  function activityScreen(ui, a) {
    const log = ui.log;
    const filters = [
      { id: "all", words: "All" },
      { id: "changes", words: "Changes" },
      { id: "refused", words: "Stopped" }
    ];
    const head = h(
      "div",
      { class: "filters" },
      h("div", { class: "pills", role: "group", "aria-label": "Show" }, ...filters.map((f) => h("button", { type: "button", class: `pill${ui.logFilter === f.id ? " on" : ""}`, "aria-pressed": String(ui.logFilter === f.id), "data-fid": `filter-${f.id}`, onclick: () => a.logFilter(f.id) }, f.words))),
      h("label", { class: "find" }, icon("find", { size: 12 }), h("input", { type: "text", placeholder: "ATK-\u2026", "aria-label": "Find an issue key", "data-fid": "log-key", value: ui.logKey, oninput: (e) => a.logKey(e.target.value) }))
    );
    if (!log) return append(h("div", { class: "screen activity" }), head, h("div", { class: "skeleton" }));
    const key2 = ui.logKey.trim().toUpperCase();
    const lines = filtered(log, ui.logFilter, changeTool).filter((l) => !key2 || l.keys.some((k) => k.includes(key2)));
    const root = append(h("div", { class: "screen activity", "data-scroll": "activity" }), head);
    if (!lines.length) root.append(h("p", { class: "empty" }, log.length ? "Nothing of this kind." : "Nothing was asked of Jira yet. Every call Claude makes will be a line here, without its text."));
    const titles = new Map(sessionsOf(ui.state).map((s) => [s.id, s.title]));
    const shown2 = [];
    for (const line of lines) {
      const last = shown2[shown2.length - 1];
      const read = !changeTool(line.tool) && line.outcome === "done";
      if (last && read && last.line.outcome === "done" && last.line.tool === line.tool && last.line.session === line.session && new Date(last.line.at).toDateString() === new Date(line.at).toDateString()) last.n += 1;
      else shown2.push({ line, n: 1, id: `line-${line.at}-${line.tool}-${line.keys[0] ?? ""}` });
    }
    let day = "";
    let session = null;
    for (const { line: l, n, id } of shown2) {
      const d = new Date(l.at).toDateString();
      if (d !== day) {
        day = d;
        session = null;
        const ofDay = lines.filter((x) => new Date(x.at).toDateString() === d);
        const changes = ofDay.filter((x) => changeTool(x.tool) && x.outcome === "done").length;
        root.append(h("h3", { class: "day" }, h("span", {}, dayLong(l.at)), h("span", {}, `${ofDay.length} ${ofDay.length === 1 ? "call" : "calls"} \xB7 ${changes} ${changes === 1 ? "change" : "changes"}`)));
      }
      if (l.session !== session) {
        session = l.session;
        root.append(h("p", { class: "turn" }, titles.get(l.session) || (titles.has(l.session) ? "A conversation" : "A conversation since closed")));
      }
      const ok = l.outcome === "done";
      const change = changeTool(l.tool);
      const open = isOpen(ui, id);
      const words2 = outcomeWords(l);
      root.append(
        h(
          "button",
          { type: "button", class: "led", "aria-expanded": String(open), "data-fid": id, "data-line": l.outcome, onclick: () => a.toggle(id) },
          h("time", { datetime: l.at }, timeOf(l.at)),
          node(ok ? change ? "change" : "read" : "stop"),
          h("span", { class: "what" }, h("b", {}, operation(l.tool)?.words ?? l.tool), n > 1 ? h("em", {}, `\xD7 ${n}`) : null, ...n > 1 ? [] : l.keys.slice(0, 3).map((k) => h("code", {}, k)), n === 1 && l.keys.length > 3 ? h("em", {}, `+${l.keys.length - 3}`) : null, n === 1 && l.fields.length ? h("em", {}, l.fields.join(", ")) : null),
          h("span", { class: `v${ok && l.by === "you" ? " me" : ok ? "" : " stop"}` }, words2)
        )
      );
      if (open)
        root.append(
          h(
            "div",
            { class: "open-line" },
            passage(codeOf(l)),
            h("p", { class: "note" }, ok ? n > 1 ? `${n} calls went through every step. ` : "It went through every step. " : `${stoppedWords(codeOf(l))} `, BY[l.by], l.keys.length && n === 1 ? ` Issues: ${l.keys.join(", ")}.` : "", l.fields.length && n === 1 ? ` Fields: ${l.fields.join(", ")}.` : "")
          )
        );
    }
    return root;
  }

  // extension-jura/src/ui/palette.ts
  function commands(ui, a) {
    const s = ui.state;
    if (!s) return [];
    const mode = modeOfShown(ui);
    const pending = s.pending;
    return [
      { label: "New conversation", hint: "Conversation", run: () => a.newConversation() },
      ...sessionsOf(s).filter((x) => x.id !== ui.selected).map((x) => ({ label: x.title || UNTITLED, hint: pending.some((p) => p.session === x.id) ? "waits for you" : x.running ? "working" : "Conversation", run: () => a.select(x.id) })),
      { label: mode === "plan" ? "Switch to Act" : "Switch to Plan", hint: "Mode", run: () => a.setMode(mode === "plan" ? "act" : "plan") },
      { label: "The conversation", hint: "Go to", run: () => a.go("agent") },
      { label: "Access", hint: "Go to", run: () => a.go("access") },
      { label: "Activity", hint: "Go to", run: () => a.go("activity") },
      { label: "Settings", hint: "Go to", run: () => a.go("settings") },
      { label: "Keep this prompt", hint: "Prompt", run: () => a.sheet({ kind: "keep" }) },
      ...s.prompts.map((p) => ({ label: p.name, hint: "Kept prompt", run: () => {
        a.go("agent");
        a.usePrompt(p);
      } })),
      ...ui.selected ? [{ label: "Stop the turn", hint: "Conversation", run: () => a.stop() }] : [],
      { label: "Disconnect", hint: "Claude Code", run: () => a.disconnect() }
    ];
  }
  var matching = (all, query) => {
    const q = query.trim().toLowerCase();
    return q ? all.filter((c) => `${c.label} ${c.hint}`.toLowerCase().includes(q)) : all;
  };
  function paletteView(ui, a) {
    const found = matching(commands(ui, a), ui.palette ?? "");
    const run = (c) => {
      if (!c) return;
      a.palette(null);
      c.run();
    };
    const move = (e, list) => {
      const items = Array.from(list.querySelectorAll('[role="option"]'));
      const at = items.indexOf(list.ownerDocument.activeElement);
      if (e.key === "ArrowDown") items[Math.min(items.length - 1, at + 1)]?.focus();
      else if (e.key === "ArrowUp") (at <= 0 ? list.querySelector("input") : items[at - 1])?.focus();
      else return;
      e.preventDefault();
    };
    return h(
      "div",
      { class: "scrim top", onclick: (e) => e.target === e.currentTarget ? a.palette(null) : void 0 },
      h(
        "div",
        { class: "palette", role: "dialog", "aria-modal": "true", "aria-label": "Every action", onkeydown: (e) => move(e, e.currentTarget) },
        h("input", { class: "field", type: "text", placeholder: "What do you want to do?", "aria-label": "Find an action", "data-fid": "palette-input", value: ui.palette ?? "", oninput: (e) => a.palette(e.target.value), onkeydown: (e) => e.key === "Enter" ? run(found[0]) : void 0 }),
        h("div", { class: "pop-items", role: "listbox", "aria-label": "Actions" }, ...found.map((c, i) => h("button", { type: "button", role: "option", class: "menuitem", "data-fid": `palette-${i}`, onclick: () => run(c) }, h("span", { class: "menuitem-label" }, c.label), h("span", { class: "menuitem-hint" }, c.hint))), found.length ? null : h("p", { class: "note" }, "Nothing by that name."))
      )
    );
  }

  // extension-jura/src/ui/setup.ts
  var BRIDGE_COMMAND = "node dist-bridge/bridge.mjs";
  var needsSetup = (ui) => !ui.state?.jira || !hasScope(ui.state.policy) || ui.state.link.state === "none";
  function station(n, title, at, said, ...body) {
    return h(
      "section",
      { class: `station ${at}`, "aria-current": at === "now" ? "step" : null },
      h("span", { class: "pin", "aria-hidden": "true" }, at === "done" ? icon("check", { size: 12 }) : h("span", {}, String(n))),
      h("div", {}, h("h4", {}, title), said ? h("p", { class: "said" }, said) : null, at === "now" && body.some(Boolean) ? h("div", { class: "body" }, ...body) : at === "done" ? h("div", { class: "after" }, ...body) : null)
    );
  }
  var PROJECTS_SHOWN = 100;
  function projectFinder(ui, a) {
    const s = ui.state;
    const projects = ui.lists?.projects ?? [];
    const tab = ui.lists ? tabProject({ ...ui.context, project: ui.project }, { projects, boards: ui.lists.boards }) : null;
    const matches = findProjects(projects, ui.query);
    const ordered = tab && matches.includes(tab) ? [tab, ...matches.filter((p) => p !== tab)] : matches;
    const shown2 = ordered.slice(0, PROJECTS_SHOWN);
    const pick = (p) => {
      if (!p || !s) return;
      a.query("");
      a.setPolicy({ ...s.policy, projects: [p.key] });
    };
    const options = (from) => Array.from(from.closest(".find")?.querySelectorAll('[role="option"]') ?? []);
    const count2 = `${matches.length === projects.length ? "" : `${matches.length} of `}${projects.length} ${projects.length === 1 ? "project" : "projects"}${ordered.length > shown2.length ? `. The first ${PROJECTS_SHOWN} are listed: type to find the others.` : ""}`;
    return h(
      "div",
      { class: "find" },
      h("input", {
        class: "field",
        type: "text",
        role: "combobox",
        "aria-expanded": "true",
        "aria-controls": "project-list",
        "aria-autocomplete": "list",
        "aria-label": "Find a project",
        placeholder: "Find a project by key or name",
        autocomplete: "off",
        spellcheck: "false",
        "data-fid": "project-find",
        value: ui.query,
        oninput: (e) => a.query(e.target.value),
        onkeydown: (event) => {
          const e = event;
          if (e.key === "Enter") pick(shown2[0]);
          else if (e.key === "ArrowDown") options(e.target)[0]?.focus();
          else return;
          e.preventDefault();
        }
      }),
      h(
        "div",
        {
          class: "pick",
          id: "project-list",
          role: "listbox",
          "aria-label": "Projects",
          "data-scroll": "projects",
          onkeydown: (event) => {
            const e = event;
            const all = options(e.target);
            const at = all.indexOf(e.target);
            if (e.key === "ArrowDown") all[Math.min(all.length - 1, at + 1)]?.focus();
            else if (e.key === "ArrowUp") (at <= 0 ? e.target.closest(".find")?.querySelector("input") : all[at - 1])?.focus();
            else return;
            e.preventDefault();
          }
        },
        ...shown2.map(
          (p) => h(
            "button",
            { type: "button", role: "option", "aria-selected": "false", tabindex: "-1", "data-fid": `pick-${p.key}`, "aria-label": `${p.key} \xB7 ${p.name}`, "aria-description": p === tab ? "Open in your tab" : null, onclick: () => pick(p) },
            h("code", {}, p.key),
            h("span", {}, p.name, p === tab ? h("i", { class: "note" }, " \xB7 open in your tab") : null),
            icon("right", { size: 12 })
          )
        ),
        !ui.lists ? h("p", { class: "note" }, "Reading your projects\u2026") : shown2.length ? null : h("p", { class: "note" }, projects.length ? "No project by that key or name." : "Jira lists no project for you.")
      ),
      projects.length ? h("p", { class: "note", "aria-live": "polite" }, count2) : null
    );
  }
  var fieldOf = (e) => e.target.closest(".row")?.querySelector("input") ?? null;
  function connectRow(ui, a) {
    const go = (e) => {
      const code = fieldOf(e)?.value.trim();
      if (code) a.connect(code);
    };
    return h(
      "div",
      { class: "row" },
      h("input", {
        class: "field",
        type: "password",
        placeholder: "http://127.0.0.1:47816#\u2026",
        autocomplete: "off",
        "aria-label": "Connection code",
        "data-fid": "code",
        "data-keep": true,
        onkeydown: (e) => e.key === "Enter" ? go(e) : void 0,
        onpaste: (e) => {
          const pasted = e.clipboardData?.getData("text").trim() ?? "";
          if (parseCode(pasted)) a.connect(pasted);
        }
      }),
      h("button", { class: "btn go", type: "button", disabled: ui.busy, "data-fid": "connect", onclick: go }, "Connect")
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
    const found = jira ? null : ui.found;
    const offers = s && ui.lists && scoped ? boardOffers(s.policy, ui.context, ui.lists) : [];
    const readOnly = s ? { ...s.policy, operations: presetModes("read") } : null;
    return append(
      h("div", { class: "setup", "data-scroll": "setup" }),
      icon("peaks", { size: 26 }),
      h("h3", {}, "Claude works in your Jira. You hold the gate."),
      h("p", { class: "lede" }, "Three links make the chain. Nothing else connects the container to Jira."),
      h(
        "div",
        { class: "stations" },
        station(
          1,
          "Your Jira",
          jira ? "done" : "now",
          jira ? `Signed in as ${jira.user.displayName} at ${jira.base}` : `${found ? `The open tab looks like a Jira: ${found.base.replace(/^https?:\/\//, "")}.` : "Open Jura on a tab of your Jira, or type its address."} Jura uses your own sign-in there; it stores no password.`,
          found ? h("button", { class: "btn go", type: "button", disabled: ui.busy, "data-fid": "jira-found", onclick: () => a.checkJira(found.base, { project: found.project, board: found.board }) }, found.project ? `Allow and use ${found.project}` : found.board !== null ? "Allow and use the open board's project" : "Allow and use this Jira") : null,
          found ? h("p", { class: "note" }, "Or another address:") : null,
          jira ? null : h("div", { class: "row" }, h("input", { class: "field", type: "url", placeholder: "https://example.com/jira", "aria-label": "Jira address", "data-fid": "jira", "data-keep": true, onkeydown: (e) => e.key === "Enter" ? check(e) : void 0 }), h("button", { class: `btn${found ? "" : " go"}`, type: "button", disabled: ui.busy, "data-fid": "jira-check", onclick: check }, "Allow and check")),
          jira ? null : h("p", { class: "note" }, "Chrome asks to allow this one address.")
        ),
        station(
          2,
          "The gate, in this browser",
          !jira ? "later" : scoped ? "done" : "now",
          scoped && s ? `Claude may see ${s.policy.projects === "all" ? "all projects" : s.policy.projects.join(", ")}. Change it under Access.` : "Which project may Claude see? You can add more later.",
          scoped ? offers.length ? h("div", { class: "tokens" }, h("span", { class: "note" }, "Its boards:"), ...offers.map((b) => h("button", { type: "button", class: "chip offer", "data-fid": `offer-board-${b.id}`, onclick: () => s && s.policy.boards !== "all" && a.setPolicy({ ...s.policy, boards: [...s.policy.boards, b.id] }) }, icon("plus", { size: 10 }), b.name))) : null : projectFinder(ui, a),
          scoped || !readOnly ? null : h("div", { class: "starts" }, "Claude starts Read only: ten reads, no change.", fingerprint(readOnly))
        ),
        station(
          3,
          "Claude Code, in your dev container",
          linked2 ? "done" : jira && scoped ? "now" : "later",
          linked2 && s?.link.state === "connected" ? `Connected to ${s.link.name || "the bridge"} at ${s.link.address}` : "Start the bridge there and paste its code here.",
          linked2 ? null : h("div", { class: "cmd" }, h("code", {}, BRIDGE_COMMAND), iconButton("copy", "Copy the command", { "data-fid": "copy-command", onclick: () => a.copy(BRIDGE_COMMAND) })),
          linked2 ? null : connectRow(ui, a),
          linked2 ? null : h("p", { class: "note" }, "Chrome asks once to allow 127.0.0.1: that is this computer. VS Code forwards the bridge's port from the container."),
          !linked2 && s?.link.state === "lost" ? h("p", { class: "error" }, wordsFor(s.link.reason)) : null
        )
      ),
      ui.error ? h("p", { class: "error", role: "alert" }, wordsFor(ui.error.code, ui.error.say)) : null
    );
  }

  // extension-jura/src/ui/settings.ts
  var JIRA_WORDS = { not_signed_in: "Jira asks you to sign in. Sign in to Jira in a tab.", unreachable: "Jira does not answer.", no_jira_tab: "No tab of your Jira is open: requests go through one." };
  function settingsScreen(ui, a) {
    const s = ui.state;
    if (!s) return h("div", { class: "skeleton" });
    const link = s.link;
    const quiet = s.settings.quiet.length;
    return append(
      h("div", { class: "screen settings", "data-scroll": "settings" }),
      h("div", { class: "chain-row" }, chain(linksOf(s)), h("span", { class: "note" }, linksOf(s).words)),
      h("h3", {}, "Jira"),
      h(
        "div",
        { class: "card pad" },
        s.jira ? h("p", {}, h("b", {}, s.jira.base), h("br"), h("span", { class: "note" }, `Signed in as ${s.jira.user.displayName} (${s.jira.user.name})`)) : h("p", { class: "note" }, "No Jira yet."),
        JIRA_WORDS[s.health] ? h("p", { class: "error" }, JIRA_WORDS[s.health]) : null,
        h(
          "label",
          { class: "check" },
          h("input", { type: "checkbox", checked: s.settings.viaTab, "data-fid": "via-tab", onchange: (e) => a.settings({ ...s.settings, viaTab: e.target.checked }) }),
          h("span", {}, "Send requests through an open Jira tab", h("br"), h("span", { class: "note" }, "For a Jira that refuses requests from the extension. A tab of your Jira must stay open."))
        ),
        quiet ? h("p", { class: "note" }, `You turned down ${quiet} ${quiet === 1 ? "suggestion" : "suggestions"} to add a board or project. `, h("button", { class: "link", type: "button", "data-fid": "suggest-again", onclick: () => a.settings({ ...s.settings, quiet: [] }) }, "Suggest again")) : null,
        s.jira ? h("div", { class: "acts" }, h("button", { class: "btn", type: "button", "data-fid": "change-jira", onclick: () => a.confirm("Use another Jira? The projects, boards and custom fields you chose, and the log, are forgotten.", "Change address", () => a.changeJira()) }, "Change address")) : null
      ),
      h("h3", {}, "Claude Code"),
      h(
        "div",
        { class: "card pad" },
        link.state === "connected" ? h("p", {}, `Connected to ${link.name || "the bridge"} at ${link.address}`) : link.state === "lost" ? h("p", { class: "error" }, wordsFor(link.reason)) : h("p", { class: "note" }, "Not connected."),
        h("p", { class: "note" }, "Start the bridge in the container with ", h("code", {}, BRIDGE_COMMAND), " and paste the code it prints."),
        link.state === "connected" ? h("div", { class: "acts" }, h("button", { class: "btn", type: "button", "data-fid": "disconnect", onclick: () => a.disconnect() }, "Disconnect")) : connectRow(ui, a)
      ),
      h("h3", {}, "Kept prompts"),
      h(
        "div",
        { class: "card" },
        ...s.prompts.length ? s.prompts.map((p) => h("div", { class: "kept" }, h("div", { class: "grow" }, h("b", {}, p.name), h("p", { class: "note" }, p.text.slice(0, 120))), h("button", { class: "btn quiet", type: "button", "data-fid": `remove-${p.id}`, onclick: () => a.removePrompt(p.id) }, "Remove"))) : [h("p", { class: "note pad" }, "None. Keep one from the \u2026 menu.")]
      ),
      h("h3", {}, "Appearance"),
      h(
        "div",
        { class: "mode", role: "radiogroup", "aria-label": "Theme" },
        ...["system", "light", "dark"].map((t) => h("button", { type: "button", role: "radio", class: s.settings.theme === t ? "on" : "", "aria-checked": String(s.settings.theme === t), "data-fid": `theme-${t}`, onclick: () => a.settings({ ...s.settings, theme: t }) }, t === "system" ? "As Chrome" : t === "light" ? "Light" : "Dark"))
      ),
      h("h3", {}, "Actions"),
      h("div", { class: "acts" }, h("button", { class: "btn danger", type: "button", "data-fid": "forget", onclick: () => a.confirm("Forget everything Jura keeps in this browser: the Jira address, the access you set, the connection, the log and the kept prompts?", "Forget everything", () => a.forget()) }, "Forget everything in this browser"))
    );
  }

  // extension-jura/src/ui/app.ts
  var INITIAL = { place: "agent", state: null, selected: null, events: [], next: 0, drafts: {}, newMode: "plan", context: { issue: null, board: null }, project: null, found: null, chips: { issue: null, board: null }, busy: false, error: null, menu: null, query: "", sheet: null, denying: null, toggled: [], palette: null, lists: null, log: null, logFilter: "all", logKey: "", now: Date.now() };
  var PLACES = {
    activity: { words: "Activity", hint: "last 1000 \xB7 no text kept" },
    access: { words: "Access", hint: "applies to the next call" },
    settings: { words: "Settings", hint: "" }
  };
  var SWITCHER = "switcher";
  var MORE = "more";
  var CHAIN = "chain";
  function switcher(ui, a) {
    const sessions = sessionsOf(ui.state);
    const pending = ui.state?.pending ?? [];
    const s = shown(ui);
    const name = s?.title || UNTITLED;
    const elsewhere2 = pending.filter((p) => p.session !== ui.selected).length;
    const open = ui.menu === SWITCHER;
    const items = [
      ...sessions.map((x) => {
        const waits = pending.some((p) => p.session === x.id);
        return { label: x.title || UNTITLED, mark: node(waits ? "wait" : x.running ? "change" : "idle"), hint: waits ? "waits for you" : x.running ? "working" : "", current: x.id === ui.selected, run: () => a.select(x.id) };
      }),
      ...sessions.length ? ["sep"] : [],
      { label: UNTITLED, run: () => a.newConversation() },
      ...s ? [{ label: "Close this conversation", run: () => a.closeConversation(s.id) }] : []
    ];
    return h(
      "div",
      { class: "menu-at title-at" },
      h(
        "button",
        { type: "button", class: "title", "aria-haspopup": "menu", "aria-expanded": String(open), title: `${name}. The conversations.`, "data-fid": "switch", "data-menu-button": SWITCHER, onclick: () => a.menu(open ? null : SWITCHER) },
        h("span", { class: "title-name" }, name),
        elsewhere2 ? h("span", { class: "pip", "aria-label": `${elsewhere2} ${elsewhere2 === 1 ? "approval waits" : "approvals wait"} in other conversations` }, String(elsewhere2)) : null,
        icon("down", { size: 12 })
      ),
      open ? menuView(SWITCHER, items, () => a.menu(null), { down: true, label: "Conversations" }) : null
    );
  }
  function chainButton(ui, a) {
    const s = ui.state;
    if (!s) return null;
    const l = linksOf(s);
    const open = ui.menu === CHAIN;
    const waiting = s.pending.length;
    const jiraSays = s.health === "not_signed_in" ? "Not signed in. Sign in to Jira in a tab, then send again." : s.health === "unreachable" ? "It does not answer. Is it reachable from this computer?" : s.health === "no_jira_tab" ? "No tab of your Jira is open: requests go through one." : s.jira ? `Signed in as ${s.jira.user.displayName}` : "";
    const row = (state, name, where, says, fix) => h("div", { class: `chain-link ${state}` }, h("i", { class: `mark ${state}`, "aria-hidden": "true" }), h("div", {}, h("p", {}, h("b", {}, name), where ? h("span", { class: "note" }, ` \xB7 ${where}`) : null), h("p", { class: state === "bad" ? "error" : "note" }, says), fix ?? null));
    return h(
      "div",
      { class: "menu-at" },
      h("button", { type: "button", class: `ib chain-btn${l.jira === "bad" || l.bridge === "bad" ? " bad" : ""}`, "aria-haspopup": "dialog", "aria-expanded": String(open), "aria-label": `The chain. ${l.words}`, title: l.words, "data-fid": "chain", "data-menu-button": CHAIN, onclick: () => a.menu(open ? null : CHAIN) }, chain(l)),
      open ? h(
        "div",
        { class: "pop down chain-pop", role: "dialog", "aria-label": "The chain", "data-menu": CHAIN },
        row(l.jira, "Jira", s.jira?.base.replace(/^https?:\/\//, "") ?? "", jiraSays),
        row("me", "The gate", "this browser", waiting ? `${waiting} ${waiting === 1 ? "approval waits" : "approvals wait"} for you.` : "Every call passes here. Nothing waits."),
        row(
          l.bridge,
          "Claude Code",
          s.link.state === "none" ? "" : s.link.address,
          s.link.state === "connected" ? `Connected to ${s.link.name || "the bridge"}.` : s.link.state === "lost" ? wordsFor(s.link.reason) : "Not connected.",
          s.link.state === "connected" ? null : h("button", { type: "button", class: "link", "data-fid": "chain-fix", onclick: () => a.go("settings") }, "Start the bridge and paste its code under Settings")
        )
      ) : null
    );
  }
  function header(ui, a) {
    const open = ui.menu === MORE;
    const items = [
      { label: "Keep this prompt", run: () => a.sheet({ kind: "keep" }) },
      { label: "Every action\u2026", hint: "Ctrl or \u2318 K", run: () => a.palette("") },
      { label: "Settings", run: () => a.go("settings") },
      "sep",
      { label: "Disconnect", run: () => a.disconnect(), danger: true }
    ];
    return h(
      "header",
      { class: "top" },
      icon("peaks", { size: 18 }),
      switcher(ui, a),
      h("span", { class: "grow" }),
      chainButton(ui, a),
      iconButton("activity", "Activity: what was done", { class: `ib${ui.place === "activity" ? " on" : ""}`, "data-fid": "go-activity", "aria-pressed": String(ui.place === "activity"), onclick: () => a.go(ui.place === "activity" ? "agent" : "activity") }),
      iconButton("shield", "Access: what Claude may do", { class: `ib${ui.place === "access" ? " on" : ""}`, "data-fid": "go-access", "aria-pressed": String(ui.place === "access"), onclick: () => a.go(ui.place === "access" ? "agent" : "access") }),
      h("div", { class: "menu-at" }, iconButton("more", "More", { class: "ib", "aria-haspopup": "menu", "aria-expanded": String(open), "data-fid": "more", "data-menu-button": MORE, onclick: () => a.menu(open ? null : MORE) }), open ? menuView(MORE, items, () => a.menu(null), { down: true }) : null)
    );
  }
  function placeHeader(ui, a, place) {
    const menuId = "place-more";
    const open = ui.menu === menuId;
    const p = PLACES[place];
    return h(
      "header",
      { class: "sub" },
      iconButton("back", "Back to the conversation", { class: "ib", "data-fid": "back", onclick: () => a.go("agent") }),
      h("h2", {}, p.words),
      h("span", { class: "hint" }, p.hint),
      place === "activity" ? h(
        "div",
        { class: "menu-at" },
        iconButton("more", "More", { class: "ib", "aria-haspopup": "menu", "aria-expanded": String(open), "data-fid": "place-more", "data-menu-button": menuId, onclick: () => a.menu(open ? null : menuId) }),
        open ? menuView(menuId, [{ label: "Export as CSV", run: () => a.exportLog() }, "sep", { label: "Clear the log\u2026", danger: true, run: () => a.confirm("Clear the log in this browser? Jira keeps its own history.", "Clear", () => a.clearLog()) }], () => a.menu(null), { down: true }) : null
      ) : null
    );
  }
  function sheetView(sheet, ui, a) {
    if (sheet.kind === "confirm") {
      return h(
        "div",
        { class: "scrim", onclick: (e) => e.target === e.currentTarget ? a.sheet(null) : void 0 },
        h("div", { class: "sheet", role: "alertdialog", "aria-modal": "true", "aria-label": sheet.yes }, h("p", {}, sheet.text), h("div", { class: "acts end" }, h("button", { type: "button", class: "btn", "data-fid": "sheet-no", onclick: () => a.sheet(null) }, "Cancel"), h("button", { type: "button", class: "btn go", "data-fid": "sheet-yes", onclick: () => {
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
        draft.trim() ? h("pre", {}, draft.slice(0, 400)) : h("p", { class: "note" }, "Type a prompt first. {issue} and {board} are filled from the chips when you use it."),
        h("input", { class: "field", type: "text", placeholder: "A name", "aria-label": "Name", "data-fid": "keep-name", "data-keep": true, maxlength: 120, onkeydown: (e) => e.key === "Enter" ? keep(e) : void 0 }),
        h("div", { class: "acts end" }, h("button", { type: "button", class: "btn", onclick: () => a.sheet(null) }, "Cancel"), h("button", { type: "button", class: "btn go", disabled: !draft.trim(), "data-fid": "keep", onclick: keep }, "Keep"))
      )
    );
  }
  function view(ui, a) {
    const root = h("div", { class: `app${ui.place === "agent" ? "" : " with-place"}` });
    if (!ui.state) return append(root, h("div", { class: "skeleton" }));
    if (needsSetup(ui)) append(root, setupScreen(ui, a));
    else {
      append(root, h("div", { class: "pane main" }, header(ui, a), agentScreen(ui, a)));
      if (ui.place !== "agent") {
        const screen = ui.place === "activity" ? activityScreen(ui, a) : ui.place === "access" ? accessScreen(ui, a) : settingsScreen(ui, a);
        append(root, h("div", { class: "pane side", "data-place": ui.place }, placeHeader(ui, a, ui.place), screen));
      }
    }
    if (ui.sheet) root.append(sheetView(ui.sheet, ui, a));
    if (ui.palette !== null && !needsSetup(ui)) root.append(paletteView(ui, a));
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
  function fill(prompt, chips2) {
    return prompt.text.replace(/\{issue\}/g, chips2.issue ?? "{issue}").replace(/\{board\}/g, chips2.board ? String(chips2.board) : "{board}");
  }
  function start() {
    const root = document.getElementById("root");
    if (!root) return;
    let ui = INITIAL;
    const send = async (message) => await chrome.runtime.sendMessage(message).catch(() => ({ ok: false, error: "failed" })) ?? { ok: false, error: "failed" };
    let cards = /* @__PURE__ */ new Set();
    const render = () => {
      applyTheme(ui.state?.settings.theme);
      mount(root, view(ui, actions));
      const now = new Set((ui.state?.pending ?? []).filter((p) => p.session === ui.selected).map((p) => p.id));
      const fresh = [...now].find((id) => !cards.has(id));
      cards = now;
      if (fresh && ui.place === "agent" && mayFocusCard(document.activeElement)) Array.from(root.querySelectorAll("[data-approval]")).find((el) => el.dataset.approval === fresh)?.focus({ preventScroll: true });
    };
    const calm = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    const set = (patch) => {
      const moved = patch.place !== void 0 && patch.place !== ui.place;
      ui = { ...ui, ...patch };
      const transition = document.startViewTransition;
      if (moved && !calm && typeof transition === "function") transition.call(document, render);
      else render();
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
          const { pending, changed: changed2 } = r.data;
          if (changed2 && ui.state) set({ state: { ...ui.state, pending } });
        } else {
          await sleep(3e3);
          await refresh();
        }
      }
    })();
    setInterval(() => {
      if (!(ui.state?.pending ?? []).length) return;
      ui = { ...ui, now: Date.now() };
      tick(root, ui.now);
    }, 1e3);
    const asked = /* @__PURE__ */ new Set();
    const context = async () => {
      const r = await send({ type: "jura:context" });
      if (r.ok) {
        const c = r.data;
        const same = (x, y) => x?.base === y?.base && x?.project === y?.project && x?.board === y?.board;
        if (c.issue !== ui.context.issue || c.board !== ui.context.board || c.project !== ui.project || !same(c.found, ui.found)) set({ context: { issue: c.issue, board: c.board }, project: c.project, found: c.found });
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
      go(place) {
        set({ place, menu: null, query: "" });
        if (place === "activity") actions.loadLog();
        if (place === "access" && ui.state?.jira) void loadLists();
      },
      menu(id) {
        const was = ui.menu;
        set({ menu: id, query: "" });
        if (id) {
          const list = Array.from(root.querySelectorAll("[data-menu]")).find((m) => m.dataset.menu === id);
          const field = list?.querySelector("input");
          if (field) field.focus();
          else focusMenu(root, id);
        } else if (was) Array.from(root.querySelectorAll("[data-menu-button]")).find((b) => b.dataset.menuButton === was)?.focus();
      },
      query: (query) => set({ query }),
      toggle: (id) => set({ toggled: ui.toggled.includes(id) ? ui.toggled.filter((x) => x !== id) : [...ui.toggled, id] }),
      palette(text) {
        const opening = ui.palette === null && text !== null;
        set({ palette: text, menu: null });
        if (opening) root.querySelector('[data-fid="palette-input"]')?.focus();
      },
      copy(text) {
        void navigator.clipboard?.writeText(text).catch(() => void 0);
      },
      sheet: (sheet) => set({ sheet }),
      confirm: (text, yes, run) => set({ sheet: { kind: "confirm", text, yes, run } }),
      checkJira(base, take) {
        void busy(async () => {
          let origin;
          try {
            origin = new URL(base).origin;
          } catch {
            return set({ error: { code: "not_an_address", say: "Type the address of your Jira, such as https://example.com/jira." } });
          }
          const allowed = await chrome.permissions.request({ origins: [`${origin}/*`] }).catch(() => false);
          if (!allowed) return set({ error: { code: "not_allowed" } });
          const r = await send({ type: "jura:jira:check", base, project: take?.project ?? null, board: take?.board ?? null });
          if (!r.ok) return set({ error: failed(r) });
          const data = r.data;
          set({ lists: { projects: data.projects, boards: [], fields: [] }, query: "" });
          await refresh();
          void loadLists();
          void context();
        });
      },
      changeJira() {
        void busy(async () => {
          await send({ type: "jura:jira:forget" });
          set({ lists: null });
          await refresh();
          void context();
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
        set({ selected: id, events: [], next: 0, menu: null, place: "agent", denying: null });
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
        root.querySelector('[data-fid="prompt"]')?.focus();
      },
      detach(kind) {
        set({ chips: { ...ui.chips, [kind]: null } });
      },
      usePrompt(prompt) {
        const chips2 = { issue: ui.chips.issue ?? ui.context.issue, board: ui.chips.board ?? ui.context.board };
        const text = fill(prompt, chips2);
        set({ drafts: { ...ui.drafts, [ui.selected ?? ""]: text }, chips: { issue: prompt.text.includes("{issue}") ? chips2.issue : ui.chips.issue, board: prompt.text.includes("{board}") ? chips2.board : ui.chips.board } });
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
      logKey: (logKey) => set({ logKey }),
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
          void context();
        });
      }
    };
    document.addEventListener("keydown", (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k" && ui.state && !needsSetup(ui)) {
        e.preventDefault();
        actions.palette(ui.palette === null ? "" : null);
      } else if (e.key === "Escape") {
        if (ui.palette !== null) actions.palette(null);
        else if (ui.sheet) set({ sheet: null });
        else if (ui.menu) actions.menu(null);
        else if (ui.place !== "agent" && !(e.target instanceof HTMLInputElement && e.target.value)) actions.go("agent");
      }
    });
    document.addEventListener("click", (e) => {
      if (ui.menu && e.target instanceof Element && !e.target.closest("[data-menu], [data-menu-button]")) set({ menu: null, query: "" });
    });
    render();
    void refresh().then(() => void context());
  }
  if (typeof chrome !== "undefined" && chrome.runtime?.id) start();
})();
