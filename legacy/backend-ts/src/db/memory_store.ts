// A Store kept in memory: for the local dev server and for tests that run without the emulator.
// It follows Firestore's behaviour where the code relies on it: create fails on an existing
// document, a transaction applies all of its writes or none, and documents are copied in and out.
import { AlreadyExists, type Doc, type Filter, type QueryOptions, type Store, type Stored, type Tx } from '../core/ports';

type Write =
  | { kind: 'create' | 'set'; collection: string; id: string; data: Doc }
  | { kind: 'update'; collection: string; id: string; data: Doc }
  | { kind: 'delete'; collection: string; id: string };

function field(doc: Doc, path: string): unknown {
  let value: unknown = doc;
  for (const part of path.split('.')) {
    if (value === null || typeof value !== 'object') return undefined;
    value = (value as Doc)[part];
  }
  return value;
}

function matches(doc: Doc, [path, op, expected]: Filter): boolean {
  const actual = field(doc, path);
  if (op === '==') return actual === expected;
  if (op === 'array-contains') return Array.isArray(actual) && actual.includes(expected);
  if (actual === undefined || actual === null || expected === null) return false;
  const a = actual as string | number | boolean;
  if (op === '<') return a < expected;
  if (op === '<=') return a <= expected;
  if (op === '>') return a > expected;
  return a >= expected;
}

export class MemoryStore implements Store {
  private readonly data = new Map<string, Map<string, Doc>>();
  private queue: Promise<unknown> = Promise.resolve();

  private collection(name: string): Map<string, Doc> {
    let found = this.data.get(name);
    if (!found) {
      found = new Map();
      this.data.set(name, found);
    }
    return found;
  }

  async get<T extends Doc>(collection: string, id: string): Promise<Stored<T> | null> {
    const doc = this.collection(collection).get(id);
    return doc ? ({ ...structuredClone(doc), id } as Stored<T>) : null;
  }

  async query<T extends Doc>(collection: string, filters: Filter[], options: QueryOptions = {}): Promise<Stored<T>[]> {
    let rows = [...this.collection(collection).entries()]
      .filter(([, doc]) => filters.every((f) => matches(doc, f)))
      .map(([id, doc]) => ({ ...structuredClone(doc), id }) as Stored<T>);
    if (options.orderBy) {
      const [path, direction] = options.orderBy;
      const sign = direction === 'asc' ? 1 : -1;
      rows = rows
        .filter((row) => field(row, path) !== undefined)
        .sort((a, b) => {
          const x = field(a, path) as string | number;
          const y = field(b, path) as string | number;
          return x < y ? -sign : x > y ? sign : 0;
        });
    }
    return options.limit ? rows.slice(0, options.limit) : rows;
  }

  private apply(writes: Write[]): void {
    // Check first, so that a failing transaction changes nothing.
    const created = new Set<string>();
    for (const w of writes) {
      const key = `${w.collection}/${w.id}`;
      const exists = this.collection(w.collection).has(w.id) || created.has(key);
      if (w.kind === 'create') {
        if (exists) throw new AlreadyExists(w.collection, w.id);
        created.add(key);
      }
      if (w.kind === 'set') created.add(key);
      if (w.kind === 'update' && !exists) throw new Error(`${key} does not exist`);
    }
    for (const w of writes) {
      const col = this.collection(w.collection);
      if (w.kind === 'delete') col.delete(w.id);
      else if (w.kind === 'update') col.set(w.id, { ...col.get(w.id), ...structuredClone(w.data) });
      else col.set(w.id, structuredClone(w.data));
    }
  }

  private serial<T>(run: () => Promise<T>): Promise<T> {
    const result = this.queue.then(run, run);
    this.queue = result.catch(() => undefined);
    return result;
  }

  create(collection: string, id: string, data: Doc): Promise<void> {
    return this.serial(async () => this.apply([{ kind: 'create', collection, id, data }]));
  }
  set(collection: string, id: string, data: Doc): Promise<void> {
    return this.serial(async () => this.apply([{ kind: 'set', collection, id, data }]));
  }
  update(collection: string, id: string, data: Doc): Promise<void> {
    return this.serial(async () => this.apply([{ kind: 'update', collection, id, data }]));
  }
  delete(collection: string, id: string): Promise<void> {
    return this.serial(async () => this.apply([{ kind: 'delete', collection, id }]));
  }

  transaction<T>(run: (tx: Tx) => Promise<T>): Promise<T> {
    return this.serial(async () => {
      const writes: Write[] = [];
      const mustNotHaveWritten = () => {
        if (writes.length > 0) throw new Error('A transaction must read before it writes');
      };
      const tx: Tx = {
        get: (collection, id) => {
          mustNotHaveWritten();
          return this.get(collection, id);
        },
        query: (collection, filters, options) => {
          mustNotHaveWritten();
          return this.query(collection, filters, options);
        },
        create: (collection, id, data) => void writes.push({ kind: 'create', collection, id, data }),
        set: (collection, id, data) => void writes.push({ kind: 'set', collection, id, data }),
        update: (collection, id, data) => void writes.push({ kind: 'update', collection, id, data }),
        delete: (collection, id) => void writes.push({ kind: 'delete', collection, id }),
      };
      const result = await run(tx);
      this.apply(writes);
      return result;
    });
  }

  /** For tests: every stored document as one string, to search for secrets that must not be there. */
  dump(): string {
    return JSON.stringify([...this.data.entries()].map(([name, docs]) => [name, [...docs.entries()]]));
  }
}
