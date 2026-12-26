import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

// WF-01 Onboard a repository (BM04 §6.1), WF-03 Organize a team (§6.3) and WF-05 Onboard a newcomer with a learning
// path (§6.5), end to end against the whole back end (real routes, middleware, use cases, Mongo repositories, and for
// WF-01 the real mining worker on a local Git repository):
//   WF-01 end to end (DS-01a), DS-01b, WF-03 end to end (DS-03a), DS-03b, WF-05 end to end (DS-05a), DS-05b.
// Skipped when no MongoDB is usable; CI starts one.

process.env.ARCHTIME_ALLOW_LOCAL_REPOS = "true"; // WF-01 mines a file:// repository made below
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "wf01-"));
process.chdir(tmp); // the mining worker clones into ./mining-cache

const { startWorkflowApp } = await import("./workflow-harness.mjs");
const { ProjectMemberRole } = await import("../src/domain/entities/ProjectMember.ts");
const { UserRole } = await import("../src/domain/entities/User.ts");
const { RepoVisibility } = await import("../src/domain/entities/Project.ts");
const { MiningJobModel } = await import("../src/infrastructure/database/models/MiningJobModel.ts");
const { SnapshotModel } = await import("../src/infrastructure/database/models/SnapshotModel.ts");

let h, unavailable = null;

before(async () => {
  h = await startWorkflowApp("wf010305");
  if (h.unavailable) unavailable = h.unavailable;
});
after(async () => {
  if (!unavailable) await h.stop();
  process.chdir(os.tmpdir());
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* a clone still in use on Windows: the OS temp folder is cleaned later */ }
});

const settled = async (jobId) => {
  for (let i = 0; i < 600; i++) {
    const job = await MiningJobModel.findById(jobId).lean();
    if (!["queued", "running"].includes(job.status)) return job;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("the job did not finish");
};

/** A small shop: orders, billing and a database layer, built over six commits that each change the imports. */
function shopRepository() {
  const repo = path.join(tmp, "shop");
  fs.mkdirSync(repo);
  const env = { ...process.env, GIT_AUTHOR_NAME: "Dev", GIT_AUTHOR_EMAIL: "dev@shop.test", GIT_COMMITTER_NAME: "Dev", GIT_COMMITTER_EMAIL: "dev@shop.test" };
  const git = (...a) => execFileSync("git", ["-c", "core.autocrlf=false", ...a], { cwd: repo, env, encoding: "utf8" });
  const write = (file, text) => { fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true }); fs.writeFileSync(path.join(repo, file), text); };
  git("init", "-q", "-b", "main");
  const steps = [
    ["src/db/client.js", "export const db = {};\n"],
    ["src/db/tables.js", "import { db } from './client.js';\nexport const tables = db;\n"],
    ["src/orders/order.js", "import { tables } from '../db/tables.js';\nexport const order = tables;\n"],
    ["src/orders/cart.js", "import { order } from './order.js';\nexport const cart = order;\n"],
    ["src/billing/invoice.js", "import { order } from '../orders/order.js';\nimport { db } from '../db/client.js';\nexport const invoice = [order, db];\n"],
    ["src/api/routes.js", "import { cart } from '../orders/cart.js';\nimport { invoice } from '../billing/invoice.js';\nexport const routes = [cart, invoice];\n"],
  ];
  steps.forEach(([file, text], i) => {
    write(file, text);
    git("add", ".");
    const date = `2026-0${i + 1}-10T12:00:00Z`;
    git("commit", "-q", "-m", `add ${file}`, "--date", date);
    execFileSync("git", ["-c", "core.autocrlf=false", "commit", "-q", "--amend", "--no-edit", "--date", date], { cwd: repo, env: { ...env, GIT_COMMITTER_DATE: date } });
  });
  return { url: pathToFileURL(repo).href, commits: steps.length };
}

// ── WF-01 ────────────────────────────────────────────────────────────────────

test("WF-01 end to end (DS-01a, DS-01b): the owner registers a repository, scans it and mines it; a second job is refused (MSG04); the workspace is COMPLETED and its map groups every file once", async (t) => {
  if (unavailable) return t.skip(unavailable);
  const owner = await h.user("wf01owner");
  const viewer = await h.user("wf01viewer");
  const [ownerToken, viewerToken] = await Promise.all([h.tokenOf(owner), h.tokenOf(viewer)]);
  const repo = shopRepository();

  const registered = await h.call(ownerToken, "POST", "/projects", { name: "shop", repoUrl: repo.url, visibility: RepoVisibility.PUBLIC });
  assert.equal(registered.status, 201, registered.text);
  const id = registered.body.data.project?.id ?? registered.body.data.id;
  assert.ok(id, registered.text);
  assert.equal((await h.call(ownerToken, "GET", `/projects/${id}`)).body.data.project?.status ?? "PENDING", "PENDING");

  // Scan: history only, nothing analysed; a viewer of the public workspace may not start it.
  assert.equal((await h.call(viewerToken, "POST", `/projects/${id}/scan`)).status, 403);
  const scan = await h.call(ownerToken, "POST", `/projects/${id}/scan`);
  assert.equal(scan.status, 202, scan.text);
  assert.equal((await settled(scan.body.data.jobId)).status, "completed");
  assert.equal(await SnapshotModel.countDocuments({ projectId: id }), 0);

  // Mine remaining; a second job while the first is active is refused (DS-01b, MSG04) and the first one goes on.
  const mine = await h.call(ownerToken, "POST", `/projects/${id}/mine`, {});
  assert.equal(mine.status, 200, mine.text);
  const second = await h.call(ownerToken, "POST", `/projects/${id}/mine`, {});
  assert.equal(second.status, 409, second.text);
  const job = await settled(mine.body.data.jobId);
  assert.equal(job.status, "completed", job.error);
  assert.equal(job.total, repo.commits);
  assert.equal(await SnapshotModel.countDocuments({ projectId: id }), repo.commits);
  const project = (await h.call(ownerToken, "GET", `/projects/${id}`)).body.data;
  assert.equal((project.project ?? project).status, "COMPLETED");

  // The map of the newest snapshot: every file of the snapshot in exactly one component, no AI needed.
  const map = await h.call(ownerToken, "POST", `/projects/${id}/architecture`, {});
  assert.equal(map.status, 200, map.text);
  const components = map.body.data.view?.components;
  assert.ok(Array.isArray(components) && components.length >= 1, map.text.slice(0, 500));
  const files = components.flatMap((c) => c.memberIds);
  assert.equal(new Set(files).size, files.length, "no file in two components");
  assert.equal(files.length, repo.commits, "each of the six files is grouped");
  const again = await h.call(viewerToken, "GET", `/projects/${id}/architecture`);
  assert.equal(again.status, 200, "a signed-in viewer reads the map of a public workspace");
});

// ── WF-03 ────────────────────────────────────────────────────────────────────

test("WF-03 end to end (DS-03a, DS-03b): the administrator opens an organization for its owner (BR-ACC-14), who adds a credential and invites a person, who joins on accepting; a private workspace uses the credential; an outsider gets 404 for both", async (t) => {
  if (unavailable) return t.skip(unavailable);
  const owner = await h.user("wf03owner");
  const dev = await h.user("wf03dev");
  const outsider = await h.user("wf03outsider");
  const [ownerToken, devToken, outsiderToken] = await Promise.all([h.tokenOf(owner), h.tokenOf(dev), h.tokenOf(outsider)]);

  const adminToken = await h.tokenOf(await h.user("wf03admin", { role: UserRole.SYSTEM_ADMINISTRATOR }));
  const created = await h.call(adminToken, "POST", "/admin/organizations", { name: "Acme Engineering", ownerEmail: owner.email });
  assert.equal(created.status, 201, created.text);
  const org = created.body.data.organization;
  const joined = await h.call(ownerToken, "POST", `/organizations/${org.id}/invitation/accept`);
  assert.equal(joined.status, 200, joined.text);
  assert.equal((await h.call(ownerToken, "GET", `/organizations/${org.id}`)).body.data.organization.myRole, "owner");
  const O = `/organizations/${org.id}`;

  const cred = await h.call(ownerToken, "POST", `${O}/credentials`, { name: "GitHub bot", token: "ghp_wf03secret1234" });
  assert.equal(cred.status, 201, cred.text);
  const credential = cred.body.data.credential ?? cred.body.data;
  assert.equal(JSON.stringify(cred.body).includes("ghp_"), false, "the token is never sent back");

  // Invite: no access until accepted.
  const invited = await h.call(ownerToken, "POST", `${O}/members`, { email: dev.email });
  assert.ok([200, 201].includes(invited.status), invited.text);
  assert.equal((await h.call(devToken, "GET", O)).status, 404, "an invitation alone gives no access");
  const mine = await h.call(devToken, "GET", "/organizations/invitations");
  assert.equal(mine.status, 200, mine.text);
  assert.equal(JSON.stringify(mine.body).includes("Acme Engineering"), true);
  const accepted = await h.call(devToken, "POST", `${O}/invitation/accept`);
  assert.equal(accepted.status, 200, accepted.text);
  const seen = await h.call(devToken, "GET", O);
  assert.equal(seen.status, 200, seen.text);
  assert.equal((seen.body.data.organization ?? seen.body.data).myRole, "member");

  // A private organization workspace clones with the credential; the member is not given a project role by joining.
  const ws = await h.call(ownerToken, "POST", "/projects", { name: "acme-api", repoUrl: "https://github.com/acme/api.git", visibility: RepoVisibility.PRIVATE, organizationId: org.id, credentialId: credential.id });
  assert.equal(ws.status, 201, ws.text);
  const project = ws.body.data.project ?? ws.body.data;
  assert.equal(project.credentialId, credential.id);
  assert.equal(JSON.stringify(ws.body).includes("ghp_"), false);
  assert.equal((await h.call(ownerToken, "DELETE", `${O}/credentials/${credential.id}`)).status, 409, "a credential in use is kept");

  // DS-03b: an outsider learns nothing, not even that the organization or the workspace exists.
  assert.equal((await h.call(outsiderToken, "GET", O)).status, 404);
  assert.equal((await h.call(outsiderToken, "GET", `/projects/${project.id}`)).status, 404);
  assert.equal((await h.call(outsiderToken, "GET", `${O}/members`)).status, 404);
});

// ── WF-05 ────────────────────────────────────────────────────────────────────

test("WF-05 end to end (DS-05a, DS-05b): the mentor builds and publishes a path and gives it to the newcomer, who reads the step and answers the check; progress reaches 100 % and the mentor sees it; the newcomer cannot write paths or see others' progress (403)", async (t) => {
  if (unavailable) return t.skip(unavailable);
  const owner = await h.user("wf05owner");
  const mentor = await h.user("wf05mentor");
  const newcomer = await h.user("wf05newcomer");
  const id = await h.project(owner, { name: "wf05-shop", visibility: RepoVisibility.PRIVATE, members: [[mentor, ProjectMemberRole.MAINTAINER], [newcomer, ProjectMemberRole.MEMBER]] });
  const [mentorToken, newcomerToken] = await Promise.all([h.tokenOf(mentor), h.tokenOf(newcomer)]);
  const P = `/projects/${id}`;

  // A mined commit to pin the steps to, and the mentor's curated map with Billing in it.
  await SnapshotModel.create({ projectId: id, hash: "a1b2c3d", fullHash: "a1b2c3d".padEnd(40, "0"), title: "billing", author: "Dev", date: new Date("2026-10-01T00:00:00Z"), nodes: [], edges: [] });
  const w = (await h.call(mentorToken, "GET", `${P}/workspace`)).body.data.workspace;
  const saved = await h.call(mentorToken, "PUT", `${P}/workspace`, {
    expectedRevision: w.revision,
    diagram: { revision: w.revision, confirmedAt: null, dependencies: [], components: [
      { id: "billing", name: "Billing", kind: "Service", description: "Invoices", pathPrefixes: ["src/billing/"] },
      { id: "orders", name: "Orders", kind: "Service", description: "Orders", pathPrefixes: ["src/orders/"] },
    ] },
    rules: [], decisions: [],
  });
  assert.equal(saved.status, 200, saved.text);

  const body = {
    title: "Week 1: how billing fits in", description: "Start here.", status: "published",
    steps: [
      { kind: "component", title: "Meet Billing", body: "Billing takes events from Orders and never calls it back.", componentId: "billing" },
      { kind: "question", title: "Check yourself", body: "", question: { prompt: "Which direction is allowed?", options: ["Billing calls Orders", "Orders calls Billing"], correctIndex: 1, explanation: "Orders publishes, Billing consumes." } },
    ],
  };
  // DS-05b: a newcomer cannot write a path; nothing is created.
  assert.equal((await h.call(newcomerToken, "POST", `${P}/onboarding-paths`, body)).status, 403);
  const created = await h.call(mentorToken, "POST", `${P}/onboarding-paths`, body);
  assert.equal(created.status, 201, created.text);
  const p = created.body.data.path;
  assert.equal(p.status, "published");
  assert.equal((await h.call(mentorToken, "GET", `${P}/onboarding-paths`)).body.data.paths.length, 1, "only the mentor's path exists");

  const given = await h.call(mentorToken, "POST", `${P}/onboarding-paths/${p.id}/assignments`, { userIds: [newcomer.id] });
  assert.equal(given.status, 200, given.text);
  const list = await h.call(newcomerToken, "GET", "/onboarding/me");
  assert.equal(list.status, 200, list.text);
  assert.equal(JSON.stringify(list.body).includes("Week 1: how billing fits in"), true);

  const [component, question] = p.steps;
  assert.equal((await h.call(newcomerToken, "POST", `${P}/onboarding-paths/${p.id}/steps/${component.id}/complete`)).status, 200);
  const wrong = await h.call(newcomerToken, "POST", `${P}/onboarding-paths/${p.id}/steps/${question.id}/answer`, { choice: 0 });
  assert.deepEqual([wrong.status, wrong.body.data.correct, wrong.body.data.completed], [200, false, false]);
  const right = await h.call(newcomerToken, "POST", `${P}/onboarding-paths/${p.id}/steps/${question.id}/answer`, { choice: 1 });
  assert.deepEqual([right.body.data.correct, right.body.data.completed], [true, true]);
  assert.deepEqual((await h.call(newcomerToken, "GET", `${P}/onboarding-paths/${p.id}/mine`)).body.data.progress, { done: 2, total: 2, percent: 100 });

  // The mentor sees the newcomer's progress; the newcomer cannot open everyone's (DS-05b).
  const progress = await h.call(mentorToken, "GET", `${P}/onboarding-paths/${p.id}/assignments`);
  assert.equal(progress.status, 200, progress.text);
  assert.match(JSON.stringify(progress.body), /100/);
  assert.equal((await h.call(newcomerToken, "GET", `${P}/onboarding-paths/${p.id}/assignments`)).status, 403);
});
