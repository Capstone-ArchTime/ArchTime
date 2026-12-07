// Saves and restores the whole demo database, so every rehearsal starts from the same state (no mongodump needed).
//   node demo/snapshot.mjs save      archtime_demo_flow  -> archtime_demo_snapshot   (replaces the previous snapshot)
//   node demo/snapshot.mjs restore   archtime_demo_snapshot -> archtime_demo_flow    (replaces the demo data)
//   node demo/snapshot.mjs status    collections and document counts of both
//   node demo/snapshot.mjs export --file <path>.json.gz   the demo database to one file, to take to another machine
//   node demo/snapshot.mjs import --file <path>.json.gz   that file into the demo database (replaces it)
// Options: --db <demo db> --snap <snapshot db> --mongo <uri>.
// After a restore or an import, restart the demo server ("be-demo"): it keeps short caches (settings, running jobs) in memory.
// The local repositories (C:\archtime-demo) are not part of the snapshot: they never change during a demo, and
// `node demo/build-repos.mjs` builds the same commits on any machine.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const { MongoClient, BSON } = await import(pathToFileURL(path.resolve(HERE, "..", "BE", "node_modules", "mongodb", "lib", "index.js")).href);
const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback; };
const command = process.argv[2];
const DEMO = arg("--db", "archtime_demo_flow");
const SNAP = arg("--snap", "archtime_demo_snapshot");
const FILE = arg("--file");
const client = new MongoClient(arg("--mongo", "mongodb://127.0.0.1:27017"));
await client.connect();

/** Every collection of a database: its documents and its indexes. */
async function read(dbName) {
  const db = client.db(dbName);
  const names = (await db.listCollections({}, { nameOnly: true }).toArray()).map(c => c.name).filter(n => !n.startsWith("system."));
  if (!names.length) throw new Error(`${dbName} is empty: nothing to copy.`);
  return Promise.all(names.map(async name => ({
    name,
    // Numbers stay Int32, Double or Long as stored, so a copy holds exactly the same values.
    documents: await db.collection(name).find({}, { promoteValues: false }).toArray(),
    indexes: (await db.collection(name).indexes()).filter(ix => ix.name !== "_id_").map(({ key, v, ns, ...options }) => ({ key, options })),
  })));
}

/** Replaces every collection of `dbName` with `collections` (documents and indexes). */
async function write(dbName, collections, from) {
  const db = client.db(dbName);
  for (const c of await db.listCollections({}, { nameOnly: true }).toArray()) if (!c.name.startsWith("system.")) await db.collection(c.name).drop();
  let docs = 0;
  for (const { name, documents, indexes } of collections) {
    await db.createCollection(name);
    if (documents.length) await db.collection(name).insertMany(documents, { ordered: false });
    for (const { key, options } of indexes) await db.collection(name).createIndex(key, options);
    docs += documents.length;
  }
  console.log(`${from} -> ${dbName}: ${collections.length} collections, ${docs} documents.`);
}

async function status(name) {
  const db = client.db(name);
  const cols = (await db.listCollections({}, { nameOnly: true }).toArray()).map(c => c.name).sort();
  const counts = await Promise.all(cols.map(async c => `${c} ${await db.collection(c).estimatedDocumentCount()}`));
  console.log(`${name}: ${cols.length} collections${cols.length ? "\n  " + counts.join(", ") : ""}`);
}

const needFile = () => { if (!FILE) throw new Error(`Give the file: node demo/snapshot.mjs ${command} --file <path>.json.gz`); return FILE; };

try {
  if (command === "save") await write(SNAP, await read(DEMO), DEMO);
  else if (command === "restore") { await write(DEMO, await read(SNAP), SNAP); console.log('Now restart the demo server ("be-demo").'); }
  else if (command === "status") { await status(DEMO); await status(SNAP); }
  else if (command === "export") {
    // Extended JSON keeps ObjectIds, dates and number types exactly, so the import gives back the same database.
    const collections = await read(DEMO);
    writeFileSync(needFile(), gzipSync(BSON.EJSON.stringify({ db: DEMO, exportedAt: new Date(), collections }, { relaxed: false })));
    console.log(`${DEMO} -> ${FILE}: ${collections.length} collections, ${collections.reduce((n, c) => n + c.documents.length, 0)} documents.`);
  } else if (command === "import") {
    const { collections } = BSON.EJSON.parse(gunzipSync(readFileSync(needFile())).toString("utf8"), { relaxed: false });
    await write(DEMO, collections, FILE);
    console.log('Now restart the demo server ("be-demo").');
  } else console.log("Usage: node demo/snapshot.mjs save | restore | status | export --file <f> | import --file <f>");
} finally {
  await client.close();
}
