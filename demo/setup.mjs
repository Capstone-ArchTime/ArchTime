// Sets up the data of the demo (docs/demo-script.md) on the demo server. Safe to run again: every step checks first.
//   1. test accounts (BE/scripts/seed-test-accounts.ts) on the demo database
//   2. Acme (test): Free, exactly Org Owner, Mentor, Newcomer; no orders
//   3. workspaces in Acme: "acme-shop" (C:\archtime-demo\acme-shop) and "shop-demo" (C:\archtime-demo\shop-demo),
//      Mentor maintainer and Newcomer member of both
//   4. mining: acme-shop — whole history; shop-demo — the baseline commit only (01/10/2026), so Đức fetches the rest live
// Needs: the repositories (node demo/build-repos.mjs) and the demo server running with ARCHTIME_ALLOW_LOCAL_REPOS=true
// (launch config "be-demo"). Usage: node demo/setup.mjs [--api http://localhost:4320/api] [--db archtime_demo_flow]
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BE = path.resolve(HERE, "..", "BE");
const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback; };
const API = arg("--api", "http://localhost:4320/api");
const DB = arg("--db", "archtime_demo_flow");
const MONGO = arg("--mongo", "mongodb://127.0.0.1:27017");
const REPOS = arg("--repos", "C:/archtime-demo");
// BE/.env of this checkout, or — in a .claude/worktrees/<name> worktree — the main checkout's BE/.env.
const ENV_FILE = arg("--env", [path.join(BE, ".env"), path.resolve(BE, "..", "..", "..", "..", "BE", ".env")].find(f => existsSync(f)));
const PASSWORD = readFileSync(path.join(BE, "scripts", "seed-test-accounts.ts"), "utf8").match(/export const PASSWORD = "([^"]+)"/)[1];
const { MongoClient } = await import(pathToFileURL(path.join(BE, "node_modules", "mongodb", "lib", "index.js")).href);

const step = (n, text) => console.log(`\n[${n}] ${text}`);
async function call(token, method, p, body) {
  const r = await fetch(API + p, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let b = {}; try { b = await r.json(); } catch {}
  return { status: r.status, data: b.data, message: b.message };
}
async function login(key) {
  const r = await call(null, "POST", "/auth/login", { email: `${key}@archtime.test`, password: PASSWORD });
  const t = r.data?.accessToken ?? r.data?.token;
  if (!t) throw new Error(`login ${key}: ${r.status} ${r.message ?? ""}`);
  return t;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

// 1 ─ accounts
step(1, "Test accounts");
try { await fetch(API.replace(/\/api$/, "/health")); } catch { throw new Error(`The demo server does not answer at ${API}. Start "be-demo" first.`); }
execFileSync(process.execPath, [path.join(BE, "node_modules", "tsx", "dist", "cli.mjs"), "scripts/seed-test-accounts.ts"], {
  cwd: BE, stdio: "ignore", env: { ...process.env, DOTENV_CONFIG_PATH: ENV_FILE, MONGODB_URI: `${MONGO}/${DB}` },
});
console.log("    seeded (sysadmin, orgowner, mentor, newcomer, orgmember, betaowner, owner, viewer, suspended)");
const orgOwner = await login("orgowner");

// 2 ─ Acme
step(2, "Acme (test): Free, Org Owner + Mentor + Newcomer");
const orgs = (await call(orgOwner, "GET", "/organizations")).data;
const acme = (orgs?.organizations ?? orgs ?? []).find(o => o.name === "Acme (test)");
const ORG = acme.id ?? acme._id;
for (const m of (await call(orgOwner, "GET", `/organizations/${ORG}/members`)).data?.members ?? []) {
  if (!["orgowner", "mentor", "newcomer"].includes(m.email.split("@")[0])) console.log(`    remove ${m.email}: ${(await call(orgOwner, "DELETE", `/organizations/${ORG}/members/${m.id}`)).status}`);
}
const client = new MongoClient(MONGO);
await client.connect();
const db = client.db(DB);
const key = `org:${ORG}`;
const removed = [(await db.collection("spaceaccounts").deleteMany({ spaceKey: key })).deletedCount, (await db.collection("billingorders").deleteMany({ spaceKey: key })).deletedCount];
console.log(`    billing reset (${removed[0]} account, ${removed[1]} orders removed)`);

// 3 ─ workspaces
step(3, "Workspaces acme-shop and shop-demo in Acme");
const users = Object.fromEntries((await db.collection("users").find({ email: { $in: ["orgowner@archtime.test", "mentor@archtime.test", "newcomer@archtime.test"] } }).toArray()).map(u => [u.email.split("@")[0], u]));
const WORKSPACES = [
  { name: "acme-shop", repo: `file:///${REPOS}/acme-shop`, description: "Demo: online shop (releases v1.0 to v1.3). Trường, Bảo." },
  { name: "shop-demo", repo: `file:///${REPOS}/shop-demo`, description: "Demo: conformance and coding agents. Đức." },
];
const ids = {};
for (const w of WORKSPACES) {
  const list = (await call(orgOwner, "GET", "/projects?limit=100")).data;
  let p = (list?.projects ?? list?.items ?? list ?? []).find(x => x.name === w.name);
  if (!p) {
    const r = await call(orgOwner, "POST", "/projects", { name: w.name, description: w.description, repoUrl: w.repo, visibility: "public", organizationId: ORG });
    if (r.status >= 300) throw new Error(`create ${w.name}: ${r.status} ${r.message}`);
    p = r.data?.project ?? r.data;
    console.log(`    created ${w.name}`);
  } else console.log(`    ${w.name} exists`);
  ids[w.name] = String(p.id ?? p._id);
  for (const [who, role] of [["mentor", "project-maintainer"], ["newcomer", "developer-analyst"]]) {
    await db.collection("projectmembers").updateOne(
      { projectId: ids[w.name], email: `${who}@archtime.test` },
      { $set: { userId: String(users[who]._id), name: users[who].name, role, status: "active", invitedBy: String(users.orgowner._id) }, $setOnInsert: { createdAt: new Date() }, $currentDate: { updatedAt: true } },
      { upsert: true },
    );
  }
  console.log(`    ${w.name}: Mentor maintainer, Newcomer member`);
}
await client.close();

// 4 ─ mining
async function idle(id, label) {
  for (let i = 0; i < 240; i++) {
    const m = (await call(orgOwner, "GET", `/projects/${id}/mining`)).data ?? {};
    const job = m.activeJob ?? m.job ?? m.running;
    if (!job || ["completed", "failed", "cancelled", "COMPLETED", "FAILED", "CANCELLED"].includes(job.status)) return m;
    if (i % 6 === 0) console.log(`    ${label}: waiting for ${job.kind ?? job.type ?? "job"} (${job.status}${job.progress != null ? ", " + job.progress + "%" : ""})`);
    await sleep(2500);
  }
  throw new Error(`${label}: a job is still running after 10 minutes`);
}
async function mine(id, label, body) {
  await idle(id, label);
  const r = await call(orgOwner, "POST", `/projects/${id}/mine`, body);
  if (r.status >= 300 && r.status !== 409) throw new Error(`mine ${label}: ${r.status} ${r.message}`);
  console.log(`    ${label}: ${r.status >= 300 ? "already mining" : "mining started"} (${JSON.stringify(body)})`);
  await sleep(1500);
  return idle(id, label);
}
step(4, "Mining");
const snapshots = async id => {
  const c = new MongoClient(MONGO); await c.connect();
  const n = await c.db(DB).collection("snapshots").countDocuments({ projectId: id });
  await c.close(); return n;
};
if ((await snapshots(ids["acme-shop"])) < 17) await mine(ids["acme-shop"], "acme-shop", { mode: "remaining" });
if ((await snapshots(ids["shop-demo"])) < 1) await mine(ids["shop-demo"], "shop-demo", { mode: "range", since: "2026-09-30", until: "2026-10-02" });
console.log(`    acme-shop: ${await snapshots(ids["acme-shop"])} of 17 commits mined; shop-demo: ${await snapshots(ids["shop-demo"])} of 3 (baseline only)`);

console.log(`\nDone. Acme ${ORG}; acme-shop ${ids["acme-shop"]}; shop-demo ${ids["shop-demo"]}.`);
console.log("Next: the UI steps in demo/README.md (§2), then: node demo/snapshot.mjs save");
