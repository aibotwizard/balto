// The Store on Cloud Firestore. This is the only file that imports the Firestore client.
import type { Firestore, Query, Transaction } from 'firebase-admin/firestore';
import { AlreadyExists, type Doc, type Filter, type QueryOptions, type Store, type Stored, type Tx } from '../core/ports';

const ALREADY_EXISTS = 6; // gRPC status code

function build(db: Firestore, collection: string, filters: Filter[], options: QueryOptions): Query {
  let query: Query = db.collection(collection);
  for (const [path, op, value] of filters) query = query.where(path, op, value);
  if (options.orderBy) query = query.orderBy(options.orderBy[0], options.orderBy[1]);
  if (options.limit) query = query.limit(options.limit);
  return query;
}

export class FirestoreStore implements Store {
  constructor(private readonly db: Firestore) {}

  async get<T extends Doc>(collection: string, id: string): Promise<Stored<T> | null> {
    const snap = await this.db.collection(collection).doc(id).get();
    return snap.exists ? ({ ...snap.data(), id } as Stored<T>) : null;
  }

  async query<T extends Doc>(collection: string, filters: Filter[], options: QueryOptions = {}): Promise<Stored<T>[]> {
    const snap = await build(this.db, collection, filters, options).get();
    return snap.docs.map((d) => ({ ...d.data(), id: d.id }) as Stored<T>);
  }

  async create(collection: string, id: string, data: Doc): Promise<void> {
    try {
      await this.db.collection(collection).doc(id).create(data);
    } catch (error) {
      if ((error as { code?: number }).code === ALREADY_EXISTS) throw new AlreadyExists(collection, id);
      throw error;
    }
  }
  async set(collection: string, id: string, data: Doc): Promise<void> {
    await this.db.collection(collection).doc(id).set(data);
  }
  async update(collection: string, id: string, patch: Doc): Promise<void> {
    await this.db.collection(collection).doc(id).update(patch);
  }
  async delete(collection: string, id: string): Promise<void> {
    await this.db.collection(collection).doc(id).delete();
  }

  async transaction<T>(run: (tx: Tx) => Promise<T>): Promise<T> {
    try {
      return await this.db.runTransaction((t: Transaction) => {
        const ref = (collection: string, id: string) => this.db.collection(collection).doc(id);
        const tx: Tx = {
          get: async <D extends Doc>(collection: string, id: string) => {
            const snap = await t.get(ref(collection, id));
            return snap.exists ? ({ ...snap.data(), id } as Stored<D>) : null;
          },
          query: async <D extends Doc>(collection: string, filters: Filter[], options: QueryOptions = {}) => {
            const snap = await t.get(build(this.db, collection, filters, options));
            return snap.docs.map((d) => ({ ...d.data(), id: d.id }) as Stored<D>);
          },
          create: (collection, id, data) => void t.create(ref(collection, id), data),
          set: (collection, id, data) => void t.set(ref(collection, id), data),
          update: (collection, id, patch) => void t.update(ref(collection, id), patch),
          delete: (collection, id) => void t.delete(ref(collection, id)),
        };
        return run(tx);
      });
    } catch (error) {
      if ((error as { code?: number }).code === ALREADY_EXISTS) throw new AlreadyExists('transaction', 'document');
      throw error;
    }
  }
}
