"use strict";
(() => {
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

  // extension-jura/src/shared/protocol.ts
  var BRIDGE = "jura";
  var BRIDGE_VERSION = 1;
  var REFUSALS = ["code_invalid", "not_from_jura", "busy", "too_long", "empty", "not_found", "no_conversation", "too_many"];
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

  // extension-jura/src/policy/policy.ts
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
  var DEFAULT_POLICY = { projects: [], boards: [], fields: [], operations: presetModes("read"), writesPerTurn: 20, approvalMinutes: 10 };
  var MODES = ["off", "ask", "allow"];
  var FIELD = /^customfield_[0-9]{1,12}$/;
  function normalise(raw) {
    const p = typeof raw === "object" && raw !== null ? raw : {};
    const projects2 = p.projects === "all" ? "all" : Array.isArray(p.projects) ? [...new Set(p.projects.filter((k) => typeof k === "string" && new RegExp(PROJECT).test(k)))] : [];
    const boards2 = p.boards === "all" ? "all" : Array.isArray(p.boards) ? [...new Set(p.boards.filter((b) => Number.isInteger(b) && b > 0))] : [];
    const fields = Array.isArray(p.fields) ? [...new Set(p.fields.filter((f) => typeof f === "string" && FIELD.test(f)))] : [];
    const given = typeof p.operations === "object" && p.operations !== null ? p.operations : {};
    const operations = Object.fromEntries(
      OPERATIONS.map((o) => {
        if (o.always) return [o.tool, "allow"];
        const mode = MODES.includes(given[o.tool]) ? given[o.tool] : "off";
        return [o.tool, o.group === "askOnly" && mode === "allow" ? "ask" : mode];
      })
    );
    const int = (v, min, max, fallback) => Number.isInteger(v) && v >= min && v <= max ? v : fallback;
    return { projects: projects2, boards: boards2, fields, operations, writesPerTurn: int(p.writesPerTurn, 1, 500, 20), approvalMinutes: int(p.approvalMinutes, 1, 60, 10) };
  }
  function modeOf(policy, tool) {
    const o = operation(tool);
    if (!o) return "off";
    if (o.always) return "allow";
    const mode = policy.operations[tool] ?? "off";
    return o.group === "askOnly" && mode === "allow" ? "ask" : mode;
  }
  function offer(policy, mode) {
    return OPERATIONS.filter((o) => modeOf(policy, o.tool) !== "off" && (mode === "act" || !isChange(o))).map((o) => o.tool);
  }
  var projectInScope = (policy, projectKey) => policy.projects === "all" || policy.projects.includes(projectKey);
  var boardInScope = (policy, board2) => policy.boards === "all" || policy.boards.includes(board2);
  var hasScope = (policy) => policy.projects === "all" || policy.projects.length > 0;

  // extension-jura/src/jira/guard.ts
  var K = "[A-Z][A-Z0-9_]{0,49}-[1-9][0-9]{0,9}";
  var P = "[A-Z][A-Z0-9_]{0,49}";
  var N = "[1-9][0-9]{0,17}";
  var API = "/rest/api/2";
  var AGILE = "/rest/agile/1.0";
  var SHAPES = [
    { method: "GET", path: re(`${API}/myself`), query: [] },
    { method: "GET", path: re(`${API}/serverInfo`), query: [] },
    { method: "GET", path: re(`${API}/project`), query: [] },
    { method: "GET", path: re(`${API}/field`), query: [] },
    { method: "POST", path: re(`${API}/search`), query: [] },
    { method: "POST", path: re(`${API}/issue`), query: [] },
    { method: "GET", path: re(`${API}/issue/${K}`), query: ["fields"] },
    { method: "PUT", path: re(`${API}/issue/${K}`), query: [] },
    { method: "DELETE", path: re(`${API}/issue/${K}`), query: ["deleteSubtasks"] },
    { method: "GET", path: re(`${API}/issue/${K}/comment`), query: ["startAt", "maxResults", "orderBy"] },
    { method: "POST", path: re(`${API}/issue/${K}/comment`), query: [] },
    { method: "GET", path: re(`${API}/issue/${K}/comment/${N}`), query: [] },
    { method: "PUT", path: re(`${API}/issue/${K}/comment/${N}`), query: [] },
    { method: "DELETE", path: re(`${API}/issue/${K}/comment/${N}`), query: [] },
    { method: "GET", path: re(`${API}/issue/${K}/transitions`), query: [] },
    { method: "POST", path: re(`${API}/issue/${K}/transitions`), query: [] },
    { method: "PUT", path: re(`${API}/issue/${K}/assignee`), query: [] },
    { method: "POST", path: re(`${API}/issue/${K}/worklog`), query: [] },
    { method: "GET", path: re(`${API}/user/assignable/search`), query: ["issueKey", "username", "maxResults"] },
    { method: "GET", path: re(`${API}/issue/createmeta/${P}/issuetypes`), query: [] },
    { method: "GET", path: re(`${API}/issue/createmeta/${P}/issuetypes/${N}`), query: [] },
    { method: "POST", path: re(`${API}/issueLink`), query: [] },
    { method: "GET", path: re(`${API}/issueLink/${N}`), query: [] },
    { method: "DELETE", path: re(`${API}/issueLink/${N}`), query: [] },
    { method: "GET", path: re(`${AGILE}/board`), query: ["startAt", "maxResults"] },
    { method: "GET", path: re(`${AGILE}/board/${N}`), query: [] },
    { method: "GET", path: re(`${AGILE}/board/${N}/sprint`), query: ["state", "startAt", "maxResults"] },
    { method: "GET", path: re(`${AGILE}/board/${N}/(issue|backlog)`), query: ["startAt", "maxResults", "fields"] },
    { method: "GET", path: re(`${AGILE}/board/${N}/sprint/${N}/issue`), query: ["startAt", "maxResults", "fields"] },
    { method: "GET", path: re(`${AGILE}/sprint/${N}`), query: [] },
    { method: "POST", path: re(`${AGILE}/sprint/${N}/issue`), query: [] },
    { method: "POST", path: re(`${AGILE}/backlog/issue`), query: [] },
    { method: "PUT", path: re(`${AGILE}/issue/rank`), query: [] }
  ];
  function re(path) {
    return new RegExp(`^${path}$`);
  }
  var ADMIN = /^\/rest\/api\/2\/(user(?!\/(assignable\/search|search|picker)$)|group|groups|groupuserpicker|permissions|permissionscheme|role|workflow|workflowscheme|screens|fieldconfiguration|fieldconfigurationscheme|issuetypescheme|issuetypescreenscheme|notificationscheme|issuesecurityschemes|securitylevel|settings|application-properties|applicationrole|configuration|reindex|index|cluster|upgrade|auditing|licenseValidator|customFields|project\/[^/]+\/role|project\/[^/]+\/properties|projectvalidate|webhook|plugins)(\/|$)/i;
  var ADMIN_CHANGE = /^\/rest\/api\/2\/(project|projectCategory|component|version|issuetype|priority|resolution|status|statuscategory|issueLinkType|field|screens|avatar|universal_avatar)(\/|$)|^\/rest\/agile\/1\.0\/board(\/[0-9]+)?(\/(properties|configuration|settings)(\/.*)?)?$/i;
  var ROOTS = /^\/rest\/(api\/2|agile\/1\.0)\//;
  var SAFE_PATH = /^[A-Za-z0-9/_.\-~:@,;=+]*$/;
  function refusal(request, any = false) {
    if (!["GET", "POST", "PUT", "DELETE"].includes(request.method)) return "This method is not allowed.";
    const path = request.path;
    if (any) {
      if (!SAFE_PATH.test(path) || /\/\.\.?(\/|$)|\/\//.test(path)) return "The path is not a plain path.";
      if (!ROOTS.test(path)) return "Only paths under /rest/api/2/ and /rest/agile/1.0/ can be asked.";
      if (ADMIN.test(path) || request.method !== "GET" && ADMIN_CHANGE.test(path)) return "Jura never administers Jira: this path is refused.";
      for (const [name2, value] of Object.entries(request.query ?? {})) if (!/^[A-Za-z0-9_.-]{1,60}$/.test(name2) || typeof value !== "string") return "A query parameter is not plain.";
      return null;
    }
    const shape = SHAPES.find((s3) => s3.method === request.method && s3.path.test(path));
    if (!shape) return "This request is not one of the catalogue.";
    for (const name2 of Object.keys(request.query ?? {})) if (!shape.query.includes(name2)) return `The query parameter ${name2} is not one of the catalogue.`;
    return null;
  }
  var paths = { API, AGILE };

  // extension-jura/src/jira/port.ts
  var TIMEOUT_MS = 3e4;
  function urlOf(base, request) {
    const query = new URLSearchParams(request.query ?? {}).toString();
    return `${base}${request.path}${query ? `?${query}` : ""}`;
  }
  async function inTab(url, init) {
    const response = await fetch(url, init);
    return { status: response.status, text: response.status === 204 ? "" : await response.text() };
  }
  function read(status, text) {
    const trimmed = text.trim();
    if (!trimmed) return { ok: true, status, json: null, html: false };
    try {
      return { ok: true, status, json: JSON.parse(trimmed), html: false };
    } catch {
      return { ok: true, status, json: null, html: trimmed.startsWith("<") };
    }
  }
  function createPort(o) {
    const base = o.base.replace(/\/+$/, "");
    const origin = new URL(base).origin;
    return async (request, any = false) => {
      const why = refusal(request, any);
      if (why) return { ok: false, error: "refused_by_guard", say: why };
      const url = urlOf(base, request);
      if (new URL(url).origin !== origin || !url.startsWith(`${base}/rest/`)) return { ok: false, error: "refused_by_guard", say: "The request would leave your Jira." };
      const headers = { Accept: "application/json" };
      if (request.body !== void 0) headers["Content-Type"] = "application/json";
      if (request.method !== "GET") headers["X-Atlassian-Token"] = "no-check";
      const init = { method: request.method, headers, credentials: "include", cache: "no-store", redirect: "manual", ...request.body !== void 0 ? { body: JSON.stringify(request.body) } : {} };
      if (o.viaTab && o.tabs) {
        const tabs = await o.tabs.query({ url: `${origin}/*` }).catch(() => []);
        const tab = tabs.find((t) => t.id !== void 0);
        if (tab?.id === void 0) return { ok: false, error: "no_jira_tab", say: "No tab of your Jira is open, and Jura sends requests through one. Open Jira in a tab." };
        try {
          const [first] = await o.tabs.executeScript({ target: { tabId: tab.id }, func: inTab, args: [url, { ...init, credentials: "same-origin" }] });
          if (!first?.result) return { ok: false, error: "unreachable", say: "The Jira tab did not answer." };
          return read(first.result.status, first.result.text);
        } catch {
          return { ok: false, error: "unreachable", say: "The Jira tab could not send the request." };
        }
      }
      let response;
      try {
        response = await o.fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
      } catch {
        return { ok: false, error: "unreachable", say: "Jira does not answer." };
      }
      if (response.type === "opaqueredirect" || response.status >= 300 && response.status < 400) return { ok: true, status: 401, json: null, html: true };
      return read(response.status, response.status === 204 ? "" : await response.text().catch(() => ""));
    };
  }

  // extension-jura/src/jira/setup.ts
  var { API: API2, AGILE: AGILE2 } = paths;
  var obj2 = (v) => typeof v === "object" && v !== null && !Array.isArray(v) ? v : {};
  var arr = (v) => Array.isArray(v) ? v : [];
  var s = (v) => typeof v === "string" ? v : "";
  async function get(jira, path, query) {
    const answer = await jira({ method: "GET", path, ...query ? { query } : {} });
    if (!answer.ok) return { ok: false, error: answer.error === "unreachable" ? "unreachable" : "refused", say: answer.say };
    if (answer.status === 401 || answer.html) return { ok: false, error: "not_signed_in", say: "Sign in to Jira in a tab, then check again." };
    if (answer.status === 404) return { ok: false, error: "not_jira", say: "This address does not answer as Jira does. Check the address and its context path, such as /jira." };
    if (answer.status >= 400) return { ok: false, error: "refused", say: `Jira answered ${answer.status}.` };
    return { ok: true, value: answer.json };
  }
  async function myself(jira) {
    const got = await get(jira, `${API2}/myself`);
    if (!got.ok) return got;
    const me = obj2(got.value);
    return s(me.name) ? { ok: true, value: { name: s(me.name), displayName: s(me.displayName) || s(me.name) } } : { ok: false, error: "not_jira", say: "This address does not answer as Jira does." };
  }
  async function projects(jira) {
    const got = await get(jira, `${API2}/project`);
    return got.ok ? { ok: true, value: arr(got.value).map(obj2).map((p) => ({ key: s(p.key), name: s(p.name) })).filter((p) => p.key) } : got;
  }
  async function boards(jira) {
    const all = [];
    for (let startAt = 0; startAt < 500; startAt += 50) {
      const got = await get(jira, `${AGILE2}/board`, { startAt: String(startAt), maxResults: "50" });
      if (!got.ok) return all.length ? { ok: true, value: all } : got;
      const values = arr(obj2(got.value).values).map(obj2);
      for (const b of values) if (typeof b.id === "number") all.push({ id: b.id, name: s(b.name), project: s(obj2(b.location).projectKey) || null });
      if (obj2(got.value).isLast !== false || values.length === 0) break;
    }
    return { ok: true, value: all };
  }
  async function customFields(jira) {
    const got = await get(jira, `${API2}/field`);
    return got.ok ? { ok: true, value: arr(got.value).map(obj2).filter((f) => f.custom === true && /^customfield_\d+$/.test(s(f.id))).map((f) => ({ id: s(f.id), name: s(f.name) })) } : got;
  }

  // extension-jura/src/engine/client.ts
  var QUICK_MS = 1e4;
  var WAITING_MS = 25e3;
  var NOT_BRIDGE = { ok: false, error: "not_bridge" };
  var isObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
  function sessionsOf(value) {
    if (!Array.isArray(value)) return null;
    const list = [];
    for (const item of value) {
      if (!isObject(item) || typeof item.id !== "string" || typeof item.title !== "string" || typeof item.running !== "boolean" || typeof item.next !== "number" || typeof item.startedAt !== "string" || typeof item.lastAt !== "string") return null;
      list.push({ id: item.id, title: item.title, running: item.running, next: item.next, startedAt: item.startedAt, lastAt: item.lastAt });
    }
    return list;
  }
  function callsOf(value) {
    if (!Array.isArray(value)) return null;
    const list = [];
    for (const c of value) {
      if (!isObject(c) || typeof c.id !== "string" || typeof c.session !== "string" || typeof c.turn !== "number" || typeof c.tool !== "string" || typeof c.at !== "string") return null;
      list.push({ id: c.id, session: c.session, turn: c.turn, tool: c.tool, args: c.args, at: c.at });
    }
    return list;
  }
  function createClient(o) {
    async function ask2(method, path, body, timeout = QUICK_MS) {
      let response;
      try {
        response = await o.fetch(`${o.base}${path}`, { method, credentials: "omit", cache: "no-store", headers: { Accept: "application/json", Authorization: `Bearer ${o.secret}`, ...body === void 0 ? {} : { "Content-Type": "application/json" } }, ...body === void 0 ? {} : { body: JSON.stringify(body) }, signal: AbortSignal.timeout(timeout) });
      } catch {
        return { ok: false, error: "unreachable" };
      }
      let json;
      try {
        json = await response.json();
      } catch {
        json = null;
      }
      if (!isObject(json)) return NOT_BRIDGE;
      if (!response.ok) return { ok: false, error: typeof json.error === "string" && REFUSALS.includes(json.error) ? json.error : "not_bridge" };
      return { ok: true, value: json };
    }
    const withSessions = (answer, pick) => {
      if (!answer.ok) return answer;
      const sessions = sessionsOf(answer.value.sessions);
      const rest = pick(answer.value);
      return sessions && rest ? { ok: true, value: { ...rest, sessions } } : NOT_BRIDGE;
    };
    const named = (session) => `session=${encodeURIComponent(session)}`;
    return {
      /** JA-02.4: only the bridge of this version is taken. */
      async hello() {
        const answer = await ask2("GET", "/v1/hello");
        if (!answer.ok) return answer;
        const v = answer.value;
        if (v.bridge !== BRIDGE || typeof v.version !== "number" || typeof v.name !== "string") return NOT_BRIDGE;
        if (v.version !== BRIDGE_VERSION) return { ok: false, error: "bridge_version" };
        const sessions = sessionsOf(v.sessions);
        return sessions ? { ok: true, value: { bridge: BRIDGE, version: v.version, name: v.name, sessions } } : NOT_BRIDGE;
      },
      sessions: async () => withSessions(await ask2("GET", "/v1/sessions"), () => ({})),
      fresh: async () => withSessions(await ask2("POST", "/v1/new"), (v) => typeof v.session === "string" ? { session: v.session } : null),
      prompt: async (session, text, offer2) => withSessions(await ask2("POST", "/v1/prompt", { session, text, offer: offer2 }), (v) => typeof v.next === "number" ? { next: v.next } : null),
      stop: async (session) => withSessions(await ask2("POST", "/v1/stop", { session }), () => ({})),
      close: async (session) => withSessions(await ask2("POST", "/v1/close", { session }), () => ({})),
      async events(session, from, wait) {
        const answer = await ask2("GET", `/v1/events?${named(session)}&from=${from}${wait ? "&wait=1" : ""}`, void 0, wait ? WAITING_MS : QUICK_MS);
        return withSessions(answer, (v) => Array.isArray(v.events) && typeof v.first === "number" && typeof v.next === "number" ? { events: v.events, first: v.first, next: v.next, running: v.running === true } : null);
      },
      /** The calls that wait, when their version is not `version` any more, or after 15 s. */
      async calls(version, wait) {
        const answer = await ask2("GET", `/v1/calls?version=${version}${wait ? "&wait=1" : ""}`, void 0, wait ? WAITING_MS : QUICK_MS);
        if (!answer.ok) return answer;
        const calls = callsOf(answer.value.calls);
        return calls && typeof answer.value.version === "number" ? { ok: true, value: { calls, version: answer.value.version } } : NOT_BRIDGE;
      },
      async result(id, result) {
        const answer = await ask2("POST", "/v1/result", { id, result });
        return answer.ok ? { ok: true, value: null } : answer;
      }
    };
  }

  // extension-jura/src/engine/context.ts
  var KEY_RE = new RegExp(KEY);
  var PROJECT_RE = new RegExp(PROJECT);
  var parsed = (url) => {
    try {
      return url ? new URL(url) : null;
    } catch {
      return null;
    }
  };
  var issueOf = (u) => {
    const browse = /\/browse\/([^/?#]+)$/.exec(u.pathname)?.[1];
    return [browse, u.searchParams.get("selectedIssue")].find((k) => typeof k === "string" && KEY_RE.test(k)) ?? null;
  };
  var boardOf = (u) => [u.searchParams.get("rapidView"), /\/boards\/([0-9]{1,10})(?:\/|$)/.exec(u.pathname)?.[1]].map(Number).find((n) => Number.isInteger(n) && n > 0) ?? null;
  function contextOf(url, base) {
    const none = { issue: null, board: null };
    if (!url || !(url === base || url.startsWith(`${base}/`) || url.startsWith(`${base}?`))) return none;
    const u = parsed(url);
    return u ? { issue: issueOf(u), board: boardOf(u) } : none;
  }
  var CONTEXT_PARTS = 2;
  function jiraPage(url) {
    const u = parsed(url);
    if (!u || u.protocol !== "https:" && u.protocol !== "http:" || u.username || u.password) return null;
    const parts = u.pathname.split("/").filter(Boolean);
    const named = (key2) => key2 && PROJECT_RE.test(key2) ? key2 : null;
    for (let i = 0; i < parts.length && i <= CONTEXT_PARTS; i += 1) {
      const next = parts[i + 1] ?? "";
      const last = parts[parts.length - 1] ?? "";
      let project2;
      if (parts[i] === "browse" && i + 2 === parts.length) project2 = KEY_RE.test(next) ? named(next.split("-")[0]) : named(next) ?? void 0;
      else if (parts[i] === "projects") project2 = named(next) ?? void 0;
      else if (parts[i] === "secure" && i + 2 === parts.length && last.endsWith(".jspa")) project2 = named(u.searchParams.get("projectKey"));
      else if (parts[i] === "issues" && i + 1 === parts.length && (u.searchParams.has("jql") || u.searchParams.has("filter"))) project2 = named(/\bproject\s*=\s*"?([A-Z][A-Z0-9_]*)"?/.exec(u.searchParams.get("jql") ?? "")?.[1]);
      if (project2 === void 0) continue;
      if (!parts.slice(0, i).every((p) => /^[A-Za-z0-9._~-]+$/.test(p))) return null;
      return { base: `${u.origin}${parts.slice(0, i).map((p) => `/${p}`).join("")}`, project: project2 ?? named(issueOf(u)?.split("-")[0]), board: boardOf(u) };
    }
    return null;
  }
  function projectOf(url, base) {
    const page3 = jiraPage(url);
    return page3 && page3.base === base ? page3.project : null;
  }

  // extension-jura/src/shared/schema.ts
  function check(schema, value, at = "arguments") {
    if (schema.type === void 0) return null;
    if (Array.isArray(schema.type)) {
      const types = schema.type;
      if (value === null) return types.includes("null") ? null : `${at} must not be null`;
      const tried = types.filter((t) => t !== "null").map((t) => check({ ...schema, type: t }, value, at));
      return tried.some((wrong) => wrong === null) ? null : tried[0] ?? `${at} has not the expected type`;
    }
    switch (schema.type) {
      case "string": {
        if (typeof value !== "string") return `${at} must be a string`;
        if (schema.minLength !== void 0 && value.length < schema.minLength) return `${at} must have at least ${schema.minLength} characters`;
        if (schema.maxLength !== void 0 && value.length > schema.maxLength) return `${at} must have at most ${schema.maxLength} characters`;
        if (schema.pattern !== void 0 && !new RegExp(schema.pattern).test(value)) return `${at} has not the expected form`;
        if (schema.enum && !schema.enum.includes(value)) return `${at} must be one of ${schema.enum.join(", ")}`;
        return null;
      }
      case "integer":
      case "number": {
        if (typeof value !== "number" || !Number.isFinite(value) || schema.type === "integer" && !Number.isInteger(value)) return `${at} must be ${schema.type === "integer" ? "an integer" : "a number"}`;
        if (schema.minimum !== void 0 && value < schema.minimum) return `${at} must be at least ${schema.minimum}`;
        if (schema.maximum !== void 0 && value > schema.maximum) return `${at} must be at most ${schema.maximum}`;
        return null;
      }
      case "boolean":
        return typeof value === "boolean" ? null : `${at} must be true or false`;
      case "array": {
        if (!Array.isArray(value)) return `${at} must be a list`;
        if (schema.minItems !== void 0 && value.length < schema.minItems) return `${at} must have at least ${schema.minItems} items`;
        if (schema.maxItems !== void 0 && value.length > schema.maxItems) return `${at} must have at most ${schema.maxItems} items`;
        for (const [i, item] of value.entries()) {
          const wrong = check(schema.items, item, `${at}[${i}]`);
          if (wrong) return wrong;
        }
        return null;
      }
      case "object": {
        if (typeof value !== "object" || value === null || Array.isArray(value)) return `${at} must be an object`;
        const o = value;
        const keys = Object.keys(o);
        if (schema.maxProperties !== void 0 && keys.length > schema.maxProperties) return `${at} must have at most ${schema.maxProperties} properties`;
        for (const name2 of schema.required ?? []) if (!(name2 in o) || o[name2] === void 0) return `${at}.${name2} is required`;
        for (const key2 of keys) {
          const inner = Object.prototype.hasOwnProperty.call(schema.properties, key2) ? schema.properties[key2] : schema.additionalProperties || null;
          if (!inner) return `${at}.${key2} is not known`;
          const wrong = check(inner, o[key2], `${at}.${key2}`);
          if (wrong) return wrong;
        }
        return null;
      }
    }
    return `${at} has a schema Jura does not know`;
  }

  // extension-jura/src/jira/jql.ts
  function unbalanced(jql) {
    let depth = 0;
    let quote = null;
    for (let i = 0; i < jql.length; i += 1) {
      const c = jql[i];
      if (quote) {
        if (c === "\\") i += 1;
        else if (c === quote) quote = null;
        continue;
      }
      if (c === '"' || c === "'") quote = c;
      else if (c === "(") depth += 1;
      else if (c === ")") {
        depth -= 1;
        if (depth < 0) return "a closing bracket has no opening one";
      }
    }
    if (quote) return "a quote is not closed";
    return depth === 0 ? null : "a bracket is not closed";
  }
  function splitOrder(jql) {
    let depth = 0;
    let quote = null;
    let at = -1;
    for (let i = 0; i < jql.length; i += 1) {
      const c = jql[i];
      if (quote) {
        if (c === "\\") i += 1;
        else if (c === quote) quote = null;
        continue;
      }
      if (c === '"' || c === "'") quote = c;
      else if (c === "(") depth += 1;
      else if (c === ")") depth -= 1;
      else if (depth === 0 && /^order\s+by\b/i.test(jql.slice(i)) && (i === 0 || /\s/.test(jql[i - 1] ?? ""))) at = i;
    }
    if (at < 0) return { where: jql.trim(), order: null };
    return { where: jql.slice(0, at).trim(), order: jql.slice(at).replace(/^order\s+by\s+/i, "").trim() || null };
  }
  var quoted = (key2) => `"${key2}"`;
  function scoped(projects2, jql) {
    const wrong = unbalanced(jql);
    if (wrong) return { ok: false, why: `The query cannot be used: ${wrong}.` };
    const { where, order } = splitOrder(jql);
    const tail = order ? ` ORDER BY ${order}` : "";
    if (projects2 === "all") return { ok: true, jql: `${where}${tail}`.trim() };
    if (projects2.length === 0) return { ok: false, why: "No project is in scope." };
    const scope = `project in (${projects2.map(quoted).join(", ")})`;
    return { ok: true, jql: `${where ? `${scope} AND (${where})` : scope}${tail}` };
  }

  // extension-jura/src/jira/shape.ts
  var ANSWER_MAX = 6e4;
  var ISSUES_MAX = 50;
  var TEXT_CUT = 2e4;
  var ISSUE_FIELDS = ["summary", "description", "issuetype", "status", "resolution", "priority", "labels", "components", "fixVersions", "assignee", "reporter", "project", "parent", "issuelinks", "subtasks", "created", "updated", "duedate"];
  var LIST_FIELDS = ["summary", "issuetype", "status", "priority", "assignee", "labels", "components", "project", "updated"];
  var obj3 = (v) => typeof v === "object" && v !== null && !Array.isArray(v) ? v : {};
  var arr2 = (v) => Array.isArray(v) ? v : [];
  var str = (v) => typeof v === "string" ? v : null;
  var name = (v) => str(obj3(v).name);
  var names2 = (v) => arr2(v).map(name).filter((n) => n !== null);
  var person = (v) => {
    const p = obj3(v);
    return typeof p.name === "string" ? { name: p.name, displayName: str(p.displayName) ?? p.name } : null;
  };
  var cut = (text) => text && text.length > TEXT_CUT ? `${text.slice(0, TEXT_CUT)}\u2026 (cut by Jura)` : text;
  var projectOf2 = (issue2) => str(obj3(obj3(obj3(issue2).fields).project).key);
  var linked = (l) => {
    const link = obj3(l);
    const type = obj3(link.type);
    const inward = link.inwardIssue ? obj3(link.inwardIssue) : null;
    const outward = link.outwardIssue ? obj3(link.outwardIssue) : null;
    const other = inward ?? outward;
    return { id: str(link.id), type: str(type.name), relation: inward ? str(type.inward) : str(type.outward), issue: str(other?.key), status: name(obj3(other?.fields).status) };
  };
  function issue(raw, custom2) {
    const i = obj3(raw);
    const f = obj3(i.fields);
    const parent = f.parent ? obj3(f.parent) : null;
    const shaped = {
      key: str(i.key),
      project: str(obj3(f.project).key),
      summary: str(f.summary),
      description: cut(str(f.description)),
      type: name(f.issuetype),
      status: name(f.status),
      resolution: name(f.resolution),
      priority: name(f.priority),
      labels: arr2(f.labels).filter((l) => typeof l === "string"),
      components: names2(f.components),
      fixVersions: names2(f.fixVersions),
      assignee: person(f.assignee),
      reporter: person(f.reporter),
      parent: parent ? { key: str(parent.key), summary: str(obj3(parent.fields).summary) } : null,
      links: arr2(f.issuelinks).map(linked),
      subtasks: arr2(f.subtasks).map((s3) => ({ key: str(obj3(s3).key), summary: str(obj3(obj3(s3).fields).summary), status: name(obj3(obj3(s3).fields).status) })),
      created: str(f.created),
      updated: str(f.updated),
      duedate: str(f.duedate)
    };
    if (custom2.length > 0) shaped.custom = Object.fromEntries(custom2.map((id) => [id, simple(f[id])]));
    return shaped;
  }
  function listed(raw) {
    const i = obj3(raw);
    const f = obj3(i.fields);
    return { key: str(i.key), project: str(obj3(f.project).key), summary: str(f.summary), type: name(f.issuetype), status: name(f.status), priority: name(f.priority), assignee: person(f.assignee)?.name ?? null, labels: arr2(f.labels), components: names2(f.components), updated: str(f.updated) };
  }
  function simple(v) {
    if (v === null || v === void 0) return null;
    if (typeof v === "string") return cut(v);
    if (typeof v === "number" || typeof v === "boolean") return v;
    if (Array.isArray(v)) return v.slice(0, 50).map(simple);
    const o = obj3(v);
    return str(o.value) ?? str(o.name) ?? str(o.displayName) ?? str(o.key) ?? null;
  }
  function comment(raw) {
    const c = obj3(raw);
    return { id: str(c.id), author: person(c.author), created: str(c.created), updated: str(c.updated), body: cut(str(c.body)) };
  }
  function plain(field, raw) {
    if (raw === null || raw === void 0 || raw === "") return "none";
    if (field === "labels" && Array.isArray(raw)) return raw.length ? raw.join(", ") : "none";
    if ((field === "components" || field === "fixVersions") && Array.isArray(raw)) return raw.length ? names2(raw).join(", ") : "none";
    if (field === "assignee") return person(raw)?.displayName ?? "Unassigned";
    if (typeof raw === "object") return String(simple(raw) ?? "none");
    return String(raw);
  }
  function fit(value, list = "issues") {
    let items = arr2(value[list]);
    let cutAny = false;
    if (items.length > ISSUES_MAX) {
      items = items.slice(0, ISSUES_MAX);
      cutAny = true;
    }
    let out = { ...value, ...Array.isArray(value[list]) ? { [list]: items } : {} };
    while (JSON.stringify(out).length > ANSWER_MAX && items.length > 1) {
      items = items.slice(0, Math.max(1, Math.floor(items.length * 0.7)));
      cutAny = true;
      out = { ...value, [list]: items };
    }
    if (JSON.stringify(out).length > ANSWER_MAX) return { cut: true, note: "The answer was too long to pass on, even cut. Ask for less." };
    return cutAny ? { ...out, cut: true } : out;
  }

  // extension-jura/src/jira/ops.ts
  var { API: API3, AGILE: AGILE3 } = paths;
  var obj4 = (v) => typeof v === "object" && v !== null && !Array.isArray(v) ? v : {};
  var arr3 = (v) => Array.isArray(v) ? v : [];
  var s2 = (v) => typeof v === "string" ? v : "";
  var refuse = (error, say) => ({ ok: false, error, say });
  var projectsWords = (p) => p.projects === "all" ? "all" : p.projects.join(", ") || "none";
  var outOfScope = (ctx, what) => refuse("out_of_scope", `${what} is outside the projects you may use (${projectsWords(ctx.policy)}).`);
  async function ask(ctx, request, any = false) {
    const answer = await ctx.jira(request, any);
    if (!answer.ok) return refuse(answer.error, answer.say);
    if (answer.status === 401 || answer.html) return refuse("not_signed_in", "Jira asks the user to sign in. Say so and stop.");
    if (answer.status >= 400) {
      const body = obj4(answer.json);
      const said = [...arr3(body.errorMessages).map(s2), ...Object.entries(obj4(body.errors)).map(([k, v]) => `${k}: ${s2(v)}`)].filter(Boolean).join(" ").slice(0, 1e3);
      return refuse("jira_refused", `Jira answered ${answer.status}${said ? `: ${said}` : "."}`);
    }
    return { ok: true, status: answer.status, json: answer.json };
  }
  async function readIssue(ctx, key2, fields) {
    const got = await ask(ctx, { method: "GET", path: `${API3}/issue/${key2}`, query: { fields: [.../* @__PURE__ */ new Set(["project", "summary", ...fields])].join(",") } });
    if (!got.ok) return got;
    const project2 = projectOf2(got.json);
    if (!project2 || !projectInScope(ctx.policy, project2)) return outOfScope(ctx, key2);
    return { ok: true, raw: obj4(got.json) };
  }
  async function readMany(ctx, keys) {
    const unique = [...new Set(keys)];
    const got = await ask(ctx, { method: "POST", path: `${API3}/search`, body: { jql: `key in (${unique.map((k) => `"${k}"`).join(", ")})`, maxResults: 50, fields: ["project", "summary", "status"] } });
    if (!got.ok) return got;
    const issues = arr3(obj4(got.json).issues).map(obj4);
    if (issues.length !== unique.length) return refuse("jira_refused", "Jira did not find every issue named.");
    const outside = issues.find((i) => !projectInScope(ctx.policy, projectOf2(i) ?? ""));
    if (outside) return outOfScope(ctx, "One of the issues");
    return { ok: true, issues };
  }
  var summaryOf = (raw) => ({ key: s2(raw.key), summary: s2(obj4(raw.fields).summary) });
  var preview = (title, rest = {}) => ({ title, issue: null, lines: [], text: null, request: null, ...rest });
  var done = (value, keys, fields = [], note = "") => ({ ok: true, value, note, keys, fields });
  var page2 = (a) => ({ startAt: String(a.startAt ?? 0), maxResults: String(a.maxResults ?? 50) });
  function notAllowedFields(ctx, custom2) {
    return Object.keys(obj4(custom2)).filter((id) => !ctx.policy.fields.includes(id));
  }
  function jiraFields(fields) {
    const out = {};
    for (const [k, v] of Object.entries(fields)) {
      if (k === "custom") Object.assign(out, obj4(v));
      else if (k === "components" || k === "fixVersions") out[k] = arr3(v).map((name2) => ({ name: name2 }));
      else if (k === "priority") out[k] = { name: v };
      else if (k === "assignee") out[k] = { name: v };
      else if (k === "parent") out[k] = { key: v };
      else out[k] = v;
    }
    return out;
  }
  var FIELD_WORDS = { summary: "Summary", description: "Description", labels: "Labels", components: "Components", fixVersions: "Fix versions", priority: "Priority", duedate: "Due date", type: "Type", assignee: "Assignee", parent: "Parent", project: "Project" };
  var words = (field) => FIELD_WORDS[field] ?? field;
  var show = (v) => v === null || v === void 0 || v === "" ? "none" : Array.isArray(v) ? v.join(", ") || "none" : String(v);
  async function sprintBoard(ctx, sprint) {
    const got = await ask(ctx, { method: "GET", path: `${AGILE3}/sprint/${sprint}` });
    if (!got.ok) return got;
    const board2 = obj4(got.json).originBoardId;
    if (typeof board2 !== "number" || !boardInScope(ctx.policy, board2)) return refuse("out_of_scope", `Sprint ${sprint} belongs to a board outside the boards you may use.`);
    return { ok: true, board: board2, name: s2(obj4(got.json).name) };
  }
  function inScope(ctx, json, asked) {
    const all = arr3(obj4(json).issues);
    const issues = all.filter((i) => projectInScope(ctx.policy, projectOf2(i) ?? "")).map(listed);
    return fit({ issues, more: all.length >= asked });
  }
  var OPS = {
    // ---------------------------------------------------------------- read
    search: {
      async prepare(a, ctx) {
        const q = scoped(ctx.policy.projects, s2(a.jql));
        return q.ok ? { ok: true, preview: null, state: q.jql } : refuse(ctx.policy.projects !== "all" && ctx.policy.projects.length === 0 ? "out_of_scope" : "bad_arguments", q.why);
      },
      async execute(a, ctx, jql) {
        const max = Number(a.maxResults ?? 50);
        const got = await ask(ctx, { method: "POST", path: `${API3}/search`, body: { jql, startAt: Number(a.startAt ?? 0), maxResults: max, fields: LIST_FIELDS } });
        if (!got.ok) return got;
        const value = inScope(ctx, got.json, max);
        const n = arr3(value.issues).length;
        return done(value, arr3(value.issues).map((i) => s2(obj4(i).key)).slice(0, 50), [], `${n} issue${n === 1 ? "" : "s"}`);
      }
    },
    get_issue: {
      async execute(a, ctx) {
        const got = await readIssue(ctx, s2(a.key), [...ISSUE_FIELDS, ...ctx.policy.fields]);
        return got.ok ? done(issue(got.raw, ctx.policy.fields), [s2(got.raw.key)]) : got;
      }
    },
    list_comments: {
      async execute(a, ctx) {
        const issue2 = await readIssue(ctx, s2(a.key), []);
        if (!issue2.ok) return issue2;
        const got = await ask(ctx, { method: "GET", path: `${API3}/issue/${s2(a.key)}/comment`, query: page2(a) });
        if (!got.ok) return got;
        const comments = arr3(obj4(got.json).comments).map(comment);
        return done(fit({ key: s2(a.key), comments, total: obj4(got.json).total ?? comments.length }, "comments"), [s2(a.key)], [], `${comments.length} comment${comments.length === 1 ? "" : "s"}`);
      }
    },
    list_transitions: {
      async execute(a, ctx) {
        const issue2 = await readIssue(ctx, s2(a.key), ["status"]);
        if (!issue2.ok) return issue2;
        const got = await ask(ctx, { method: "GET", path: `${API3}/issue/${s2(a.key)}/transitions` });
        if (!got.ok) return got;
        const transitions = arr3(obj4(got.json).transitions).map((t) => ({ id: s2(obj4(t).id), name: s2(obj4(t).name), to: s2(obj4(obj4(t).to).name) }));
        return done({ key: s2(a.key), status: s2(obj4(obj4(issue2.raw.fields).status).name), transitions }, [s2(a.key)]);
      }
    },
    project_fields: {
      async prepare(a, ctx) {
        return projectInScope(ctx.policy, s2(a.project)) ? { ok: true, preview: null } : outOfScope(ctx, `Project ${s2(a.project)}`);
      },
      async execute(a, ctx) {
        const type = s2(a.issueType);
        const got = await ask(ctx, { method: "GET", path: `${API3}/issue/createmeta/${s2(a.project)}/issuetypes${type ? `/${type}` : ""}` });
        if (!got.ok) return got;
        const values = arr3(obj4(got.json).values).map(obj4);
        if (!type) return done({ project: s2(a.project), issueTypes: values.map((v) => ({ id: s2(v.id), name: s2(v.name), subtask: v.subtask === true })) }, []);
        const fields = values.filter((v) => !s2(v.fieldId).startsWith("customfield_") || ctx.policy.fields.includes(s2(v.fieldId))).map((v) => ({ id: s2(v.fieldId), name: s2(v.name), required: v.required === true }));
        return done({ project: s2(a.project), issueType: type, fields }, []);
      }
    },
    list_boards: {
      async prepare(_a, ctx) {
        return ctx.policy.boards !== "all" && ctx.policy.boards.length === 0 ? refuse("out_of_scope", "No board is in scope. The user can choose boards under Access.") : { ok: true, preview: null };
      },
      async execute(_a, ctx) {
        const boards2 = [];
        for (let startAt = 0, pages = 0; pages < 10; pages += 1, startAt += 50) {
          const got = await ask(ctx, { method: "GET", path: `${AGILE3}/board`, query: { startAt: String(startAt), maxResults: "50" } });
          if (!got.ok) return got;
          const values = arr3(obj4(got.json).values).map(obj4);
          for (const b of values) if (typeof b.id === "number" && boardInScope(ctx.policy, b.id)) boards2.push({ id: b.id, name: s2(b.name), type: s2(b.type), project: s2(obj4(b.location).projectKey) || null });
          if (obj4(got.json).isLast !== false || values.length === 0) break;
        }
        return done({ boards: boards2 }, [], [], `${boards2.length} board${boards2.length === 1 ? "" : "s"}`);
      }
    },
    list_sprints: {
      async prepare(a, ctx) {
        return boardInScope(ctx.policy, Number(a.board)) ? { ok: true, preview: null } : refuse("out_of_scope", `Board ${String(a.board)} is outside the boards you may use.`);
      },
      async execute(a, ctx) {
        const got = await ask(ctx, { method: "GET", path: `${AGILE3}/board/${Number(a.board)}/sprint`, query: a.state ? { state: s2(a.state) } : {} });
        if (!got.ok) return got;
        const sprints = arr3(obj4(got.json).values).map(obj4).map((v) => ({ id: v.id, name: s2(v.name), state: s2(v.state), startDate: v.startDate ?? null, endDate: v.endDate ?? null, goal: v.goal ?? null }));
        return done({ board: a.board, sprints }, []);
      }
    },
    board_issues: {
      async prepare(a, ctx) {
        if (!boardInScope(ctx.policy, Number(a.board))) return refuse("out_of_scope", `Board ${String(a.board)} is outside the boards you may use.`);
        if ((a.where ?? "board") === "sprint") {
          if (typeof a.sprint !== "number") return refuse("bad_arguments", "arguments.sprint is required when where is sprint");
          const sprint = await sprintBoard(ctx, a.sprint);
          if (!sprint.ok) return sprint;
        }
        return { ok: true, preview: null };
      },
      async execute(a, ctx) {
        const board2 = Number(a.board);
        const where = s2(a.where) || "board";
        const path = where === "backlog" ? `${AGILE3}/board/${board2}/backlog` : where === "sprint" ? `${AGILE3}/board/${board2}/sprint/${Number(a.sprint)}/issue` : `${AGILE3}/board/${board2}/issue`;
        const max = Number(a.maxResults ?? 50);
        const got = await ask(ctx, { method: "GET", path, query: { ...page2(a), fields: LIST_FIELDS.join(",") } });
        if (!got.ok) return got;
        const value = inScope(ctx, got.json, max);
        const n = arr3(value.issues).length;
        return done(value, [], [], `${n} issue${n === 1 ? "" : "s"}`);
      }
    },
    assignable: {
      async execute(a, ctx) {
        const issue2 = await readIssue(ctx, s2(a.key), []);
        if (!issue2.ok) return issue2;
        const got = await ask(ctx, { method: "GET", path: `${API3}/user/assignable/search`, query: { issueKey: s2(a.key), username: s2(a.query), maxResults: "50" } });
        if (!got.ok) return got;
        return done({ key: s2(a.key), people: arr3(got.json).map(obj4).map((p) => ({ name: s2(p.name), displayName: s2(p.displayName) })) }, [s2(a.key)]);
      }
    },
    // ---------------------------------------------------------------- change
    add_comment: {
      async prepare(a, ctx) {
        const issue2 = await readIssue(ctx, s2(a.key), []);
        return issue2.ok ? { ok: true, preview: preview("Add a comment", { issue: summaryOf(issue2.raw), text: { label: "Comment", value: s2(a.body) } }) } : issue2;
      },
      async execute(a, ctx) {
        const got = await ask(ctx, { method: "POST", path: `${API3}/issue/${s2(a.key)}/comment`, body: { body: s2(a.body) } });
        return got.ok ? done({ key: s2(a.key), comment: s2(obj4(got.json).id) }, [s2(a.key)], ["comment"]) : got;
      }
    },
    edit_comment: {
      async prepare(a, ctx) {
        const issue2 = await readIssue(ctx, s2(a.key), []);
        if (!issue2.ok) return issue2;
        const got = await ask(ctx, { method: "GET", path: `${API3}/issue/${s2(a.key)}/comment/${s2(a.id)}` });
        if (!got.ok) return got;
        return { ok: true, preview: preview("Edit a comment", { issue: summaryOf(issue2.raw), lines: [{ label: "Comment", before: s2(obj4(got.json).body), after: s2(a.body) }] }) };
      },
      async execute(a, ctx) {
        const got = await ask(ctx, { method: "PUT", path: `${API3}/issue/${s2(a.key)}/comment/${s2(a.id)}`, body: { body: s2(a.body) } });
        return got.ok ? done({ key: s2(a.key), comment: s2(a.id) }, [s2(a.key)], ["comment"]) : got;
      }
    },
    edit_issue: {
      async prepare(a, ctx) {
        const fields = obj4(a.fields);
        const names3 = Object.keys(fields).filter((k) => k !== "custom");
        const custom2 = Object.keys(obj4(fields.custom));
        if (names3.length + custom2.length === 0) return refuse("bad_arguments", "arguments.fields names no field to set.");
        const wrong = notAllowedFields(ctx, fields.custom);
        if (wrong.length > 0) return refuse("field_not_allowed", `${wrong.join(", ")} ${wrong.length === 1 ? "is" : "are"} not among the custom fields the user lets you edit.`);
        const issue2 = await readIssue(ctx, s2(a.key), [...names3, ...custom2]);
        if (!issue2.ok) return issue2;
        const now = obj4(issue2.raw.fields);
        const lines = [
          ...names3.map((f) => ({ label: words(f), before: plain(f, now[f]), after: show(fields[f]) })),
          ...custom2.map((id) => ({ label: id, before: plain(id, now[id]), after: show(obj4(fields.custom)[id]) }))
        ];
        return { ok: true, preview: preview("Edit an issue's fields", { issue: summaryOf(issue2.raw), lines }) };
      },
      async execute(a, ctx) {
        const fields = obj4(a.fields);
        const got = await ask(ctx, { method: "PUT", path: `${API3}/issue/${s2(a.key)}`, body: { fields: jiraFields(fields) } });
        const names3 = [...Object.keys(fields).filter((k) => k !== "custom"), ...Object.keys(obj4(fields.custom))];
        return got.ok ? done({ key: s2(a.key), changed: names3 }, [s2(a.key)], names3) : got;
      }
    },
    transition: {
      async prepare(a, ctx) {
        const issue2 = await readIssue(ctx, s2(a.key), ["status"]);
        if (!issue2.ok) return issue2;
        const got = await ask(ctx, { method: "GET", path: `${API3}/issue/${s2(a.key)}/transitions` });
        if (!got.ok) return got;
        const all = arr3(obj4(got.json).transitions).map(obj4);
        const to = s2(a.to).toLowerCase();
        const found = all.find((t) => s2(t.id) === s2(a.to)) ?? all.find((t) => s2(t.name).toLowerCase() === to) ?? all.find((t) => s2(obj4(t.to).name).toLowerCase() === to);
        const from = s2(obj4(obj4(issue2.raw.fields).status).name);
        if (!found) return refuse("bad_arguments", `${s2(a.key)} cannot go to "${s2(a.to)}" from ${from}. Possible: ${all.map((t) => `${s2(t.name)} (to ${s2(obj4(t.to).name)})`).join(", ") || "none"}.`);
        const lines = [{ label: "Status", before: from, after: s2(obj4(found.to).name) }, ...a.resolution ? [{ label: "Resolution", before: null, after: s2(a.resolution) }] : []];
        return { ok: true, preview: preview("Move an issue through its workflow", { issue: summaryOf(issue2.raw), lines }), state: { id: s2(found.id), to: s2(obj4(found.to).name) } };
      },
      async execute(a, ctx, state) {
        const t = obj4(state);
        const got = await ask(ctx, { method: "POST", path: `${API3}/issue/${s2(a.key)}/transitions`, body: { transition: { id: s2(t.id) }, ...a.resolution ? { fields: { resolution: { name: s2(a.resolution) } } } : {} } });
        return got.ok ? done({ key: s2(a.key), status: s2(t.to) }, [s2(a.key)], ["status"]) : got;
      }
    },
    assign: {
      async prepare(a, ctx) {
        const issue2 = await readIssue(ctx, s2(a.key), ["assignee"]);
        if (!issue2.ok) return issue2;
        return { ok: true, preview: preview("Assign an issue", { issue: summaryOf(issue2.raw), lines: [{ label: "Assignee", before: plain("assignee", obj4(issue2.raw.fields).assignee), after: a.user === null ? "Unassigned" : s2(a.user) }] }) };
      },
      async execute(a, ctx) {
        const got = await ask(ctx, { method: "PUT", path: `${API3}/issue/${s2(a.key)}/assignee`, body: { name: a.user === null ? null : s2(a.user) } });
        return got.ok ? done({ key: s2(a.key), assignee: a.user ?? null }, [s2(a.key)], ["assignee"]) : got;
      }
    },
    create_issue: {
      async prepare(a, ctx) {
        if (!projectInScope(ctx.policy, s2(a.project))) return outOfScope(ctx, `Project ${s2(a.project)}`);
        const wrong = notAllowedFields(ctx, a.custom);
        if (wrong.length > 0) return refuse("field_not_allowed", `${wrong.join(", ")} ${wrong.length === 1 ? "is" : "are"} not among the custom fields the user lets you set.`);
        if (a.parent) {
          const parent = await readIssue(ctx, s2(a.parent), []);
          if (!parent.ok) return parent;
        }
        const lines = Object.entries(a).filter(([k]) => k !== "custom").map(([k, v]) => ({ label: words(k), before: null, after: show(v) })).concat(Object.entries(obj4(a.custom)).map(([k, v]) => ({ label: k, before: null, after: show(v) })));
        return { ok: true, preview: preview("Create an issue", { lines }) };
      },
      async execute(a, ctx) {
        const { project: project2, type, custom: custom2, ...rest } = a;
        const got = await ask(ctx, { method: "POST", path: `${API3}/issue`, body: { fields: { project: { key: project2 }, issuetype: { name: type }, ...jiraFields({ ...rest, custom: custom2 }) } } });
        if (!got.ok) return got;
        const key2 = s2(obj4(got.json).key);
        return done({ key: key2 }, [key2], Object.keys(rest), key2);
      }
    },
    link: {
      async prepare(a, ctx) {
        const both = await readMany(ctx, [s2(a.inward), s2(a.outward)]);
        if (!both.ok) return both;
        return { ok: true, preview: preview("Link two issues", { lines: [{ label: "Link", before: null, after: `${s2(a.inward)} \xB7 ${s2(a.type)} \xB7 ${s2(a.outward)}` }] }) };
      },
      async execute(a, ctx) {
        const got = await ask(ctx, { method: "POST", path: `${API3}/issueLink`, body: { type: { name: s2(a.type) }, inwardIssue: { key: s2(a.inward) }, outwardIssue: { key: s2(a.outward) } } });
        return got.ok ? done({ linked: [s2(a.inward), s2(a.outward)], type: s2(a.type) }, [s2(a.inward), s2(a.outward)], ["link"]) : got;
      }
    },
    add_worklog: {
      async prepare(a, ctx) {
        const issue2 = await readIssue(ctx, s2(a.key), []);
        if (!issue2.ok) return issue2;
        const lines = [{ label: "Time spent", before: null, after: s2(a.timeSpent) }, ...a.started ? [{ label: "Started", before: null, after: s2(a.started) }] : []];
        return { ok: true, preview: preview("Log work", { issue: summaryOf(issue2.raw), lines, text: a.comment ? { label: "Comment", value: s2(a.comment) } : null }) };
      },
      async execute(a, ctx) {
        const got = await ask(ctx, { method: "POST", path: `${API3}/issue/${s2(a.key)}/worklog`, body: { timeSpent: s2(a.timeSpent), ...a.started ? { started: s2(a.started) } : {}, ...a.comment ? { comment: s2(a.comment) } : {} } });
        return got.ok ? done({ key: s2(a.key), logged: s2(a.timeSpent) }, [s2(a.key)], ["worklog"]) : got;
      }
    },
    move_to_sprint: {
      async prepare(a, ctx) {
        const keys = arr3(a.issues).map(s2);
        const many = await readMany(ctx, keys);
        if (!many.ok) return many;
        let where = "Backlog";
        if (a.sprint !== null) {
          const sprint = await sprintBoard(ctx, Number(a.sprint));
          if (!sprint.ok) return sprint;
          where = `Sprint ${sprint.name || a.sprint}`;
        }
        return { ok: true, preview: preview("Move issues to a sprint or the backlog", { lines: [{ label: "Issues", before: null, after: keys.join(", ") }, { label: "To", before: null, after: where }] }) };
      },
      async execute(a, ctx) {
        const issues = arr3(a.issues).map(s2);
        const got = a.sprint === null ? await ask(ctx, { method: "POST", path: `${AGILE3}/backlog/issue`, body: { issues } }) : await ask(ctx, { method: "POST", path: `${AGILE3}/sprint/${Number(a.sprint)}/issue`, body: { issues } });
        return got.ok ? done({ moved: issues, sprint: a.sprint }, issues, ["sprint"]) : got;
      }
    },
    rank: {
      async prepare(a, ctx) {
        if (a.before === void 0 === (a.after === void 0)) return refuse("bad_arguments", "Give exactly one of arguments.before and arguments.after.");
        const anchor = s2(a.before ?? a.after);
        const keys = arr3(a.issues).map(s2);
        const many = await readMany(ctx, [...keys, anchor]);
        if (!many.ok) return many;
        return { ok: true, preview: preview("Rank issues", { lines: [{ label: "Issues", before: null, after: keys.join(", ") }, { label: a.before ? "Before" : "After", before: null, after: anchor }] }) };
      },
      async execute(a, ctx) {
        const issues = arr3(a.issues).map(s2);
        const got = await ask(ctx, { method: "PUT", path: `${AGILE3}/issue/rank`, body: { issues, ...a.before ? { rankBeforeIssue: s2(a.before) } : { rankAfterIssue: s2(a.after) } } });
        return got.ok ? done({ ranked: issues }, issues, ["rank"]) : got;
      }
    },
    // ---------------------------------------------------------------- ask only
    delete_comment: {
      async prepare(a, ctx) {
        const issue2 = await readIssue(ctx, s2(a.key), []);
        if (!issue2.ok) return issue2;
        const got = await ask(ctx, { method: "GET", path: `${API3}/issue/${s2(a.key)}/comment/${s2(a.id)}` });
        if (!got.ok) return got;
        return { ok: true, preview: preview("Delete a comment", { issue: summaryOf(issue2.raw), text: { label: "The comment that will be deleted", value: s2(obj4(got.json).body) } }) };
      },
      async execute(a, ctx) {
        const got = await ask(ctx, { method: "DELETE", path: `${API3}/issue/${s2(a.key)}/comment/${s2(a.id)}` });
        return got.ok ? done({ key: s2(a.key), deleted: s2(a.id) }, [s2(a.key)], ["comment"]) : got;
      }
    },
    delete_link: {
      async prepare(a, ctx) {
        const got = await ask(ctx, { method: "GET", path: `${API3}/issueLink/${s2(a.id)}` });
        if (!got.ok) return got;
        const link = obj4(got.json);
        const inward = s2(obj4(link.inwardIssue).key);
        const outward = s2(obj4(link.outwardIssue).key);
        const both = await readMany(ctx, [inward, outward]);
        if (!both.ok) return both;
        return { ok: true, preview: preview("Delete a link", { lines: [{ label: "Link", before: `${inward} \xB7 ${s2(obj4(link.type).name)} \xB7 ${outward}`, after: "deleted" }] }), state: [inward, outward] };
      },
      async execute(a, ctx, state) {
        const got = await ask(ctx, { method: "DELETE", path: `${API3}/issueLink/${s2(a.id)}` });
        return got.ok ? done({ deleted: s2(a.id) }, arr3(state).map(s2), ["link"]) : got;
      }
    },
    delete_issue: {
      async prepare(a, ctx) {
        const issue2 = await readIssue(ctx, s2(a.key), ["subtasks"]);
        if (!issue2.ok) return issue2;
        const subtasks = arr3(obj4(issue2.raw.fields).subtasks).length;
        return { ok: true, preview: preview("Delete an issue", { issue: summaryOf(issue2.raw), lines: [{ label: "Issue", before: s2(issue2.raw.key), after: "deleted" }, ...subtasks ? [{ label: "Subtasks", before: String(subtasks), after: "kept: Jira refuses to delete an issue with subtasks" }] : []] }) };
      },
      async execute(a, ctx) {
        const got = await ask(ctx, { method: "DELETE", path: `${API3}/issue/${s2(a.key)}`, query: { deleteSubtasks: "false" } });
        return got.ok ? done({ deleted: s2(a.key) }, [s2(a.key)], ["issue"]) : got;
      }
    },
    request: {
      async prepare(a) {
        const body = a.body === void 0 ? null : JSON.stringify(a.body, null, 2);
        if (body && body.length > 1e5) return refuse("bad_arguments", "The body is too long.");
        const req = requestOf(a);
        const why = refusal(req, true);
        if (why) return refuse("refused_by_guard", why);
        return { ok: true, preview: preview("Any other request", { request: { method: req.method, path: req.path, query: new URLSearchParams(req.query ?? {}).toString(), body } }) };
      },
      async execute(a, ctx) {
        const req = requestOf(a);
        const answer = await ctx.jira(req, true);
        if (!answer.ok) return refuse(answer.error, answer.say);
        if (answer.status === 401 || answer.html) return refuse("not_signed_in", "Jira asks the user to sign in. Say so and stop.");
        const text = answer.json === null ? "" : JSON.stringify(answer.json);
        const value = text.length > ANSWER_MAX ? { status: answer.status, cut: true, body: text.slice(0, ANSWER_MAX) } : { status: answer.status, body: answer.json };
        return answer.status >= 400 ? refuse("jira_refused", `Jira answered ${answer.status}: ${text.slice(0, 1e3)}`) : done(value, [], [], `${answer.status}`);
      }
    }
  };
  function requestOf(a) {
    return { method: s2(a.method), path: s2(a.path), query: Object.fromEntries(Object.entries(obj4(a.query)).map(([k, v]) => [k, s2(v)])), ...a.body === void 0 ? {} : { body: a.body } };
  }

  // extension-jura/src/engine/log.ts
  var LOG_MAX = 1e3;
  var KEY_RE2 = new RegExp(KEY);
  var FIELD2 = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;
  var CODE = /^[a-z_]{1,40}$/;
  var SESSION = /^[0-9a-f-]{36}$/;
  var OUTCOMES = ["done", "refused", "denied", "expired", "failed", "withdrawn"];
  function line(o) {
    return {
      at: typeof o.at === "string" ? o.at : o.at.toISOString(),
      session: SESSION.test(o.session) ? o.session : "",
      tool: TOOLS.includes(o.tool) ? o.tool : "unknown",
      keys: (o.keys ?? []).filter((k) => typeof k === "string" && KEY_RE2.test(k)).slice(0, 50),
      fields: (o.fields ?? []).filter((f) => typeof f === "string" && FIELD2.test(f)).slice(0, 30),
      by: o.by,
      outcome: OUTCOMES.includes(o.outcome) ? o.outcome : "failed",
      error: o.error && CODE.test(o.error) ? o.error : null
    };
  }
  function appended(log, lines) {
    const kept = (Array.isArray(log) ? log : []).filter((l) => typeof l === "object" && l !== null).map((l) => line(l));
    return [...kept, ...lines].slice(-LOG_MAX);
  }

  // extension-jura/src/engine/gate.ts
  var NOTES = {
    unknown_tool: "not allowed: unknown tool",
    bad_arguments: "refused: arguments",
    off: "not allowed: turned off",
    plan_mode: "not allowed: Plan",
    out_of_scope: "not allowed: outside the scope",
    field_not_allowed: "not allowed: custom field",
    refused_by_guard: "refused by the guard",
    not_signed_in: "Jira asks you to sign in",
    unreachable: "Jira does not answer",
    no_jira_tab: "no Jira tab is open",
    denied: "denied",
    expired: "expired"
  };
  function noteOf(error, say) {
    if (error === "jira_refused") return `Jira said: ${say.replace(/^Jira answered \d+:?\s*/, "").slice(0, 120) || "no"}`;
    return NOTES[error] ?? `refused: ${error}`;
  }
  var SAY = {
    off: "The user turned this tool off. Do not try to reach the same result another way; say what you would have done.",
    plan_mode: "This conversation is in Plan: you may read and propose, not change. Propose the change in words; the user can switch to Act."
  };
  function refused(i, error, say, by = "gate") {
    const keys = keysOf(i.call.args);
    return { kind: "answer", result: { ok: false, error, say: SAY[error] ?? say, note: noteOf(error, say) }, line: line({ at: i.now, session: i.call.session, tool: i.call.tool, keys, by, outcome: "refused", error }), changed: false };
  }
  function keysOf(args) {
    const a = typeof args === "object" && args !== null ? args : {};
    return [a.key, a.parent, a.inward, a.outward, a.before, a.after, ...Array.isArray(a.issues) ? a.issues : []].filter((k) => typeof k === "string");
  }
  function scopeAnswer(i) {
    const p = i.policy;
    return {
      projects: p.projects,
      boards: p.boards,
      customFields: p.fields,
      conversation: i.mode,
      tools: Object.fromEntries(Object.keys(p.operations).map((t) => [t, i.mode === "plan" && operation(t) && isChange(operation(t)) ? "off (Plan)" : modeOf(p, t)])),
      changesPerTurnBeforeAsking: p.writesPerTurn,
      note: "allow: done at once. ask: the user approves each call in the browser; you wait. off: not available."
    };
  }
  async function decide(i) {
    const { call, policy } = i;
    const op = operation(call.tool);
    if (!op) return refused(i, "unknown_tool", `There is no tool ${call.tool}.`);
    const wrong = check(op.input, call.args);
    if (wrong) return refused(i, "bad_arguments", `The arguments do not fit: ${wrong}.`);
    if (op.tool === "scope") return { kind: "answer", result: { ok: true, value: scopeAnswer(i), note: "" }, line: line({ at: i.now, session: call.session, tool: call.tool, by: "policy", outcome: "done" }), changed: false };
    const mode = modeOf(policy, op.tool);
    if (mode === "off") return refused(i, "off", "");
    const change = isChange(op);
    if (change && i.mode === "plan") return refused(i, "plan_mode", "");
    const args = call.args;
    const ctx = { policy, jira: i.jira };
    const prepared = await OPS[op.tool]?.prepare?.(args, ctx) ?? { ok: true, preview: null };
    if (!prepared.ok) return refused(i, prepared.error, prepared.say);
    const capped = change && i.writes >= policy.writesPerTurn;
    const asks = mode === "ask" && (op.group === "askOnly" || !i.trusted.includes(op.tool));
    if (asks || capped) {
      const expires = new Date(i.now.getTime() + policy.approvalMinutes * 6e4);
      return { kind: "wait", pending: { id: call.id, session: call.session, tool: op.tool, words: op.words, args: call.args, state: prepared.state ?? null, preview: prepared.preview, at: i.now.toISOString(), expires: expires.toISOString(), reason: asks ? "ask" : "cap", askOnly: op.group === "askOnly" } };
    }
    return run(i, op.tool, args, prepared.state ?? null, "policy");
  }
  async function run(i, tool, args, state, by) {
    const op = OPS[tool];
    const change = isChange(operation(tool));
    const outcome = op ? await op.execute(args, { policy: i.policy, jira: i.jira }, state) : { ok: false, error: "unknown_tool", say: "There is no such tool." };
    const base = { at: i.now, session: i.call.session, tool, by };
    if (!outcome.ok) {
      const failed = ["jira_refused", "not_signed_in", "unreachable", "no_jira_tab"].includes(outcome.error);
      return { kind: "answer", result: { ok: false, error: outcome.error, say: outcome.say, note: noteOf(outcome.error, outcome.say) }, line: line({ ...base, by: by === "you" ? "you" : "gate", keys: keysOf(args), outcome: failed ? "failed" : "refused", error: outcome.error }), changed: false };
    }
    const note = [by === "you" ? "approved" : "", outcome.note].filter(Boolean).join(" \xB7 ");
    return { kind: "answer", result: { ok: true, value: outcome.value, note }, line: line({ ...base, keys: outcome.keys, fields: outcome.fields, outcome: "done" }), changed: change };
  }
  function closed(p, how, now, reason = "") {
    const why = reason ? `, and said: ${reason}${/[.!?]$/.test(reason) ? "" : "."}` : ".";
    const said = how === "denied" ? `The user denied this call${why} Do not try it again in another way unless the user asks.` : "The user did not answer in time. The call was not made.";
    return {
      kind: "answer",
      result: { ok: false, error: how, say: said, note: how === "denied" && reason ? `denied: ${reason.slice(0, 120)}` : how },
      line: line({ at: now, session: p.session, tool: p.tool, keys: keysOf(p.args), by: how === "denied" ? "you" : "gate", outcome: how, error: how }),
      changed: false
    };
  }

  // extension-jura/src/policy/suggest.ts
  var QUIET_MAX = 200;
  var QUIET = new RegExp(`^(board:[1-9][0-9]{0,9}|project:${PROJECT.replace(/^\^|\$$/g, "")})$`);
  function normaliseQuiet(raw) {
    if (!Array.isArray(raw)) return [];
    return [...new Set(raw.filter((q) => typeof q === "string" && QUIET.test(q)))].slice(-QUIET_MAX);
  }

  // extension-jura/src/engine/store.ts
  var HEALTHS = ["unknown", "ok", "not_signed_in", "unreachable", "no_jira_tab"];
  function normaliseSettings(raw) {
    const s3 = typeof raw === "object" && raw !== null && !Array.isArray(raw) ? raw : {};
    return { theme: s3.theme === "light" || s3.theme === "dark" ? s3.theme : "system", viaTab: s3.viaTab === true, quiet: normaliseQuiet(s3.quiet) };
  }
  var FIRST_PROMPTS = [
    { id: "triage", name: "Triage: bugs without a component", text: "Find the open bugs in scope that have no component. For each, propose a component from the ones the project has, with one line of reason. Do not change anything yet." },
    { id: "sprint", name: "Sprint summary of {board}", text: "Summarise the active sprint of board {board}: what is done, what is in progress, what is at risk and why. Keep it short." },
    { id: "duplicates", name: "Find duplicates of {issue}", text: "Find issues in scope that could be duplicates of {issue}. For each, say why in one line. Do not link anything yet." }
  ];
  var obj5 = (v) => typeof v === "object" && v !== null && !Array.isArray(v) ? v : {};
  function createStore(chrome2) {
    const local = chrome2.storage.local;
    const session = chrome2.storage.session;
    return {
      async jira() {
        const j = obj5((await local.get("jira")).jira);
        const user = obj5(j.user);
        return typeof j.base === "string" && typeof user.name === "string" ? { base: j.base, user: { name: user.name, displayName: typeof user.displayName === "string" ? user.displayName : user.name } } : null;
      },
      setJira: (jira) => local.set({ jira }),
      async policy() {
        return normalise((await local.get("policy")).policy ?? DEFAULT_POLICY);
      },
      setPolicy: (policy) => local.set({ policy: normalise(policy) }),
      async link() {
        const l = obj5((await local.get("link")).link);
        return typeof l.base === "string" && typeof l.secret === "string" ? { base: l.base, secret: l.secret, name: typeof l.name === "string" ? l.name : "" } : null;
      },
      setLink: (link) => local.set({ link }),
      async log() {
        return appended((await local.get("log")).log, []);
      },
      async addLog(lines) {
        if (lines.length) await local.set({ log: appended((await local.get("log")).log, lines) });
      },
      clearLog: () => local.set({ log: [] }),
      async prompts() {
        const p = (await local.get("prompts")).prompts;
        if (!Array.isArray(p)) return FIRST_PROMPTS;
        return p.map(obj5).filter((k) => typeof k.id === "string" && typeof k.name === "string" && typeof k.text === "string").map((k) => ({ id: k.id, name: k.name.slice(0, 120), text: k.text.slice(0, 2e4) }));
      },
      setPrompts: (prompts) => local.set({ prompts }),
      async settings() {
        return normaliseSettings((await local.get("settings")).settings);
      },
      setSettings: (settings) => local.set({ settings }),
      // ------------------------------------------------------------ session: gone with the browser
      async pending() {
        const p = (await session.get("pending")).pending;
        return Array.isArray(p) ? p : [];
      },
      setPending: (pending) => session.set({ pending }),
      async seen() {
        const got = await session.get(["seen", "version"]);
        return { ids: Array.isArray(got.seen) ? got.seen : [], version: typeof got.version === "number" ? got.version : 0 };
      },
      setSeen: (ids, version) => session.set({ seen: ids.slice(-500), version }),
      /** JA-09.3: each conversation's mode; one not set yet is in Plan (JA-09.1). */
      async modes() {
        return obj5((await session.get("modes")).modes);
      },
      setModes: (modes) => session.set({ modes }),
      /** JA-08.4: the operations you stopped being asked about, by conversation. */
      async trusted() {
        return obj5((await session.get("trusted")).trusted);
      },
      setTrusted: (trusted) => session.set({ trusted }),
      /** JA-06.7: the changes made in the turn that runs, by conversation. */
      async writes() {
        return obj5((await session.get("writes")).writes);
      },
      setWrites: (writes) => session.set({ writes }),
      /** JA-02.7: how Jira last answered a call or a check. */
      async health() {
        const h = (await session.get("health")).health;
        return HEALTHS.includes(h) ? h : "unknown";
      },
      setHealth: (health) => session.set({ health })
    };
  }
  var modeIn = (modes, session) => modes[session] === "act" ? "act" : "plan";

  // extension-jura/src/engine/jura.ts
  var isJuraMessage = (m) => typeof m?.type === "string" && m.type.startsWith("jura:");
  var KEY_RE3 = new RegExp(KEY);
  var PROJECT_RE2 = new RegExp(PROJECT);
  var view = (p) => ({ id: p.id, session: p.session, tool: p.tool, words: p.words, preview: p.preview, at: p.at, expires: p.expires, reason: p.reason, askOnly: p.askOnly });
  var addressOf = (base) => base.replace(/^https?:\/\//, "");
  var fail = (error, say) => ({ ok: false, error, ...say ? { say } : {} });
  var ok = (data) => ({ ok: true, data });
  function jiraBase(input) {
    let u;
    try {
      u = new URL(input.trim());
    } catch {
      return null;
    }
    if (u.protocol !== "https:" && u.protocol !== "http:" || u.username || u.password || u.search || u.hash) return null;
    const path = u.pathname.replace(/\/+$/, "");
    if (!/^(\/[A-Za-z0-9._~-]+)*$/.test(path) || path.split("/").length > 3) return null;
    return `${u.origin}${path}`;
  }
  function createJura(deps) {
    const store = createStore(deps.chrome);
    const client = async () => {
      const link = await store.link();
      return link ? { link, client: createClient({ base: link.base, secret: link.secret, fetch: deps.fetch }) } : null;
    };
    const portFor = async (jira) => {
      const settings = await store.settings();
      const scripting = deps.chrome.scripting;
      return createPort({ base: jira.base, fetch: deps.fetch, viaTab: settings.viaTab, ...scripting ? { tabs: { query: (q) => deps.chrome.tabs.query(q), executeScript: (i) => scripting.executeScript(i) } } : {} });
    };
    async function linkState() {
      const c = await client();
      if (!c) return { state: "none" };
      const hello = await c.client.hello();
      const address = addressOf(c.link.base);
      return hello.ok ? { state: "connected", address, name: hello.value.name, sessions: hello.value.sessions } : { state: "lost", reason: hello.error, address, name: c.link.name };
    }
    async function noteHealth(seen) {
      const next = HEALTHS.find((h) => h !== "unknown" && h === seen);
      if (next && next !== await store.health()) await store.setHealth(next);
    }
    async function answer(c, call, a, lines, writes) {
      await c.result(call.id, a.result);
      await noteHealth(a.line.tool === "scope" ? null : a.result.ok || a.result.error === "jira_refused" ? "ok" : a.result.error);
      lines.push(a.line);
      if (a.changed) writes[call.session] = (writes[call.session] ?? 0) + 1;
    }
    async function process(calls, version) {
      const c = await client();
      const jira = await store.jira();
      if (!c) return fail("not_connected");
      const [seen, policy, modes, trusted, writes] = await Promise.all([store.seen(), store.policy(), store.modes(), store.trusted(), store.writes()]);
      let pending = await store.pending();
      const lines = [];
      const ids = new Set(seen.ids);
      const now = deps.now();
      const jiraCall = jira ? await portFor(jira) : async () => ({ ok: false, error: "unreachable", say: "Jura has no Jira address yet." });
      let changed = false;
      for (const call of calls) {
        if (ids.has(call.id)) continue;
        ids.add(call.id);
        changed = true;
        await store.setSeen([...ids], version);
        const decision = await decide({ call, policy, mode: modeIn(modes, call.session), trusted: trusted[call.session] ?? [], writes: writes[call.session] ?? 0, jira: jiraCall, now });
        if (decision.kind === "wait") pending = [...pending, decision.pending];
        else await answer(c.client, call, decision, lines, writes);
      }
      const waiting = new Set(calls.map((call) => call.id));
      const kept = [];
      for (const p of pending) {
        if (!waiting.has(p.id)) {
          lines.push({ ...closed(p, "expired", now).line, outcome: "withdrawn", error: null, by: "gate" });
          changed = true;
        } else if (new Date(p.expires) <= now) {
          await answer(c.client, p, closed(p, "expired", now), lines, writes);
          changed = true;
        } else kept.push(p);
      }
      await Promise.all([store.setSeen([...ids], version), store.setPending(kept), store.setWrites(writes), store.addLog(lines)]);
      return ok({ pending: kept.map(view), changed });
    }
    async function approve(id, all, trust) {
      const c = await client();
      const jira = await store.jira();
      if (!c || !jira) return fail("not_connected");
      const pending = await store.pending();
      const first = pending.find((p) => p.id === id);
      if (!first) return fail("no_approval", "This call does not wait any more.");
      const chosen = all && !first.askOnly ? pending.filter((p) => p.session === first.session && p.tool === first.tool) : [first];
      const still = await c.client.calls(0, false);
      const waiting = new Set(still.ok ? still.value.calls.map((call) => call.id) : []);
      const [policy, modes, trusted, writes] = await Promise.all([store.policy(), store.modes(), store.trusted(), store.writes()]);
      if (trust && !first.askOnly) trusted[first.session] = [.../* @__PURE__ */ new Set([...trusted[first.session] ?? [], first.tool])];
      const lines = [];
      const jiraCall = await portFor(jira);
      const now = deps.now();
      for (const p of chosen) {
        if (!waiting.has(p.id)) continue;
        const op = operation(p.tool);
        const off = modeOf(policy, p.tool) === "off";
        const plan = op !== null && op.group !== "read" && modeIn(modes, p.session) === "plan";
        const call = { id: p.id, session: p.session };
        if (off || plan) {
          const error = off ? "off" : "plan_mode";
          await answer(c.client, call, { kind: "answer", result: { ok: false, error, say: off ? "The user turned this tool off before approving." : "The conversation went back to Plan before the user approved.", note: off ? "not allowed: turned off" : "not allowed: Plan" }, line: { ...closed(p, "denied", now).line, by: "gate", outcome: "refused", error }, changed: false }, lines, writes);
          continue;
        }
        const done2 = await run({ call: { id: p.id, session: p.session, turn: 0, tool: p.tool, args: p.args, at: p.at }, policy, jira: jiraCall, now }, p.tool, p.args, p.state, "you");
        await answer(c.client, call, done2, lines, writes);
      }
      const left = (await store.pending()).filter((p) => !chosen.some((x) => x.id === p.id));
      await Promise.all([store.setPending(left), store.setTrusted(trusted), store.setWrites(writes), store.addLog(lines)]);
      return ok({ pending: left.map(view) });
    }
    async function deny(id, reason) {
      const c = await client();
      if (!c) return fail("not_connected");
      const pending = await store.pending();
      const p = pending.find((x) => x.id === id);
      if (!p) return fail("no_approval", "This call does not wait any more.");
      const lines = [];
      const writes = await store.writes();
      await answer(c.client, p, closed(p, "denied", deps.now(), reason.trim().slice(0, 500)), lines, writes);
      const left = pending.filter((x) => x.id !== id);
      await Promise.all([store.setPending(left), store.addLog(lines)]);
      return ok({ pending: left.map(view) });
    }
    async function handle(message) {
      const m = message;
      switch (message.type) {
        case "jura:state": {
          const [jira, policy, link, pending, modes, trusted, health, prompts, settings] = await Promise.all([store.jira(), store.policy(), linkState(), store.pending(), store.modes(), store.trusted(), store.health(), store.prompts(), store.settings()]);
          return ok({ jira, policy, link, pending: pending.map(view), modes, trusted, health, prompts, settings });
        }
        // ------------------------------------------------------------ Jira (JA-01)
        case "jura:jira:check":
          return deps.serial(async () => {
            const base = jiraBase(String(m.base ?? ""));
            if (!base) return fail("not_an_address", "Type the address of your Jira, such as https://example.com/jira.");
            const origin = new URL(base).origin;
            if (!await deps.chrome.permissions.contains({ origins: [`${origin}/*`] })) return fail("not_allowed", "Chrome was not allowed to reach this address.");
            const before = await store.jira();
            const port = await portFor({ base, user: { name: "", displayName: "" } });
            const me = await myself(port);
            await noteHealth(me.ok ? "ok" : me.error);
            if (!me.ok) return fail(me.error, me.say);
            if (before && before.base !== base) await forgetJira();
            await store.setJira({ base, user: me.value });
            const projects2 = await projects(port);
            const listed2 = projects2.ok ? projects2.value : [];
            const policy = await store.policy();
            let project2 = null;
            if (!hasScope(policy)) {
              let key2 = typeof m.project === "string" && PROJECT_RE2.test(m.project) ? m.project : null;
              if (!key2 && typeof m.board === "number" && Number.isInteger(m.board) && m.board > 0) {
                const boards2 = await boards(port);
                key2 = (boards2.ok ? boards2.value.find((b) => b.id === m.board)?.project : null) ?? null;
              }
              if (key2 && listed2.some((p) => p.key === key2)) {
                project2 = key2;
                await store.setPolicy({ ...policy, projects: [key2] });
              }
            }
            return ok({ jira: { base, user: me.value }, projects: listed2, project: project2 });
          });
        case "jura:jira:lists": {
          const jira = await store.jira();
          if (!jira) return fail("no_jira");
          const port = await portFor(jira);
          const [projects2, boards2, fields] = await Promise.all([projects(port), boards(port), customFields(port)]);
          await noteHealth(projects2.ok ? "ok" : projects2.error);
          if (!projects2.ok) return fail(projects2.error, projects2.say);
          return ok({ projects: projects2.value, boards: boards2.ok ? boards2.value : [], fields: fields.ok ? fields.value : [] });
        }
        case "jura:jira:forget":
          return deps.serial(async () => {
            await forgetJira();
            await store.setJira(null);
            return ok(null);
          });
        // ------------------------------------------------------------ the policy (JA-06)
        case "jura:policy:set":
          return deps.serial(async () => {
            const policy = normalise(m.policy);
            await store.setPolicy(policy);
            return ok(policy);
          });
        // ------------------------------------------------------------ the bridge (JA-02)
        case "jura:connect":
          return deps.serial(async () => {
            const parsed2 = parseCode(String(m.code ?? ""));
            if (!parsed2) return fail("not_a_code");
            if (!await deps.chrome.permissions.contains({ origins: [parsed2.pattern] })) return fail("not_allowed_local");
            const hello = await createClient({ base: parsed2.base, secret: parsed2.secret, fetch: deps.fetch }).hello();
            if (!hello.ok) return fail(hello.error);
            await store.setLink({ base: parsed2.base, secret: parsed2.secret, name: hello.value.name });
            return ok({ state: "connected", address: addressOf(parsed2.base), name: hello.value.name, sessions: hello.value.sessions });
          });
        case "jura:disconnect":
          return deps.serial(async () => {
            await store.setLink(null);
            await Promise.all([store.setPending([]), store.setSeen([], 0)]);
            return ok({ state: "none" });
          });
        case "jura:context": {
          const jira = await store.jira();
          const [tab] = await deps.chrome.tabs.query({ active: true, lastFocusedWindow: true }).catch(() => []);
          if (!jira) {
            const page3 = jiraPage(tab?.url);
            return ok({ issue: null, board: null, project: null, found: page3 && jiraBase(page3.base) === page3.base ? page3 : null });
          }
          return ok({ ...contextOf(tab?.url, jira.base), project: projectOf(tab?.url, jira.base), found: null });
        }
        case "jura:log":
          return ok({ lines: await store.log() });
        case "jura:log:clear":
          return deps.serial(async () => {
            await store.clearLog();
            return ok(null);
          });
        case "jura:prompts:set":
          return deps.serial(async () => {
            const list = Array.isArray(m.prompts) ? m.prompts : [];
            const prompts = list.filter((p) => typeof p === "object" && p !== null && typeof p.id === "string" && typeof p.name === "string" && typeof p.text === "string").slice(0, 100);
            await store.setPrompts(prompts.map((p) => ({ id: p.id.slice(0, 60), name: p.name.slice(0, 120), text: p.text.slice(0, 2e4) })));
            return ok(await store.prompts());
          });
        case "jura:settings:set":
          return deps.serial(async () => {
            const settings = normaliseSettings(m.settings);
            await store.setSettings(settings);
            return ok(settings);
          });
        case "jura:forget":
          return deps.serial(async () => {
            await Promise.all([deps.chrome.storage.local.clear(), deps.chrome.storage.session.clear()]);
            return ok(null);
          });
        default:
          break;
      }
      const c = await client();
      if (!c) return fail("not_connected");
      const answerOf = (r) => r.ok ? ok(r.value) : fail(r.error);
      switch (message.type) {
        case "jura:new":
          return answerOf(await c.client.fresh());
        case "jura:close":
          return answerOf(await c.client.close(String(m.session)));
        case "jura:stop":
          return answerOf(await c.client.stop(String(m.session)));
        case "jura:events":
          return answerOf(await c.client.events(String(m.session), Number.isInteger(m.from) && m.from >= 0 ? m.from : 0, m.wait === true));
        case "jura:mode":
          return deps.serial(async () => {
            const modes = await store.modes();
            modes[String(m.session)] = m.mode === "act" ? "act" : "plan";
            await store.setModes(modes);
            return ok(modes);
          });
        case "jura:prompt": {
          const policy = await store.policy();
          if (!hasScope(policy)) return fail("no_scope", "Choose a project under Access first.");
          const mode = m.mode === "act" ? "act" : "plan";
          let session = typeof m.session === "string" && m.session ? m.session : null;
          if (!session) {
            const added = await c.client.fresh();
            if (!added.ok) return fail(added.error);
            session = added.value.session;
          }
          const id = session;
          await deps.serial(async () => {
            const [modes, writes] = await Promise.all([store.modes(), store.writes()]);
            modes[id] = mode;
            writes[id] = 0;
            await Promise.all([store.setModes(modes), store.setWrites(writes)]);
          });
          const taken = await c.client.prompt(id, withChips(String(m.text ?? ""), message.type === "jura:prompt" ? message.chips : void 0), offer(policy, mode));
          return taken.ok ? ok({ session: id, ...taken.value }) : fail(taken.error);
        }
        case "jura:pump": {
          const { version } = await store.seen();
          const got = await c.client.calls(version, true);
          if (!got.ok) return fail(got.error);
          return deps.serial(() => process(got.value.calls, got.value.version));
        }
        case "jura:approve":
          return deps.serial(() => approve(String(m.id), m.all === true, m.trust === true));
        case "jura:deny":
          return deps.serial(() => deny(String(m.id), typeof m.reason === "string" ? m.reason : ""));
        default:
          return fail("not_found");
      }
    }
    async function forgetJira() {
      const policy = await store.policy();
      await store.setPolicy({ ...policy, projects: [], boards: [], fields: [] });
      await store.setSettings({ ...await store.settings(), quiet: [] });
      await store.clearLog();
    }
    return { handle };
  }
  function withChips(text, chips) {
    const parts = [];
    if (chips?.issue && KEY_RE3.test(chips.issue)) parts.push(`issue ${chips.issue}`);
    if (chips?.board && Number.isInteger(chips.board) && chips.board > 0) parts.push(`board ${chips.board}`);
    return parts.length ? `${text}

(Open in the browser: ${parts.join(", ")}.)` : text;
  }

  // extension-jura/src/engine/sender.ts
  function fromOwnPage(sender, id) {
    return sender.id === id && (sender.url ?? "").startsWith(`chrome-extension://${id}/`);
  }

  // extension-jura/src/engine/index.ts
  var line2 = Promise.resolve();
  function serial(work) {
    const next = line2.then(work, work);
    line2 = next.catch(() => void 0);
    return next;
  }
  var api = {
    storage: { local: chrome.storage.local, session: chrome.storage.session },
    permissions: chrome.permissions,
    tabs: chrome.tabs,
    scripting: { executeScript: (injection) => chrome.scripting.executeScript(injection) }
  };
  var jura = createJura({ chrome: api, fetch: (...args) => fetch(...args), now: () => /* @__PURE__ */ new Date(), serial });
  chrome.runtime.onInstalled.addListener(() => void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => void 0));
  chrome.runtime.onStartup.addListener(() => void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => void 0));
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!fromOwnPage(sender, chrome.runtime.id)) return void 0;
    if (!isJuraMessage(message)) return void 0;
    void jura.handle(message).then(sendResponse, (e) => sendResponse({ ok: false, error: "failed", say: String(e) }));
    return true;
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "session" || !("pending" in changes)) return;
    void chrome.storage.session.get("pending").then((got) => {
      const n = Array.isArray(got.pending) ? got.pending.length : 0;
      void chrome.action.setBadgeBackgroundColor({ color: "#D97757" });
      void chrome.action.setBadgeText({ text: n ? String(n) : "" });
    });
  });
})();
