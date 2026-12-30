// One small interface over MongoDB (production) and NeDB (zero-setup local file/in-memory).
// Queries use the MongoDB syntax both understand.
import { randomUUID } from 'node:crypto';

const NAMES = ['users', 'conversations', 'messages', 'friendships', 'ratings', 'reports'];

export async function openDb({ mongoUri, dir }) {
  const db = {};
  if (mongoUri) {
    const { MongoClient } = await import('mongodb');
    const client = await new MongoClient(mongoUri).connect();
    for (const name of NAMES) {
      const c = client.db().collection(name);
      db[name] = {
        insert: async (doc) => { const d = { _id: randomUUID(), ...doc }; await c.insertOne(d); return d; },
        find: (q = {}) => c.find(q).toArray(),
        one: (q) => c.findOne(q),
        update: (q, u) => c.updateMany(q, u),
        remove: (q) => c.deleteMany(q),
      };
    }
    await db.users.find({ _id: '' });
    await client.db().collection('users').createIndex({ email: 1 }, { unique: true });
    await client.db().collection('users').createIndex({ usernameLower: 1 }, { unique: true });
    await client.db().collection('messages').createIndex({ cid: 1, at: 1 });
    await client.db().collection('conversations').createIndex({ members: 1 });
    db.close = () => client.close();
  } else {
    const { default: Datastore } = await import('@seald-io/nedb');
    for (const name of NAMES) {
      const store = new Datastore(dir ? { filename: `${dir}/${name}.db` } : {});
      await store.loadDatabaseAsync();
      if (name === 'users') {
        await store.ensureIndexAsync({ fieldName: 'email', unique: true });
        await store.ensureIndexAsync({ fieldName: 'usernameLower', unique: true });
      }
      db[name] = {
        insert: (doc) => store.insertAsync({ _id: randomUUID(), ...doc }),
        find: (q = {}) => store.findAsync(q),
        one: (q) => store.findOneAsync(q),
        update: (q, u) => store.updateAsync(q, u, { multi: true }),
        remove: (q) => store.removeAsync(q, { multi: true }),
      };
    }
    db.close = async () => {};
  }
  return db;
}
