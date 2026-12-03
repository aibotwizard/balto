"use strict";
(() => {
  // extension-next-2/src/gitlab/gitlab_reader.ts
  var FAILURES = ["not_signed_in", "not_visible", "reader_out_of_date", "gitlab_unavailable"];
  function isFailure(value) {
    return typeof value === "object" && value !== null && FAILURES.includes(value.kind ?? "");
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
  function allowedRead(path) {
    if (!path.startsWith("/api/v4/")) return { ok: false, reason: `Balto reads only /api/v4, not ${path}` };
    if (/\/(diffs?|changes|raw|blobs\/[^/]+\/raw|archive)(\?|$|\/)/.test(path.split("?")[0] ?? "")) return { ok: false, reason: `Balto never reads code or diffs: ${path}` };
    return { ok: true };
  }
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

  // extension-next-2/src/gitlab/port.ts
  var ACCESS = { guest: 10, reporter: 20, developer: 30, maintainer: 40, owner: 50 };
  function isWriteFailure(value) {
    return typeof value === "object" && value !== null && ["refused", "conflict", "needs_gitlab_tab", "not_allowed", "not_signed_in", "gitlab_unavailable", "not_visible", "reader_out_of_date"].includes(value.kind ?? "");
  }
  var encodeProject = (path) => encodeURIComponent(path);

  // extension-next-2/src/gitlab/jira_keys.ts
  var KEY = /\b([A-Z][A-Z0-9_]{1,9}-[1-9]\d{0,6})\b/g;
  function jiraKeysOf(parts) {
    const keys = /* @__PURE__ */ new Set();
    for (const text2 of [parts.title, parts.sourceBranch, parts.description ?? ""]) for (const m of text2.matchAll(KEY)) if (m[1]) keys.add(m[1]);
    return [...keys].slice(0, 20);
  }
  function ticketOfBranch(branch) {
    return new RegExp(KEY.source).exec(branch)?.[1] ?? null;
  }
  var EVIDENCE_LABELS = [/^\W*purpose\W*:/im, /^\W*tests run\W*:/im, /^\W*proof it works\W*:/im];
  function hasEvidenceBlock(description) {
    if (!description) return false;
    return EVIDENCE_LABELS.every((label) => label.test(description));
  }
  function jiraUrlOf(keys, jiraBase) {
    return jiraBase && keys.length === 1 ? `${jiraBase}/browse/${keys[0]}` : null;
  }

  // extension-next-2/src/gitlab/rest_reader.ts
  var REST_READER_VERSION = "rest-1";
  var OutOfDate = class extends Error {
  };
  var Failed = class extends Error {
    constructor(failure) {
      super(failure.detail);
      this.failure = failure;
    }
    failure;
  };
  var PER_PAGE = 100;
  var MAX_PAGES = 50;
  var HISTORY_PORTION = 20;
  var PIPELINE = {
    success: "success",
    failed: "failed",
    canceled: "failed",
    created: "running",
    waiting_for_resource: "running",
    preparing: "running",
    pending: "running",
    running: "running",
    scheduled: "running",
    skipped: "none",
    manual: "none"
  };
  var REVIEW_STATE = {
    unreviewed: "unreviewed",
    unapproved: "unreviewed",
    review_started: "review_started",
    reviewed: "reviewed",
    requested_changes: "requested_changes",
    approved: "approved"
  };
  var SYSTEM_NOTES = [
    [/^marked this merge request as \*\*ready\*\*/i, "marked_ready"],
    [/^marked this merge request as \*\*draft\*\*/i, "marked_draft"],
    [/^(re)?requested (a )?review from /i, "review_requested"],
    [/^approved this merge request/i, "approved"],
    [/^(unapproved this merge request|revoked approval)/i, "approval_removed"],
    [/^requested changes/i, "changes_requested"],
    [/^(left review comments|reviewed)\b/i, "review_submitted"],
    [/^added \d+ (new )?commits?/i, "pushed"],
    [/^reopened\b/i, "reopened"]
  ];
  function need(value, check, what) {
    if (!check(value)) throw new OutOfDate(what);
    return value;
  }
  var isString = (v) => typeof v === "string";
  var isNumber = (v) => typeof v === "number" && Number.isFinite(v);
  var isBoolean = (v) => typeof v === "boolean";
  var isObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
  var isArray = (v) => Array.isArray(v);
  var isTime = (v) => typeof v === "string" && !Number.isNaN(Date.parse(v));
  function createRestReader(options) {
    const { get, base } = options;
    const bots = /* @__PURE__ */ new Map();
    let version;
    async function fetchJson(path) {
      let response;
      try {
        response = await get(path);
      } catch {
        throw new Failed({ kind: "gitlab_unavailable", detail: "GitLab could not be reached." });
      }
      if (response.status === 401) throw new Failed({ kind: "not_signed_in", detail: "Not signed in to GitLab." });
      if (response.status === 403 || response.status === 404) throw new Failed({ kind: "not_visible", detail: "GitLab does not show this to the member." });
      if (response.status >= 500 || response.status === 429) throw new Failed({ kind: "gitlab_unavailable", detail: `GitLab answered ${response.status}.` });
      if (response.status !== 200) throw new OutOfDate(`${path.split("?")[0]} answered ${response.status}`);
      let body;
      try {
        body = await response.json();
      } catch {
        throw new OutOfDate(`${path.split("?")[0]} did not answer JSON`);
      }
      return { body, next: response.header("x-next-page") || null, total: response.header("x-total") || null };
    }
    async function fetchAll(path) {
      const items = [];
      let page = "1";
      for (let i = 0; page && i < MAX_PAGES; i += 1) {
        const sep = path.includes("?") ? "&" : "?";
        const { body, next } = await fetchJson(`${path}${sep}per_page=${PER_PAGE}&page=${page}`);
        const list = need(body, isArray, `${path.split("?")[0]} is not a list`);
        items.push(...list);
        page = next ?? (list.length === PER_PAGE ? String(Number(page) + 1) : null);
      }
      return items;
    }
    async function isBot(id) {
      const known = bots.get(id);
      if (known !== void 0) return known;
      const { body } = await fetchJson(`/api/v4/users/${id}`);
      const bot = need(need(body, isObject, "user").bot, isBoolean, "the user's bot flag");
      bots.set(id, bot);
      return bot;
    }
    async function userRef(value) {
      const user = need(value, isObject, "a user");
      return {
        username: need(user.username, isString, "a username"),
        name: need(user.name, isString, "a user's name"),
        isBot: await isBot(need(user.id, isNumber, "a user id"))
      };
    }
    const project = (path) => `/api/v4/projects/${encodeURIComponent(path)}`;
    async function gitlabVersion() {
      if (version !== void 0) return version;
      try {
        const { body } = await fetchJson("/api/v4/version");
        version = isObject(body) && isString(body.version) ? body.version : null;
      } catch {
        version = null;
      }
      return version;
    }
    async function activityOf2(notes, mr) {
      const out = [];
      for (const raw of notes) {
        const note = need(raw, isObject, "a note");
        const at = need(note.created_at, isTime, "a note's time");
        const system = need(note.system, isBoolean, "whether a note is the system's");
        let kind = "commented";
        if (system) {
          const body = need(note.body, isString, "a system note");
          kind = SYSTEM_NOTES.find(([pattern]) => pattern.test(body))?.[1] ?? null;
        }
        if (kind) out.push({ kind, actor: await userRef(note.author), at });
      }
      if (isTime(mr.merged_at) && isObject(mr.merge_user ?? mr.merged_by)) out.push({ kind: "merged", actor: await userRef(mr.merge_user ?? mr.merged_by), at: mr.merged_at });
      if (isTime(mr.closed_at) && isObject(mr.closed_by)) out.push({ kind: "closed", actor: await userRef(mr.closed_by), at: mr.closed_at });
      return out;
    }
    async function read(projectPath2, iid, trigger) {
      const path = `${project(projectPath2)}/merge_requests/${iid}`;
      const [mrBody, reviewersBody, approvalsBody, notes] = await Promise.all([
        fetchJson(path),
        fetchJson(`${path}/reviewers`),
        fetchJson(`${path}/approvals`),
        fetchAll(`${path}/notes?sort=asc&order_by=created_at`)
      ]);
      const mr = need(mrBody.body, isObject, "the merge request");
      const state = need(mr.state, isString, "the MR's state");
      const draft = isBoolean(mr.draft) ? mr.draft : need(mr.work_in_progress, isBoolean, "whether the MR is a draft");
      const pipelineStatus = mr.head_pipeline === null || mr.head_pipeline === void 0 ? null : need(need(mr.head_pipeline, isObject, "the pipeline").status, isString, "the pipeline's status");
      const pipeline = pipelineStatus === null ? "none" : PIPELINE[pipelineStatus];
      if (!pipeline) throw new OutOfDate(`the pipeline status "${pipelineStatus}"`);
      const title = need(mr.title, isString, "the title");
      const sourceBranch = need(mr.source_branch, isString, "the source branch");
      const description = mr.description === null ? null : need(mr.description, isString, "the description");
      const jiraKeys = jiraKeysOf({ title, sourceBranch, description });
      const reviewers = [];
      for (const raw of need(reviewersBody.body, isArray, "the reviewers")) {
        const entry = need(raw, isObject, "a reviewer");
        const reviewState = REVIEW_STATE[need(entry.state, isString, "a review state")];
        if (!reviewState) throw new OutOfDate(`the review state "${String(entry.state)}"`);
        reviewers.push({ user: await userRef(entry.user), state: reviewState });
      }
      const approvals = need(approvalsBody.body, isObject, "the approvals");
      const approvedBy = [];
      const activity = await activityOf2(notes, mr);
      for (const raw of need(approvals.approved_by, isArray, "who approved")) {
        const entry = need(raw, isObject, "an approval");
        const user = await userRef(entry.user);
        approvedBy.push(user);
        if (isTime(entry.approved_at) && !activity.some((a) => a.kind === "approved" && a.actor.username === user.username)) {
          activity.push({ kind: "approved", actor: user, at: entry.approved_at });
        }
      }
      activity.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
      const assignees = [];
      for (const user of isArray(mr.assignees) ? mr.assignees : []) assignees.push(await userRef(user));
      const labels = need(mr.labels, isArray, "the labels").map((l) => need(l, isString, "a label"));
      return {
        gitlabUrl: base,
        projectPath: projectPath2,
        iid: need(mr.iid, isNumber, "the iid"),
        webUrl: need(mr.web_url, isString, "the link"),
        title,
        state: state === "merged" ? "merged" : state === "closed" ? "closed" : state === "opened" || state === "locked" ? "opened" : (() => {
          throw new OutOfDate(`the MR state "${state}"`);
        })(),
        draft,
        author: await userRef(mr.author),
        assignees,
        reviewers,
        approvedBy,
        approvalsStillRequired: isNumber(approvals.approvals_left) ? approvals.approvals_left : null,
        pipeline,
        hasConflicts: need(mr.has_conflicts, isBoolean, "whether the MR has conflicts"),
        labels,
        sourceBranch,
        targetBranch: need(mr.target_branch, isString, "the target branch"),
        changedLines: null,
        changedPaths: null,
        jiraKeys,
        jiraUrl: jiraUrlOf(jiraKeys, options.jiraBase),
        aiFindings: null,
        hasEvidenceBlock: hasEvidenceBlock(description),
        activity,
        gitlabUpdatedAt: need(mr.updated_at, isTime, "the time of the last update"),
        trigger,
        readerVersion: REST_READER_VERSION,
        gitlabVersion: await gitlabVersion()
      };
    }
    const failureOf = (error) => {
      if (error instanceof Failed) return error.failure;
      if (error instanceof OutOfDate) return { kind: "reader_out_of_date", detail: `Cannot find ${error.message}.` };
      throw error;
    };
    return {
      version: REST_READER_VERSION,
      gitlabVersion,
      async currentUser() {
        try {
          const { body } = await fetchJson("/api/v4/user");
          return await userRef(body);
        } catch (error) {
          if (error instanceof Failed && error.failure.kind === "not_signed_in") return null;
          throw error;
        }
      },
      async readMergeRequest(projectPath2, iid, trigger) {
        try {
          return await read(projectPath2, iid, trigger);
        } catch (error) {
          return failureOf(error);
        }
      },
      async listMerged(projectPath2, since, page) {
        try {
          const query = `state=merged&updated_after=${encodeURIComponent(since)}&order_by=created_at&sort=asc&per_page=${HISTORY_PORTION}&page=${page}`;
          const { body, next, total } = await fetchJson(`${project(projectPath2)}/merge_requests?${query}`);
          const iids = [];
          for (const raw of need(body, isArray, "the list of merged MRs")) {
            const entry = need(raw, isObject, "a merged MR");
            const iid = need(entry.iid, isNumber, "an MR's iid");
            if (entry.merged_at === null) continue;
            if (Date.parse(need(entry.merged_at, isTime, "when an MR was merged")) >= Date.parse(since)) iids.push(iid);
          }
          const count = total === null ? null : Number(total);
          return { iids, total: count !== null && Number.isInteger(count) && count >= 0 ? count : null, nextPage: next ? Number(next) : null };
        } catch (error) {
          return failureOf(error);
        }
      },
      async readOverview(projectPath2, opts = {}) {
        let listed2;
        try {
          listed2 = await fetchAll(`${project(projectPath2)}/merge_requests?state=opened&order_by=updated_at`);
        } catch (error) {
          return failureOf(error);
        }
        const result = { observations: [], complete: true, failures: [] };
        let done = 0;
        for (const raw of listed2) {
          const entry = isObject(raw) ? raw : {};
          const iid = isNumber(entry.iid) ? entry.iid : null;
          const updatedAt = isTime(entry.updated_at) ? entry.updated_at : null;
          if (iid === null || updatedAt === null) {
            result.complete = false;
            result.failures.push({ iid, failure: { kind: "reader_out_of_date", detail: "Cannot find an MR's iid or last update in the list." } });
            continue;
          }
          const reused = opts.reuse?.(iid, updatedAt);
          try {
            result.observations.push(reused ? { ...reused, trigger: opts.trigger ?? "overview" } : await read(projectPath2, iid, opts.trigger ?? "overview"));
          } catch (error) {
            result.complete = false;
            result.failures.push({ iid, failure: failureOf(error) });
          }
          done += 1;
          opts.onProgress?.(done, listed2.length);
        }
        return result;
      }
    };
  }

  // extension-next-2/src/gitlab/api.ts
  var SPACE_TOPIC = "balto-team";
  var PER_PAGE2 = 100;
  var MAX_PAGES2 = 20;
  var isObject2 = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
  var str = (v) => typeof v === "string" ? v : null;
  var num = (v) => typeof v === "number" && Number.isFinite(v) ? v : null;
  var Failed2 = class extends Error {
    constructor(failure) {
      super(failure.detail);
      this.failure = failure;
    }
    failure;
  };
  var outOfDate = (what) => new Failed2({ kind: "reader_out_of_date", detail: `Cannot find ${what}.` });
  function failureOfStatus(status) {
    if (status === 401) return { kind: "not_signed_in", detail: "Not signed in to GitLab." };
    if (status === 403 || status === 404) return { kind: "not_visible", detail: "GitLab does not show this to the member." };
    if (status === 429 || status >= 500) return { kind: "gitlab_unavailable", detail: `GitLab answered ${status}.` };
    return null;
  }
  async function messageOf(answer2) {
    try {
      const body = await answer2.json();
      if (isObject2(body)) {
        const message = body.message ?? body.error;
        if (typeof message === "string") return message;
        if (isObject2(message)) return Object.entries(message).map(([k, v]) => `${k} ${Array.isArray(v) ? v.join(", ") : String(v)}`).join("; ");
      }
    } catch {
    }
    return `GitLab answered ${answer2.status}.`;
  }
  function decodeBase64(text2) {
    const binary = atob(text2.replace(/\s/g, ""));
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  }
  var userOf = (raw) => {
    if (!isObject2(raw)) return null;
    const id = num(raw.id);
    const username = str(raw.username);
    const name = str(raw.name);
    if (id === null || username === null || name === null) return null;
    return { id, username, name, avatarUrl: str(raw.avatar_url) };
  };
  var spaceOf = (raw) => {
    if (!isObject2(raw)) return null;
    const id = num(raw.id);
    const path = str(raw.path_with_namespace);
    const name = str(raw.name);
    if (id === null || path === null || name === null) return null;
    return { id, path, name, defaultBranch: str(raw.default_branch) ?? "main" };
  };
  function threadsOf(list) {
    return list.flatMap((raw) => {
      const id = isObject2(raw) ? str(raw.id) : null;
      const notes = isObject2(raw) && Array.isArray(raw.notes) ? raw.notes : null;
      if (id === null || notes === null || notes.length === 0) throw outOfDate("a discussion's id or its notes");
      const first = notes[0];
      if (!isObject2(first) || typeof first.system !== "boolean") throw outOfDate("whether a note is the system's");
      if (first.system) return [];
      const resolvable = notes.filter((note) => {
        if (!isObject2(note) || typeof note.resolvable !== "boolean") throw outOfDate("whether a note can be resolved");
        return note.resolvable;
      });
      if (resolvable.length === 0) return [];
      const startedBy = isObject2(first.author) ? str(first.author.username) : null;
      if (startedBy === null) throw outOfDate("who started a thread");
      const states = resolvable.map((note) => {
        if (typeof note.resolved !== "boolean") throw outOfDate("whether a thread is resolved");
        return note.resolved;
      });
      return [{ id, startedBy, resolved: states.every(Boolean) }];
    });
  }
  function createGitLab(options) {
    const { base, http } = options;
    const guardedGet = async (path) => {
      const verdict = allowedRead(path);
      if (!verdict.ok) throw new Error(verdict.reason);
      return http.get(path);
    };
    const reader = createRestReader({ base, jiraBase: options.jiraBase ?? null, get: guardedGet });
    async function getJson(path) {
      let answer2;
      try {
        answer2 = await guardedGet(path);
      } catch (error) {
        if (error instanceof Error && error.message.startsWith("Balto")) throw error;
        throw new Failed2({ kind: "gitlab_unavailable", detail: "GitLab could not be reached." });
      }
      const failure = failureOfStatus(answer2.status);
      if (failure) throw new Failed2(failure);
      if (answer2.status !== 200) throw outOfDate(`${path.split("?")[0]} (answered ${answer2.status})`);
      try {
        return { body: await answer2.json(), next: answer2.header("x-next-page") || null };
      } catch {
        throw outOfDate(`JSON from ${path.split("?")[0]}`);
      }
    }
    async function getAll(path) {
      const items = [];
      let page = "1";
      for (let i = 0; page && i < MAX_PAGES2; i += 1) {
        const sep = path.includes("?") ? "&" : "?";
        const answer2 = await getJson(`${path}${sep}per_page=${PER_PAGE2}&page=${page}`);
        if (!answer2 || !Array.isArray(answer2.body)) throw outOfDate(`a list from ${path.split("?")[0]}`);
        items.push(...answer2.body);
        page = answer2.next ?? (answer2.body.length === PER_PAGE2 ? String(Number(page) + 1) : null);
      }
      return items;
    }
    async function attempt(work) {
      try {
        return await work();
      } catch (error) {
        if (error instanceof Failed2) return error.failure;
        throw error;
      }
    }
    const refsOf = (list) => list.map((raw) => {
      if (!isObject2(raw)) throw outOfDate("an MR in a list");
      const iid = num(raw.iid);
      const updatedAt = str(raw.updated_at);
      const full = isObject2(raw.references) ? str(raw.references.full) : null;
      const projectPath2 = full ? full.replace(/![0-9]+$/, "") : null;
      if (iid === null || updatedAt === null || !projectPath2) throw outOfDate("an MR's project, iid or last update");
      return { projectPath: projectPath2, iid, updatedAt };
    });
    async function send(method, path, body) {
      const verdict = allowedWrite(method, path, body);
      if (!verdict.ok) return { kind: "not_allowed", detail: verdict.reason };
      let answer2;
      try {
        answer2 = await http.send(method, path, body);
      } catch (error) {
        if (isObject2(error) && error.kind === "needs_gitlab_tab") return { kind: "needs_gitlab_tab", detail: "Open GitLab to do this." };
        return { kind: "gitlab_unavailable", detail: "GitLab could not be reached." };
      }
      if (answer2.status === 401) return { kind: "not_signed_in", detail: "Not signed in to GitLab." };
      if (answer2.status >= 500 || answer2.status === 429) return { kind: "gitlab_unavailable", detail: `GitLab answered ${answer2.status}.` };
      if (answer2.status === 400 && /last_commit_id|been updated|has changed/i.test(await messageOf(answer2))) return { kind: "conflict", detail: "Someone saved this file meanwhile." };
      if (answer2.status >= 400) return { kind: "refused", detail: await messageOf(answer2) };
      return { answer: answer2 };
    }
    return {
      base,
      version: () => reader.gitlabVersion(),
      me: () => attempt(async () => {
        try {
          const answer2 = await getJson("/api/v4/user");
          const user = userOf(answer2?.body);
          if (!user) throw outOfDate("the signed-in user");
          return user;
        } catch (error) {
          if (error instanceof Failed2 && error.failure.kind === "not_signed_in") return null;
          throw error;
        }
      }),
      myMergeRequests: (username) => attempt(async () => {
        const user = encodeURIComponent(username);
        const [asReviewer, asAuthor] = await Promise.all([
          // GitLab lists the MRs of archived projects too, unless asked not to (UC-30 E1).
          getAll(`/api/v4/merge_requests?scope=all&state=opened&non_archived=true&reviewer_username=${user}`),
          getAll(`/api/v4/merge_requests?scope=all&state=opened&non_archived=true&author_username=${user}`)
        ]);
        const seen = /* @__PURE__ */ new Map();
        for (const ref of [...refsOf(asReviewer), ...refsOf(asAuthor)]) seen.set(`${ref.projectPath}!${ref.iid}`, ref);
        return [...seen.values()];
      }),
      projectMergeRequests: (projectPath2) => attempt(async () => refsOf(await getAll(`/api/v4/projects/${encodeProject(projectPath2)}/merge_requests?state=opened&order_by=updated_at`))),
      async mergeRequest(projectPath2, iid) {
        return reader.readMergeRequest(projectPath2, iid, "background");
      },
      discussions: (projectPath2, iid) => attempt(async () => threadsOf(await getAll(`/api/v4/projects/${encodeProject(projectPath2)}/merge_requests/${iid}/discussions`))),
      projectArchived: (projectPath2) => attempt(async () => {
        const answer2 = await getJson(`/api/v4/projects/${encodeProject(projectPath2)}`);
        const archived = isObject2(answer2?.body) ? answer2.body.archived : void 0;
        if (typeof archived !== "boolean") throw outOfDate("whether the project is archived");
        return archived;
      }),
      userId: (username) => attempt(async () => {
        const answer2 = await getJson(`/api/v4/users?username=${encodeURIComponent(username)}`);
        const first = Array.isArray(answer2?.body) ? userOf(answer2.body[0]) : null;
        if (!first) throw new Failed2({ kind: "not_visible", detail: `GitLab shows no user ${username}.` });
        return first.id;
      }),
      spaces: () => attempt(async () => {
        const list = await getAll(`/api/v4/projects?topic=${SPACE_TOPIC}&membership=true&simple=true&archived=false`);
        return list.map(spaceOf).filter((s2) => s2 !== null);
      }),
      space: (path) => attempt(async () => {
        const answer2 = await getJson(`/api/v4/projects/${encodeProject(path)}`);
        const space = spaceOf(answer2?.body);
        if (!space) throw outOfDate("the team space project");
        return space;
      }),
      projectMembers: (projectPath2) => attempt(async () => {
        const list = await getAll(`/api/v4/projects/${encodeProject(projectPath2)}/members/all`);
        return list.flatMap((raw) => {
          const user = userOf(raw);
          const level = isObject2(raw) ? num(raw.access_level) : null;
          const state = isObject2(raw) ? str(raw.state) : null;
          if (!user || level === null || state !== null && state !== "active" || isObject2(raw) && raw.bot === true) return [];
          return [{ ...user, accessLevel: level }];
        });
      }),
      file: (projectPath2, path, ref) => attempt(async () => {
        try {
          const answer2 = await getJson(`/api/v4/projects/${encodeProject(projectPath2)}/repository/files/${encodeURIComponent(path)}?ref=${encodeURIComponent(ref)}`);
          const body = answer2?.body;
          if (!isObject2(body)) throw outOfDate(`the file ${path}`);
          const content = str(body.content);
          const blobId = str(body.blob_id);
          const lastCommitId = str(body.last_commit_id);
          if (content === null || blobId === null || lastCommitId === null) throw outOfDate(`the file ${path}`);
          return { content: body.encoding === "base64" ? decodeBase64(content) : content, blobId, lastCommitId };
        } catch (error) {
          if (error instanceof Failed2 && error.failure.kind === "not_visible") return null;
          throw error;
        }
      }),
      tree: (projectPath2, path, ref) => attempt(async () => {
        try {
          const list = await getAll(`/api/v4/projects/${encodeProject(projectPath2)}/repository/tree?path=${encodeURIComponent(path)}&ref=${encodeURIComponent(ref)}`);
          return list.flatMap((raw) => isObject2(raw) && raw.type === "blob" && str(raw.path) && str(raw.id) ? [{ path: raw.path, blobId: raw.id }] : []);
        } catch (error) {
          if (error instanceof Failed2 && error.failure.kind === "not_visible") return null;
          throw error;
        }
      }),
      fileCommits: (projectPath2, path, ref) => attempt(async () => {
        const answer2 = await getJson(`/api/v4/projects/${encodeProject(projectPath2)}/repository/commits?ref_name=${encodeURIComponent(ref)}&path=${encodeURIComponent(path)}&per_page=20`);
        if (!Array.isArray(answer2?.body)) throw outOfDate(`the history of ${path}`);
        return answer2.body.flatMap((raw) => {
          const id = isObject2(raw) ? str(raw.id) : null;
          const at = isObject2(raw) ? str(raw.committed_date) ?? str(raw.created_at) : null;
          return id && at ? [{ id, at }] : [];
        });
      }),
      groups: () => attempt(async () => {
        const list = await getAll("/api/v4/groups?min_access_level=40&all_available=false");
        return list.flatMap((raw) => isObject2(raw) && num(raw.id) !== null && str(raw.full_path) ? [{ id: raw.id, fullPath: raw.full_path, name: str(raw.name) ?? raw.full_path }] : []);
      }),
      groupProjects: (groupId) => attempt(async () => {
        const list = await getAll(`/api/v4/groups/${groupId}/projects?include_subgroups=true&archived=false&simple=true`);
        return list.flatMap((raw) => {
          const space = spaceOf(raw);
          return space && !(isObject2(raw) && Array.isArray(raw.topics) && raw.topics.includes(SPACE_TOPIC)) ? [{ id: space.id, path: space.path, name: space.name }] : [];
        });
      }),
      async setReviewers(projectPath2, iid, userIds) {
        const result = await send("PUT", `/api/v4/projects/${encodeProject(projectPath2)}/merge_requests/${iid}`, { reviewer_ids: userIds });
        return "answer" in result ? null : result;
      },
      async commitFile(projectPath2, branch, path, content, lastCommitId, message) {
        const body = { branch, content, commit_message: message };
        if (lastCommitId !== null) body.last_commit_id = lastCommitId;
        const result = await send(lastCommitId === null ? "POST" : "PUT", `/api/v4/projects/${encodeProject(projectPath2)}/repository/files/${encodeURIComponent(path)}`, body);
        return "answer" in result ? null : result;
      },
      async createProject(namespaceId, name, path) {
        const result = await send("POST", "/api/v4/projects", { name, path, namespace_id: namespaceId, topics: [SPACE_TOPIC], visibility: "private", initialize_with_readme: true });
        if (!("answer" in result)) return result;
        const space = spaceOf(await result.answer.json());
        return space ?? { kind: "reader_out_of_date", detail: "Cannot find the project GitLab created." };
      },
      async createBranch(projectPath2, branch, ref) {
        const result = await send("POST", `/api/v4/projects/${encodeProject(projectPath2)}/repository/branches`, { branch, ref });
        return "answer" in result ? null : result;
      }
    };
  }

  // extension-next-2/src/words.ts
  var ZONE = "Europe/Zurich";
  function duration(minutes2) {
    const m = Math.max(0, Math.round(minutes2));
    if (m < 60) return `${m} min`;
    const h = Math.floor(m / 60);
    const rest = m % 60;
    return rest === 0 ? `${h} h` : `${h} h ${rest} min`;
  }
  function timeOfDay(instant) {
    return new Intl.DateTimeFormat("en-GB", { timeZone: ZONE, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(instant));
  }
  function dayAndTime(instant) {
    const day = new Intl.DateTimeFormat("en-GB", { timeZone: ZONE, weekday: "short" }).format(new Date(instant));
    return `${day} ${timeOfDay(instant)}`;
  }
  var firstName = (name) => name.split(/\s+/)[0] ?? name;

  // extension-next-2/src/engine/badge.ts
  var COLOURS = { primary: "#2f5bd3", soon: "#b54708", late: "#b42318", neutral: "#6b7280" };
  var ALERT_FRAME_COUNT = 4;
  function badgeOf(stored, board) {
    const { settings, cache } = stored;
    const quiet = { level: "none", glow: false };
    if (!settings.base || !settings.me || !settings.mode || cache.failure?.kind === "not_signed_in") return { ...quiet, text: "!", colour: COLOURS.neutral, title: "Balto: open to finish setting up" };
    if (board.offUntil) return { ...quiet, text: "", colour: COLOURS.neutral, title: `Balto: you are off until ${dayAndTime(board.offUntil)}` };
    const n = board.waiting.length;
    const late = board.waiting.filter((v) => v.level === "late").length;
    const soon = board.waiting.filter((v) => v.level === "soon").length;
    const myLate = board.mine.filter((v) => v.role === "author" && v.state === "waiting_for_review" && v.level === "late").length;
    const mySoon = board.mine.filter((v) => v.role === "author" && v.state === "waiting_for_review" && v.level === "soon").length;
    const level = board.alert;
    const glow = level === "soon" || level === "late";
    const colour = late > 0 ? COLOURS.late : soon > 0 ? COLOURS.soon : COLOURS.primary;
    const parts = [];
    if (n > 0 && late === 0 && soon === 0) parts.push(n === 1 ? "1 review is waiting on you" : `${n} reviews are waiting on you`);
    else if (n > 0) parts.push(`${n} waiting`);
    if (late > 0) parts.push(`${late} past ${late === 1 ? "its" : "their"} target`);
    if (soon > 0) parts.push(`${soon} due soon`);
    if (myLate > 0) parts.push(`${myLate === 1 ? "1 of your MRs is" : `${myLate} of your MRs are`} past the target`);
    if (mySoon > 0) parts.push(`${mySoon === 1 ? "1 of your MRs is" : `${mySoon} of your MRs are`} due soon`);
    return { text: n > 0 ? String(n) : "", colour, title: parts.length > 0 ? `Balto: ${parts.join(", ")}` : "Balto: nothing is waiting on you", level, glow };
  }
  function iconPaths(glow, frame = 0) {
    return Object.fromEntries([16, 32, 48].map((size) => [String(size), glow ? `/icons/alert-${size}-${frame % ALERT_FRAME_COUNT}.png` : `/icons/icon-${size}.png`]));
  }
  async function applyBadge(chrome2, badge) {
    await chrome2.action.setBadgeText({ text: badge.text });
    await chrome2.action.setBadgeBackgroundColor({ color: badge.colour });
    await chrome2.action.setTitle({ title: badge.title });
    await chrome2.action.setIcon({ path: iconPaths(badge.glow) }).catch(() => void 0);
  }

  // extension-next-2/src/engine/http.ts
  function answerOf(status, headers, body) {
    return { status, header: (name) => headers[name.toLowerCase()] ?? null, json: async () => body };
  }
  async function fromResponse(response) {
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
    return answerOf(response.status, headers, body);
  }
  function createHttp(options) {
    const { chrome: chrome2, base, token } = options;
    const headers = (json) => ({ Accept: "application/json", ...json ? { "Content-Type": "application/json" } : {}, ...token ? { "PRIVATE-TOKEN": token } : {} });
    return {
      async get(path) {
        const response = await options.fetch(`${base}${path}`, { credentials: token ? "omit" : "include", headers: headers(false), cache: "no-store" });
        return fromResponse(response);
      },
      async send(method, path, body) {
        if (token) {
          const response = await options.fetch(`${base}${path}`, { method, credentials: "omit", headers: headers(true), body: JSON.stringify(body) });
          return fromResponse(response);
        }
        const request = { type: "balto:gitlab-write", method, path, body };
        const through = async (tabId) => {
          try {
            const answer2 = await chrome2.tabs.sendMessage(tabId, request);
            if (answer2 && "status" in answer2) return answerOf(answer2.status, answer2.headers, answer2.body);
            if (answer2 && "error" in answer2) throw { kind: "not_allowed", detail: answer2.error };
          } catch (error) {
            if (typeof error === "object" && error !== null && "kind" in error) throw error;
          }
          return null;
        };
        for (const tab of await chrome2.tabs.query({ url: `${base}/*` })) {
          const answer2 = tab.id === void 0 ? null : await through(tab.id);
          if (answer2) return answer2;
        }
        const opened = await chrome2.tabs.create({ url: `${base}/`, active: false });
        try {
          for (let i = 0; i < 40 && opened.id !== void 0; i += 1) {
            await new Promise((resolve) => setTimeout(resolve, 250));
            const answer2 = await through(opened.id);
            if (answer2) return answer2;
          }
        } finally {
          if (opened.id !== void 0) await chrome2.tabs.remove?.(opened.id).catch(() => void 0);
        }
        throw { kind: "needs_gitlab_tab" };
      }
    };
  }

  // extension-next-2/src/teamspace/schemas.ts
  var SchemaError = class extends Error {
  };
  var fail = (at, what) => {
    throw new SchemaError(`${at || "the file"}: ${what}`);
  };
  var TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
  var DATE = /^\d{4}-\d{2}-\d{2}$/;
  var USERNAME = /^[A-Za-z0-9_.-]{1,255}$/;
  var s = {
    string(pattern, max = 200) {
      return {
        describe: { kind: "string" },
        parse(v, at) {
          if (typeof v !== "string" || v.length > max || pattern && !pattern.test(v)) fail(at, "not a valid value");
          return v;
        }
      };
    },
    number(min, max, integer = true) {
      return {
        describe: { kind: "number" },
        parse(v, at) {
          if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max || integer && !Number.isInteger(v)) fail(at, `a number from ${min} to ${max}`);
          return v;
        }
      };
    },
    literal(...values) {
      return {
        describe: { kind: "literal" },
        parse(v, at) {
          if (!values.includes(v)) fail(at, `one of ${values.join(", ")}`);
          return v;
        }
      };
    },
    instant() {
      return {
        describe: { kind: "instant" },
        parse(v, at) {
          if (typeof v !== "string" || Number.isNaN(Date.parse(v))) fail(at, "a moment in ISO 8601");
          return new Date(Date.parse(v)).toISOString();
        }
      };
    },
    nullable(inner) {
      return { describe: { kind: "nullable", item: inner.describe }, parse: (v, at) => v === null ? null : inner.parse(v, at) };
    },
    array(inner, max = 500) {
      return {
        describe: { kind: "array", item: inner.describe },
        parse(v, at) {
          if (!Array.isArray(v) || v.length > max) fail(at, `a list of at most ${max}`);
          return v.map((x, i) => inner.parse(x, `${at}[${i}]`));
        }
      };
    },
    /** A closed object: every field named, every field required unless it is in `optional`. */
    object(fields, optional = []) {
      const describe = { kind: "object", fields: Object.fromEntries(Object.entries(fields).map(([k, c]) => [k, c.describe])) };
      return {
        describe,
        parse(v, at) {
          if (typeof v !== "object" || v === null || Array.isArray(v)) fail(at, "an object");
          const record = v;
          for (const key of Object.keys(record)) if (!(key in fields)) fail(at, `the field "${key}" is not allowed`);
          const out = {};
          for (const [key, check] of Object.entries(fields)) {
            if (!(key in record)) {
              if (optional.includes(key)) continue;
              fail(at, `the field "${key}" is missing`);
            }
            out[key] = check.parse(record[key], at ? `${at}.${key}` : key);
          }
          return out;
        }
      };
    },
    /** A map from a weekday to a value; absent days are not worked. */
    week(inner) {
      const days = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
      return {
        describe: { kind: "week", item: inner.describe },
        parse(v, at) {
          if (typeof v !== "object" || v === null || Array.isArray(v)) fail(at, "the days of the week");
          const out = {};
          for (const [key, value] of Object.entries(v)) {
            if (!days.includes(key)) fail(at, `"${key}" is not a weekday`);
            out[key] = inner.parse(value, `${at}.${key}`);
          }
          return out;
        }
      };
    }
  };
  var PROJECT_PATH = /^[A-Za-z0-9_.\-/]{1,255}$/;
  var AGREEMENT_LIMITS = {
    responseTargetHours: { min: 0.5, max: 40 },
    escalationBufferHours: { min: 0, max: 40 },
    reminderCapPerDay: { min: 1, max: 20 },
    openReviewLimit: { min: 1, max: 50 },
    sparringLimit: { min: 1, max: 10 },
    hintSizeLines: { min: 50, max: 5e3 },
    authorOpenMrLimit: { min: 1, max: 50 }
  };
  var L = AGREEMENT_LIMITS;
  var agreement = s.object({
    version: s.number(1, 1e5),
    publishedAt: s.instant(),
    publishedBy: s.string(USERNAME),
    responseTargetHours: s.number(L.responseTargetHours.min, L.responseTargetHours.max, false),
    escalationBufferHours: s.number(L.escalationBufferHours.min, L.escalationBufferHours.max, false),
    reminderCapPerDay: s.number(L.reminderCapPerDay.min, L.reminderCapPerDay.max),
    openReviewLimit: s.number(L.openReviewLimit.min, L.openReviewLimit.max),
    sparringLimit: s.number(L.sparringLimit.min, L.sparringLimit.max),
    hintSizeLines: s.number(L.hintSizeLines.min, L.hintSizeLines.max),
    digestTime: s.string(TIME),
    preWeekendTime: s.string(TIME),
    urgentLabel: s.string(/^[^\n]{1,60}$/),
    authorOpenMrLimit: s.nullable(s.number(L.authorOpenMrLimit.min, L.authorOpenMrLimit.max)),
    projectTargets: s.array(s.object({ path: s.string(PROJECT_PATH, 255), responseTargetHours: s.number(L.responseTargetHours.min, L.responseTargetHours.max, false) }), 200)
  }, ["authorOpenMrLimit", "projectTargets"]);
  var teamSchema = s.object({
    schema: s.literal(1),
    name: s.string(/^[^\n]{1,80}$/),
    projects: s.array(s.object({ path: s.string(/^[A-Za-z0-9_.\-/]{1,255}$/, 255) }), 200),
    agreement,
    holidays: s.array(s.string(DATE), 100),
    jiraUrl: s.nullable(s.string(/^https?:\/\/[^\s]{1,250}$/, 255))
  });
  var projectPath = s.string(/^[A-Za-z0-9_.\-/]{1,255}$/, 255);
  var memberSchema = s.object({
    schema: s.literal(1),
    workingHours: s.week(s.object({ from: s.string(TIME), to: s.string(TIME) })),
    timeOff: s.array(s.object({ from: s.instant(), to: s.instant() }), 100),
    availability: s.object({ state: s.literal("available", "at_capacity", "away"), until: s.nullable(s.instant()) }),
    generalPartner: s.nullable(s.string(USERNAME)),
    commitments: s.array(s.object({ project: projectPath, iid: s.number(1, 1e9), round: s.number(1, 1e3), by: s.instant(), made: s.instant() }), 200),
    declined: s.array(s.object({ project: projectPath, iid: s.number(1, 1e9), reason: s.literal("wrong_person"), at: s.instant() }), 200)
  });
  function parseFile(check, text2) {
    let json;
    try {
      json = JSON.parse(text2);
    } catch {
      return { ok: false, error: "not JSON" };
    }
    try {
      return { ok: true, value: check.parse(json, "") };
    } catch (error) {
      if (error instanceof SchemaError) return { ok: false, error: error.message };
      throw error;
    }
  }
  var DEFAULT_HOURS = {
    mon: { from: "08:00", to: "17:00" },
    tue: { from: "08:00", to: "17:00" },
    wed: { from: "08:00", to: "17:00" },
    thu: { from: "08:00", to: "17:00" },
    fri: { from: "08:00", to: "17:00" }
  };
  function emptyMemberFile() {
    return { schema: 1, workingHours: { ...DEFAULT_HOURS }, timeOff: [], availability: { state: "available", until: null }, generalPartner: null, commitments: [], declined: [] };
  }
  function defaultAgreement(publishedBy, at) {
    return {
      version: 1,
      publishedAt: at,
      publishedBy,
      responseTargetHours: 4,
      escalationBufferHours: 2,
      reminderCapPerDay: 3,
      openReviewLimit: 5,
      sparringLimit: 2,
      hintSizeLines: 400,
      digestTime: "09:00",
      preWeekendTime: "15:00",
      urgentLabel: "urgent"
    };
  }
  var serialise = (value) => `${JSON.stringify(value, null, 2)}
`;

  // extension-next-2/src/teamspace/space.ts
  var MEMBERS_BRANCH = "members";
  var TEAM_FILE = "team.json";
  var memberPath = (username) => `members/${username}.json`;
  var isAdmin = (member) => (member?.accessLevel ?? 0) >= ACCESS.maintainer;
  var isDeveloper = (member) => member.accessLevel >= ACCESS.developer;
  async function readFile(gitlab, project, path, ref, blobId, previous, parse) {
    if (previous && blobId !== null && previous.blobId === blobId) return previous;
    const file = await gitlab.file(project, path, ref);
    if (isFailure(file)) return file;
    if (file === null) return { value: null, error: null, blobId: null, lastCommitId: null };
    const parsed = parse(file.content);
    return parsed.ok ? { value: parsed.value, error: null, blobId: file.blobId, lastCommitId: file.lastCommitId } : { value: null, error: parsed.error, blobId: file.blobId, lastCommitId: file.lastCommitId };
  }
  async function readSpace(gitlab, ref, previous, now) {
    const same = previous && previous.ref.id === ref.id ? previous : null;
    const [rootTree, memberTree, people2] = await Promise.all([gitlab.tree(ref.path, "", ref.defaultBranch), gitlab.tree(ref.path, "members", MEMBERS_BRANCH), gitlab.projectMembers(ref.path)]);
    if (isFailure(rootTree)) return rootTree;
    if (isFailure(memberTree)) return memberTree;
    if (isFailure(people2)) return people2;
    const teamBlob = rootTree?.find((e) => e.path === TEAM_FILE)?.blobId ?? null;
    const team = teamBlob === null ? { value: null, error: "team.json is missing", blobId: null, lastCommitId: null } : await readFile(gitlab, ref.path, TEAM_FILE, ref.defaultBranch, teamBlob, same?.team, (t) => parseFile(teamSchema, t));
    if (isFailure(team)) return team;
    const blobs = new Map((memberTree ?? []).map((e) => [e.path, e.blobId]));
    const members = [];
    for (const person of [...people2].sort((a, b) => a.username < b.username ? -1 : 1)) {
      const path = memberPath(person.username);
      const blobId = blobs.get(path) ?? null;
      const before = same?.members.find((m) => m.username === person.username)?.file;
      const file = blobId === null ? { value: null, error: null, blobId: null, lastCommitId: null } : await readFile(gitlab, ref.path, path, MEMBERS_BRANCH, blobId, before, (t) => parseFile(memberSchema, t));
      if (isFailure(file)) return file;
      members.push({ username: person.username, name: person.name, id: person.id, avatarUrl: person.avatarUrl, accessLevel: person.accessLevel, file });
    }
    return { ref, team, members, readAt: now };
  }
  async function updateMyFile(gitlab, ref, me, change, now) {
    const path = memberPath(me);
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const current = await gitlab.file(ref.path, path, MEMBERS_BRANCH);
      if (isFailure(current)) return current;
      let base = emptyMemberFile();
      if (current) {
        const parsed = parseFile(memberSchema, current.content);
        if (parsed.ok) base = parsed.value;
      }
      const next = prune(change(base), now);
      const failure = await gitlab.commitFile(ref.path, MEMBERS_BRANCH, path, serialise(next), current?.lastCommitId ?? null, `Balto: ${me} updates their hours and reviews`);
      if (failure === null) return { file: next };
      if (failure.kind !== "conflict") return failure.kind === "refused" ? { kind: "refused", detail: `${failure.detail} Ask an admin for the Developer role in ${ref.name}.` } : failure;
    }
    return { kind: "conflict", detail: "Your file changed twice while saving. Try again." };
  }
  function prune(file, now) {
    const weekAgo = new Date(Date.parse(now) - 7 * 24 * 3600 * 1e3).toISOString();
    return {
      ...file,
      timeOff: file.timeOff.filter((t) => t.to > now),
      commitments: file.commitments.filter((c) => c.by > weekAgo),
      declined: file.declined.filter((d) => d.at > new Date(Date.parse(now) - 30 * 24 * 3600 * 1e3).toISOString()),
      availability: file.availability.state === "away" && file.availability.until !== null && file.availability.until <= now ? { state: "available", until: null } : file.availability
    };
  }
  async function updateTeamFile(gitlab, ref, change, message) {
    const current = await gitlab.file(ref.path, TEAM_FILE, ref.defaultBranch);
    if (isFailure(current)) return current;
    if (!current) return { kind: "refused", detail: "team.json is missing from the team space." };
    const parsed = parseFile(teamSchema, current.content);
    if (!parsed.ok) return { kind: "refused", detail: `team.json cannot be read: ${parsed.error}` };
    const next = change(parsed.value);
    const failure = await gitlab.commitFile(ref.path, ref.defaultBranch, TEAM_FILE, serialise(next), current.lastCommitId, message);
    return failure ?? { file: next };
  }
  async function createSpace(gitlab, input) {
    const project = await gitlab.createProject(input.groupId, input.name, "balto-team");
    if ("kind" in project) {
      if (project.kind === "refused") return { kind: "refused", detail: `GitLab did not let you create a project in this group: ${project.detail} Use an existing project, or ask an Owner of the group.` };
      return project;
    }
    const team = { schema: 1, name: input.name, projects: input.projects.map((path) => ({ path })), agreement: defaultAgreement(input.me, input.now), holidays: [], jiraUrl: null };
    const steps = [
      ["team.json", () => gitlab.commitFile(project.path, project.defaultBranch, TEAM_FILE, serialise(team), null, "Balto: the team space")],
      [`the branch ${MEMBERS_BRANCH}`, () => gitlab.createBranch(project.path, MEMBERS_BRANCH, project.defaultBranch)],
      [`members/${input.me}.json`, () => gitlab.commitFile(project.path, MEMBERS_BRANCH, memberPath(input.me), serialise(emptyMemberFile()), null, `Balto: ${input.me} joins`)]
    ];
    const created = [`the project ${project.path} with the topic balto-team`];
    for (const [what, step] of steps) {
      const failure = await step();
      if (failure) return { kind: failure.kind, detail: `Created ${created.join(", ")}, but not ${what}: ${failure.detail}` };
      created.push(what);
    }
    return { ref: project, created };
  }
  var memberOf = (space, username) => space?.members.find((m) => m.username === username);

  // extension-next-2/src/core/clock/zone.ts
  var BALTO_ZONE = "Europe/Zurich";
  var formatters = /* @__PURE__ */ new Map();
  function formatterFor(zone) {
    let f = formatters.get(zone);
    if (!f) {
      f = new Intl.DateTimeFormat("en-US", {
        timeZone: zone,
        hourCycle: "h23",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit"
      });
      formatters.set(zone, f);
    }
    return f;
  }
  function localParts(zone, utcMs) {
    const out = { y: 0, m: 0, d: 0, hh: 0, mi: 0, ss: 0 };
    for (const part of formatterFor(zone).formatToParts(new Date(utcMs))) {
      const n = Number(part.value);
      if (part.type === "year") out.y = n;
      else if (part.type === "month") out.m = n;
      else if (part.type === "day") out.d = n;
      else if (part.type === "hour") out.hh = n % 24;
      else if (part.type === "minute") out.mi = n;
      else if (part.type === "second") out.ss = n;
    }
    return out;
  }
  function offsetMs(zone, utcMs) {
    const p = localParts(zone, utcMs);
    const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mi, p.ss);
    return asUtc - Math.floor(utcMs / 1e3) * 1e3;
  }
  function localDateOf(zone, utcMs) {
    const p = localParts(zone, utcMs);
    return { y: p.y, m: p.m, d: p.d };
  }
  function localToUtcMs(zone, day, minutesOfDay) {
    const local = Date.UTC(day.y, day.m - 1, day.d, 0, minutesOfDay);
    const first = local - offsetMs(zone, local);
    return local - offsetMs(zone, first);
  }
  function addDays(day, n) {
    const t = new Date(Date.UTC(day.y, day.m - 1, day.d + n));
    return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
  }
  var WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
  function weekdayOf(day) {
    return WEEKDAYS[new Date(Date.UTC(day.y, day.m - 1, day.d)).getUTCDay()] ?? "mon";
  }
  function formatLocalDate(day) {
    const pad = (n, w) => String(n).padStart(w, "0");
    return `${pad(day.y, 4)}-${pad(day.m, 2)}-${pad(day.d, 2)}`;
  }
  function parseLocalTime(time) {
    const match = /^(\d{1,2}):(\d{2})$/.exec(time);
    if (!match) return null;
    const h = Number(match[1]);
    const m = Number(match[2]);
    if (m > 59 || h > 24 || h === 24 && m !== 0) return null;
    return h * 60 + m;
  }

  // extension-next-2/src/core/clock/types.ts
  var DEFAULT_PATTERN = {
    mon: { from: "09:00", to: "17:00" },
    tue: { from: "09:00", to: "17:00" },
    wed: { from: "09:00", to: "17:00" },
    thu: { from: "09:00", to: "17:00" },
    fri: { from: "09:00", to: "17:00" }
  };
  var FAR_FUTURE = "9999-12-31T23:59:59.999Z";

  // extension-next-2/src/core/clock/clock.ts
  var MINUTE = 6e4;
  var HORIZON_DAYS = 3660;
  var WINDOW_HORIZON_DAYS = 370;
  function parseInstant(instant) {
    const ms = Date.parse(instant);
    if (Number.isNaN(ms)) throw new RangeError(`Not an instant: ${instant}`);
    return ms;
  }
  function toInstant(ms) {
    return new Date(ms).toISOString();
  }
  function patternHasWorkingDay(pattern) {
    return Object.values(pattern).some((day) => {
      if (!day) return false;
      return parseLocalTime(day.from) !== null && parseLocalTime(day.to) !== null;
    });
  }
  function mergedTimeOff(hours) {
    const spans = [];
    for (const off of hours.timeOff) {
      const start2 = Date.parse(off.startsAt);
      const end = Date.parse(off.endsAt);
      if (Number.isNaN(start2) || Number.isNaN(end) || end <= start2) continue;
      spans.push({ start: start2, end });
    }
    spans.sort((a, b) => a.start - b.start);
    const merged = [];
    for (const span of spans) {
      const last = merged[merged.length - 1];
      if (last && span.start <= last.end) last.end = Math.max(last.end, span.end);
      else merged.push({ ...span });
    }
    return merged;
  }
  function prepare(hours) {
    const earlier = [...hours.earlierPatterns ?? []].sort((a, b) => a.until < b.until ? -1 : a.until > b.until ? 1 : 0);
    const currentWorks = patternHasWorkingDay(hours.pattern);
    const lastChange = earlier[earlier.length - 1]?.until ?? null;
    return {
      hours,
      timeOff: mergedTimeOff(hours),
      holidays: new Set(hours.teamHolidays),
      earlier,
      workable: currentWorks || earlier.some((e) => patternHasWorkingDay(e.pattern)),
      stopsOn: currentWorks ? null : lastChange
    };
  }
  function patternOn(p, dayKey) {
    for (const entry of p.earlier) if (dayKey < entry.until) return entry.pattern;
    return p.hours.pattern;
  }
  function pastLastWork(p, day) {
    return p.stopsOn !== null && formatLocalDate(day) > p.stopsOn;
  }
  function spansOfDay(p, day) {
    const key = formatLocalDate(day);
    const hoursOfDay = patternOn(p, key)[weekdayOf(day)];
    if (!hoursOfDay || p.holidays.has(key)) return [];
    const from = parseLocalTime(hoursOfDay.from);
    const to = parseLocalTime(hoursOfDay.to);
    if (from === null || to === null) return [];
    const start2 = localToUtcMs(BALTO_ZONE, day, from);
    const end = to > from ? localToUtcMs(BALTO_ZONE, day, to) : localToUtcMs(BALTO_ZONE, addDays(day, 1), to);
    if (end <= start2) return [];
    let spans = [{ start: start2, end }];
    for (const off of p.timeOff) {
      if (off.end <= start2 || off.start >= end) continue;
      const next = [];
      for (const span of spans) {
        if (off.end <= span.start || off.start >= span.end) {
          next.push(span);
          continue;
        }
        if (off.start > span.start) next.push({ start: span.start, end: off.start });
        if (off.end < span.end) next.push({ start: off.end, end: span.end });
      }
      spans = next;
    }
    return spans;
  }
  function firstDayFor(p, ms) {
    return addDays(localDateOf(BALTO_ZONE, ms), -1);
  }
  function minutesBetween(p, from, to) {
    if (!p.workable || to <= from) return 0;
    let total = 0;
    let day = firstDayFor(p, from);
    const lastDay = localDateOf(BALTO_ZONE, to);
    const lastKey = formatLocalDate(lastDay);
    for (; ; ) {
      for (const span of spansOfDay(p, day)) {
        const overlap = Math.min(span.end, to) - Math.max(span.start, from);
        if (overlap > 0) total += overlap;
      }
      if (formatLocalDate(day) >= lastKey) break;
      day = addDays(day, 1);
    }
    return total / MINUTE;
  }
  function isWorking(p, at) {
    if (!p.workable) return false;
    let day = firstDayFor(p, at);
    for (let i = 0; i < 2; i += 1) {
      if (spansOfDay(p, day).some((span) => span.start <= at && at < span.end)) return true;
      day = addDays(day, 1);
    }
    return false;
  }
  function after(p, from, minutes2) {
    if (minutes2 <= 0) return from;
    if (!p.workable) return null;
    let left2 = Math.round(minutes2 * MINUTE);
    let day = firstDayFor(p, from);
    for (let i = 0; i < HORIZON_DAYS; i += 1) {
      for (const span of spansOfDay(p, day)) {
        const start2 = Math.max(span.start, from);
        const length = span.end - start2;
        if (length <= 0) continue;
        if (length >= left2) return start2 + left2;
        left2 -= length;
      }
      if (pastLastWork(p, day)) return null;
      day = addDays(day, 1);
    }
    return null;
  }
  function nextWorkingMoment(p, from) {
    if (!p.workable) return null;
    let day = firstDayFor(p, from);
    for (let i = 0; i < HORIZON_DAYS; i += 1) {
      for (const span of spansOfDay(p, day)) {
        if (span.end > from) return Math.max(span.start, from);
      }
      if (pastLastWork(p, day)) return null;
      day = addDays(day, 1);
    }
    return null;
  }
  function nextReviewWindow(p, from) {
    const windows = p.hours.reviewWindows.map(parseLocalTime).filter((m) => m !== null).sort((a, b) => a - b);
    if (!p.workable || windows.length === 0) return null;
    let day = firstDayFor(p, from);
    for (let i = 0; i < WINDOW_HORIZON_DAYS; i += 1) {
      const spans = [...spansOfDay(p, addDays(day, -1)), ...spansOfDay(p, day)];
      if (spans.length > 0) {
        for (const minutesOfDay of windows) {
          const at = localToUtcMs(BALTO_ZONE, day, minutesOfDay);
          if (at >= from && spans.some((span) => span.start <= at && at < span.end)) return at;
        }
      }
      day = addDays(day, 1);
    }
    return null;
  }
  function createWorkingClock(lookup) {
    const prepared = (member) => prepare(lookup(member));
    return {
      workingMinutesBetween(member, from, to) {
        return minutesBetween(prepared(member), parseInstant(from), parseInstant(to));
      },
      instantAfter(member, from, minutes2) {
        const at = after(prepared(member), parseInstant(from), minutes2);
        return at === null ? FAR_FUTURE : toInstant(at);
      },
      nextDeliveryMoment(member, from, urgent) {
        const p = prepared(member);
        const fromMs = parseInstant(from);
        if (!urgent && p.hours.reviewWindows.length > 0) {
          const window = nextReviewWindow(p, fromMs);
          if (window !== null) return toInstant(window);
        }
        const moment = nextWorkingMoment(p, fromMs);
        return moment === null ? FAR_FUTURE : toInstant(moment);
      },
      isWorkingAt(member, at) {
        return isWorking(prepared(member), parseInstant(at));
      }
    };
  }

  // extension-next-2/src/core/roster/agreement_rules.ts
  var DEFAULT_AGREEMENT = {
    responseTargetMinutes: 4 * 60,
    escalationBufferMinutes: 2 * 60,
    dailyReminderCap: 3,
    sparringTicketLimit: 2,
    sparringHintLines: 400,
    openReviewLimit: 5,
    authorOpenMrLimit: null,
    digestTime: "09:00",
    preWeekendCheckTime: "14:00",
    projectResponseTargets: []
  };
  var WORKING_WEEK_MINUTES = 5 * 8 * 60;
  function nobodyEligible(values) {
    if (values.openReviewLimit === 0) {
      return { field: "openReviewLimit", message: "With at most 0 open reviews per person, nobody can be assigned." };
    }
    return null;
  }
  var text = (value) => value === null || value === void 0 ? null : String(value);
  function agreementChanges(before, after2) {
    const fields = ["responseTargetMinutes", "escalationBufferMinutes", "dailyReminderCap", "sparringTicketLimit", "sparringHintLines", "openReviewLimit", "authorOpenMrLimit", "digestTime", "preWeekendCheckTime"];
    const changes = [];
    for (const field of fields) {
      if (before[field] !== after2[field]) changes.push({ field, projectId: null, from: text(before[field]), to: text(after2[field]) });
    }
    const was = new Map(before.projectResponseTargets.map((t) => [t.projectId, t.responseTargetMinutes]));
    const is = new Map(after2.projectResponseTargets.map((t) => [t.projectId, t.responseTargetMinutes]));
    for (const projectId of [.../* @__PURE__ */ new Set([...was.keys(), ...is.keys()])].sort()) {
      if (was.get(projectId) !== is.get(projectId)) changes.push({ field: "projectResponseTarget", projectId, from: text(was.get(projectId)), to: text(is.get(projectId)) });
    }
    return changes;
  }
  function agreementAt(versions, requestedAt) {
    if (requestedAt === null) return null;
    let found = null;
    for (const v of versions) {
      if (v.publishedAt <= requestedAt && (found === null || v.version > found.version)) found = v;
    }
    return found;
  }
  function responseTargetFor(values, projectId) {
    return values.projectResponseTargets.find((t) => t.projectId === projectId)?.responseTargetMinutes ?? values.responseTargetMinutes;
  }

  // extension-next-2/src/engine/model.ts
  var DEFAULT_PREFS = { reviews: true, myMrs: true, digest: true, weekend: true, sound: true, keep: false };
  var DEFAULT_OWN = { responseTargetHours: 4, escalationBufferHours: 2, reminderCapPerDay: 3, digestTime: "09:00", preWeekendTime: "15:00", urgentLabel: "urgent" };
  var NO_SETTINGS = { base: null, token: null, me: null, mode: null, space: null, notifications: true, prefs: DEFAULT_PREFS, theme: "system", own: null, iconOpens: "panel", jiraUrl: null, claudeTab: false };
  var EMPTY_CACHE = { mrs: {}, mine: [], team: [], firstSeen: {}, readAt: null, teamReadAt: null, failure: null, unreachableSince: null, gitlabVersion: null, space: null, spaceFailure: null, watchingSince: null, teamWatchingSince: null, archived: {}, threads: {} };
  var EMPTY_LOG = { done: {}, onScreen: {}, inbox: [], digestDay: null, weekendDay: null, snoozes: {}, dismissed: {}, returned: {}, session: null, lastFailure: null, comments: {} };
  var allViews = (b) => [...b.waiting, ...b.mine, ...b.needsReviewer, ...b.team, ...b.snoozed, ...b.dismissed];

  // extension-next-2/src/engine/agreement.ts
  var minutes = (hours) => Math.round(hours * 60);
  function agreementValues(agreement2, own = null) {
    if (agreement2) {
      return {
        ...DEFAULT_AGREEMENT,
        responseTargetMinutes: minutes(agreement2.responseTargetHours),
        escalationBufferMinutes: minutes(agreement2.escalationBufferHours),
        dailyReminderCap: agreement2.reminderCapPerDay,
        sparringTicketLimit: agreement2.sparringLimit,
        sparringHintLines: agreement2.hintSizeLines,
        openReviewLimit: agreement2.openReviewLimit,
        authorOpenMrLimit: agreement2.authorOpenMrLimit ?? null,
        digestTime: agreement2.digestTime,
        preWeekendCheckTime: agreement2.preWeekendTime,
        projectResponseTargets: (agreement2.projectTargets ?? []).map((t) => ({ projectId: t.path, responseTargetMinutes: minutes(t.responseTargetHours) }))
      };
    }
    const o = own ?? DEFAULT_OWN;
    return {
      ...DEFAULT_AGREEMENT,
      responseTargetMinutes: minutes(o.responseTargetHours),
      escalationBufferMinutes: minutes(o.escalationBufferHours),
      dailyReminderCap: o.reminderCapPerDay,
      digestTime: o.digestTime,
      preWeekendCheckTime: o.preWeekendTime
    };
  }
  var urgentLabelOf = (agreement2, own) => agreement2?.urgentLabel ?? own?.urgentLabel ?? DEFAULT_OWN.urgentLabel;
  var LABELS = {
    responseTargetHours: "The response target",
    escalationBufferHours: "The escalation buffer",
    reminderCapPerDay: "The reminder cap",
    openReviewLimit: "The limit on open reviews per person",
    sparringLimit: "The number of tickets for one sparring partner",
    hintSizeLines: "The size above which a sparring partner is suggested",
    authorOpenMrLimit: "The limit on open MRs per author"
  };
  var WHOLE = ["reminderCapPerDay", "openReviewLimit", "sparringLimit", "hintSizeLines", "authorOpenMrLimit"];
  function outOfRange(field, value) {
    const { min, max } = AGREEMENT_LIMITS[field];
    if (Number.isFinite(value) && value >= min && value <= max && (!WHOLE.includes(field) || Number.isInteger(value))) return null;
    if (field === "responseTargetHours") return { field, message: `The response target must be more than 0 and at most ${max} working hours.` };
    if (field === "escalationBufferHours") return { field, message: `The escalation buffer must be at most one week: ${max} working hours.` };
    return { field, message: `${LABELS[field]} must be a whole number from ${min} to ${max}.` };
  }
  function badTime(field, value) {
    return /^\d{2}:\d{2}$/.test(value) && parseLocalTime(value) !== null ? null : { field, message: "Enter a time of day, for example 09:00." };
  }
  function badLabel(value) {
    return /^[^\n]{1,60}$/.test(value.trim()) ? null : { field: "urgentLabel", message: "The urgent label is the name of a GitLab label: 1 to 60 characters." };
  }
  function checkAgreement(input) {
    const nobody = nobodyEligible(agreementValues({ ...input }));
    if (nobody) return nobody;
    const numbers = [
      ["responseTargetHours", input.responseTargetHours],
      ["escalationBufferHours", input.escalationBufferHours],
      ["reminderCapPerDay", input.reminderCapPerDay],
      ["sparringLimit", input.sparringLimit],
      ["hintSizeLines", input.hintSizeLines],
      ["openReviewLimit", input.openReviewLimit]
    ];
    if (input.authorOpenMrLimit !== null) numbers.push(["authorOpenMrLimit", input.authorOpenMrLimit]);
    for (const [field, value] of numbers) {
      const refusal = outOfRange(field, value);
      if (refusal) return refusal;
    }
    for (const target of input.projectTargets) {
      if (outOfRange("responseTargetHours", target.responseTargetHours)) return { field: "projectTargets", message: `${target.path}: the response target must be more than 0 and at most ${AGREEMENT_LIMITS.responseTargetHours.max} working hours.` };
    }
    return badTime("digestTime", input.digestTime) ?? badTime("preWeekendTime", input.preWeekendTime) ?? badLabel(input.urgentLabel);
  }
  function checkOwn(own) {
    for (const field of ["responseTargetHours", "escalationBufferHours", "reminderCapPerDay"]) {
      const refusal = outOfRange(field, own[field]);
      if (refusal) return refusal;
    }
    return badTime("digestTime", own.digestTime) ?? badTime("preWeekendTime", own.preWeekendTime) ?? badLabel(own.urgentLabel);
  }
  function normalisedInput(input) {
    const byPath = new Map(input.projectTargets.map((t) => [t.path, t.responseTargetHours]));
    return {
      ...input,
      urgentLabel: input.urgentLabel.trim(),
      projectTargets: [...byPath.entries()].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([path, responseTargetHours]) => ({ path, responseTargetHours }))
    };
  }
  var CHANGE_LABEL = {
    responseTargetMinutes: "Response target",
    escalationBufferMinutes: "Escalation buffer",
    dailyReminderCap: "Reminder cap",
    sparringTicketLimit: "Sparring partner on at most",
    sparringHintLines: "Suggest a sparring partner above",
    openReviewLimit: "Open reviews per person, at most",
    authorOpenMrLimit: "Open MRs awaiting review per author, at most",
    digestTime: "Daily digest",
    preWeekendCheckTime: "List before the weekend",
    projectResponseTarget: "response target"
  };
  function valueWords(field, value) {
    if (value === null) return field === "projectResponseTarget" ? "the team target" : "off";
    if (field === "responseTargetMinutes" || field === "escalationBufferMinutes" || field === "projectResponseTarget") return duration(Number(value));
    if (field === "dailyReminderCap") return `${value} a day`;
    if (field === "sparringTicketLimit") return `${value} ${value === "1" ? "ticket" : "tickets"}`;
    if (field === "sparringHintLines") return `${value} lines`;
    return value;
  }
  function changeWords(change) {
    const label = change.field === "projectResponseTarget" ? `${change.projectId ?? "A project"}: ${CHANGE_LABEL[change.field]}` : CHANGE_LABEL[change.field];
    return `${label} ${valueWords(change.field, change.from)} \u2192 ${valueWords(change.field, change.to)}`;
  }
  function changesBetween(before, after2) {
    const words = agreementChanges(agreementValues(before), agreementValues(after2)).map(changeWords);
    if (before.urgentLabel !== after2.urgentLabel) words.push(`Urgent label "${before.urgentLabel}" \u2192 "${after2.urgentLabel}"`);
    return words;
  }
  var HISTORY_COMMITS = 20;
  async function agreementHistory(gitlab, space) {
    const commits = await gitlab.fileCommits(space.path, "team.json", space.defaultBranch);
    if (isFailure(commits)) return commits;
    const versions = [];
    for (const commit of commits.slice(0, HISTORY_COMMITS)) {
      const file = await gitlab.file(space.path, "team.json", commit.id);
      if (isFailure(file)) return file;
      if (!file) continue;
      const parsed = parseFile(teamSchema, file.content);
      if (!parsed.ok || versions.some((v) => v.version === parsed.value.agreement.version)) continue;
      versions.push(parsed.value.agreement);
    }
    versions.sort((a, b) => b.version - a.version);
    return versions.map((v, i) => {
      const older = versions[i + 1];
      return { version: v.version, publishedAt: v.publishedAt, publishedBy: v.publishedBy, changes: older ? changesBetween(older, v) : [], first: !older && v.version === 1 };
    });
  }

  // extension-next-2/src/core/assignment/choose_reviewers.ts
  var compareText = (a, b) => a < b ? -1 : a > b ? 1 : 0;
  function compareLastAssigned(a, b) {
    if (a.lastAssignedAt === b.lastAssignedAt) return 0;
    if (a.lastAssignedAt === null) return -1;
    if (b.lastAssignedAt === null) return 1;
    return Date.parse(a.lastAssignedAt) - Date.parse(b.lastAssignedAt);
  }
  function barred(candidate, mr) {
    if (!candidate.gitlabUsernameKnown) return "username_unknown";
    if (candidate.flaggedCannotApprove) return "cannot_approve";
    if (mr.accountableHuman?.memberId === candidate.member) return "author";
    if (mr.excluded?.includes(candidate.member)) return "excluded";
    return null;
  }
  function ineligibleBecause(candidate, mr, rules) {
    const never = barred(candidate, mr);
    if (never) return never;
    if (candidate.offUntil !== null) return "off";
    if (candidate.workingMinutesBeforeNextTimeOff < rules.responseTargetMinutes) return "time_off_soon";
    if (candidate.atCapacity) return "at_capacity";
    if (candidate.openReviews >= rules.openReviewLimit) return "open_review_limit";
    return null;
  }
  function nextDeveloper(candidates, mr, rules) {
    const eligible = candidates.filter((c) => ineligibleBecause(c, mr, rules) === null);
    eligible.sort(
      (a, b) => a.assignedToday - b.assignedToday || a.assignedLastFiveWorkingDays - b.assignedLastFiveWorkingDays || Number(b.workingNow) - Number(a.workingNow) || compareLastAssigned(a, b) || compareText(a.member, b.member)
    );
    return eligible[0] ?? null;
  }
  var explain = (c) => ({ member: c.member, assignedToday: c.assignedToday, assignedLastFiveWorkingDays: c.assignedLastFiveWorkingDays });
  function chosen(route, people2) {
    return { reviewers: people2.map((c) => c.member), route, picks: people2.map(explain) };
  }
  function chooseReviewers(mr, plan, candidates, agreement2, now) {
    if (mr.reviewers.length > 0) {
      const members = mr.reviewers.flatMap((r) => r.person.memberId === null ? [] : [r.person.memberId]);
      const known = new Map(candidates.map((c) => [c.member, c]));
      return { reviewers: members, route: "chosen_by_author", picks: members.flatMap((m) => known.has(m) ? [explain(known.get(m))] : []) };
    }
    if (plan?.mode === "sparring") {
      const accepted = new Set(plan.members.filter((m) => m.accepted).map((m) => m.member));
      const backBy = Date.parse(now) + agreement2.responseTargetMinutes * 6e4;
      const available = candidates.filter((c) => accepted.has(c.member) && barred(c, mr) === null && (c.offUntil === null || Date.parse(c.offUntil) <= backBy)).sort((a, b) => a.openReviewsOnThisTicket - b.openReviewsOnThisTicket || compareLastAssigned(a, b) || compareText(a.member, b.member));
      if (plan.everyPartnerReviews && available.length > 0) return chosen("sparring_partner", [...available].sort((a, b) => compareText(a.member, b.member)));
      const partner = available[0];
      if (partner) return chosen("sparring_partner", [partner]);
    }
    if (plan?.mode === "pool") {
      const inPool = new Set(plan.members.map((m) => m.member));
      const next2 = nextDeveloper(candidates.filter((c) => inPool.has(c.member)), mr, agreement2);
      if (next2) return chosen("pool", [next2]);
    }
    const next = nextDeveloper(candidates, mr, agreement2);
    if (!next) return null;
    return chosen(plan?.mode === "sparring" || plan?.mode === "pool" ? "stand_in" : "anyone", [next]);
  }

  // extension-next-2/src/core/calendar/days.ts
  function localDateOfInstant(instant) {
    return formatLocalDate(localDateOf(BALTO_ZONE, Date.parse(instant)));
  }

  // extension-next-2/src/core/escalation/mr.ts
  function commitmentOf(mr, memberId) {
    return (mr.commitments ?? []).find((c) => c.memberId === memberId && c.round === mr.round) ?? null;
  }
  function reviewRequestedAt(mr) {
    return mr.timeline.find((i) => i.state === "needs_reviewer" || i.state === "waiting_for_review")?.startedAt ?? null;
  }
  function responseTargetOf(mr, agreements) {
    const agreement2 = agreementAt(agreements, reviewRequestedAt(mr));
    return agreement2 ? responseTargetFor(agreement2.values, mr.projectId) : null;
  }

  // extension-next-2/src/core/escalation/ladder.ts
  var AUTHOR_REMINDER_MINUTES = 24 * 60;
  var DAY_MS = 24 * 60 * 60 * 1e3;
  var later = (a, b) => a > b ? a : b;
  function planReminders(mr, input) {
    const current = mr.timeline[mr.timeline.length - 1];
    if (!mr.open || mr.draft || !current || current.endedAt !== null) return [];
    const clock = createWorkingClock(input.hours);
    const start2 = current.startedAt;
    const anchor = Date.parse(start2);
    const author2 = mr.accountable?.memberId ?? null;
    const planned = [];
    const add = (step, recipient, dueAt, key, urgent = false) => planned.push({ key, step, recipient, dueAt, urgent });
    for (const handOff of mr.handOffs ?? []) {
      if (author2 !== null && handOff.reason === "away") add("away_reassigned", author2, handOff.at, `away_reassigned_${author2}_${Date.parse(handOff.at)}`);
    }
    if (mr.state === "waiting_for_review" && mr.holder?.kind === "reviewers") {
      const reviewers = mr.holder.people.flatMap((p) => p.memberId === null ? [] : [p.memberId]);
      const target = responseTargetOf(mr, input.agreements);
      const buffer = agreementAt(input.agreements, reviewRequestedAt(mr))?.values.escalationBufferMinutes ?? 0;
      let offerAt = null;
      let offerKey = `reassign_offer_${author2}_${anchor}`;
      let awayFrom = null;
      for (const reviewer of reviewers) {
        const own = [];
        const mine = (step, dueAt, at = anchor, urgent = false) => own.push({ key: `${step}_${reviewer}_${at}`, step, recipient: reviewer, dueAt, urgent });
        if (mr.urgent) mine("urgent", later(mr.urgent.at, start2), anchor, true);
        else if (!(mr.assigned ?? []).some((a) => a.memberId === reviewer && a.cause === "taken")) mine("assigned", start2);
        const promise = commitmentOf(mr, reviewer);
        if (promise) {
          mine("commitment_missed", promise.promisedFor, Date.parse(promise.promisedFor));
          offerAt = later(offerAt ?? promise.promisedFor, promise.promisedFor);
          offerKey = `reassign_offer_${author2}_${anchor}_c${Date.parse(promise.promisedFor)}`;
        } else if (target !== null) {
          mine("target_missed", clock.instantAfter(reviewer, start2, target));
          const past = clock.instantAfter(reviewer, start2, target + buffer);
          offerAt = later(offerAt ?? past, past);
        }
        for (const nudge of mr.nudges ?? []) {
          if (nudge.at >= start2) mine("nudged", nudge.at, Date.parse(nudge.at));
        }
        const off = input.hours(reviewer).timeOff.filter((t) => t.startsAt > start2).sort((a, b) => a.startsAt < b.startsAt ? -1 : 1)[0];
        if (off) {
          mine("holder_away", off.startsAt, Date.parse(off.startsAt));
          awayFrom = awayFrom === null || off.startsAt < awayFrom ? off.startsAt : awayFrom;
        }
        planned.push(...own.filter((p) => p.step === "holder_away" || !off || p.dueAt < off.startsAt));
      }
      if (author2 !== null && offerAt !== null && (awayFrom === null || offerAt < awayFrom)) add("reassign_offer", author2, offerAt, offerKey);
    } else if (author2 !== null && mr.state === "with_author") {
      const from = mr.lastActivityAt ? later(mr.lastActivityAt, start2) : start2;
      add("author_idle", author2, clock.instantAfter(author2, from, AUTHOR_REMINDER_MINUTES), `author_idle_${author2}_${anchor}`);
    } else if (author2 !== null && mr.state === "ready_to_merge") {
      add("unmerged", author2, clock.instantAfter(author2, start2, AUTHOR_REMINDER_MINUTES), `unmerged_${author2}_${anchor}`);
    }
    const earliest = new Date(Date.parse(input.since) - DAY_MS).toISOString();
    return planned.filter((p) => p.dueAt !== FAR_FUTURE && p.dueAt >= earliest);
  }

  // extension-next-2/src/core/timeline/derive_state.ts
  function author(mr) {
    return mr.accountableHuman ? { kind: "author", person: mr.accountableHuman } : { kind: "nobody" };
  }
  function deriveState(mr) {
    const ai = mr.aiChecksEnabled && !mr.urgent;
    if (mr.status === "merged" && mr.lane === "low" && mr.verification?.open) {
      const verifier = mr.verification.verifier;
      return {
        state: "awaiting_verification",
        holder: verifier ? { kind: "reviewers", people: [verifier] } : { kind: "nobody" }
      };
    }
    if (mr.status === "merged") return { state: "merged", holder: { kind: "none" } };
    if (mr.status === "closed") return { state: "closed", holder: { kind: "none" } };
    if (mr.draft) return { state: "draft", holder: author(mr) };
    if (mr.pipeline === "running" || ai && mr.aiReviewRunning) {
      return { state: "automated_checks", holder: { kind: "automation" } };
    }
    if (mr.pipeline === "failed" || mr.hasConflicts || ai && (mr.aiFindingsOpen > 0 || !mr.hasEvidenceBlock)) {
      return { state: "with_author", holder: author(mr) };
    }
    if (mr.lane === "low") return { state: "ready_to_merge", holder: author(mr) };
    if (mr.reviewers.length === 0) return { state: "needs_reviewer", holder: { kind: "nobody" } };
    if (mr.reviewers.some((r) => r.passedToAuthor)) return { state: "with_author", holder: author(mr) };
    const allGiven = mr.approvalsStillRequired === null ? mr.reviewers.every((r) => r.approved) : mr.approvalsStillRequired <= 0;
    if (allGiven) return { state: "ready_to_merge", holder: author(mr) };
    const pending = mr.reviewers.filter((r) => !r.approved).map((r) => r.person);
    return {
      state: "waiting_for_review",
      // GitLab still asks for an approval that no named reviewer can give: nobody holds the MR.
      holder: pending.length > 0 ? { kind: "reviewers", people: pending } : { kind: "nobody" }
    };
  }

  // extension-next-2/src/core/timeline/snapshot.ts
  var userKey = (username) => username.toLowerCase();
  function newModel(context, status, draft) {
    return {
      context,
      status,
      draft,
      gitlabReviewers: [],
      review: /* @__PURE__ */ new Map(),
      approvers: /* @__PURE__ */ new Map(),
      baltoReviewers: [],
      baltoNamedLast: false,
      urgent: false,
      round: 1,
      responses: [],
      commitments: [],
      handOffs: []
    };
  }
  function accountableHuman(model, env) {
    const { author: author2, assignees } = model.context;
    if (!author2.isBot) return env.resolve(author2);
    const assignee = assignees.find((a) => !a.isBot);
    return assignee ? env.resolve(assignee) : null;
  }
  var individuals = (users) => users.filter((u) => !u.isBot).map((u) => userKey(u.username)).sort();
  function namedReviewers(model, env) {
    const fromGitLab = model.gitlabReviewers.filter((u) => !u.isBot).map((u) => env.resolve(u));
    const fromBalto = model.baltoReviewers.map((id) => env.memberPerson(id));
    if (model.baltoNamedLast) return fromBalto;
    return fromGitLab.length > 0 ? fromGitLab : fromBalto;
  }
  function isNamed(model, env, username) {
    const key = userKey(username);
    return namedReviewers(model, env).find((p) => userKey(p.gitlabUsername) === key) ?? null;
  }
  function info(model, username) {
    const key = userKey(username);
    let entry = model.review.get(key);
    if (!entry) {
      entry = { state: model.approvers.has(key) ? "approved" : "unreviewed", passedToAuthor: false };
      model.review.set(key, entry);
    }
    return entry;
  }
  function handBack(model, env, seenInGitLab) {
    const waiting = namedReviewers(model, env).some((p) => model.review.get(userKey(p.gitlabUsername))?.passedToAuthor);
    if (!waiting) return;
    for (const entry of model.review.values()) {
      if (!entry.passedToAuthor) continue;
      entry.passedToAuthor = false;
      if (seenInGitLab) entry.state = "unreviewed";
    }
    model.round += 1;
  }
  function respond(model, env, at, username) {
    const person = isNamed(model, env, username);
    if (person) model.responses.push({ at, person });
  }
  function approve(model, env, at, user) {
    const key = userKey(user.username);
    if (!model.approvers.has(key)) model.approvers.set(key, { user, at });
    const entry = info(model, user.username);
    entry.state = "approved";
    entry.passedToAuthor = false;
    respond(model, env, at, user.username);
  }
  function removeApproval(model, user) {
    const key = userKey(user.username);
    model.approvers.delete(key);
    const entry = model.review.get(key);
    if (entry && entry.state === "approved") entry.state = "unreviewed";
  }
  function answered(model, env, at, user, state) {
    if (!isNamed(model, env, user.username)) return;
    if (state === "reviewed" && model.approvers.has(userKey(user.username))) return;
    const entry = info(model, user.username);
    entry.state = state;
    entry.passedToAuthor = true;
    respond(model, env, at, user.username);
  }
  function applyMutation(model, env, at, mutation) {
    switch (mutation.type) {
      case "context":
        model.context = mutation.context;
        return;
      case "reviewers": {
        const now = individuals(mutation.users);
        if (now.length > 0 && now.join("\n") !== individuals(model.gitlabReviewers).join("\n")) model.baltoNamedLast = false;
        model.gitlabReviewers = mutation.users;
        return;
      }
      case "status":
        model.status = mutation.value;
        return;
      case "draft":
        model.draft = mutation.value;
        return;
      case "approval":
        if (mutation.value) approve(model, env, at, mutation.user);
        else removeApproval(model, mutation.user);
        return;
      case "reviewer_state": {
        const entry = info(model, mutation.user.username);
        const before = entry.state;
        if (before === mutation.state) return;
        if (mutation.state === "unreviewed" && entry.passedToAuthor) handBack(model, env, true);
        entry.state = mutation.state;
        if (mutation.state === "reviewed" || mutation.state === "requested_changes") {
          answered(model, env, at, mutation.user, mutation.state);
        }
        return;
      }
      case "action": {
        const action = mutation.action;
        const when = new Date(at).toISOString();
        const responded = (memberId) => {
          const person = namedReviewers(model, env).find((p) => p.memberId === memberId);
          if (person) model.responses.push({ at, person });
        };
        switch (action.type) {
          case "hand_back":
            handBack(model, env, false);
            return;
          case "assign_reviewer":
            model.baltoReviewers = [action.reviewer, ...action.others ?? []];
            model.baltoNamedLast = true;
            return;
          case "mark_urgent":
            model.urgent = true;
            return;
          case "commit":
            responded(action.reviewer);
            model.commitments.push({ memberId: action.reviewer, promisedFor: action.promisedFor, round: model.round, at: when });
            return;
          case "hand_off": {
            responded(action.from);
            const others = namedReviewers(model, env).flatMap((p) => p.memberId !== null && p.memberId !== action.from ? [p.memberId] : []);
            model.baltoReviewers = action.to === null || others.includes(action.to) ? others : [...others, action.to];
            model.baltoNamedLast = true;
            model.handOffs.push({ from: action.from, to: action.to, reason: action.reason, at: when });
            return;
          }
          case "snooze":
          case "nudge":
            return;
        }
        return;
      }
      case "activity":
        switch (mutation.kind) {
          case "marked_ready":
            model.draft = false;
            return;
          case "marked_draft":
            model.draft = true;
            return;
          case "merged":
            model.status = "merged";
            return;
          case "closed":
            model.status = "closed";
            return;
          case "reopened":
            model.status = "opened";
            return;
          case "review_requested":
            handBack(model, env, true);
            return;
          case "review_submitted":
            answered(model, env, at, mutation.actor, "reviewed");
            return;
          case "changes_requested":
            answered(model, env, at, mutation.actor, "requested_changes");
            return;
          case "approved":
            approve(model, env, at, mutation.actor);
            return;
          case "approval_removed":
            removeApproval(model, mutation.actor);
            return;
          case "pushed":
          case "commented":
            return;
        }
    }
  }
  function toSnapshot(model, env) {
    const reviewers = namedReviewers(model, env).map((person) => {
      const key = userKey(person.gitlabUsername);
      const entry = model.review.get(key);
      const approved = model.approvers.has(key);
      return {
        person,
        reviewState: approved ? "approved" : entry?.state ?? "unreviewed",
        approved,
        passedToAuthor: entry?.passedToAuthor ?? false
      };
    });
    const total = model.context.approvalsTotal;
    return {
      status: model.status,
      draft: model.draft,
      lane: env.lane,
      // The replay input carries no verification yet (Phase 3), so row 1 never matches in a replay.
      verification: null,
      accountableHuman: accountableHuman(model, env),
      pipeline: model.context.pipeline,
      hasConflicts: model.context.hasConflicts,
      aiChecksEnabled: env.aiChecksEnabled,
      urgent: model.urgent,
      // An observation does not say whether the AI review is still running (Phase 2).
      aiReviewRunning: false,
      aiFindingsOpen: model.context.aiFindingsOpen,
      hasEvidenceBlock: model.context.hasEvidenceBlock,
      reviewers,
      approvalsStillRequired: total === null ? null : Math.max(0, total - model.approvers.size)
    };
  }

  // extension-next-2/src/core/timeline/build_timeline.ts
  var OUTSIDE_TEAM_HOURS = {
    pattern: DEFAULT_PATTERN,
    timeOff: [],
    teamHolidays: [],
    reviewWindows: []
  };
  var RANK = { context: 0, reviewers: 1, status: 2, activity: 3, approval: 4, reviewer_state: 5, action: 6 };
  var iso = (ms) => new Date(ms).toISOString();
  function compareText2(a, b) {
    return a < b ? -1 : a > b ? 1 : 0;
  }
  function holderKey(holder) {
    const person = (p) => p.memberId ?? `@${userKey(p.gitlabUsername)}`;
    switch (holder.kind) {
      case "author":
        return `author:${person(holder.person)}`;
      case "reviewers":
        return `reviewers:${holder.people.map(person).join(",")}`;
      default:
        return holder.kind;
    }
  }
  function activityOf(observation) {
    const list = [];
    for (const entry of observation.activity) {
      const at = Date.parse(entry.at);
      if (!Number.isNaN(at)) list.push({ at, kind: entry.kind, actor: entry.actor });
    }
    return list.sort(
      (a, b) => a.at - b.at || compareText2(a.kind, b.kind) || compareText2(userKey(a.actor.username), userKey(b.actor.username))
    );
  }
  function contextOf(observation, previousTotal) {
    const given = observation.approvedBy.length;
    const left2 = observation.approvalsStillRequired;
    let approvalsTotal;
    if (left2 === null) approvalsTotal = null;
    else if (left2 > 0) approvalsTotal = given + left2;
    else if (previousTotal !== null && previousTotal <= Math.max(1, given)) approvalsTotal = previousTotal;
    else approvalsTotal = Math.max(1, given);
    return {
      author: observation.author,
      assignees: observation.assignees,
      pipeline: observation.pipeline,
      hasConflicts: observation.hasConflicts,
      aiFindingsOpen: observation.aiFindings?.open ?? 0,
      hasEvidenceBlock: observation.hasEvidenceBlock,
      approvalsTotal
    };
  }
  function appliedObservations(events) {
    const timed = events.map((event) => ({
      event,
      receivedAt: Date.parse(event.receivedAt),
      updatedAt: Date.parse(event.observation.gitlabUpdatedAt)
    })).filter((o) => !Number.isNaN(o.receivedAt)).sort((a, b) => a.receivedAt - b.receivedAt || a.updatedAt - b.updatedAt || compareText2(a.event.id, b.event.id));
    const applied = [];
    let newest = Number.NEGATIVE_INFINITY;
    for (const o of timed) {
      const updatedAt = Number.isNaN(o.updatedAt) ? newest : o.updatedAt;
      if (updatedAt < newest) continue;
      newest = updatedAt;
      applied.push(o);
    }
    return applied;
  }
  function buildTimeline(input) {
    const excluded = new Set(input.excludedEventIds ?? []);
    const seenIds = /* @__PURE__ */ new Set();
    const observationEvents = [];
    const actionEvents = [];
    for (const event of input.events) {
      if (excluded.has(event.id) || seenIds.has(event.id)) continue;
      seenIds.add(event.id);
      if (event.kind === "observation") observationEvents.push(event);
      else actionEvents.push(event);
    }
    const observations = appliedObservations(observationEvents);
    const first = observations[0];
    if (!first) {
      return {
        state: "draft",
        holder: { kind: "none" },
        round: 1,
        intervals: [],
        accountableHuman: null,
        agentAuthored: false,
        authorOutsideTeam: false,
        namedReviewers: [],
        reviewStarted: [],
        answeredBy: [],
        commitments: [],
        handOffs: [],
        latest: null,
        firstResponseMinutes: null,
        timeInReviewMinutes: 0
      };
    }
    const memberByUsername = /* @__PURE__ */ new Map();
    const usernameByMember = /* @__PURE__ */ new Map();
    const nameByMember = /* @__PURE__ */ new Map();
    for (const member of input.members) {
      if (member.name) nameByMember.set(member.id, member.name);
      if (member.gitlabUsername === null) continue;
      memberByUsername.set(userKey(member.gitlabUsername), member.id);
      usernameByMember.set(member.id, member.gitlabUsername);
    }
    const directory = /* @__PURE__ */ new Map();
    const remember = (user) => directory.set(userKey(user.username), user);
    for (const { event } of observations) {
      const o = event.observation;
      remember(o.author);
      o.assignees.forEach(remember);
      o.approvedBy.forEach(remember);
      o.reviewers.forEach((r) => remember(r.user));
      o.activity.forEach((a) => remember(a.actor));
    }
    const env = {
      lane: input.lane ?? "standard",
      aiChecksEnabled: input.aiChecksEnabled ?? false,
      resolve: (user) => ({
        memberId: memberByUsername.get(userKey(user.username)) ?? null,
        gitlabUsername: user.username,
        name: user.name
      }),
      memberPerson: (memberId) => {
        const username = usernameByMember.get(memberId) ?? "";
        const known = directory.get(userKey(username));
        return { memberId, gitlabUsername: known?.username ?? username, name: known?.name ?? nameByMember.get(memberId) ?? "" };
      }
    };
    const everything = observations.flatMap((o) => activityOf(o.event.observation)).sort((a, b) => a.at - b.at);
    const firstDraftStep = everything.find((a) => a.kind === "marked_ready" || a.kind === "marked_draft");
    const firstStatusStep = everything.find((a) => a.kind === "merged" || a.kind === "closed" || a.kind === "reopened");
    const initialDraft = firstDraftStep ? firstDraftStep.kind === "marked_ready" : first.event.observation.draft;
    const initialStatus = firstStatusStep?.kind === "reopened" ? "closed" : "opened";
    const initialContext = contextOf(first.event.observation, null);
    const base = () => newModel(initialContext, initialStatus, initialDraft);
    const steps = [];
    const stepKeys = /* @__PURE__ */ new Set();
    const addStep = (at, mutation, key) => {
      const rank = RANK[mutation.type === "draft" ? "status" : mutation.type];
      const id = `${at}|${rank}|${mutation.type}|${key}`;
      if (stepKeys.has(id)) return;
      stepKeys.add(id);
      steps.push({ at, rank, key, seq: steps.length, mutation });
    };
    const sorted = () => [...steps].sort((a, b) => a.at - b.at || a.rank - b.rank || compareText2(a.key, b.key) || a.seq - b.seq);
    const fold = () => {
      const model2 = base();
      for (const step of sorted()) applyMutation(model2, env, step.at, step.mutation);
      return model2;
    };
    for (const action of [...actionEvents].sort((a, b) => compareText2(a.at, b.at) || compareText2(a.id, b.id))) {
      const at = Date.parse(action.at);
      if (!Number.isNaN(at)) addStep(at, { type: "action", action: action.action }, action.id);
    }
    const knownActivity = /* @__PURE__ */ new Set();
    const pushes = [];
    let previousTotal = null;
    let start2 = first.receivedAt;
    for (const [index, { event, receivedAt }] of observations.entries()) {
      const observation = event.observation;
      const activity = activityOf(observation);
      const fresh = [];
      for (const entry of activity) {
        const key = `${entry.kind}|${userKey(entry.actor.username)}`;
        if (knownActivity.has(`${entry.at}|${key}`)) continue;
        knownActivity.add(`${entry.at}|${key}`);
        fresh.push(entry);
        if (entry.kind === "pushed") pushes.push(entry.at);
        addStep(entry.at, { type: "activity", kind: entry.kind, actor: entry.actor }, `${entry.kind === "approved" ? 0 : 1}|${key}`);
      }
      const lastApproval = /* @__PURE__ */ new Map();
      for (const entry of activity) {
        const who = userKey(entry.actor.username);
        if (entry.kind === "approval_removed") lastApproval.delete(who);
        if (entry.kind !== "approved") continue;
        const earlier = lastApproval.get(who);
        if (earlier !== void 0) {
          const push = activity.filter((a) => a.kind === "pushed" && a.at > earlier && a.at < entry.at).pop();
          if (push) addStep(push.at, { type: "approval", user: entry.actor, value: false }, who);
        }
        lastApproval.set(who, entry.at);
      }
      const context = contextOf(observation, previousTotal);
      previousTotal = context.approvalsTotal;
      if (index > 0) addStep(receivedAt, { type: "context", context }, "");
      let model2 = fold();
      if (model2.status !== observation.state) addStep(receivedAt, { type: "status", value: observation.state }, "status");
      if (model2.draft !== observation.draft) addStep(receivedAt, { type: "draft", value: observation.draft }, "draft");
      const shown = observation.reviewers.map((r) => r.user);
      const before = new Set(model2.gitlabReviewers.map((u) => userKey(u.username)));
      const after2 = new Set(shown.map((u) => userKey(u.username)));
      const added = shown.some((u) => !before.has(userKey(u.username)));
      const removed = [...before].some((u) => !after2.has(u));
      if (added || removed) {
        const request = added ? fresh.find((a) => a.kind === "review_requested") : void 0;
        addStep(request?.at ?? receivedAt, { type: "reviewers", users: shown }, "");
        model2 = fold();
      }
      const approved = /* @__PURE__ */ new Map();
      for (const user of observation.approvedBy) approved.set(userKey(user.username), user);
      for (const r of observation.reviewers) if (r.state === "approved") approved.set(userKey(r.user.username), r.user);
      let approvalsChanged = false;
      for (const [who, user] of approved) {
        if (model2.approvers.has(who)) continue;
        addStep(receivedAt, { type: "approval", user, value: true }, who);
        approvalsChanged = true;
      }
      for (const [who, approval] of model2.approvers) {
        if (approved.has(who)) continue;
        const push = pushes.filter((at) => at > approval.at).sort((a, b) => a - b).pop();
        addStep(push ?? receivedAt, { type: "approval", user: approval.user, value: false }, who);
        approvalsChanged = true;
      }
      if (approvalsChanged) model2 = fold();
      for (const reviewer of observation.reviewers) {
        const who = userKey(reviewer.user.username);
        if (approved.has(who)) continue;
        const known = model2.review.get(who)?.state ?? "unreviewed";
        if (known !== reviewer.state) {
          addStep(receivedAt, { type: "reviewer_state", user: reviewer.user, state: reviewer.state }, who);
        }
      }
    }
    for (const step of steps) start2 = Math.min(start2, step.at);
    const ordered = sorted();
    const model = base();
    const points = [];
    const mark = (at) => {
      const derived = deriveState(toSnapshot(model, env));
      points.push({ at, state: derived.state, holder: derived.holder, round: model.round });
    };
    if (ordered[0] === void 0 || ordered[0].at > start2) mark(start2);
    for (let i = 0; i < ordered.length; i += 1) {
      const step = ordered[i];
      if (!step) continue;
      applyMutation(model, env, step.at, step.mutation);
      if (ordered[i + 1]?.at !== step.at) mark(step.at);
    }
    const clock = createWorkingClock((key) => key.startsWith("m:") ? input.hours(key.slice(2)) : OUTSIDE_TEAM_HOURS);
    const clockKey = (person) => person.memberId === null ? "x" : `m:${person.memberId}`;
    const owner = accountableHuman(model, env);
    const countedFor = (holder) => {
      if (holder.kind === "author") return holder.person;
      if (holder.kind === "reviewers") return holder.people[0] ?? null;
      if (holder.kind === "nobody") return owner;
      return null;
    };
    const minutes2 = (person, from, to) => person === null || to <= from ? 0 : Math.floor(clock.workingMinutesBetween(clockKey(person), iso(from), iso(to)));
    const now = Date.parse(input.now);
    const intervals = [];
    const starts = [];
    let openKey = null;
    for (const point of points) {
      const key = `${point.state}|${holderKey(point.holder)}`;
      if (key === openKey) continue;
      const previous = intervals[intervals.length - 1];
      const previousStart = starts[starts.length - 1];
      if (previous && previousStart !== void 0) {
        previous.endedAt = iso(point.at);
        previous.workingMinutes = minutes2(countedFor(previous.holder), previousStart, point.at);
      }
      intervals.push({
        state: point.state,
        holder: point.holder,
        startedAt: iso(point.at),
        endedAt: null,
        workingMinutes: 0,
        round: point.round
      });
      starts.push(point.at);
      openKey = key;
    }
    const open = intervals[intervals.length - 1];
    const openStart = starts[starts.length - 1];
    if (open && openStart !== void 0 && !Number.isNaN(now)) {
      open.workingMinutes = minutes2(countedFor(open.holder), openStart, now);
    }
    let firstResponseMinutes = null;
    const firstWait = intervals.findIndex((interval) => interval.state === "waiting_for_review");
    const firstWaitStart = starts[firstWait];
    if (firstWaitStart !== void 0) {
      const response = model.responses.find((r) => r.at >= firstWaitStart);
      if (response) firstResponseMinutes = minutes2(response.person, firstWaitStart, response.at);
    }
    let latest = first;
    for (const o of observations) if (!Number.isNaN(o.updatedAt)) latest = o;
    const last = points[points.length - 1];
    return {
      state: last?.state ?? "draft",
      holder: last?.holder ?? { kind: "none" },
      round: model.round,
      intervals,
      accountableHuman: owner,
      agentAuthored: model.context.author.isBot,
      authorOutsideTeam: owner !== null && owner.memberId === null,
      namedReviewers: namedReviewers(model, env),
      reviewStarted: toSnapshot(model, env).reviewers.filter((r) => r.reviewState === "review_started" && !r.passedToAuthor).map((r) => r.person),
      answeredBy: toSnapshot(model, env).reviewers.filter((r) => r.passedToAuthor).map((r) => r.person),
      commitments: model.commitments,
      handOffs: model.handOffs,
      latest: latest.event.observation,
      firstResponseMinutes,
      timeInReviewMinutes: intervals.filter((interval) => interval.state === "waiting_for_review").reduce((sum, interval) => sum + interval.workingMinutes, 0)
    };
  }

  // extension-next-2/src/gitlab/links.ts
  var clean = (url) => (url.split(/[?#]/)[0] ?? url).replace(/\/+$/, "");
  function ticketLink(key, jiraBase) {
    return key && jiraBase ? `${jiraBase.replace(/\/+$/, "")}/browse/${encodeURIComponent(key)}` : null;
  }
  function mrLinks(mr, ticket) {
    const overview = clean(mr.webUrl);
    return {
      overview,
      changes: `${overview}/diffs`,
      pipeline: mr.pipeline === "none" ? null : `${overview}/pipelines`,
      ticket,
      projectMrs: overview.replace(/\/\d+$/, "")
    };
  }
  function homeLinks(base, spacePath) {
    const root = base.replace(/\/+$/, "");
    return { myMrs: `${root}/dashboard/merge_requests`, members: spacePath ? `${root}/${spacePath}/-/project_members` : null };
  }
  function mrRootOf(url) {
    const match = /^(.*\/-\/merge_requests\/\d+)(?:[/?#].*)?$/.exec(url);
    return match ? match[1] : null;
  }
  function sameMr(tabUrl, link) {
    const root = mrRootOf(link);
    return root !== null && tabUrl !== void 0 && mrRootOf(tabUrl) === root;
  }

  // extension-next-2/src/engine/evaluate.ts
  var mrKey = (projectPath2, iid) => `${projectPath2}!${iid}`;
  var EPOCH = "1970-01-01T00:00:00.000Z";
  var DAY = 24 * 3600 * 1e3;
  function hoursOfFile(file, holidays) {
    const pattern = file?.workingHours ?? DEFAULT_HOURS;
    const timeOff = (file?.timeOff ?? []).map((t) => ({ startsAt: t.from, endsAt: t.to }));
    if (file?.availability.state === "away") timeOff.push({ startsAt: EPOCH, endsAt: file.availability.until ?? "9999-12-31T00:00:00.000Z" });
    return { pattern, timeOff, teamHolidays: holidays, reviewWindows: [] };
  }
  var WEEKDAYS2 = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
  function isOffToday(file, holidays, now) {
    if (!file) return false;
    if (file.availability.state === "away") return true;
    if (file.timeOff.some((t) => t.from <= now && t.to > now)) return true;
    const day = localDateOfInstant(now);
    if (holidays.includes(day)) return true;
    const weekday = WEEKDAYS2[(/* @__PURE__ */ new Date(`${day}T12:00:00Z`)).getUTCDay()];
    return file.workingHours[weekday] === void 0;
  }
  function contextOf2(input) {
    const space = input.space;
    const team = space !== null;
    const files = /* @__PURE__ */ new Map();
    const members = [];
    for (const m of space?.members ?? []) {
      if (!isDeveloper(m) && m.username !== input.me.username) continue;
      members.push({ id: m.username, gitlabUsername: m.username, name: m.name });
      files.set(m.username, m.file.value);
    }
    if (!files.has(input.me.username)) members.push({ id: input.me.username, gitlabUsername: input.me.username, name: input.me.name });
    files.set(input.me.username, input.myFile);
    const holidays = space?.team.value?.holidays ?? [];
    const cachedHours = /* @__PURE__ */ new Map();
    const hours = (member) => {
      let h = cachedHours.get(member);
      if (!h) {
        h = hoursOfFile(files.get(member) ?? null, holidays);
        cachedHours.set(member, h);
      }
      return h;
    };
    const agreement2 = space?.team.value?.agreement ?? null;
    const own = team ? null : input.own ?? null;
    const values = agreementValues(agreement2, own);
    return { input, members, files, hours, agreements: [{ version: agreement2?.version ?? 1, publishedAt: EPOCH, values }], values, urgentLabel: urgentLabelOf(agreement2, own), team };
  }
  function commitEvents(ctx, observation) {
    const events = [];
    for (const [username, file] of ctx.files) {
      for (const c of file?.commitments ?? []) {
        if (c.project !== observation.projectPath || c.iid !== observation.iid) continue;
        events.push({ id: `commit-${username}-${c.made}`, kind: "action", at: c.made, actor: username, action: { type: "commit", reviewer: username, promisedFor: c.by } });
      }
    }
    return events;
  }
  function replay(ctx, observation) {
    const events = [{ id: "read", kind: "observation", receivedAt: observation.gitlabUpdatedAt, reportedBy: ctx.input.me.username, observation }, ...commitEvents(ctx, observation)];
    return buildTimeline({ events, members: ctx.members, hours: ctx.hours, now: ctx.input.now });
  }
  function personView(ctx, p) {
    const username = "gitlabUsername" in p ? p.gitlabUsername : p.username;
    const file = ctx.files.get(username);
    return { username, name: p.name, member: ctx.files.has(username), usesBalto: username === ctx.input.me.username || file !== void 0 && file !== null };
  }
  function clockOf(ctx, result, mr) {
    const current = result.intervals[result.intervals.length - 1];
    if (!current || current.endedAt !== null) return { kind: "none" };
    const clock = createWorkingClock(ctx.hours);
    const now = ctx.input.now;
    if (result.state === "waiting_for_review" && result.holder.kind === "reviewers") {
      const target = responseTargetOf(mr, ctx.agreements) ?? ctx.values.responseTargetMinutes;
      const people2 = result.holder.people;
      const me = people2.find((p) => p.gitlabUsername === ctx.input.me.username);
      const lefts = (me ? [me] : people2).map((p) => target - clock.workingMinutesBetween(p.memberId ?? `@${p.gitlabUsername}`, current.startedAt, now));
      const left2 = Math.round(Math.max(...lefts));
      return left2 >= 0 ? { kind: "left", minutes: left2 } : { kind: "late", minutes: -left2 };
    }
    const who = result.accountableHuman?.memberId ?? null;
    if (who && (result.state === "needs_reviewer" || result.state === "with_author" || result.state === "ready_to_merge")) {
      return { kind: "since", minutes: Math.round(clock.workingMinutesBetween(who, current.startedAt, now)) };
    }
    return { kind: "none" };
  }
  function soonWindow(targetMinutes) {
    return Math.min(60, Math.max(5, Math.round(targetMinutes / 4)));
  }
  var LEVEL_ORDER = ["none", "ok", "soon", "late"];
  var worse = (a, b) => LEVEL_ORDER.indexOf(a) >= LEVEL_ORDER.indexOf(b) ? a : b;
  function levelOf(ctx, clock, target, commitment) {
    const window = soonWindow(target);
    if (commitment) {
      if (commitment <= ctx.input.now) return "late";
      const left2 = createWorkingClock(ctx.hours).workingMinutesBetween(ctx.input.me.username, ctx.input.now, commitment);
      return left2 <= window ? "soon" : "ok";
    }
    if (clock.kind === "late") return "late";
    if (clock.kind === "left") return clock.minutes <= window ? "soon" : "ok";
    return "none";
  }
  function ladderOf(ctx, result, observation) {
    const me = ctx.input.me.username;
    const lastRequest = [...observation.activity].reverse().find((a) => a.kind === "review_requested");
    const takenByMe = lastRequest?.actor.username === me && result.holder.kind === "reviewers" && result.holder.people.some((p) => p.gitlabUsername === me);
    const urgentAt = result.intervals.find((i) => i.state === "waiting_for_review" || i.state === "needs_reviewer")?.startedAt ?? observation.gitlabUpdatedAt;
    return {
      open: observation.state === "opened",
      draft: observation.draft,
      state: result.state,
      holder: result.holder,
      timeline: result.intervals,
      projectId: observation.projectPath,
      accountable: result.accountableHuman,
      round: result.round,
      commitments: result.commitments,
      nudges: [],
      urgent: observation.labels.some((l) => l.toLowerCase() === ctx.urgentLabel.toLowerCase()) ? { by: "", reason: null, at: urgentAt } : null,
      assigned: takenByMe ? [{ memberId: me, cause: "taken" }] : [],
      handOffs: [],
      lastActivityAt: observation.activity.length > 0 ? observation.activity[observation.activity.length - 1]?.at ?? null : null
    };
  }
  function candidatesOf(ctx, replays) {
    const now = ctx.input.now;
    const today = localDateOfInstant(now);
    const weekAgo = new Date(Date.parse(now) - 7 * DAY).toISOString();
    const clock = createWorkingClock(ctx.hours);
    const holidays = ctx.input.space?.team.value?.holidays ?? [];
    return ctx.members.filter((m) => ctx.input.space?.members.some((x) => x.username === m.id && isDeveloper(x))).map((m) => {
      const file = ctx.files.get(m.id) ?? null;
      let openReviews = 0;
      let assignedToday = 0;
      let assignedWeek = 0;
      let lastAssignedAt = null;
      for (const result of replays.values()) {
        const holds = result.state === "waiting_for_review" && result.holder.kind === "reviewers" && result.holder.people.some((p) => p.memberId === m.id);
        if (holds) openReviews += 1;
        const since = result.intervals.find((i) => i.holder.kind === "reviewers" && i.holder.people.some((p) => p.memberId === m.id))?.startedAt;
        if (!since) continue;
        if (localDateOfInstant(since) === today) assignedToday += 1;
        if (since >= weekAgo) assignedWeek += 1;
        if (lastAssignedAt === null || since > lastAssignedAt) lastAssignedAt = since;
      }
      const hours = ctx.hours(m.id);
      const current = hours.timeOff.find((t) => t.startsAt <= now && t.endsAt > now);
      const off = isOffToday(file, holidays, now);
      const next = hours.timeOff.filter((t) => t.startsAt > now).sort((a, b) => a.startsAt < b.startsAt ? -1 : 1)[0];
      return {
        member: m.id,
        gitlabUsernameKnown: true,
        flaggedCannotApprove: false,
        atCapacity: file?.availability.state === "at_capacity",
        openReviews,
        openReviewsOnThisTicket: 0,
        assignedToday,
        assignedLastFiveWorkingDays: assignedWeek,
        lastAssignedAt,
        workingMinutesBeforeNextTimeOff: next ? clock.workingMinutesBetween(m.id, now, next.startsAt) : Number.POSITIVE_INFINITY,
        offUntil: off ? current?.endsAt ?? clock.nextDeliveryMoment(m.id, now, true) : null,
        workingNow: clock.isWorkingAt(m.id, now)
      };
    });
  }
  function suggestionFor(ctx, result, observation, candidates, exclude) {
    if (!ctx.team) return null;
    const declined = [...ctx.files.entries()].filter(([, f]) => f?.declined.some((d) => d.project === observation.projectPath && d.iid === observation.iid)).map(([u]) => u);
    const choice = chooseReviewers({ accountableHuman: result.accountableHuman, reviewers: [], excluded: [...exclude, ...declined] }, null, candidates, { responseTargetMinutes: ctx.values.responseTargetMinutes, openReviewLimit: ctx.values.openReviewLimit }, ctx.input.now);
    const pick = choice?.picks[0];
    if (!pick) return null;
    const name = ctx.members.find((m) => m.id === pick.member)?.name ?? pick.member;
    return { username: pick.member, name, today: pick.assignedToday, week: pick.assignedLastFiveWorkingDays };
  }
  function authorMoments(me, result, mr, key) {
    const current = result.intervals[result.intervals.length - 1];
    if (!current || current.endedAt !== null || !mr.open || mr.draft || result.accountableHuman?.memberId !== me) return [];
    const anchor = Date.parse(current.startedAt);
    if (result.state === "needs_reviewer") return [{ key: `needs_reviewer_${me}_${anchor}`, mr: key, step: "needs_reviewer", dueAt: current.startedAt, urgent: false }];
    if (result.state === "with_author" && result.answeredBy.length > 0) return [{ key: `changes_requested_${me}_${anchor}`, mr: key, step: "changes_requested", dueAt: current.startedAt, urgent: false }];
    if (result.state === "ready_to_merge") return [{ key: `approved_${me}_${anchor}`, mr: key, step: "approved", dueAt: current.startedAt, urgent: false }];
    return [];
  }
  function evaluate(input) {
    const ctx = contextOf2(input);
    const me = input.me.username;
    const replays = /* @__PURE__ */ new Map();
    const byKey = /* @__PURE__ */ new Map();
    for (const observation of input.observations) {
      if (observation.state !== "opened") continue;
      const key = mrKey(observation.projectPath, observation.iid);
      byKey.set(key, observation);
      replays.set(key, replay(ctx, observation));
    }
    const candidates = ctx.team ? candidatesOf(ctx, replays) : [];
    const amDeveloper = !ctx.team || (input.space?.members.some((m) => m.username === me && isDeveloper(m)) ?? false);
    const views = [];
    const planned = [];
    const holdersByKey = {};
    const returnedKeys = [];
    for (const [key, result] of replays) {
      const observation = byKey.get(key);
      const ladder = ladderOf(ctx, result, observation);
      const holders = result.holder.kind === "reviewers" ? result.holder.people : result.holder.kind === "author" ? [result.holder.person] : [];
      const onMe = holders.some((p) => p.gitlabUsername === me);
      const isAuthor = result.accountableHuman?.gitlabUsername === me;
      const isReviewer = result.namedReviewers.some((p) => p.gitlabUsername === me);
      const role = isReviewer ? "reviewer" : isAuthor ? "author" : "other";
      const clock2 = clockOf(ctx, result, ladder);
      const current = result.intervals[result.intervals.length - 1];
      const heldMinutes = current && current.endedAt === null ? Math.round(current.workingMinutes) : 0;
      const commitment = commitmentOf(ladder, me)?.promisedFor ?? null;
      const target = responseTargetOf(ladder, ctx.agreements) ?? ctx.values.responseTargetMinutes;
      const level = result.state === "waiting_for_review" ? levelOf(ctx, clock2, target, onMe ? commitment : null) : "none";
      const standing = result.holder.kind === "reviewers" ? result.holder.people.some((p) => p.memberId !== null && commitmentOf(ladder, p.memberId) !== null) : false;
      const buffer = ctx.values.escalationBufferMinutes;
      let suggestion = null;
      const actions = [];
      if (result.state === "waiting_for_review" && onMe) {
        actions.push("review");
        if (!commitment) actions.push("commit");
        actions.push("cant_review", "snooze");
        suggestion = suggestionFor(ctx, result, observation, candidates, holders.map((p) => p.gitlabUsername));
      } else if (isAuthor && result.state === "needs_reviewer") {
        suggestion = suggestionFor(ctx, result, observation, candidates, []);
        if (suggestion) actions.push("set_reviewer");
        actions.push("open");
      } else if (isAuthor && result.state === "waiting_for_review") {
        const committedLate = result.commitments.some((c) => c.round === result.round && c.promisedFor <= input.now);
        if (clock2.kind === "late" && clock2.minutes >= buffer && !standing || committedLate) {
          suggestion = suggestionFor(ctx, result, observation, candidates, holders.map((p) => p.gitlabUsername));
          if (suggestion) actions.push("reassign");
        }
        actions.push("open");
      } else if (isAuthor && result.state === "with_author") {
        actions.push("answer");
      } else if (isAuthor) {
        actions.push("open");
      } else if (ctx.team && amDeveloper && result.state === "needs_reviewer") {
        actions.push("take");
      } else if (ctx.team && amDeveloper && result.state === "waiting_for_review" && clock2.kind === "late" && !standing && !onMe && !isReviewer) {
        actions.push("take");
      }
      const dismissal = input.dismissed?.[key];
      const back = dismissal !== void 0 && onMe && (!dismissal.held || result.round > dismissal.round);
      if (back) returnedKeys.push(key);
      const dismissedAt = dismissal && !back ? dismissal.at : null;
      if (dismissedAt) actions.splice(0, actions.length, "restore");
      else actions.push("dismiss");
      const ticket = ticketOfBranch(observation.sourceBranch) ?? observation.jiraKeys[0] ?? null;
      const view = {
        key,
        projectPath: observation.projectPath,
        iid: observation.iid,
        title: observation.title,
        webUrl: observation.webUrl,
        sourceBranch: observation.sourceBranch,
        targetBranch: observation.targetBranch,
        author: personView(ctx, result.accountableHuman ?? { username: observation.author.username, name: observation.author.name }),
        byAgent: observation.author.isBot,
        ticket,
        pipeline: observation.pipeline,
        draft: observation.draft,
        urgent: ladder.urgent !== null,
        state: result.state,
        holders: holders.map((p) => personView(ctx, p)),
        holderKind: result.holder.kind,
        answeredBy: result.answeredBy.map((p) => personView(ctx, p)),
        role,
        onMe,
        clock: clock2,
        heldMinutes,
        level,
        commitment,
        round: result.round,
        suggestion,
        snoozedUntil: input.snoozes[key] && input.snoozes[key] > input.now ? input.snoozes[key] : null,
        dismissedAt,
        returned: onMe && (back || input.returned?.[key] !== void 0),
        links: mrLinks(observation, ticketLink(ticket, input.jiraBase ?? null)),
        readAt: observation.gitlabUpdatedAt,
        actions
      };
      views.push(view);
      holdersByKey[key] = `${result.state}:${holders.map((p) => p.gitlabUsername).join(",")}`;
      if (!dismissedAt && (input.mine.has(key) || isAuthor || isReviewer)) {
        const since = input.firstSeen[key] ?? input.now;
        for (const p of planReminders(ladder, { hours: ctx.hours, agreements: ctx.agreements, since })) {
          if (p.recipient === me && p.step !== "holder_away" && p.step !== "away_reassigned") planned.push({ key: p.key, mr: key, step: p.step, dueAt: p.dueAt, urgent: p.urgent });
        }
        planned.push(...authorMoments(me, result, ladder, key));
        if (onMe && result.state === "waiting_for_review" && !commitment && current && current.endedAt === null) {
          const dueAt = createWorkingClock(ctx.hours).instantAfter(me, current.startedAt, target - soonWindow(target));
          if (dueAt < FAR_FUTURE) planned.push({ key: `${key}|${result.round}|${current.startedAt}|due_soon`, mr: key, step: "due_soon", dueAt, urgent: false });
        }
      }
    }
    const shown = views.filter((v) => !v.dismissedAt);
    const snoozed = shown.filter((v) => v.snoozedUntil && v.onMe && v.role === "reviewer" && v.state === "waiting_for_review").sort((a, b) => (a.snoozedUntil ?? "") < (b.snoozedUntil ?? "") ? -1 : 1);
    const watched = shown.filter((v) => v.onMe && v.role === "reviewer" && !(input.snoozes[v.key] && input.snoozes[v.key] > input.now) || v.role === "author" && v.state === "waiting_for_review");
    const alert = watched.reduce((worst, v) => worse(worst, v.level), "none");
    const byClock = (a, b) => minutesLeft(a) - minutesLeft(b) || (a.key < b.key ? -1 : 1);
    const clock = createWorkingClock(ctx.hours);
    return {
      waiting: shown.filter((v) => v.onMe && v.role === "reviewer" && v.state === "waiting_for_review" && !v.snoozedUntil).sort(byClock),
      mine: shown.filter((v) => v.role === "author").sort((a, b) => Number(b.onMe || b.state === "needs_reviewer") - Number(a.onMe || a.state === "needs_reviewer") || byClock(a, b)),
      needsReviewer: shown.filter((v) => v.state === "needs_reviewer" && v.role !== "author" && !snoozed.includes(v)).sort(byClock),
      // An MR without a reviewer is in "Needs reviewer", not in both lists. An MR the member reviews and does
      // not hold (they asked for changes, or approved while another approval is awaited) is not their move:
      // it is listed here, so it is counted once and can be found (UC-34).
      team: shown.filter((v) => v.state !== "needs_reviewer" && (v.role === "other" || v.role === "reviewer" && !v.onMe && v.author.username !== me)).sort(byClock),
      dismissed: views.filter((v) => v.dismissedAt).sort((a, b) => (a.dismissedAt ?? "") > (b.dismissedAt ?? "") ? -1 : 1),
      snoozed,
      returnedKeys,
      offUntil: clock.isWorkingAt(me, input.now) ? null : clock.nextDeliveryMoment(me, input.now, true),
      planned,
      holdersByKey,
      alert
    };
  }
  function minutesLeft(v) {
    if (v.clock.kind === "left") return v.clock.minutes;
    if (v.clock.kind === "late") return -v.clock.minutes;
    if (v.clock.kind === "since") return -v.clock.minutes;
    return Number.MAX_SAFE_INTEGER;
  }

  // extension-next-2/src/engine/board.ts
  function myFileOf(stored) {
    const me = stored.settings.me?.username;
    if (stored.settings.mode === "team" && me) {
      const inSpace = memberOf(stored.cache.space, me)?.file.value;
      if (inSpace) return inSpace;
    }
    return stored.local ?? emptyMemberFile();
  }
  var EMPTY_BOARD = { waiting: [], mine: [], needsReviewer: [], team: [], dismissed: [], snoozed: [], returnedKeys: [], offUntil: null, planned: [], holdersByKey: {}, alert: "none" };
  function boardOf(stored, now) {
    const { settings, cache } = stored;
    if (!settings.me || !settings.mode) return EMPTY_BOARD;
    const keys = /* @__PURE__ */ new Set([...cache.mine, ...cache.team]);
    return evaluate({
      now,
      me: settings.me,
      observations: [...keys].flatMap((k) => cache.mrs[k] ? [cache.mrs[k].observation] : []),
      mine: new Set(cache.mine),
      space: settings.mode === "team" ? cache.space : null,
      myFile: myFileOf(stored),
      firstSeen: cache.firstSeen,
      snoozes: stored.log.snoozes,
      dismissed: stored.log.dismissed,
      returned: stored.log.returned,
      own: settings.own,
      jiraBase: jiraBaseOf(stored)
    });
  }
  function valuesOf(stored) {
    const team = stored.settings.mode === "team";
    return agreementValues(team ? stored.cache.space?.team.value?.agreement : null, team ? null : stored.settings.own);
  }
  function jiraBaseOf(stored) {
    return stored.settings.jiraUrl ?? (stored.settings.mode === "team" ? stored.cache.space?.team.value?.jiraUrl ?? null : null);
  }

  // extension-next-2/src/engine/comments.ts
  function othersThreads(threads, me) {
    return threads.filter((t) => t.startedBy !== me).map(({ id, resolved }) => ({ id, resolved }));
  }
  function openComments(board, threads) {
    const open = {};
    for (const view of board.mine) {
      const known = threads[view.key];
      if (view.role !== "author" || !known) continue;
      open[view.key] = known.threads.filter((t) => !t.resolved).map((t) => t.id);
    }
    return open;
  }
  function newComments(open, told) {
    return Object.fromEntries(Object.entries(open).flatMap(([key, ids]) => {
      const fresh = ids.filter((id) => !(told[key] ?? []).includes(id));
      return fresh.length > 0 ? [[key, fresh]] : [];
    }));
  }
  var commentCount = (open) => Object.values(open).reduce((n, ids) => n + ids.length, 0);
  var commentEvent = (fresh) => fresh === 1 ? "1 new unresolved comment" : `${fresh} new unresolved comments`;

  // extension-next-2/src/engine/store.ts
  var KEYS = ["settings", "cache", "log", "local"];
  async function load(chrome2) {
    const raw = await chrome2.storage.local.get([...KEYS]);
    let local = null;
    if (raw.local) {
      try {
        local = memberSchema.parse(raw.local, "local");
      } catch {
        local = null;
      }
    }
    return {
      settings: settingsOf(raw.settings),
      cache: { ...EMPTY_CACHE, ...raw.cache },
      log: { ...EMPTY_LOG, ...raw.log },
      local
    };
  }
  function settingsOf(raw) {
    const settings = { ...NO_SETTINGS, ...raw };
    return { ...settings, prefs: { ...DEFAULT_PREFS, ...raw?.prefs } };
  }
  async function save(chrome2, parts) {
    await chrome2.storage.local.set(parts);
  }
  async function forget(chrome2) {
    await chrome2.storage.local.clear();
  }

  // extension-next-2/src/engine/sync.ts
  var isReady = (s2) => Boolean(s2.settings.base && s2.settings.me && s2.settings.mode);
  function failed(cache, failure, now) {
    return { ...cache, failure, unreachableSince: failure.kind === "gitlab_unavailable" ? cache.unreachableSince ?? now : cache.unreachableSince };
  }
  async function readChanged(gitlab, cache, refs, now) {
    const mrs = { ...cache.mrs };
    const firstSeen = { ...cache.firstSeen };
    let failure = null;
    for (const ref of refs) {
      const key = mrKey(ref.projectPath, ref.iid);
      firstSeen[key] ??= now;
      if (mrs[key]?.observation.gitlabUpdatedAt === ref.updatedAt) continue;
      const observation = await gitlab.mergeRequest(ref.projectPath, ref.iid);
      if (isFailure(observation)) {
        failure = observation;
        if (observation.kind === "gitlab_unavailable" || observation.kind === "not_signed_in") break;
        continue;
      }
      mrs[key] = { observation, readAt: now };
    }
    return { cache: { ...cache, mrs, firstSeen }, failure };
  }
  var ARCHIVED_FOR_MS = 24 * 3600 * 1e3;
  async function archivedOf(gitlab, cache, paths, now, force) {
    const archived = { ...cache.archived };
    const unknown = /* @__PURE__ */ new Set();
    let failure = null;
    for (const path of new Set(paths)) {
      const known = archived[path];
      if (known && !force && Date.parse(now) - Date.parse(known.readAt) < ARCHIVED_FOR_MS) continue;
      const answer2 = await gitlab.projectArchived(path);
      if (!isFailure(answer2)) {
        archived[path] = { archived: answer2, readAt: now };
        continue;
      }
      if (answer2.kind !== "reader_out_of_date") continue;
      failure = answer2;
      delete archived[path];
      unknown.add(path);
    }
    return { archived, unknown, failure };
  }
  var isArchived = (archived, path) => archived[path]?.archived === true;
  function prune2(cache) {
    const keep = /* @__PURE__ */ new Set([...cache.mine, ...cache.team]);
    return {
      ...cache,
      mrs: Object.fromEntries(Object.entries(cache.mrs).filter(([k]) => keep.has(k))),
      firstSeen: Object.fromEntries(Object.entries(cache.firstSeen).filter(([k]) => keep.has(k))),
      threads: Object.fromEntries(Object.entries(cache.threads).filter(([k]) => cache.mine.includes(k)))
    };
  }
  async function readThreads(gitlab, cache, me) {
    const threads = { ...cache.threads };
    let failure = null;
    for (const key of cache.mine) {
      const observation = cache.mrs[key]?.observation;
      if (!observation || observation.state !== "opened" || observation.author.username !== me) continue;
      if (threads[key]?.updatedAt === observation.gitlabUpdatedAt) continue;
      const answer2 = await gitlab.discussions(observation.projectPath, observation.iid);
      if (isFailure(answer2)) {
        delete threads[key];
        if (answer2.kind !== "not_visible") failure = answer2;
        if (answer2.kind === "gitlab_unavailable" || answer2.kind === "not_signed_in") break;
        continue;
      }
      threads[key] = { updatedAt: observation.gitlabUpdatedAt, threads: othersThreads(answer2, me) };
    }
    return { threads, failure };
  }
  async function syncMine(deps2, options = {}) {
    const stored = await load(deps2.chrome);
    const { settings } = stored;
    if (!settings.base || !settings.me) return;
    const now = deps2.now();
    const gitlab = deps2.gitlab(settings);
    let cache = stored.cache;
    const me = await gitlab.me();
    if (isFailure(me) || me === null) {
      await save(deps2.chrome, { cache: failed(cache, me ?? { kind: "not_signed_in", detail: "Not signed in to GitLab." }, now) });
      return;
    }
    if (me.username !== settings.me.username) {
      await save(deps2.chrome, { cache: failed(cache, { kind: "not_signed_in", detail: `GitLab is signed in as ${me.username}, not ${settings.me.username}.` }, now) });
      return;
    }
    const refs = await gitlab.myMergeRequests(me.username);
    if (isFailure(refs)) {
      await save(deps2.chrome, { cache: failed(cache, refs, now) });
      return;
    }
    const projects = await archivedOf(gitlab, cache, refs.map((r) => r.projectPath), now, options.force ?? false);
    const open = refs.filter((r) => !isArchived(projects.archived, r.projectPath) && !projects.unknown.has(r.projectPath));
    const read = await readChanged(gitlab, { ...cache, archived: projects.archived }, open, now);
    cache = { ...read.cache, mine: open.map((r) => mrKey(r.projectPath, r.iid)) };
    const comments = read.failure?.kind === "gitlab_unavailable" || read.failure?.kind === "not_signed_in" ? { threads: cache.threads, failure: null } : await readThreads(gitlab, cache, me.username);
    const failure = read.failure ?? comments.failure ?? projects.failure;
    cache = prune2({ ...cache, threads: comments.threads, watchingSince: cache.watchingSince ?? now, readAt: now, failure, unreachableSince: failure?.kind === "gitlab_unavailable" ? cache.unreachableSince ?? now : null, gitlabVersion: await gitlab.version() ?? cache.gitlabVersion });
    await save(deps2.chrome, { cache });
  }
  async function syncTeam(deps2, options = {}) {
    const stored = await load(deps2.chrome);
    const { settings } = stored;
    if (!settings.base || !settings.me || settings.mode !== "team" || !settings.space) return;
    const now = deps2.now();
    const gitlab = deps2.gitlab(settings);
    let cache = stored.cache;
    const space = await readSpace(gitlab, settings.space, cache.space, now);
    if (isFailure(space)) {
      await save(deps2.chrome, { cache: { ...cache, spaceFailure: `${settings.space.name} cannot be read: ${space.detail}` } });
      return;
    }
    cache = { ...cache, space, spaceFailure: space.team.error ? `${settings.space.name}: team.json cannot be read (${space.team.error}).` : null };
    const refs = [];
    const tracked = (space.team.value?.projects ?? []).map((p) => p.path);
    const projects = await archivedOf(gitlab, cache, tracked, now, options.force ?? false);
    cache = { ...cache, archived: projects.archived };
    let failure = projects.failure;
    for (const project of space.team.value?.projects ?? []) {
      if (isArchived(projects.archived, project.path) || projects.unknown.has(project.path)) continue;
      const list = await gitlab.projectMergeRequests(project.path);
      if (isFailure(list)) {
        if (list.kind !== "not_visible") failure = list;
        continue;
      }
      refs.push(...list);
    }
    const read = await readChanged(gitlab, cache, refs, now);
    cache = prune2({ ...read.cache, team: refs.map((r) => mrKey(r.projectPath, r.iid)), teamReadAt: now, teamWatchingSince: read.cache.teamWatchingSince ?? now });
    if (failure ?? read.failure) cache = { ...cache, failure: failure ?? read.failure };
    await save(deps2.chrome, { cache });
  }
  async function readOne(deps2, projectPath2, iid) {
    const stored = await load(deps2.chrome);
    if (!stored.settings.base || !stored.settings.me) return false;
    const key = mrKey(projectPath2, iid);
    const known = stored.cache.mine.includes(key) || stored.cache.team.includes(key);
    const gitlab = deps2.gitlab(stored.settings);
    const projects = await archivedOf(gitlab, stored.cache, [projectPath2], deps2.now(), false);
    if (isArchived(projects.archived, projectPath2) || projects.unknown.has(projectPath2)) {
      const fresh2 = await load(deps2.chrome);
      await save(deps2.chrome, { cache: { ...fresh2.cache, archived: { ...fresh2.cache.archived, ...projects.archived }, mine: fresh2.cache.mine.filter((k) => k !== key), team: fresh2.cache.team.filter((k) => k !== key) } });
      return false;
    }
    const observation = await gitlab.mergeRequest(projectPath2, iid);
    if (isFailure(observation)) return false;
    const me = stored.settings.me.username;
    const involved = observation.author.username === me || observation.reviewers.some((r) => r.user.username === me);
    if (!known && !involved) return false;
    const now = deps2.now();
    const fresh = await load(deps2.chrome);
    const cache = { ...fresh.cache, archived: { ...fresh.cache.archived, ...projects.archived }, mrs: { ...fresh.cache.mrs, [key]: { observation, readAt: now } }, firstSeen: { ...fresh.cache.firstSeen, [key]: fresh.cache.firstSeen[key] ?? now } };
    if (!known && observation.state === "opened") cache.mine = [...cache.mine, key];
    await save(deps2.chrome, { cache });
    return true;
  }

  // extension-next-2/src/engine/dispatcher.ts
  var NOTE_PREFIX = "balto|";
  var STALE_MS = 2 * 24 * 3600 * 1e3;
  var FRESH_MS = 60 * 1e3;
  var INBOX_DAYS = 14;
  var meta = (v) => `!${v.iid} \xB7 ${firstName(v.author.name)} \xB7 ${v.projectPath}`;
  function momentOf(step, v) {
    const review = [{ label: "Review in GitLab", does: "review" }, { label: "Commit to a time", does: "commit" }];
    const open = [{ label: "Open in GitLab", does: "open" }];
    const holder = v.holders[0] ? firstName(v.holders[0].name) : "The reviewer";
    switch (step) {
      case "assigned":
        return { event: `${firstName(v.author.name)} asks for your review`, buttons: review };
      case "urgent":
        return { urgent: true, event: `Urgent: ${firstName(v.author.name)} asks for your review`, buttons: review };
      case "due_soon":
        return { event: v.clock.kind === "left" ? `Review due in ${duration(v.clock.minutes)}` : "Review due now", buttons: review };
      case "target_missed":
      case "nudged":
        return { event: `Review waiting ${duration(v.heldMinutes)}`, buttons: review };
      case "commitment_missed":
        return { event: `You said by ${v.commitment ? timeOfDay(v.commitment) : "now"}`, buttons: [{ label: "Review in GitLab", does: "review" }, { label: "Can't review", does: "cant_review" }] };
      case "needs_reviewer":
        return v.suggestion ? { event: "No reviewer yet", tail: `${firstName(v.suggestion.name)} is next.`, buttons: [{ label: `Set ${firstName(v.suggestion.name)} as reviewer`, does: "set_reviewer" }, { label: "Choose", does: "choose" }] } : { event: "No reviewer yet", buttons: open };
      case "reassign_offer":
        return v.suggestion ? { event: `${holder} has not answered in ${duration(v.heldMinutes)}`, buttons: [{ label: `Reassign to ${firstName(v.suggestion.name)}`, does: "reassign" }, { label: "Choose someone", does: "choose" }] } : { event: `${holder} has not answered yet`, buttons: open };
      case "changes_requested": {
        const asked = v.answeredBy[0];
        return { event: `${asked ? firstName(asked.name) : "A reviewer"} asked for changes`, buttons: open };
      }
      case "approved":
        return { event: "Approved", buttons: open };
      case "author_idle":
        return { event: "Waiting on you for a working day", buttons: open };
      case "unmerged":
        return { event: "Approved a working day ago, not merged", buttons: open };
      default:
        return null;
    }
  }
  function noteFor(step, v, now) {
    void now;
    const moment = momentOf(step, v);
    if (!moment) return null;
    return {
      id: `${NOTE_PREFIX}${v.key}`,
      mr: v.key,
      kind: step,
      event: moment.tail ? `${moment.event}. ${moment.tail}` : moment.event,
      mrTitle: v.title,
      title: `${moment.event}: ${v.title}${moment.tail ? `. ${moment.tail}` : ""}`,
      context: meta(v),
      buttons: moment.buttons,
      urgent: moment.urgent ?? false
    };
  }
  function stillTrue(step, v) {
    if (!v) return false;
    switch (step) {
      case "assigned":
      case "urgent":
      case "due_soon":
      case "target_missed":
      case "nudged":
      case "commitment_missed":
        return v.onMe && v.state === "waiting_for_review";
      case "needs_reviewer":
        return v.state === "needs_reviewer";
      case "reassign_offer":
        return v.state === "waiting_for_review" && v.actions.includes("reassign");
      case "changes_requested":
      case "author_idle":
        return v.state === "with_author";
      case "approved":
      case "unmerged":
        return v.state === "ready_to_merge";
      default:
        return false;
    }
  }
  var REVIEW_STEPS = /* @__PURE__ */ new Set(["assigned", "urgent", "due_soon", "target_missed", "nudged", "commitment_missed"]);
  function wanted(prefs, step) {
    if (step === "digest") return prefs.digest;
    if (step === "weekend") return prefs.weekend;
    return REVIEW_STEPS.has(step) ? prefs.reviews : prefs.myMrs;
  }
  var listed = (b) => [...b.waiting, ...b.mine, ...b.needsReviewer, ...b.team];
  var findView = (b, key) => listed(b).find((v) => v.key === key);
  function inboxed(log, note, now) {
    const entry = { id: `${note.id}|${now}`, at: now, mr: note.mr, title: note.title, message: note.context, read: false, kind: note.kind, event: note.event, ...note.mrTitle !== void 0 ? { mrTitle: note.mrTitle } : {} };
    const since = new Date(Date.parse(now) - INBOX_DAYS * 24 * 3600 * 1e3).toISOString();
    return { ...log, inbox: [entry, ...log.inbox].filter((e) => e.at >= since).slice(0, 200) };
  }
  var COMMENTS = "comments";
  function commentsInboxed(stored, board, log, now) {
    const open = openComments(board, stored.cache.threads);
    let next = { ...log, comments: { ...log.comments } };
    for (const [key, fresh] of Object.entries(newComments(open, log.comments))) {
      const view = findView(board, key);
      if (!view) continue;
      const event = commentEvent(fresh.length);
      next = inboxed(next, { id: `${NOTE_PREFIX}${COMMENTS}|${key}`, mr: key, kind: COMMENTS, event, mrTitle: view.title, title: `${event}: ${view.title}`, context: meta(view), buttons: [], urgent: false }, now);
    }
    const quiet = /* @__PURE__ */ new Set();
    for (const [key, ids] of Object.entries(open)) {
      next.comments[key] = ids;
      if (ids.length === 0) quiet.add(key);
    }
    for (const key of Object.keys(next.comments)) {
      if (stored.cache.mine.includes(key)) continue;
      delete next.comments[key];
      quiet.add(key);
    }
    if (quiet.size > 0) next = { ...next, inbox: next.inbox.map((e) => e.kind === COMMENTS && e.mr && quiet.has(e.mr) && !e.read ? { ...e, read: true } : e) };
    return next;
  }
  async function show(deps2, note, prefs = DEFAULT_PREFS) {
    const options = {
      type: "basic",
      iconUrl: deps2.chrome.runtime.getURL("icons/icon-128.png"),
      title: note.title,
      message: note.context,
      ...note.buttons.length > 0 ? { buttons: note.buttons.slice(0, 2).map((b) => ({ title: b.label })) } : {},
      priority: note.urgent ? 2 : 1,
      silent: !prefs.sound,
      requireInteraction: prefs.keep
    };
    try {
      await deps2.chrome.notifications.clear(note.id);
      await deps2.chrome.notifications.create(note.id, options);
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  }
  function shownOrFailed(log, failure, now) {
    return { ...log, lastFailure: failure ? { at: now, detail: failure } : log.lastFailure };
  }
  function lastWorkingDay(stored, now) {
    const me = stored.settings.me?.username ?? "me";
    const hours = hoursOfFile(myFileOf(stored), stored.cache.space?.team.value?.holidays ?? []);
    const clock = createWorkingClock(() => hours);
    const today = localDateOfInstant(now);
    const next = clock.nextDeliveryMoment(me, new Date(Date.parse(now) + 36e5).toISOString(), true);
    const nextDay = localDateOfInstant(next);
    const tomorrow = localDateOfInstant(new Date(Date.parse(now) + 24 * 36e5).toISOString());
    return nextDay !== today && nextDay !== tomorrow;
  }
  var bernTime = (now) => timeOfDay(now);
  function staleMoment(stored, p, now) {
    if (Date.parse(now) - Date.parse(p.dueAt) > STALE_MS) return true;
    const firstSeen = stored.cache.firstSeen[p.mr];
    if (!firstSeen || p.dueAt >= firstSeen) return false;
    return firstSeen === stored.cache.watchingSince || firstSeen === stored.cache.teamWatchingSince;
  }
  function momentToday(now, time) {
    const minutes2 = parseLocalTime(time) ?? 0;
    return new Date(localToUtcMs(BALTO_ZONE, localDateOf(BALTO_ZONE, Date.parse(now)), minutes2)).toISOString();
  }
  function shownToday(log, now) {
    const today = localDateOfInstant(now);
    return Object.values(log.done).filter((d) => d.outcome === "shown" && localDateOfInstant(d.at) === today).length;
  }
  async function dispatch(deps2) {
    let stored = await load(deps2.chrome);
    if (!isReady(stored)) return;
    const now = deps2.now();
    let board = boardOf(stored, now);
    let log = { ...stored.log, done: { ...stored.log.done }, onScreen: { ...stored.log.onScreen } };
    for (const [mr, shown] of Object.entries(log.onScreen)) {
      if (mr === "digest" || mr === "weekend") {
        if (Date.parse(now) - Date.parse(shown.at) > 12 * 36e5) {
          await deps2.chrome.notifications.clear(`${NOTE_PREFIX}${mr}`);
          delete log.onScreen[mr];
        }
        continue;
      }
      if (!stillTrue(shown.step, findView(board, mr))) {
        await deps2.chrome.notifications.clear(`${NOTE_PREFIX}${mr}`);
        delete log.onScreen[mr];
      }
    }
    const desktop = stored.settings.notifications && await deps2.chrome.notifications.getPermissionLevel() === "granted";
    const me = stored.settings.me?.username ?? "";
    const hours = hoursOfFile(myFileOf(stored), stored.cache.space?.team.value?.holidays ?? []);
    const clock = createWorkingClock(() => hours);
    const working = clock.isWorkingAt(me, now);
    const inSession = log.session !== null && log.session.until > now;
    const values = valuesOf(stored);
    const prefs = stored.settings.prefs;
    const today = localDateOfInstant(now);
    const unreachable = stored.cache.unreachableSince !== null;
    const due = board.planned.filter((p) => p.dueAt <= now && !log.done[p.key]);
    const latest = /* @__PURE__ */ new Map();
    for (const p of due) {
      if (staleMoment(stored, p, now)) {
        log.done[p.key] = { at: now, outcome: "stale" };
        continue;
      }
      const before = latest.get(p.mr);
      if (!before || before.dueAt <= p.dueAt) latest.set(p.mr, p);
    }
    let count = shownToday(log, now);
    for (const p of latest.values()) {
      if (!working || unreachable) continue;
      if (inSession && !p.urgent) continue;
      if (log.snoozes[p.mr] && log.snoozes[p.mr] > now) continue;
      const cached = stored.cache.mrs[p.mr];
      if (!cached || Date.parse(now) - Date.parse(cached.readAt) > FRESH_MS) {
        const [projectPath2, iid] = [p.mr.slice(0, p.mr.lastIndexOf("!")), Number(p.mr.slice(p.mr.lastIndexOf("!") + 1))];
        await save(deps2.chrome, { log });
        const read = await readOne(deps2, projectPath2, iid);
        stored = await load(deps2.chrome);
        board = boardOf(stored, now);
        if (!board.planned.some((x) => x.key === p.key)) {
          log.done[p.key] = { at: now, outcome: "stale" };
          continue;
        }
        if (!read) continue;
      }
      const view = findView(board, p.mr);
      const note = view ? noteFor(p.step, view, now) : null;
      const settle = (outcome) => {
        for (const d of due.filter((x) => x.mr === p.mr)) log.done[d.key] = { at: now, outcome: d.key === p.key ? outcome : "earlier" };
      };
      if (!view || !note) {
        settle("stale");
        continue;
      }
      const on = desktop && wanted(prefs, p.step);
      const overCap = !p.urgent && count >= values.dailyReminderCap;
      if (!on || overCap) {
        settle(on ? "held_cap" : "off");
        log = inboxed(log, note, now);
        continue;
      }
      const failure = await show(deps2, note, prefs);
      settle(failure ? "failed" : p.urgent ? "urgent" : "shown");
      if (!failure) log.onScreen[p.mr] = { step: p.step, at: now };
      log = shownOrFailed(inboxed(log, note, now), failure, now);
      if (!p.urgent && !failure) count += 1;
    }
    log = commentsInboxed(stored, board, log, now);
    const digestAt = momentToday(now, values.digestTime);
    const waitedBefore = board.waiting.filter((v) => (stored.cache.firstSeen[v.key] ?? now) < digestAt);
    if (working && !inSession && log.digestDay !== today && now >= digestAt && waitedBefore.length > 0) {
      const oldest = Math.max(...board.waiting.map((v) => v.clock.kind === "late" ? values.responseTargetMinutes + v.clock.minutes : v.clock.kind === "left" ? values.responseTargetMinutes - v.clock.minutes : 0));
      const n = board.waiting.length;
      const note = { id: `${NOTE_PREFIX}digest`, mr: null, title: `${n === 1 ? "1 review waits" : `${n} reviews wait`} on you, the oldest for ${duration(oldest)}`, context: "Balto \xB7 today", buttons: [{ label: "Open the queue", does: "queue" }], urgent: false, kind: "digest", event: `${n === 1 ? "1 review waits" : `${n} reviews wait`} on you, the oldest for ${duration(oldest)}` };
      if (desktop && prefs.digest) {
        const failure = await show(deps2, note, prefs);
        if (!failure) log.onScreen.digest = { step: "digest", at: now };
        log = shownOrFailed(log, failure, now);
      }
      log = { ...inboxed(log, note, now), digestDay: today };
    }
    const waitingOver = [...board.waiting, ...board.mine.filter((v) => v.onMe || v.state === "needs_reviewer")];
    if (working && log.weekendDay !== today && bernTime(now) >= values.preWeekendCheckTime && waitingOver.length > 0 && lastWorkingDay(stored, now)) {
      const n = waitingOver.length;
      const note = { id: `${NOTE_PREFIX}weekend`, mr: null, title: `${n === 1 ? "1 MR would" : `${n} MRs would`} wait over the weekend`, context: waitingOver.slice(0, 3).map((v) => `!${v.iid}`).join(" \xB7 "), buttons: [{ label: "Open the queue", does: "queue" }], urgent: false, kind: "weekend", event: `${n === 1 ? "1 MR would" : `${n} MRs would`} wait over the weekend` };
      if (desktop && prefs.weekend) {
        const failure = await show(deps2, note, prefs);
        if (!failure) log.onScreen.weekend = { step: "weekend", at: now };
        log = shownOrFailed(log, failure, now);
      }
      log = { ...inboxed(log, note, now), weekendDay: today };
    }
    const horizon = new Date(Date.parse(now) - INBOX_DAYS * 24 * 36e5).toISOString();
    log.done = Object.fromEntries(Object.entries(log.done).filter(([, d]) => d.at >= horizon));
    await save(deps2.chrome, { log });
  }
  async function withdrawAll(deps2) {
    const { log } = await load(deps2.chrome);
    for (const key of Object.keys(log.onScreen)) await deps2.chrome.notifications.clear(`${NOTE_PREFIX}${key}`);
    await save(deps2.chrome, { log: { ...log, onScreen: {} } });
  }
  async function noteButtons(deps2, id) {
    const stored = await load(deps2.chrome);
    const key = id.slice(NOTE_PREFIX.length);
    if (key === "digest" || key === "weekend") return { mr: null, buttons: ["queue"] };
    const shown = stored.log.onScreen[key];
    const view = findView(boardOf(stored, deps2.now()), key);
    const note = shown && view ? noteFor(shown.step, view, deps2.now()) : null;
    return { mr: key, buttons: note ? note.buttons.map((b) => b.does) : ["open"] };
  }
  async function testNotification(deps2) {
    const permission = await deps2.chrome.notifications.getPermissionLevel();
    const { settings } = await load(deps2.chrome);
    if (permission !== "granted") return { permission, failure: null };
    const failure = await show(deps2, { id: `${NOTE_PREFIX}test`, mr: null, title: "Balto can remind you here", context: "This is a test. Nothing is waiting.", buttons: [], urgent: false, kind: "test", event: "Balto can remind you here" }, settings.prefs);
    return { permission, failure };
  }
  function deliveryStatus(stored, now, permission, host = "chrome") {
    const desktop = host === "chrome";
    const cap = valuesOf(stored).dailyReminderCap;
    const shown = shownToday(stored.log, now);
    const base = { shownToday: shown, cap, lastFailure: stored.log.lastFailure };
    if (!stored.settings.notifications) return { ...base, going: false, words: desktop ? "Off: you turned reminders on the desktop off." : "Off: you turned the reminders off." };
    if (permission !== "granted") return { ...base, going: false, words: "Blocked: Chrome does not let Balto show notifications." };
    if (stored.cache.unreachableSince) return { ...base, going: false, words: "Held: GitLab cannot be reached, so Balto cannot check that a reminder is still true." };
    const me = stored.settings.me?.username ?? "";
    const clock = createWorkingClock(() => hoursOfFile(myFileOf(stored), stored.cache.space?.team.value?.holidays ?? []));
    if (!clock.isWorkingAt(me, now)) return { ...base, going: false, words: `Held until ${dayAndTime(clock.nextDeliveryMoment(me, now, true))}: outside your working hours, on time off or away. Even urgent ones wait.` };
    if (stored.log.session && stored.log.session.until > now) return { ...base, going: false, words: `Held until ${timeOfDay(stored.log.session.until)}: you are in a review session. Urgent ones still come.` };
    if (shown >= cap) return { ...base, going: false, words: `Today's ${cap} reminders are used. Urgent ones still come.` };
    return { ...base, going: true, words: desktop ? `Reminders reach your desktop now: ${shown} of ${cap} today.` : `Reminders reach you now: ${shown} of ${cap} today.` };
  }

  // extension-next-2/src/engine/choices.ts
  function commitChoices(now, file, holidays = []) {
    const hours = hoursOfFile(file, holidays);
    const clock = createWorkingClock(() => hours);
    const choices = [{ label: "Within 1 hour", by: clock.instantAfter("me", now, 60) }];
    const day = localDateOf(BALTO_ZONE, Date.parse(now));
    const today = file.workingHours[weekdayOf(day)];
    const end = today ? parseLocalTime(today.to) : null;
    if (end !== null) {
      const endAt = new Date(localToUtcMs(BALTO_ZONE, day, end)).toISOString();
      if (Date.parse(endAt) - Date.parse(now) > 90 * 6e4) choices.push({ label: "By end of day", by: endAt });
    }
    const tomorrowStart = clock.nextDeliveryMoment("me", new Date(Date.parse(now) + 12 * 36e5).toISOString(), true);
    choices.push({ label: "Tomorrow morning", by: clock.instantAfter("me", tomorrowStart, 60) });
    return choices.filter((c, i, all) => all.findIndex((x) => x.by === c.by) === i && c.by > now);
  }

  // extension-next-2/src/claude/protocol.ts
  var BRIDGE = "balto-claude";
  var BRIDGE_MIN = 2;
  var SECRET = /^[A-Za-z0-9_-]{1,200}$/;
  var LOOPBACK = /* @__PURE__ */ new Set(["127.0.0.1", "localhost"]);
  var codeOf = (address, secret) => `${address.replace(/\/+$/, "")}#${secret}`;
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

  // extension-next-2/src/claude/client.ts
  var REFUSALS = ["code_invalid", "not_from_balto", "busy", "too_long", "empty", "not_found", "no_conversation", "no_claude_panel", "too_many"];
  var QUICK_MS = 1e4;
  var WAITING_MS = 25e3;
  function createClient(o) {
    const { base, secret } = o;
    async function ask(method, path, body, timeout = QUICK_MS) {
      let response;
      try {
        response = await o.fetch(`${base}${path}`, { method, credentials: "omit", cache: "no-store", headers: { Accept: "application/json", Authorization: `Bearer ${secret}`, ...body === void 0 ? {} : { "Content-Type": "application/json" } }, ...body === void 0 ? {} : { body: JSON.stringify(body) }, signal: AbortSignal.timeout(timeout) });
      } catch {
        return { ok: false, error: "unreachable" };
      }
      let json;
      try {
        json = await response.json();
      } catch {
        json = null;
      }
      if (typeof json !== "object" || json === null || Array.isArray(json)) return { ok: false, error: "not_bridge" };
      const value = json;
      if (!response.ok) return { ok: false, error: typeof value.error === "string" && REFUSALS.includes(value.error) ? value.error : "not_bridge" };
      return { ok: true, value };
    }
    const done = async (path, body) => {
      const answer2 = await ask("POST", path, body);
      return answer2.ok ? { ok: true, value: null } : answer2;
    };
    const NOT_BRIDGE = { ok: false, error: "not_bridge" };
    const projectOf = (value) => {
      const p = typeof value === "object" && value !== null ? value : {};
      return typeof p.name === "string" && p.name ? { name: p.name, branch: typeof p.branch === "string" && p.branch ? p.branch : null } : null;
    };
    const openOf = (value) => {
      if (!Array.isArray(value)) return [];
      const list = [];
      for (const item of value) {
        const s2 = typeof item === "object" && item !== null ? item : {};
        if (typeof s2.id !== "string" || !s2.id || typeof s2.title !== "string" || typeof s2.running !== "boolean" || typeof s2.lastAt !== "string") continue;
        list.push({ id: s2.id, title: s2.title, project: projectOf(s2.project), where: s2.where === "vscode" || s2.where === "terminal" ? s2.where : "other", running: s2.running, lastAt: s2.lastAt });
      }
      return list;
    };
    const listOf = (value) => {
      if (!Array.isArray(value)) return null;
      const list = [];
      for (const item of value) {
        const s2 = typeof item === "object" && item !== null ? item : {};
        if (typeof s2.id !== "string" || typeof s2.title !== "string" || typeof s2.running !== "boolean" || typeof s2.next !== "number" || typeof s2.startedAt !== "string" || typeof s2.lastAt !== "string") return null;
        list.push({ id: s2.id, title: s2.title, running: s2.running, next: s2.next, startedAt: s2.startedAt, lastAt: s2.lastAt, project: projectOf(s2.project) });
      }
      return list;
    };
    const withList = (answer2) => {
      if (!answer2.ok) return answer2;
      const sessions = listOf(answer2.value.sessions);
      return sessions ? { ok: true, value: { sessions } } : NOT_BRIDGE;
    };
    const withLists = (answer2) => {
      const list = withList(answer2);
      return list.ok && answer2.ok ? { ok: true, value: { sessions: list.value.sessions, open: openOf(answer2.value.open) } } : list.ok ? NOT_BRIDGE : list;
    };
    const named = (session) => `session=${encodeURIComponent(session)}`;
    return {
      async hello() {
        const answer2 = await ask("GET", "/v1/hello");
        if (!answer2.ok) return answer2;
        const v = answer2.value;
        if (v.bridge !== BRIDGE || typeof v.version !== "number" || typeof v.workspace !== "string") return NOT_BRIDGE;
        if (v.version < BRIDGE_MIN) return { ok: false, error: "bridge_old" };
        const sessions = listOf(v.sessions);
        return sessions ? { ok: true, value: { bridge: BRIDGE, version: v.version, workspace: v.workspace, project: projectOf(v.project), sessions, open: openOf(v.open) } } : NOT_BRIDGE;
      },
      /** UC-37 A8: the conversations that were started from Balto, where Claude is working first; and the sessions open elsewhere (UC-37 A11). */
      sessions: async () => withLists(await ask("GET", "/v1/sessions")),
      /** The events of one conversation from `from` on, with the list. With `wait`, the bridge holds the answer until there is something new, there or in the list. */
      async events(session, from, wait) {
        const answer2 = await ask("GET", `/v1/events?${named(session)}&from=${from}${wait ? "&wait=1" : ""}`, void 0, wait ? WAITING_MS : QUICK_MS);
        if (!answer2.ok) return answer2;
        const v = answer2.value;
        const sessions = listOf(v.sessions);
        if (!Array.isArray(v.events) || typeof v.first !== "number" || typeof v.next !== "number" || !sessions) return NOT_BRIDGE;
        return { ok: true, value: { events: v.events, first: v.first, next: v.next, running: v.running === true, sessions, open: openOf(v.open) } };
      },
      /** UC-37 A11: what a session open elsewhere said lately, read whole. */
      async transcript(session) {
        const answer2 = await ask("GET", `/v1/transcript?${named(session)}`);
        if (!answer2.ok) return answer2;
        const v = answer2.value;
        const sessions = listOf(v.sessions);
        if (!Array.isArray(v.events) || !sessions) return NOT_BRIDGE;
        return { ok: true, value: { events: v.events, running: v.running === true, sessions, open: openOf(v.open) } };
      },
      /** UC-37 A11: one more conversation, which continues the session open elsewhere as a copy. Its id, and the list with it. */
      async copy(from) {
        const answer2 = await ask("POST", "/v1/copy", { from });
        const list = withList(answer2);
        if (!answer2.ok || !list.ok) return list.ok ? NOT_BRIDGE : list;
        return typeof answer2.value.session === "string" ? { ok: true, value: { session: answer2.value.session, sessions: list.value.sessions } } : NOT_BRIDGE;
      },
      async prompt(session, text2) {
        const answer2 = await ask("POST", "/v1/prompt", { session, text: text2 });
        const list = withList(answer2);
        if (!answer2.ok || !list.ok) return list.ok ? NOT_BRIDGE : list;
        return typeof answer2.value.next === "number" ? { ok: true, value: { next: answer2.value.next, sessions: list.value.sessions } } : NOT_BRIDGE;
      },
      stop: (session) => done("/v1/stop", { session }),
      /** UC-37 A4: one more conversation. Its id, and the list with it in it. */
      async fresh() {
        const answer2 = await ask("POST", "/v1/new");
        const list = withList(answer2);
        if (!answer2.ok || !list.ok) return list.ok ? NOT_BRIDGE : list;
        return typeof answer2.value.session === "string" ? { ok: true, value: { session: answer2.value.session, sessions: list.value.sessions } } : NOT_BRIDGE;
      },
      open: (session) => done("/v1/open", { session }),
      /** UC-37 A9: forgets one conversation. The list without it. */
      close: async (session) => withList(await ask("POST", "/v1/close", { session }))
    };
  }

  // extension-next-2/src/engine/claude.ts
  var isClaudeMessage = (message) => typeof message?.type === "string" && message.type.startsWith("claude:");
  var addressOf = (base) => base.replace(/^http:\/\//, "");
  async function kept(chrome2) {
    const raw = (await chrome2.storage.local.get("claude")).claude;
    if (!raw || typeof raw.base !== "string" || typeof raw.secret !== "string") return null;
    const parsed = parseCode(codeOf(raw.base, raw.secret));
    return parsed && parsed.base === raw.base ? { base: raw.base, secret: raw.secret, workspace: typeof raw.workspace === "string" ? raw.workspace : "" } : null;
  }
  async function turnedOn(chrome2) {
    const settings = (await chrome2.storage.local.get("settings")).settings;
    return settings?.claudeTab === true;
  }
  async function forgetClaude(chrome2) {
    await chrome2.storage.local.set({ claude: null });
  }
  var answer = (result) => result.ok ? { ok: true, data: result.value } : result;
  async function handleClaude(deps2, message) {
    const { chrome: chrome2 } = deps2;
    if (!await turnedOn(chrome2)) return { ok: false, error: "off" };
    if (message.type === "claude:connect") {
      const parsed = parseCode(message.code);
      if (!parsed) return { ok: false, error: "not_a_code" };
      if (!await chrome2.permissions.contains({ origins: [parsed.pattern] })) return { ok: false, error: "not_allowed" };
      const hello = await createClient({ base: parsed.base, secret: parsed.secret, fetch: deps2.fetch }).hello();
      if (!hello.ok) return hello;
      await chrome2.storage.local.set({ claude: { base: parsed.base, secret: parsed.secret, workspace: hello.value.workspace } });
      return { ok: true, data: { state: "connected", address: addressOf(parsed.base), workspace: hello.value.workspace, project: hello.value.project, sessions: hello.value.sessions, open: hello.value.open } };
    }
    if (message.type === "claude:disconnect") {
      await forgetClaude(chrome2);
      return { ok: true, data: { state: "none" } };
    }
    const link = await kept(chrome2);
    if (message.type === "claude:state") {
      if (!link) return { ok: true, data: { state: "none" } };
      const hello = await createClient({ ...link, fetch: deps2.fetch }).hello();
      const address = addressOf(link.base);
      if (!hello.ok) return { ok: true, data: { state: "lost", reason: hello.error, address, workspace: link.workspace } };
      return { ok: true, data: { state: "connected", address, workspace: hello.value.workspace, project: hello.value.project, sessions: hello.value.sessions, open: hello.value.open } };
    }
    if (!link) return { ok: false, error: "not_connected" };
    const client = createClient({ ...link, fetch: deps2.fetch });
    if (message.type === "claude:sessions") return answer(await client.sessions());
    if (message.type === "claude:new") return answer(await client.fresh());
    if (message.type === "claude:copy") {
      if (typeof message.from !== "string" || !message.from) return { ok: false, error: "no_conversation" };
      const added = await client.copy(message.from);
      if (!added.ok) return added;
      const taken = await client.prompt(added.value.session, String(message.text));
      return taken.ok ? { ok: true, data: { session: added.value.session, ...taken.value } } : taken;
    }
    if (message.type === "claude:prompt" && message.session === null) {
      const added = await client.fresh();
      if (!added.ok) return added;
      const taken = await client.prompt(added.value.session, String(message.text));
      return taken.ok ? { ok: true, data: { session: added.value.session, ...taken.value } } : taken;
    }
    const session = message.session;
    if (typeof session !== "string" || !session) return { ok: false, error: "no_conversation" };
    switch (message.type) {
      case "claude:events":
        return answer(await client.events(session, Number.isInteger(message.from) && message.from >= 0 ? message.from : 0, message.wait === true));
      case "claude:prompt": {
        const taken = await client.prompt(session, String(message.text));
        return taken.ok ? { ok: true, data: { session, ...taken.value } } : taken;
      }
      case "claude:transcript":
        return answer(await client.transcript(session));
      case "claude:stop":
        return answer(await client.stop(session));
      case "claude:open":
        return answer(await client.open(session));
      case "claude:close":
        return answer(await client.close(session));
      default:
        return { ok: false, error: "not_found" };
    }
  }

  // extension-next-2/src/engine/tree.ts
  var STAGES = ["draft", "checks", "review", "author", "ready"];
  var STAGE_OF = { draft: "draft", automated_checks: "checks", needs_reviewer: "review", waiting_for_review: "review", with_author: "author", ready_to_merge: "ready" };
  var PRESSING = ["none", "ok", "soon", "late"];
  var stageOf = (view) => view.draft ? "draft" : STAGE_OF[view.state] ?? null;
  function stepsOf(views) {
    const steps = STAGES.map((stage) => ({ stage, at: "ahead", count: 0, level: "none" }));
    for (const view of views) {
      const step = steps.find((s2) => s2.stage === stageOf(view));
      if (!step) continue;
      step.count += 1;
      step.at = "now";
      if (PRESSING.indexOf(view.level) > PRESSING.indexOf(step.level)) step.level = view.level;
    }
    const first = steps.findIndex((s2) => s2.at === "now");
    steps.forEach((step, i) => {
      if (i < first) step.at = "behind";
    });
    return steps;
  }
  var viewsOf = (node) => [node.view, ...node.children.flatMap(viewsOf)];
  var sizeOf = (node) => 1 + node.children.reduce((n, c) => n + sizeOf(c), 0);
  function treeOf(views, jiraBase) {
    const sorted = [...views].sort((a, b) => a.projectPath < b.projectPath ? -1 : a.projectPath > b.projectPath ? 1 : a.iid - b.iid);
    const nodes = new Map(sorted.map((view) => [view.key, { view, children: [], steps: stepsOf([view]) }]));
    const bySource = /* @__PURE__ */ new Map();
    for (const node of nodes.values()) bySource.set(`${node.view.projectPath}
${node.view.sourceBranch}`, node);
    const roots = [];
    for (const node of nodes.values()) {
      const parent = bySource.get(`${node.view.projectPath}
${node.view.targetBranch}`);
      let loops = parent === node;
      for (let up = parent, steps = 0; up && !loops && steps < nodes.size; steps += 1) {
        up = bySource.get(`${up.view.projectPath}
${up.view.targetBranch}`);
        if (up === node) loops = true;
      }
      if (parent && !loops) parent.children.push(node);
      else roots.push(node);
    }
    const groups = /* @__PURE__ */ new Map();
    for (const root of roots) {
      const ticket = root.view.ticket;
      const id = ticket ?? "";
      const group = groups.get(id) ?? { ticket, url: ticketLink(ticket, jiraBase), nodes: [], count: 0, steps: stepsOf([]) };
      group.nodes.push(root);
      group.count += sizeOf(root);
      group.steps = stepsOf([...group.nodes.flatMap(viewsOf)]);
      groups.set(id, group);
    }
    return [...groups.values()].sort((a, b) => a.ticket === null ? 1 : b.ticket === null ? -1 : a.ticket.localeCompare(b.ticket, "en", { numeric: true }));
  }

  // extension-next-2/src/engine/queue.ts
  var isDecision = (v) => !v.draft && v.state !== "draft" && !v.snoozedUntil && !v.dismissedAt && (v.onMe || v.role === "author" && v.state === "needs_reviewer");
  var left = (v) => v.clock.kind === "late" ? -v.clock.minutes : v.clock.kind === "left" ? v.clock.minutes : Number.MAX_SAFE_INTEGER;
  function byPressing(a, b) {
    const level = (v) => v.level === "late" ? 0 : v.level === "soon" ? 1 : 2;
    return level(a) - level(b) || Number(b.urgent) - Number(a.urgent) || left(a) - left(b) || b.heldMinutes - a.heldMinutes || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
  }
  function queueOf(board) {
    const all = [...board.waiting, ...board.mine, ...board.needsReviewer, ...board.team];
    const decisions = [...board.waiting, ...board.mine].filter(isDecision).sort(byPressing);
    const keys = new Set(decisions.map((v) => v.key));
    return { decisions, stages: { needs: stepsOf(decisions), mine: stepsOf(board.mine), team: stepsOf(all) }, elsewhere: stepsOf(all.filter((v) => !keys.has(v.key))) };
  }

  // extension-next-2/src/engine/service.ts
  function sameOrigin(a, b) {
    try {
      return new URL(a).origin.toLowerCase() === new URL(b).origin.toLowerCase();
    } catch {
      return false;
    }
  }
  function setupOf(stored) {
    const { settings, cache } = stored;
    if (!settings.base) return "address";
    if (!settings.me || cache.failure?.kind === "not_signed_in") return "signin";
    if (!settings.mode) return "team";
    return "ready";
  }
  function authorLimitOf(stored, board) {
    const limit = valuesOf(stored).authorOpenMrLimit;
    if (limit === null || stored.settings.mode !== "team") return null;
    const open = board.mine.filter((v) => v.role === "author" && !v.draft && (v.state === "waiting_for_review" || v.state === "needs_reviewer")).length;
    return open > limit ? { open, limit } : null;
  }
  function checkVersion(current, input) {
    const refusal = checkAgreement(input);
    const changes = current ? changesBetween(current, normalisedInput(input)) : [];
    return { refusal, changes };
  }
  function people(stored, board, now) {
    const space = stored.cache.space;
    if (!space || stored.settings.mode !== "team") return [];
    const all = allViews(board);
    return space.members.map((m) => ({
      username: m.username,
      name: m.name,
      role: isAdmin(m) ? "admin" : isDeveloper(m) ? "developer" : "other",
      usesBalto: m.file.value !== null,
      availability: m.file.value?.availability.state ?? null,
      awayUntil: m.file.value?.availability.until ?? null,
      // Counts only, never speed (rule 3).
      openReviews: all.filter((v) => v.state === "waiting_for_review" && v.holders.some((h) => h.username === m.username)).length,
      fileError: m.file.error,
      off: isOffToday(m.file.value, space.team.value?.holidays ?? [], now)
    }));
  }
  async function snapshotOf(deps2, stored, spaces = null) {
    const s2 = stored ?? await load(deps2.chrome);
    const now = deps2.now();
    const board = boardOf(s2, now);
    const me = s2.settings.me?.username ?? "";
    const mine = memberOf(s2.cache.space, me);
    const focus = (await deps2.chrome.storage.local.get("focus")).focus ?? null;
    const permission = await deps2.chrome.notifications.getPermissionLevel();
    const allowed = s2.settings.base ? await deps2.chrome.permissions.contains({ origins: [`${s2.settings.base}/*`] }) : true;
    if (spaces === null && setupOf(s2) === "team") {
      const found = await deps2.gitlab(s2.settings).spaces();
      spaces = isFailure(found) ? [] : found;
    }
    return {
      now,
      host: deps2.host ?? "chrome",
      setup: allowed ? setupOf(s2) : "address",
      base: s2.settings.base,
      me: s2.settings.me,
      mode: s2.settings.mode,
      space: s2.settings.space && s2.settings.mode === "team" ? { name: s2.cache.space?.team.value?.name ?? s2.settings.space.name, path: s2.settings.space.path, admin: isAdmin(mine), developer: mine ? isDeveloper(mine) : false } : null,
      spaces,
      waiting: board.waiting,
      mine: board.mine,
      needsReviewer: board.needsReviewer,
      team: board.team,
      dismissed: board.dismissed,
      snoozed: board.snoozed,
      links: s2.settings.base ? homeLinks(s2.settings.base, s2.settings.mode === "team" ? s2.settings.space?.path ?? null : null) : null,
      archivedProjects: s2.settings.mode === "team" ? (s2.cache.space?.team.value?.projects ?? []).map((p) => p.path).filter((path) => s2.cache.archived[path]?.archived === true) : [],
      iconOpens: s2.settings.iconOpens,
      // The member's own MRs only: what others wrote is on Home, where it is a decision or a number.
      tree: treeOf(board.mine, jiraBaseOf(s2)),
      queue: queueOf(board),
      jira: { url: jiraBaseOf(s2), own: s2.settings.jiraUrl !== null },
      claudeTab: s2.settings.claudeTab,
      offUntil: board.offUntil,
      readAt: s2.cache.readAt,
      failure: s2.cache.failure,
      unreachableSince: s2.cache.unreachableSince,
      gitlabVersion: s2.cache.gitlabVersion,
      spaceFailure: s2.cache.spaceFailure,
      myFile: myFileOf(s2),
      people: people(s2, board, now),
      teamFile: s2.settings.mode === "team" ? s2.cache.space?.team.value ?? null : null,
      inbox: inboxOf(s2.log, board, openComments(board, s2.cache.threads)),
      unread: s2.log.inbox.filter((e) => !e.read && e.kind !== COMMENTS).length,
      comments: { open: commentCount(openComments(board, s2.cache.threads)), unread: s2.log.inbox.some((e) => !e.read && e.kind === COMMENTS) },
      notifications: { enabled: s2.settings.notifications, permission, prefs: s2.settings.prefs, status: deliveryStatus(s2, now, permission, deps2.host) },
      alert: board.alert,
      theme: s2.settings.theme,
      own: s2.settings.own ?? DEFAULT_OWN,
      authorLimit: authorLimitOf(s2, board),
      session: s2.log.session && s2.log.session.until > now ? s2.log.session : null,
      tokenSet: Boolean(s2.settings.token),
      focus,
      commitChoices: s2.settings.me ? commitChoices(now, myFileOf(s2), s2.cache.space?.team.value?.holidays ?? []) : []
    };
  }
  function inboxOf(log, board, open = {}) {
    const views = allViews(board);
    const groups = /* @__PURE__ */ new Map();
    for (const entry of log.inbox) {
      const comments = entry.kind === COMMENTS && entry.mr !== null;
      const id = comments ? `${COMMENTS}|${entry.mr}` : entry.mr ?? entry.id;
      const group = groups.get(id);
      if (group) {
        group.entries.push(entry);
        group.unread ||= !entry.read;
        continue;
      }
      const view = entry.mr ? views.find((v) => v.key === entry.mr) ?? null : null;
      const count = comments ? open[entry.mr ?? ""]?.length ?? 0 : null;
      const needsMe = view !== null && !view.dismissedAt && (comments ? (count ?? 0) > 0 : view.onMe || view.role === "author" && view.state === "needs_reviewer" || view.actions.includes("reassign"));
      groups.set(id, { id, mr: entry.mr, comments: count, entries: [entry], view, settled: entry.mr !== null && view === null || count === 0, needsMe, unread: !entry.read });
    }
    return [...groups.values()];
  }
  async function applyIconClick(deps2, stored) {
    const allowed = stored.settings.base ? await deps2.chrome.permissions.contains({ origins: [`${stored.settings.base}/*`] }) : true;
    const panel = allowed && setupOf(stored) === "ready" && stored.settings.iconOpens === "panel" && Boolean(deps2.chrome.sidePanel?.setPanelBehavior) && Boolean(deps2.chrome.action.setPopup);
    try {
      await deps2.chrome.sidePanel?.setPanelBehavior?.({ openPanelOnActionClick: panel });
      await deps2.chrome.action.setPopup?.({ popup: panel ? "" : POPUP });
    } catch {
      await deps2.chrome.action.setPopup?.({ popup: POPUP }).catch(() => void 0);
    }
  }
  var POPUP = "ui/popup/popup.html";
  async function settleHidden(deps2) {
    const stored = await load(deps2.chrome);
    const now = deps2.now();
    const { log, cache } = stored;
    const board = boardOf(stored, now);
    const open = (key) => cache.mrs[key]?.observation.state === "opened" && (cache.mine.includes(key) || cache.team.includes(key));
    const dismissed = Object.fromEntries(Object.entries(log.dismissed).filter(([key]) => open(key) && !board.returnedKeys.includes(key)));
    const returned = Object.fromEntries([...Object.entries(log.returned), ...board.returnedKeys.map((key) => [key, now])].filter(([key]) => open(key)));
    const snoozes = Object.fromEntries(Object.entries(log.snoozes).filter(([key, until]) => until > now && open(key)));
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    if (same(dismissed, log.dismissed) && same(returned, log.returned) && same(snoozes, log.snoozes)) return;
    await save(deps2.chrome, { log: { ...log, dismissed, returned, snoozes } });
  }
  async function refreshSurfaces(deps2) {
    await settleHidden(deps2);
    await dispatch(deps2);
    const stored = await load(deps2.chrome);
    const badge = badgeOf(stored, boardOf(stored, deps2.now()));
    if (!badge.glow) deps2.pulse?.(false);
    await applyBadge(deps2.chrome, badge);
    if (badge.glow) deps2.pulse?.(true);
    await applyIconClick(deps2, stored);
    if (stored.settings.base) {
      const tabs = await deps2.chrome.tabs.query({ url: `${stored.settings.base}/*` });
      for (const tab of tabs) if (tab.id !== void 0) deps2.chrome.tabs.sendMessage(tab.id, { type: "balto:changed" }).catch(() => void 0);
    }
  }
  var CONTENT_SCRIPT_ID = "balto-gitlab";
  async function registerContentScript(deps2, base) {
    const existing = await deps2.chrome.scripting.getRegisteredContentScripts();
    if (existing.some((s2) => s2.id === CONTENT_SCRIPT_ID)) await deps2.chrome.scripting.unregisterContentScripts({ ids: [CONTENT_SCRIPT_ID] });
    await deps2.chrome.scripting.registerContentScripts([{ id: CONTENT_SCRIPT_ID, js: ["content/content.js"], matches: [`${base}/*`], runAt: "document_idle", persistAcrossSessions: true }]);
  }
  function findView2(board, key) {
    return allViews(board).find((v) => v.key === key);
  }
  var splitKey = (key) => ({ projectPath: key.slice(0, key.lastIndexOf("!")), iid: Number(key.slice(key.lastIndexOf("!") + 1)) });
  async function changeMine(deps2, change) {
    const stored = await load(deps2.chrome);
    const now = deps2.now();
    const { settings } = stored;
    if (settings.mode === "team" && settings.space && settings.me) {
      const result = await updateMyFile(deps2.gitlab(settings), settings.space, settings.me.username, change, now);
      if ("kind" in result) return result.kind === "needs_gitlab_tab" ? "Open GitLab in a tab to save this for your team, then try again." : `GitLab did not accept this: ${result.detail}`;
      const fresh = await load(deps2.chrome);
      const space = fresh.cache.space;
      if (space) {
        const members = space.members.map((m) => m.username === settings.me?.username ? { ...m, file: { ...m.file, value: result.file, blobId: null } } : m);
        await save(deps2.chrome, { cache: { ...fresh.cache, space: { ...space, members } }, local: result.file });
      } else {
        await save(deps2.chrome, { local: result.file });
      }
      return null;
    }
    await save(deps2.chrome, { local: prune(change(stored.local ?? emptyMemberFile()), now) });
    return null;
  }
  function writeError(failure) {
    if (failure.kind === "needs_gitlab_tab") return "GitLab did not open in a tab for this. Open GitLab, then try again.";
    if (failure.kind === "not_signed_in") return "You are not signed in to GitLab.";
    return `GitLab did not accept this: ${failure.detail}`;
  }
  async function setReviewers(deps2, key, usernames) {
    const stored = await load(deps2.chrome);
    const gitlab = deps2.gitlab(stored.settings);
    const ids = [];
    for (const username of usernames) {
      const known = stored.cache.space?.members.find((m) => m.username === username)?.id;
      const id = known ?? await gitlab.userId(username);
      if (typeof id !== "number") return writeError(id);
      ids.push(id);
    }
    const { projectPath: projectPath2, iid } = splitKey(key);
    const failure = await gitlab.setReviewers(projectPath2, iid, ids);
    if (failure) return writeError(failure);
    await readOne(deps2, projectPath2, iid);
    return null;
  }
  async function act(deps2, message) {
    const stored = await load(deps2.chrome);
    const me = stored.settings.me?.username;
    if (!me) return "Balto is not set up.";
    const view = findView2(boardOf(stored, deps2.now()), message.key);
    if (!view) return "Balto does not know this MR any more. Refresh and try again.";
    const others = view.holders.filter((h) => h.username !== me).map((h) => h.username);
    const target = "username" in message && message.username && message.username !== me ? stored.cache.space?.members.find((m) => m.username === message.username) : void 0;
    if (target && isOffToday(target.file.value, stored.cache.space?.team.value?.holidays ?? [], deps2.now())) return `${target.name} is off. Balto does not assign a review to someone who is off.`;
    switch (message.act) {
      case "set_reviewer":
        if (!view.actions.includes("set_reviewer") && view.role !== "author") return "Only the author sets the reviewer here.";
        return setReviewers(deps2, message.key, [message.username]);
      case "take":
        if (!view.actions.includes("take")) return "This review cannot be taken now.";
        return setReviewers(deps2, message.key, [me]);
      case "reassign":
        if (!view.actions.includes("reassign")) return "This review cannot be reassigned yet.";
        return setReviewers(deps2, message.key, [message.username]);
      case "hand_off": {
        if (!view.onMe) return "This review is not yours to hand off.";
        if (message.wrongPerson) {
          const error = await changeMine(deps2, (f) => ({ ...f, declined: [...f.declined, { project: view.projectPath, iid: view.iid, reason: "wrong_person", at: deps2.now() }] }));
          if (error) return error;
        }
        return setReviewers(deps2, message.key, message.username ? [...others, message.username] : others);
      }
      case "commit": {
        if (!view.onMe) return "This review is not yours.";
        const made = deps2.now();
        return changeMine(deps2, (f) => ({ ...f, commitments: [...f.commitments.filter((c) => !(c.project === view.projectPath && c.iid === view.iid && c.round === view.round)), { project: view.projectPath, iid: view.iid, round: view.round, by: message.by, made }] }));
      }
      case "snooze": {
        const log = { ...stored.log, snoozes: { ...stored.log.snoozes } };
        if (message.until) log.snoozes[message.key] = message.until;
        else delete log.snoozes[message.key];
        await save(deps2.chrome, { log });
        return null;
      }
      case "dismiss": {
        if (view.dismissedAt) return null;
        const returned = { ...stored.log.returned };
        delete returned[message.key];
        await save(deps2.chrome, { log: { ...stored.log, returned, dismissed: { ...stored.log.dismissed, [message.key]: { at: deps2.now(), round: view.round, held: view.onMe } } } });
        return null;
      }
      case "restore": {
        const dismissed = { ...stored.log.dismissed };
        delete dismissed[message.key];
        await save(deps2.chrome, { log: { ...stored.log, dismissed } });
        return null;
      }
    }
  }
  async function chooseSpace(deps2, mode, space) {
    const stored = await load(deps2.chrome);
    await save(deps2.chrome, { settings: { ...stored.settings, mode, space }, cache: { ...stored.cache, space: null, team: [], teamReadAt: null, spaceFailure: null, teamWatchingSince: null } });
    await syncMine(deps2);
    if (mode === "team") {
      await syncTeam(deps2);
      const after2 = await load(deps2.chrome);
      const me = after2.settings.me?.username;
      const own = memberOf(after2.cache.space, me ?? "");
      if (own && own.file.value === null && own.file.error === null && own.accessLevel >= ACCESS.developer) {
        const local = after2.local ?? emptyMemberFile();
        await changeMine(deps2, () => local);
      }
    }
  }
  var READ_ONLY = /* @__PURE__ */ new Set(["snapshot", "mr", "focus", "agreement:check", "agreement:history"]);
  async function handle(deps2, message) {
    let error = null;
    let data;
    let spaces = null;
    switch (message.type) {
      case "snapshot":
        break;
      case "setup:use": {
        const base = message.base.replace(/\/+$/, "");
        const stored = await load(deps2.chrome);
        const token = stored.settings.base && sameOrigin(stored.settings.base, base) ? stored.settings.token : null;
        await save(deps2.chrome, { settings: { ...stored.settings, base, token, me: null, mode: null, space: null }, cache: { ...stored.cache, failure: null } });
        await registerContentScript(deps2, base);
        return handle(deps2, { type: "setup:signin" });
      }
      case "setup:signin": {
        const stored = await load(deps2.chrome);
        if (!stored.settings.base) break;
        const gitlab = deps2.gitlab(stored.settings);
        const me = await gitlab.me();
        if (isFailure(me)) {
          error = me.kind === "gitlab_unavailable" ? "GitLab cannot be reached." : me.detail;
          await save(deps2.chrome, { cache: { ...stored.cache, failure: me } });
          break;
        }
        if (me === null) {
          await save(deps2.chrome, { settings: { ...stored.settings, me: null }, cache: { ...stored.cache, failure: { kind: "not_signed_in", detail: "Not signed in to GitLab." } } });
          break;
        }
        const changed = stored.settings.me && stored.settings.me.username !== me.username;
        if (changed) await withdrawAll(deps2);
        await save(deps2.chrome, {
          settings: { ...stored.settings, me, ...changed ? { mode: null, space: null } : {} },
          cache: changed ? { ...stored.cache, mrs: {}, mine: [], team: [], failure: null } : { ...stored.cache, failure: null },
          ...changed ? { log: EMPTY_LOG, local: null } : {}
        });
        const found = await gitlab.spaces();
        spaces = isFailure(found) ? [] : found;
        break;
      }
      case "setup:alone":
        await chooseSpace(deps2, "alone", null);
        break;
      case "setup:switch": {
        const stored = await load(deps2.chrome);
        await save(deps2.chrome, { settings: { ...stored.settings, mode: null, space: null }, cache: { ...stored.cache, space: null, team: [], spaceFailure: null, teamWatchingSince: null } });
        break;
      }
      case "setup:space": {
        const stored = await load(deps2.chrome);
        const space = await deps2.gitlab(stored.settings).space(message.path);
        if (isFailure(space)) {
          error = `${message.path} cannot be read: ${space.detail}`;
          break;
        }
        await chooseSpace(deps2, "team", space);
        break;
      }
      case "refresh":
        await syncMine(deps2, { force: true });
        await syncTeam(deps2, { force: true });
        break;
      case "page:mr":
        await readOne(deps2, message.projectPath, message.iid);
        break;
      case "mr":
        break;
      case "act":
        error = await act(deps2, message);
        break;
      case "ticket":
        if (message.keys.length === 0) error = "No merge request was named.";
        for (const key of message.keys) {
          error ??= await act(deps2, message.act === "snooze" ? { type: "act", act: "snooze", key, until: message.until ?? null } : { type: "act", act: message.act, key });
        }
        break;
      case "availability":
        error = await changeMine(deps2, (f) => ({ ...f, availability: message.availability }));
        break;
      case "hours":
        error = await changeMine(deps2, (f) => ({ ...f, workingHours: message.workingHours }));
        break;
      case "timeoff:add":
        if (!(message.from < message.to)) {
          error = "The time off must end after it starts.";
          break;
        }
        error = await changeMine(deps2, (f) => ({ ...f, timeOff: [...f.timeOff, { from: message.from, to: message.to }].sort((a, b) => a.from < b.from ? -1 : 1) }));
        break;
      case "timeoff:remove":
        error = await changeMine(deps2, (f) => ({ ...f, timeOff: f.timeOff.filter((_, i) => i !== message.index) }));
        break;
      case "settings": {
        const stored = await load(deps2.chrome);
        const refusal = message.own ? checkOwn(message.own) : null;
        if (refusal) {
          error = refusal.message;
          break;
        }
        const jira = message.jiraUrl?.trim().replace(/\/+$/, "") || null;
        if (jira && !/^https?:\/\/[^\s/]+(\/[^\s]*)?$/.test(jira)) {
          error = "A Jira address starts with https:// or http://.";
          break;
        }
        const next = { ...stored.settings };
        if (message.jiraUrl !== void 0) next.jiraUrl = jira;
        if (message.notifications !== void 0) next.notifications = message.notifications;
        if (message.token !== void 0) next.token = message.token?.trim() || null;
        if (message.prefs !== void 0) next.prefs = { ...stored.settings.prefs, ...message.prefs };
        if (message.theme !== void 0) next.theme = message.theme;
        if (message.iconOpens !== void 0) next.iconOpens = message.iconOpens;
        if (message.own !== void 0) next.own = message.own ? { ...message.own, urgentLabel: message.own.urgentLabel.trim() } : null;
        if (message.claudeTab !== void 0) next.claudeTab = message.claudeTab;
        await save(deps2.chrome, { settings: next });
        if (message.claudeTab === false) await forgetClaude(deps2.chrome);
        break;
      }
      case "notify:test": {
        const result = await testNotification(deps2);
        if (result.permission !== "granted") error = "Chrome blocks Balto's notifications. Allow them for Chrome in your system settings.";
        else if (result.failure) error = `Chrome did not show it: ${result.failure}`;
        data = result;
        break;
      }
      case "forget": {
        await deps2.chrome.scripting.unregisterContentScripts({ ids: [CONTENT_SCRIPT_ID] }).catch(() => void 0);
        await forget(deps2.chrome);
        break;
      }
      case "inbox:read": {
        const stored = await load(deps2.chrome);
        const under = message.comments === true;
        await save(deps2.chrome, { log: { ...stored.log, inbox: stored.log.inbox.map((e) => e.kind === COMMENTS === under ? { ...e, read: true } : e) } });
        break;
      }
      case "session": {
        const stored = await load(deps2.chrome);
        const until = message.minutes ? new Date(Date.parse(deps2.now()) + message.minutes * 6e4).toISOString() : null;
        await save(deps2.chrome, { log: { ...stored.log, session: until ? { until } : null } });
        break;
      }
      case "focus":
        await deps2.chrome.storage.local.set({ focus: message.key ? { key: message.key, sheet: message.sheet ?? null } : null });
        break;
      case "space:groups": {
        const stored = await load(deps2.chrome);
        const groups = await deps2.gitlab(stored.settings).groups();
        if (isFailure(groups)) error = groups.detail;
        else data = groups;
        break;
      }
      case "space:projects": {
        const stored = await load(deps2.chrome);
        const projects = await deps2.gitlab(stored.settings).groupProjects(message.groupId);
        if (isFailure(projects)) error = projects.detail;
        else data = projects;
        break;
      }
      case "space:create": {
        const stored = await load(deps2.chrome);
        if (!stored.settings.me) break;
        const gitlab = deps2.gitlab(stored.settings);
        const existing = await gitlab.spaces();
        const result = await createSpace(gitlab, { groupId: message.groupId, name: message.name.trim(), me: stored.settings.me.username, projects: message.projects, now: deps2.now() });
        if ("kind" in result) {
          const found = isFailure(existing) ? [] : existing;
          error = found.length > 0 && /taken/.test(result.detail) ? `A team space exists already: ${found.map((s2) => s2.path).join(", ")}. Open it from Setup.` : writeError(result);
          break;
        }
        data = result.created;
        await chooseSpace(deps2, "team", result.ref);
        break;
      }
      case "team:projects": {
        const stored = await load(deps2.chrome);
        if (!stored.settings.space) break;
        const result = await updateTeamFile(deps2.gitlab(stored.settings), stored.settings.space, (t) => ({ ...t, projects: message.paths.map((path) => ({ path })) }), "Balto: the projects the team tracks");
        if (isWriteFailure(result)) error = writeError(result);
        else await syncTeam(deps2);
        break;
      }
      case "agreement:check": {
        const stored = await load(deps2.chrome);
        data = checkVersion(stored.cache.space?.team.value?.agreement, message.agreement);
        break;
      }
      case "team:agreement": {
        const stored = await load(deps2.chrome);
        if (!stored.settings.space || !stored.settings.me) break;
        const current = stored.cache.space?.team.value?.agreement;
        const check = checkVersion(current, message.agreement);
        if (check.refusal) {
          error = check.refusal.message;
          break;
        }
        if (current && check.changes.length === 0) {
          error = `Nothing changes against version ${current.version}.`;
          break;
        }
        const me = stored.settings.me.username;
        const values = normalisedInput(message.agreement);
        let published = 0;
        const result = await updateTeamFile(
          deps2.gitlab(stored.settings),
          stored.settings.space,
          (t) => {
            published = t.agreement.version + 1;
            return { ...t, agreement: { ...values, version: published, publishedAt: deps2.now(), publishedBy: me } };
          },
          `Balto: working agreement, version by ${me}`
        );
        if (isWriteFailure(result)) error = writeError(result);
        else {
          data = { version: published };
          await syncTeam(deps2);
        }
        break;
      }
      case "agreement:history": {
        const stored = await load(deps2.chrome);
        if (!stored.settings.space) {
          data = [];
          break;
        }
        const history = await agreementHistory(deps2.gitlab(stored.settings), stored.settings.space);
        if (isFailure(history)) error = `The history cannot be read from GitLab: ${history.detail}`;
        else data = history;
        break;
      }
    }
    if (!READ_ONLY.has(message.type)) await refreshSurfaces(deps2);
    const snapshot = await snapshotOf(deps2, void 0, spaces);
    return error ? { ok: false, error, snapshot } : { ok: true, snapshot, ...data !== void 0 ? { data } : {} };
  }

  // extension-next-2/src/engine/note_click.ts
  async function noteClicked(deps2, surface2, id, button) {
    if (!id.startsWith(NOTE_PREFIX)) return;
    const { mr, buttons } = await noteButtons(deps2, id);
    const does = button === null ? null : buttons[button];
    await deps2.chrome.notifications.clear(id);
    if (!mr || does === "queue") return surface2.openHome();
    if (does === "wait") return;
    const stored = await load(deps2.chrome);
    const url = stored.cache.mrs[mr]?.observation.webUrl;
    if (does === "set_reviewer" || does === "reassign") {
      const username = boardOf(stored, deps2.now()).mine.find((v) => v.key === mr)?.suggestion?.username;
      if (username && (await handle(deps2, { type: "act", act: does, key: mr, username })).ok) return;
    }
    const sheet = does === "commit" ? "commit" : does === "cant_review" ? "cant" : does === "choose" ? "someone" : null;
    await deps2.chrome.storage.local.set({ focus: { key: mr, sheet } });
    const where = url ? await surface2.openMr(url, sheet !== null) : void 0;
    if ((sheet || button === null) && where !== void 0) await surface2.openPanel(where);
  }

  // extension-next-2/src/engine/index.ts
  var api = chrome;
  var pulseTimer;
  var pulseFrame = 0;
  function pulse(on) {
    if (!on) {
      clearInterval(pulseTimer);
      pulseTimer = void 0;
      return;
    }
    if (pulseTimer !== void 0) return;
    pulseTimer = setInterval(() => {
      pulseFrame = (pulseFrame + 1) % ALERT_FRAME_COUNT;
      void chrome.action.setIcon({ path: iconPaths(true, pulseFrame) }).catch(() => void 0);
    }, 350);
  }
  var viaFetch = (...args) => fetch(...args);
  var deps = {
    pulse,
    chrome: api,
    now: () => (/* @__PURE__ */ new Date()).toISOString(),
    gitlab: (settings) => createGitLab({ base: settings.base ?? "", http: createHttp({ chrome: api, base: settings.base ?? "", token: settings.token, fetch: viaFetch }), jiraBase: null })
  };
  var tail = Promise.resolve();
  function serial(work) {
    const next = tail.then(work, work);
    tail = next.catch(() => void 0);
    return next;
  }
  var ALARMS = { mine: 2, team: 5, dispatch: 1 };
  async function start() {
    await api.storage.local.setAccessLevel?.({ accessLevel: "TRUSTED_CONTEXTS" });
    for (const [name, minutes2] of Object.entries(ALARMS)) if (!await chrome.alarms.get(name)) await api.alarms.create(name, { periodInMinutes: minutes2, delayInMinutes: 0.1 });
    const stored = await load(api);
    if (stored.settings.base) await registerContentScript(deps, stored.settings.base).catch(() => void 0);
    await serial(() => refreshSurfaces(deps));
  }
  chrome.runtime.onInstalled.addListener(() => void start());
  chrome.runtime.onStartup.addListener(() => void start());
  chrome.alarms.onAlarm.addListener((alarm) => {
    void serial(async () => {
      if (alarm.name === "mine") await syncMine(deps);
      if (alarm.name === "team") await syncTeam(deps);
      await refreshSurfaces(deps);
    });
  });
  var PAGE_MESSAGES = /* @__PURE__ */ new Set(["page:mr", "page:view", "page:sidepanel", "act"]);
  var PAGE_ACTS = /* @__PURE__ */ new Set(["set_reviewer", "take", "reassign", "dismiss", "restore"]);
  async function openMr(url) {
    const tab = (await chrome.tabs.query({ url: `${url.split("#")[0]}*` })).find((t) => sameMr(t.url, url));
    if (tab?.id !== void 0) {
      await chrome.tabs.update(tab.id, { active: true });
      if (tab.windowId !== void 0) await chrome.windows.update(tab.windowId, { focused: true }).catch(() => void 0);
      return tab.windowId;
    }
    return (await chrome.tabs.create({ url })).windowId;
  }
  async function fromPage(message, tabId) {
    if (message.type === "page:view") {
      const stored = await load(api);
      const board = boardOf(stored, deps.now());
      const view = allViews(board).find((v) => v.key === message.key) ?? null;
      return { view, me: stored.settings.me?.username ?? "", mode: stored.settings.mode, tracked: view !== null };
    }
    if (message.type === "page:sidepanel") {
      await api.storage.local.set({ focus: { key: message.key, sheet: null } });
      try {
        if (tabId !== void 0) await chrome.sidePanel.open({ tabId });
        return { ok: true };
      } catch {
        return { ok: false, error: "Use the \u25A3 button in Balto's popup to open the side panel." };
      }
    }
    if (message.type === "act" && !PAGE_ACTS.has(message.act ?? "")) return { ok: false, error: "Not from the page." };
    const answer2 = await handle(deps, message);
    return answer2.ok ? { ok: true } : { ok: false, error: answer2.error };
  }
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (sender.id !== chrome.runtime.id) return void 0;
    const type = message.type ?? "";
    const fromExtensionPage = (sender.url ?? "").startsWith(`chrome-extension://${chrome.runtime.id}/`);
    if (isClaudeMessage(message)) {
      if (!fromExtensionPage) return void 0;
      void handleClaude({ chrome: api, fetch: viaFetch }, message).then(sendResponse, () => sendResponse({ ok: false, error: "unreachable" }));
      return true;
    }
    if (!fromExtensionPage) {
      if (!PAGE_MESSAGES.has(type)) return void 0;
      void serial(() => fromPage(message, sender.tab?.id)).then(sendResponse, (e) => sendResponse({ ok: false, error: String(e) }));
      return true;
    }
    void serial(() => handle(deps, message)).then(sendResponse, (e) => sendResponse({ ok: false, error: String(e) }));
    return true;
  });
  var surface = {
    openMr,
    openPanel: async (windowId) => void (windowId !== void 0 && await chrome.sidePanel.open({ windowId }).catch(() => void 0)),
    openHome: async () => void await chrome.tabs.create({ url: chrome.runtime.getURL("ui/app.html?view=full#home") })
  };
  chrome.notifications.onClicked.addListener((id) => void serial(() => noteClicked(deps, surface, id, null)));
  chrome.notifications.onButtonClicked.addListener((id, index) => void serial(() => noteClicked(deps, surface, id, index)));
  void start();
})();
