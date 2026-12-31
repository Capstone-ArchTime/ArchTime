import { createRequire } from 'node:module';
import path from 'node:path';
import { USERS } from './helpers';

export const ADMIN = 'admin@archtime.e2e';

/** A system administrator with the seeded password. The seed has none, and no page or route makes one. */
export async function addAdministrator() {
  const mongoose = createRequire(path.join(import.meta.dirname, '../../BE/package.json'))('mongoose');
  const uri = process.env.E2E_MONGODB_URI ?? 'mongodb://127.0.0.1:27017/archtime_e2e';
  const db = await mongoose.createConnection(uri).asPromise();
  try {
    if (!/_e2e$/.test(db.name)) throw new Error(`Refusing to write to "${db.name}": the database name must end in "_e2e".`);
    const users = db.collection('users'), { _id, ...mentor } = await users.findOne({ email: USERS.mentor });
    await users.updateOne({ email: ADMIN }, { $setOnInsert: { ...mentor, name: 'E2E Administrator', email: ADMIN, role: 'system-administrator' } }, { upsert: true });
  } finally { await db.close(); }
}
