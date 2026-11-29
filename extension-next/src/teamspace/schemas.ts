// The two files of a team space (specification, section 3.1). Both are closed: a field that is not
// named here makes the file invalid, so no free text can creep in (constitution article 12).
// Each file has one writer: team.json the admins, members/<username>.json its member.

export type Check<T> = { describe: SchemaNode; parse(value: unknown, at: string): T };
export type SchemaNode = { kind: string; fields?: Record<string, SchemaNode>; item?: SchemaNode; options?: SchemaNode[] };

export class SchemaError extends Error {}

const fail = (at: string, what: string): never => {
  throw new SchemaError(`${at || 'the file'}: ${what}`);
};

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const USERNAME = /^[A-Za-z0-9_.-]{1,255}$/;

export const s = {
  string(pattern?: RegExp, max = 200): Check<string> {
    return {
      describe: { kind: 'string' },
      parse(v, at) {
        if (typeof v !== 'string' || v.length > max || (pattern && !pattern.test(v))) fail(at, 'not a valid value');
        return v as string;
      },
    };
  },
  number(min: number, max: number, integer = true): Check<number> {
    return {
      describe: { kind: 'number' },
      parse(v, at) {
        if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max || (integer && !Number.isInteger(v))) fail(at, `a number from ${min} to ${max}`);
        return v as number;
      },
    };
  },
  literal<T extends string | number>(...values: T[]): Check<T> {
    return {
      describe: { kind: 'literal' },
      parse(v, at) {
        if (!values.includes(v as T)) fail(at, `one of ${values.join(', ')}`);
        return v as T;
      },
    };
  },
  instant(): Check<string> {
    return {
      describe: { kind: 'instant' },
      parse(v, at) {
        if (typeof v !== 'string' || Number.isNaN(Date.parse(v))) fail(at, 'a moment in ISO 8601');
        return new Date(Date.parse(v as string)).toISOString();
      },
    };
  },
  nullable<T>(inner: Check<T>): Check<T | null> {
    return { describe: { kind: 'nullable', item: inner.describe }, parse: (v, at) => (v === null ? null : inner.parse(v, at)) };
  },
  array<T>(inner: Check<T>, max = 500): Check<T[]> {
    return {
      describe: { kind: 'array', item: inner.describe },
      parse(v, at) {
        if (!Array.isArray(v) || v.length > max) fail(at, `a list of at most ${max}`);
        return (v as unknown[]).map((x, i) => inner.parse(x, `${at}[${i}]`));
      },
    };
  },
  /** A closed object: every field named, every field required unless it is in `optional`. */
  object<T extends Record<string, unknown>>(fields: { [K in keyof T]: Check<T[K]> }, optional: (keyof T)[] = []): Check<T> {
    const describe: SchemaNode = { kind: 'object', fields: Object.fromEntries(Object.entries(fields).map(([k, c]) => [k, (c as Check<unknown>).describe])) };
    return {
      describe,
      parse(v, at) {
        if (typeof v !== 'object' || v === null || Array.isArray(v)) fail(at, 'an object');
        const record = v as Record<string, unknown>;
        for (const key of Object.keys(record)) if (!(key in fields)) fail(at, `the field "${key}" is not allowed`);
        const out: Record<string, unknown> = {};
        for (const [key, check] of Object.entries(fields)) {
          if (!(key in record)) {
            if (optional.includes(key)) continue;
            fail(at, `the field "${key}" is missing`);
          }
          out[key] = (check as Check<unknown>).parse(record[key], at ? `${at}.${key}` : key);
        }
        return out as T;
      },
    };
  },
  /** A map from a weekday to a value; absent days are not worked. */
  week<T>(inner: Check<T>): Check<Partial<Record<Weekday, T>>> {
    const days: Weekday[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
    return {
      describe: { kind: 'week', item: inner.describe },
      parse(v, at) {
        if (typeof v !== 'object' || v === null || Array.isArray(v)) fail(at, 'the days of the week');
        const out: Partial<Record<Weekday, T>> = {};
        for (const [key, value] of Object.entries(v as Record<string, unknown>)) {
          if (!days.includes(key as Weekday)) fail(at, `"${key}" is not a weekday`);
          out[key as Weekday] = inner.parse(value, `${at}.${key}`);
        }
        return out;
      },
    };
  },
};

export type Weekday = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

// ---- team.json ----

export type TeamAgreement = {
  version: number;
  publishedAt: string;
  publishedBy: string;
  responseTargetHours: number;
  escalationBufferHours: number;
  reminderCapPerDay: number;
  openReviewLimit: number;
  sparringLimit: number;
  hintSizeLines: number;
  digestTime: string;
  preWeekendTime: string;
  urgentLabel: string;
  /** UC-03 A1: a prompt for an author with more open MRs awaiting review; off when null or absent. */
  authorOpenMrLimit?: number | null;
  /** UC-03 A2: a project's own response target, in working hours. */
  projectTargets?: ProjectTarget[];
};

export type ProjectTarget = { path: string; responseTargetHours: number };

export type TeamFile = {
  schema: 1;
  name: string;
  projects: { path: string }[];
  agreement: TeamAgreement;
  holidays: string[];
  jiraUrl: string | null;
};

const PROJECT_PATH = /^[A-Za-z0-9_.\-/]{1,255}$/;

/** The ranges of the agreement's values, the same in team.json and in "My way of working". */
export const AGREEMENT_LIMITS = {
  responseTargetHours: { min: 0.5, max: 40 },
  escalationBufferHours: { min: 0, max: 40 },
  reminderCapPerDay: { min: 1, max: 20 },
  openReviewLimit: { min: 1, max: 50 },
  sparringLimit: { min: 1, max: 10 },
  hintSizeLines: { min: 50, max: 5000 },
  authorOpenMrLimit: { min: 1, max: 50 },
} as const;
const L = AGREEMENT_LIMITS;

const agreement = s.object<TeamAgreement>({
  version: s.number(1, 100000),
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
  projectTargets: s.array(s.object<ProjectTarget>({ path: s.string(PROJECT_PATH, 255), responseTargetHours: s.number(L.responseTargetHours.min, L.responseTargetHours.max, false) }), 200),
}, ['authorOpenMrLimit', 'projectTargets']);

export const teamSchema = s.object<TeamFile>({
  schema: s.literal(1),
  name: s.string(/^[^\n]{1,80}$/),
  projects: s.array(s.object<{ path: string }>({ path: s.string(/^[A-Za-z0-9_.\-/]{1,255}$/, 255) }), 200),
  agreement,
  holidays: s.array(s.string(DATE), 100),
  jiraUrl: s.nullable(s.string(/^https?:\/\/[^\s]{1,250}$/, 255)),
});

// ---- members/<username>.json ----

export type Availability = { state: 'available' | 'at_capacity' | 'away'; until: string | null };
export type MemberCommitment = { project: string; iid: number; round: number; by: string; made: string };
export type MemberDeclined = { project: string; iid: number; reason: 'wrong_person'; at: string };

export type MemberFile = {
  schema: 1;
  workingHours: Partial<Record<Weekday, { from: string; to: string }>>;
  timeOff: { from: string; to: string }[];
  availability: Availability;
  generalPartner: string | null;
  commitments: MemberCommitment[];
  declined: MemberDeclined[];
};

const projectPath = s.string(/^[A-Za-z0-9_.\-/]{1,255}$/, 255);

export const memberSchema = s.object<MemberFile>({
  schema: s.literal(1),
  workingHours: s.week(s.object<{ from: string; to: string }>({ from: s.string(TIME), to: s.string(TIME) })),
  timeOff: s.array(s.object<{ from: string; to: string }>({ from: s.instant(), to: s.instant() }), 100),
  availability: s.object<Availability>({ state: s.literal('available', 'at_capacity', 'away'), until: s.nullable(s.instant()) }),
  generalPartner: s.nullable(s.string(USERNAME)),
  commitments: s.array(s.object<MemberCommitment>({ project: projectPath, iid: s.number(1, 1e9), round: s.number(1, 1000), by: s.instant(), made: s.instant() }), 200),
  declined: s.array(s.object<MemberDeclined>({ project: projectPath, iid: s.number(1, 1e9), reason: s.literal('wrong_person'), at: s.instant() }), 200),
});

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

export function parseFile<T>(check: Check<T>, text: string): Parsed<T> {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, error: 'not JSON' };
  }
  try {
    return { ok: true, value: check.parse(json, '') };
  } catch (error) {
    if (error instanceof SchemaError) return { ok: false, error: error.message };
    throw error;
  }
}

export const DEFAULT_HOURS: MemberFile['workingHours'] = {
  mon: { from: '08:00', to: '17:00' },
  tue: { from: '08:00', to: '17:00' },
  wed: { from: '08:00', to: '17:00' },
  thu: { from: '08:00', to: '17:00' },
  fri: { from: '08:00', to: '17:00' },
};

export function emptyMemberFile(): MemberFile {
  return { schema: 1, workingHours: { ...DEFAULT_HOURS }, timeOff: [], availability: { state: 'available', until: null }, generalPartner: null, commitments: [], declined: [] };
}

export function defaultAgreement(publishedBy: string, at: string): TeamAgreement {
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
    digestTime: '09:00',
    preWeekendTime: '15:00',
    urgentLabel: 'urgent',
  };
}

/** Writes a file the way every browser writes it: sorted keys are not needed, two-space JSON is. */
export const serialise = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;
