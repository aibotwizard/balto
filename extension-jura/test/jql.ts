// A small JQL evaluator for the Jira in memory (test only).
//
// It parses the subset of Jira's query language the tests and the gate use,
// and evaluates it the way Jira does where that matters to the gate:
// AND binds tighter than OR, NOT is pushed down (De Morgan) so `!=`, `not in`
// and `!~` never match an EMPTY field, and keywords are case-insensitive.

/** A JQL error; `message` is the text Jira puts in `errorMessages`. */
export class JqlError extends Error {}

export type Value =
  | { kind: 'text'; v: string }
  | { kind: 'empty' }
  | { kind: 'fn'; name: string };

export type Op = '=' | '!=' | '~' | '!~' | '<' | '>' | '<=' | '>=' | 'in' | 'not in' | 'is' | 'is not';

export interface Clause {
  kind: 'clause';
  /** Canonical field id: `project`, `issuekey`, `customfield_10100`… */
  field: string;
  op: Op;
  values: Value[];
}

export type Node =
  | { kind: 'all' }
  | { kind: 'and' | 'or'; left: Node; right: Node }
  | { kind: 'not'; child: Node }
  | Clause;

export interface Sort {
  field: string;
  dir: 'asc' | 'desc';
}

export interface Query {
  where: Node;
  orderBy: Sort[];
}

/** One value of an issue's field, as the evaluator sees it. */
export interface Atom {
  /** Names it is matched by, compared case-insensitively (a project: key, name, id). */
  aliases?: string[];
  /** Numbers and dates (epoch ms); compared by `<`, `>`… */
  num?: number;
  /** A sprint's state: `active`, `future`, `closed`. */
  state?: string;
  /** Sort value when neither `num` nor the first alias sorts right (issue keys). */
  sort?: string | number;
}

/** An issue as the evaluator sees it: canonical field id → values. Absent or [] is EMPTY. */
export type JqlIssue = Record<string, Atom[] | undefined>;

export interface JqlContext {
  /** Username of the signed-in user, for currentUser(). */
  currentUser?: string | null;
  /** Now, for now() and relative dates such as `-1d`. */
  now?: Date;
}

/** A custom field JQL can name by `cf[10100]` or by its name. */
export interface CustomFieldDef {
  id: string; // customfield_10100
  name: string;
  kind: 'number' | 'text' | 'sprint' | 'key';
}

type Kind = 'project' | 'key' | 'pick' | 'user' | 'multi' | 'text' | 'textonly' | 'sprint' | 'date' | 'number' | 'sortonly';

interface FieldInfo {
  id: string;
  kind: Kind;
}

// System fields, by every clause name Jira accepts for them (lower case).
const SYSTEM: Record<string, FieldInfo> = {};
const define = (id: string, kind: Kind, ...names: string[]): void => {
  for (const n of [id, ...names]) SYSTEM[n.toLowerCase()] = { id, kind };
};
define('project', 'project');
define('issuekey', 'key', 'key', 'id');
define('issuetype', 'pick', 'type');
define('status', 'pick');
define('resolution', 'pick');
define('priority', 'pick');
define('assignee', 'user');
define('reporter', 'user');
define('labels', 'multi', 'label');
define('component', 'multi', 'components');
define('fixVersion', 'multi', 'fixVersions');
define('summary', 'text');
define('description', 'text');
define('text', 'textonly');
define('comment', 'textonly');
define('sprint', 'sprint');
define('parent', 'key');
define('created', 'date', 'createdDate');
define('updated', 'date', 'updatedDate');
define('due', 'date', 'duedate');
define('rank', 'sortonly');

const KIND_OPS: Record<Kind, Op[]> = {
  project: ['=', '!=', 'in', 'not in', 'is', 'is not'],
  key: ['=', '!=', 'in', 'not in', 'is', 'is not'],
  pick: ['=', '!=', 'in', 'not in', 'is', 'is not'],
  user: ['=', '!=', 'in', 'not in', 'is', 'is not'],
  multi: ['=', '!=', 'in', 'not in', 'is', 'is not'],
  sprint: ['=', '!=', 'in', 'not in', 'is', 'is not'],
  text: ['~', '!~', 'is', 'is not'],
  textonly: ['~', '!~'],
  date: ['=', '!=', '<', '>', '<=', '>=', 'in', 'not in', 'is', 'is not'],
  number: ['=', '!=', '<', '>', '<=', '>=', 'in', 'not in', 'is', 'is not'],
  sortonly: [],
};

const FUNCTIONS = new Set(['currentuser', 'opensprints', 'closedsprints', 'futuresprints', 'now']);

// ---------------------------------------------------------------- tokens

type Tok =
  | { t: '(' | ')' | ','; pos: number }
  | { t: 'op'; v: string; pos: number }
  | { t: 'str'; v: string; pos: number }
  | { t: 'word'; v: string; pos: number };

function syntax(msg: string, pos?: number): JqlError {
  const where = pos === undefined ? '' : ` (line 1, character ${pos + 1})`;
  return new JqlError(`Error in the JQL Query: ${msg}${where}`);
}

function tokenize(text: string): Tok[] {
  const toks: Tok[] = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i] as string;
    if (/\s/.test(c)) {
      i++;
    } else if (c === '(' || c === ')' || c === ',') {
      toks.push({ t: c, pos: i });
      i++;
    } else if (c === '"' || c === "'") {
      let v = '';
      let j = i + 1;
      for (;;) {
        if (j >= text.length) throw syntax(`The quoted string '${text.slice(i + 1)}' has not been completed.`, i);
        const d = text[j] as string;
        if (d === '\\' && j + 1 < text.length) {
          v += text[j + 1];
          j += 2;
        } else if (d === c) {
          break;
        } else {
          v += d;
          j++;
        }
      }
      toks.push({ t: 'str', v, pos: i });
      i = j + 1;
    } else if (text.startsWith('&&', i) || text.startsWith('||', i)) {
      toks.push({ t: 'word', v: c === '&' ? 'AND' : 'OR', pos: i });
      i += 2;
    } else {
      const op = ['!=', '!~', '<=', '>=', '=', '~', '<', '>'].find((o) => text.startsWith(o, i));
      if (op) {
        toks.push({ t: 'op', v: op, pos: i });
        i += op.length;
      } else if (c === '!') {
        toks.push({ t: 'word', v: 'NOT', pos: i });
        i++;
      } else {
        const m = /^[^\s(),=!~<>"'&|]+/.exec(text.slice(i));
        if (!m) throw syntax(`The character '${c}' is a reserved JQL character.`, i);
        toks.push({ t: 'word', v: m[0], pos: i });
        i += m[0].length;
      }
    }
  }
  return toks;
}

const KEYWORDS = new Set(['and', 'or', 'not', 'in', 'is', 'empty', 'null', 'order', 'by', 'asc', 'desc']);

// ---------------------------------------------------------------- parser

class Parser {
  private i = 0;
  constructor(
    private readonly toks: Tok[],
    private readonly custom: CustomFieldDef[],
  ) {}

  query(): Query {
    let where: Node = { kind: 'all' };
    if (this.toks.length > 0 && !this.isKw('order')) where = this.or();
    const orderBy: Sort[] = [];
    if (this.isKw('order')) {
      this.i++;
      if (!this.isKw('by')) throw syntax(`Expecting 'by' but got ${this.describe()}.`, this.pos());
      this.i++;
      for (;;) {
        const field = this.field(true);
        let dir: 'asc' | 'desc' = 'asc';
        if (this.isKw('asc') || this.isKw('desc')) {
          dir = (this.next() as { v: string }).v.toLowerCase() as 'asc' | 'desc';
        }
        orderBy.push({ field: field.id, dir });
        if (this.peek()?.t !== ',') break;
        this.i++;
      }
    }
    if (this.i < this.toks.length) throw syntax(`Expecting either 'OR' or 'AND' but got ${this.describe()}.`, this.pos());
    return { where, orderBy };
  }

  private or(): Node {
    let left = this.and();
    while (this.isKw('or')) {
      this.i++;
      left = { kind: 'or', left, right: this.and() };
    }
    return left;
  }

  private and(): Node {
    let left = this.unary();
    while (this.isKw('and')) {
      this.i++;
      left = { kind: 'and', left, right: this.unary() };
    }
    return left;
  }

  private unary(): Node {
    if (this.isKw('not')) {
      this.i++;
      return { kind: 'not', child: this.unary() };
    }
    if (this.peek()?.t === '(') {
      this.i++;
      const inner = this.or();
      if (this.peek()?.t !== ')') throw syntax(`Expecting ')' but got ${this.describe()}.`, this.pos());
      this.i++;
      return inner;
    }
    return this.clause();
  }

  private clause(): Clause {
    const field = this.field(false);
    const op = this.operator();
    if (!KIND_OPS[field.kind].includes(op)) {
      throw new JqlError(`The operator '${op}' is not supported by the '${field.name}' field.`);
    }
    let values: Value[];
    if (op === 'is' || op === 'is not') {
      if (!this.isKw('empty') && !this.isKw('null')) throw syntax(`Expecting 'EMPTY' but got ${this.describe()}.`, this.pos());
      this.i++;
      values = [{ kind: 'empty' }];
    } else if ((op === 'in' || op === 'not in') && this.peek()?.t !== '(') {
      // `in` also takes a function that returns a list: `sprint in openSprints()`.
      const v = this.value();
      if (v.kind !== 'fn') throw syntax(`Expecting '(' but got '${v.kind === 'text' ? v.v : 'EMPTY'}'.`);
      values = [v];
    } else if (op === 'in' || op === 'not in') {
      this.i++;
      values = [this.value()];
      while (this.peek()?.t === ',') {
        this.i++;
        values.push(this.value());
      }
      if (this.peek()?.t !== ')') throw syntax(`Expecting ')' but got ${this.describe()}.`, this.pos());
      this.i++;
    } else {
      values = [this.value()];
    }
    for (const v of values) checkValue(field, v);
    return { kind: 'clause', field: field.id, op, values };
  }

  private field(forSort: boolean): FieldInfo & { name: string } {
    const tok = this.next();
    if (!tok || (tok.t !== 'word' && tok.t !== 'str') || (tok.t === 'word' && KEYWORDS.has(tok.v.toLowerCase()))) {
      throw syntax(`Expecting a field name but got ${tok ? `'${tokText(tok)}'` : 'the end of the query'}.`, tok?.pos);
    }
    const name = tok.v;
    const info = resolveField(name, this.custom);
    if (!info) throw new JqlError(`Field '${name}' does not exist or you do not have permission to view it.`);
    if (forSort && (info.kind === 'textonly' || info.id === 'description')) {
      throw new JqlError(`Not able to sort using field '${name}'.`);
    }
    if (!forSort && info.kind === 'sortonly') {
      throw new JqlError(`Field '${name}' is not searchable, it is only sortable.`);
    }
    return { ...info, name };
  }

  private operator(): Op {
    const tok = this.next();
    if (tok?.t === 'op') return tok.v as Op;
    if (tok?.t === 'word') {
      const w = tok.v.toLowerCase();
      if (w === 'in') return 'in';
      if (w === 'not' && this.isKw('in')) {
        this.i++;
        return 'not in';
      }
      if (w === 'is') {
        if (this.isKw('not')) {
          this.i++;
          return 'is not';
        }
        return 'is';
      }
    }
    throw syntax(`Expecting operator but got ${tok ? `'${tokText(tok)}'` : 'the end of the query'}.`, tok?.pos);
  }

  private value(): Value {
    const tok = this.next();
    if (tok?.t === 'str') return { kind: 'text', v: tok.v };
    if (tok?.t === 'word') {
      const w = tok.v.toLowerCase();
      if (w === 'empty' || w === 'null') return { kind: 'empty' };
      if (KEYWORDS.has(w)) throw syntax(`Expecting either a value, list or function but got '${tok.v}'.`, tok.pos);
      if (this.peek()?.t === '(') {
        // A function call; the functions we know take no arguments.
        this.i++;
        while (this.peek() && this.peek()?.t !== ')') this.i++;
        if (this.peek()?.t !== ')') throw syntax(`Expecting ')' but got the end of the query.`);
        this.i++;
        if (!FUNCTIONS.has(w)) throw new JqlError(`Unable to find JQL function '${tok.v}()'.`);
        return { kind: 'fn', name: w };
      }
      return { kind: 'text', v: tok.v };
    }
    throw syntax(`Expecting either a value, list or function but got ${tok ? `'${tokText(tok)}'` : 'the end of the query'}.`, tok?.pos);
  }

  private peek(): Tok | undefined {
    return this.toks[this.i];
  }
  private next(): Tok | undefined {
    return this.toks[this.i++];
  }
  private isKw(kw: string): boolean {
    const t = this.peek();
    return t?.t === 'word' && t.v.toLowerCase() === kw;
  }
  private pos(): number | undefined {
    return this.peek()?.pos;
  }
  private describe(): string {
    const t = this.peek();
    return t ? `'${tokText(t)}'` : 'the end of the query';
  }
}

function tokText(t: Tok): string {
  return 'v' in t ? t.v : t.t;
}

function resolveField(name: string, custom: CustomFieldDef[]): FieldInfo | undefined {
  const lower = name.toLowerCase();
  const sys = SYSTEM[lower];
  if (sys) return sys;
  const cf = /^cf\[(\d+)\]$/.exec(lower);
  const def = custom.find((d) => (cf ? d.id === `customfield_${cf[1]}` : d.name.toLowerCase() === lower));
  if (!def) return undefined;
  const kind: Kind = def.kind === 'number' ? 'number' : def.kind === 'sprint' ? 'sprint' : def.kind === 'key' ? 'key' : 'text';
  // The Sprint custom field is the `sprint` clause under another name.
  return { id: def.kind === 'sprint' ? 'sprint' : def.id, kind };
}

// Function and date values are checked when parsed, like Jira does.
function checkValue(field: FieldInfo, v: Value): void {
  if (v.kind === 'fn') {
    const ok =
      (v.name === 'currentuser' && field.kind === 'user') ||
      (v.name.endsWith('sprints') && field.kind === 'sprint') ||
      (v.name === 'now' && field.kind === 'date');
    if (!ok) throw new JqlError(`A value provided by the function '${v.name}' is invalid for the field '${field.id}'.`);
  }
  if (v.kind === 'text' && field.kind === 'date' && parseDate(v.v, new Date(0)) === null) {
    throw new JqlError(
      `Date value '${v.v}' for field '${field.id}' is invalid. Valid formats include: 'yyyy/MM/dd HH:mm', 'yyyy-MM-dd HH:mm', 'yyyy/MM/dd', 'yyyy-MM-dd', or a period format e.g. '-5d', '4w 2d'.`,
    );
  }
  if (v.kind === 'text' && field.kind === 'number' && !Number.isFinite(Number(v.v))) {
    throw new JqlError(`The value '${v.v}' is not a valid number for the field '${field.id}'.`);
  }
}

/** Absolute dates are read in UTC; relative ones (`-1d`, `2w`, `-4h`, `30m`) from `now`. */
function parseDate(s: string, now: Date): number | null {
  const abs = /^(\d{4})[-/](\d{2})[-/](\d{2})(?: (\d{2}):(\d{2}))?$/.exec(s.trim());
  if (abs) {
    const [, y, mo, d, h, mi] = abs;
    return Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h ?? 0), Number(mi ?? 0));
  }
  const rel = /^([-+]?)(\d+)([wdhm])$/.exec(s.trim());
  if (rel) {
    const unit = { w: 7 * 864e5, d: 864e5, h: 36e5, m: 6e4 }[rel[3] as 'w' | 'd' | 'h' | 'm'];
    return now.getTime() + (rel[1] === '-' ? -1 : 1) * Number(rel[2]) * unit;
  }
  return null;
}

/** Parses a whole query, `ORDER BY` included. An empty query matches every issue. */
export function parseQuery(text: string, custom: CustomFieldDef[] = []): Query {
  return new Parser(tokenize(text), custom).query();
}

/** Parses a query and returns its condition (the `ORDER BY` is checked, then left out). */
export function parseJql(text: string, custom: CustomFieldDef[] = []): Node {
  return parseQuery(text, custom).where;
}

/** Every clause of a condition, for checking its values. */
export function clausesOf(node: Node): Clause[] {
  switch (node.kind) {
    case 'all':
      return [];
    case 'clause':
      return [node];
    case 'not':
      return clausesOf(node.child);
    default:
      return [...clausesOf(node.left), ...clausesOf(node.right)];
  }
}

// ---------------------------------------------------------------- evaluation

const NEGATED: Record<Op, Op> = {
  '=': '!=',
  '!=': '=',
  '~': '!~',
  '!~': '~',
  '<': '>=',
  '>=': '<',
  '>': '<=',
  '<=': '>',
  in: 'not in',
  'not in': 'in',
  is: 'is not',
  'is not': 'is',
};

/** Whether an issue matches a condition. */
export function matches(node: Node, issue: JqlIssue, ctx: JqlContext = {}): boolean {
  return evaluate(node, issue, ctx, false);
}

function evaluate(node: Node, issue: JqlIssue, ctx: JqlContext, neg: boolean): boolean {
  switch (node.kind) {
    case 'all':
      return !neg;
    case 'not':
      return evaluate(node.child, issue, ctx, !neg);
    case 'and':
    case 'or': {
      // De Morgan: under NOT, AND becomes OR and the other way round.
      const isAnd = (node.kind === 'and') !== neg;
      const l = evaluate(node.left, issue, ctx, neg);
      const r = evaluate(node.right, issue, ctx, neg);
      return isAnd ? l && r : l || r;
    }
    case 'clause':
      return clause(node, neg ? NEGATED[node.op] : node.op, issue, ctx);
  }
}

function clause(c: Clause, op: Op, issue: JqlIssue, ctx: JqlContext): boolean {
  const atoms = c.field === 'text' ? ['summary', 'description', 'comment'].flatMap((f) => issue[f] ?? []) : (issue[c.field] ?? []);
  const empty = atoms.length === 0;
  const hit = (v: Value): boolean => v.kind !== 'empty' && atoms.some((a) => equals(a, v, ctx));
  switch (op) {
    case '=':
    case 'in':
    case 'is':
      return c.values.some((v) => (v.kind === 'empty' ? empty : hit(v)));
    case '!=':
    case 'not in':
    case 'is not':
      // Jira never matches an EMPTY field with a negative operator.
      return !empty && !c.values.some(hit);
    case '~':
      return contains(atoms, c.values[0]);
    case '!~':
      return !empty && !contains(atoms, c.values[0]);
    default: {
      const v = c.values[0];
      const bound = v ? number(v, ctx) : null;
      if (bound === null) return false;
      return atoms.some((a) => a.num !== undefined && compare(a.num, op, bound));
    }
  }
}

function equals(a: Atom, v: Value, ctx: JqlContext): boolean {
  if (v.kind === 'fn') {
    switch (v.name) {
      case 'currentuser':
        return !!ctx.currentUser && (a.aliases ?? []).some((s) => s.toLowerCase() === ctx.currentUser?.toLowerCase());
      case 'opensprints':
        return a.state === 'active' || a.state === 'future';
      case 'closedsprints':
        return a.state === 'closed';
      case 'futuresprints':
        return a.state === 'future';
      case 'now':
        return a.num === (ctx.now ?? new Date(0)).getTime();
    }
    return false;
  }
  if (v.kind !== 'text') return false;
  if (a.num !== undefined && !a.aliases) return a.num === number(v, ctx);
  const want = v.v.toLowerCase();
  return (a.aliases ?? []).some((s) => s.toLowerCase() === want);
}

function contains(atoms: Atom[], v: Value | undefined): boolean {
  if (!v || v.kind !== 'text') return false;
  // Jira matches words; a case-insensitive substring is close enough here. `*` is a wildcard we drop.
  const needle = v.v.replace(/\*/g, '').toLowerCase().trim();
  return atoms.some((a) => (a.aliases ?? []).some((s) => s.toLowerCase().includes(needle)));
}

function number(v: Value, ctx: JqlContext): number | null {
  if (v.kind === 'fn') return v.name === 'now' ? (ctx.now ?? new Date(0)).getTime() : null;
  if (v.kind !== 'text') return null;
  const d = parseDate(v.v, ctx.now ?? new Date(0));
  if (d !== null) return d;
  const n = Number(v.v);
  return Number.isFinite(n) ? n : null;
}

function compare(a: number, op: Op, b: number): boolean {
  switch (op) {
    case '<':
      return a < b;
    case '>':
      return a > b;
    case '<=':
      return a <= b;
    case '>=':
      return a >= b;
    default:
      return false;
  }
}

// ---------------------------------------------------------------- sorting

/** Sorts by the `ORDER BY` keys; EMPTY sorts last ascending, first descending, like Jira. */
export function sortIssues<T>(items: T[], orderBy: Sort[], view: (t: T) => JqlIssue): T[] {
  const keyed = items.map((item) => ({ item, issue: view(item) }));
  keyed.sort((x, y) => {
    for (const s of orderBy) {
      const a = sortValue(x.issue, s.field);
      const b = sortValue(y.issue, s.field);
      let d: number;
      if (a === null || b === null) d = a === b ? 0 : a === null ? 1 : -1;
      else if (typeof a === 'number' && typeof b === 'number') d = a - b;
      else d = String(a).localeCompare(String(b));
      if (d !== 0) return s.dir === 'asc' ? d : -d;
    }
    return 0;
  });
  return keyed.map((k) => k.item);
}

function sortValue(issue: JqlIssue, field: string): string | number | null {
  const a = issue[field]?.[0];
  if (!a) return null;
  return a.sort ?? a.num ?? a.aliases?.[0]?.toLowerCase() ?? null;
}
