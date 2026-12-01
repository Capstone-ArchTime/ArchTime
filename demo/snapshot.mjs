// Saves and restores the whole demo database, so every rehearsal starts from the same state (no mongodump needed).
//   node demo/snapshot.mjs save      archtime_demo_flow  -> archtime_demo_snapshot   (replaces the previous snapshot)
//   node demo/snapshot.mjs restore   archtime_demo_snapshot -> archtime_demo_flow    (replaces the demo data)
//   node demo/snapshot.mjs status    collections and document counts of both
// Options: --db <demo db> --snap <snapshot db> --mongo <uri>.
// After a restore, restart the demo server ("be-demo"): it keeps short caches (settings, running jobs) in memory.
// The local repositories (C:\archtime-demo) are not part of the snapshot: they never change during a demo.
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const { MongoClient } = await import(pathToFileURL(path.resolve(HERE, "..", "BE", "node_modules", "mongodb", "lib", "index.js")).href);
const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback; };
const command = process.argv[2];
const DEMO = arg("--db", "archtime_demo_flow");
const SNAP = arg("--snap", "archtime_demo_snapshot");
const client = new MongoClient(arg("--mongo", "mongodb://127.0.0.1:27017"));
await client.connect();

/** Replaces every collection of `to` with a copy of `from` (documents and indexes). */
async function copy(fromName, toName) {
  const from = client.db(fromName), to = client.db(toName);
  const source = (await from.listCollections({}, { nameOnly: true }).toArray()).map(c => c.name).filter(n => !n.startsWith("system."));
  if (!source.length) throw new Error(`${fromName} is empty: nothing to copy.`);
  for (const c of await to.listCollections({}, { nameOnly: true }).toArray()) if (!c.name.startsWith("system.")) await to.collection(c.name).drop();
  let docs = 0;
  for (const name of source) {
    const all = await from.collection(name).find({}).toArray();
    await to.createCollection(name);
    if (all.length) await to.collection(name).insertMany(all, { ordered: false });
    for (const ix of await from.collection(name).indexes()) {
      if (ix.name === "_id_") continue;
      const { key, v, ns, ...options } = ix;
      await to.collection(name).createIndex(key, options);
    }
    docs += all.length;
  }
  console.log(`${fromName} -> ${toName}: ${source.length} collections, ${docs} documents.`);
}

async function status(name) {
  const db = client.db(name);
  const cols = (await db.listCollections({}, { nameOnly: true }).toArray()).map(c => c.name).sort();
  const counts = await Promise.all(cols.map(async c => `${c} ${await db.collection(c).estimatedDocumentCount()}`));
  console.log(`${name}: ${cols.length} collections${cols.length ? "\n  " + counts.join(", ") : ""}`);
}

try {
  if (command === "save") await copy(DEMO, SNAP);
  else if (command === "restore") { await copy(SNAP, DEMO); console.log('Now restart the demo server ("be-demo").'); }
  else if (command === "status") { await status(DEMO); await status(SNAP); }
  else console.log("Usage: node demo/snapshot.mjs save | restore | status");
} finally {
  await client.close();
}
