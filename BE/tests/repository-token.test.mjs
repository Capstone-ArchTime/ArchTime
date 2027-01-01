// The owner of a private personal workspace gives its Git token again: checked on the repository first, never shown, and
// never in the place of one that still works. A Git server on this computer stands in for the host; all tokens are made up.
import "./setup-env.mjs";
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { startWorkflowApp } from "./workflow-harness.mjs";
import { ProjectModel } from "../src/infrastructure/database/models/ProjectModel.ts";
import { AuditLogModel } from "../src/infrastructure/database/models/AuditLogModel.ts";
import { seal } from "../src/infrastructure/llm/secrets.ts";
import { checkRepositoryToken } from "../src/infrastructure/mining/repositoryToken.ts";
import { MongoProjectRepository } from "../src/infrastructure/repositories/MongoProjectRepository.ts";
import { isTrustedGitHost } from "../src/domain/mining/repoUrl.ts";

const GOOD = "made-up-token-GOOD-1234", OLD = "made-up-token-OLD-5678", BAD = "made-up-token-BAD-9999";
const seen = [];
let during = null, mode = "git";
const pkt = s => (s.length + 4).toString(16).padStart(4, "0") + s;
const git = http.createServer(async (req, res) => {
  const token = Buffer.from((req.headers.authorization ?? "").replace("Basic ", ""), "base64").toString().split(":")[1];
  seen.push({ url: req.url, token });
  if (mode === "down") return req.socket.destroy();
  if (mode === "redirect") return res.writeHead(302, { location: `http://localhost:${git.address().port}/elsewhere.git/info/refs?service=git-upload-pack` }).end();
  if (token !== GOOD) return res.writeHead(401, { "www-authenticate": "Basic" }).end();
  await during?.();
  res.writeHead(200, { "content-type": "application/x-git-upload-pack-advertisement" });
  res.end(pkt("# service=git-upload-pack\n") + "0000" + pkt(`${"a".repeat(40)} refs/heads/main\0agent=x\n`) + "0000");
});
await new Promise(r => git.listen(0, "127.0.0.1", r));
const host = `127.0.0.1:${git.address().port}`, repo = `http://${host}/team/shop.git`;
Object.assign(process.env, { ARCHTIME_ALLOW_LOCAL_REPOS: "true", ARCHTIME_TRUSTED_GIT_HOSTS: host });

let h, w = {};
before(async () => {
  h = await startWorkflowApp("repotoken");
  if (h.unavailable) return;
  const who = async (key, more) => { const u = await h.user(key, more); return { ...u, token: await h.tokenOf(u) }; };
  w = { owner: await who("owner"), pm: await who("pm"), member: await who("member"), other: await who("other"), admin: await who("admin", { role: "system-administrator" }).catch(() => null) };
  w.project = await h.project(w.owner, { name: "shop", visibility: "private", members: [[w.pm, "project-maintainer"], [w.member, "developer-analyst"]] });
  await ProjectModel.updateOne({ _id: w.project }, { repoUrl: repo, tokenSecret: seal(OLD) });
});
after(async () => { git.closeAllConnections(); git.close(); if (h && !h.unavailable) await h.stop(); });
const run = (name, fn) => test(name, async t => { if (h.unavailable) return t.skip(h.unavailable); mode = "git"; during = null; return fn(t); });
const put = (who, project, token) => h.call(who.token, "PUT", `/projects/${project}/repository-token`, { token });
const detail = async (who, project = w.project) => (await h.call(who.token, "GET", `/projects/${project}`)).body.data.project;
const stored = async (project = w.project) => (await new MongoProjectRepository().resolveToken(project)) ?? null;
/** One person may try five times a minute: each test has an owner of its own. */
const own = async (key, more = {}) => {
  const u = await h.user(key), who = { ...u, token: await h.tokenOf(u) }, id = await h.project(u, { name: key, visibility: "private" });
  await ProjectModel.updateOne({ _id: id }, { repoUrl: repo, tokenSecret: seal(OLD), ...more });
  return [who, id];
};

run("the owner sees whether the token can be used, and nobody else learns that there is one", async () => {
  const mine = await detail(w.owner);
  assert.deepEqual(mine.repositoryToken, { state: "ok", canReplace: true });
  for (const who of [w.pm, w.member]) assert.equal((await detail(who)).repositoryToken, undefined);
  const list = await h.call(w.owner.token, "GET", "/projects");
  assert.doesNotMatch(list.text, /repositoryToken|tokenSecret|made-up-token/);
  const sealed = seal(OLD), broken = { ...sealed, ciphertext: Buffer.from("not this one").toString("base64"), keyId: "0000" };
  await ProjectModel.updateOne({ _id: w.project }, { tokenSecret: broken });
  assert.equal((await detail(w.owner)).repositoryToken.state, "unreadable");
  await ProjectModel.updateOne({ _id: w.project }, { $unset: { tokenSecret: 1 } });
  assert.equal((await detail(w.owner)).repositoryToken.state, "missing");
  await ProjectModel.updateOne({ _id: w.project }, { tokenSecret: seal(OLD) });
});

run("a token that reads the repository is saved, and no answer, log or audit entry holds it", async () => {
  const lines = [], keep = ["log", "info", "warn", "error"].map(k => [k, console[k]]);
  for (const [k] of keep) console[k] = (...a) => lines.push(a.map(String).join(" "));
  let r;
  try { r = await put(w.owner, w.project, `  ${GOOD} `); } finally { for (const [k, f] of keep) console[k] = f; }
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.body.data, { saved: true, verified: true });
  assert.equal(await stored(), GOOD);
  const raw = JSON.stringify(await ProjectModel.findById(w.project).select("+token +tokenSecret").lean());
  const audit = JSON.stringify(await AuditLogModel.find({ action: "REPOSITORY_TOKEN_REPLACE" }).lean());
  assert.match(audit, new RegExp(w.project));
  for (const text of [raw, audit, r.text, lines.join("\n")]) assert.doesNotMatch(text, /made-up-token|bWFkZS11cC10b2tlb/);
});

run("a token that is refused, malformed or cannot be checked leaves the saved one as it is", async () => {
  const [who, id] = await own("keeps");
  const expect = async (token, status, reason) => { const r = await put(who, id, token); assert.deepEqual([r.status, r.body.error.reason], [status, reason], r.text); assert.equal(await stored(id), OLD); assert.doesNotMatch(r.text, /made-up-token/); };
  const n = seen.length;
  for (const token of ["", "short", "has a space in it", "x".repeat(501), 12345678, { $ne: "" }]) await expect(token, 400, "token_format");
  assert.equal(seen.length, n, "nothing was sent anywhere");
  await expect(BAD, 400, "token_refused");
  mode = "down"; await expect(GOOD, 503, "host_unreachable");
});

run("a host that sends the request elsewhere gets no further: the token does not follow", async () => {
  const [who, id] = await own("moved");
  mode = "redirect";
  const n = seen.length, r = await put(who, id, GOOD);
  assert.equal(r.status, 503, r.text);
  assert.ok(seen.slice(n).every(s => !s.url.includes("elsewhere")));
  assert.equal(await stored(id), OLD);
});

run("only the owner: 403 for everybody else in the project, 404 for who is not", async () => {
  const before = await stored(), n = seen.length;
  for (const who of [w.pm, w.member]) assert.equal((await put(who, w.project, GOOD)).status, 403);
  assert.equal((await put(w.other, w.project, GOOD)).status, 404);
  assert.equal((await h.call(null, "PUT", `/projects/${w.project}/repository-token`, { token: GOOD })).status, 401);
  if (w.admin) assert.ok([403, 404].includes((await put(w.admin, w.project, GOOD)).status), "an administrator who is not the owner");
  assert.deepEqual([await stored(), seen.length], [before, n]);
});

run("organization projects, public repositories and hosts that are not trusted are refused before anything is sent", async () => {
  const n = seen.length, [who, id] = await own("places");
  const expect = async (change, reason) => { await ProjectModel.updateOne({ _id: id }, change); const r = await put(who, id, GOOD); assert.deepEqual([r.status, r.body.error.reason], [409, reason], r.text); };
  await expect({ visibility: "public" }, "public_repository");
  assert.equal((await put(w.other, id, GOOD)).status, 403, "a visitor of a public project");
  assert.equal((await detail(w.other, id)).repositoryToken, undefined);
  await expect({ visibility: "private", repoUrl: `http://localhost:${git.address().port}/team/shop.git` }, "untrusted_host");
  assert.equal((await detail(who, id)).repositoryToken.canReplace, false);
  const org = await h.organization(who, "Acme"), theirs = await h.project(who, { name: "org-shop", visibility: "private", organizationId: org });
  const r = await put(who, theirs, GOOD);
  assert.deepEqual([r.status, r.body.error.reason], [409, "organization_project"], r.text);
  assert.equal(seen.length, n);
});

run("a project that changes while the token is checked keeps what it has", async () => {
  const [who, id] = await own("changes");
  during = () => ProjectModel.updateOne({ _id: id }, { repoUrl: `http://${host}/team/other.git` });
  const r = await put(who, id, GOOD);
  assert.deepEqual([r.status, r.body.error.reason], [409, "changed"]);
  assert.equal(await stored(id), OLD);
});

run("the sixth try within a minute is refused before the host is asked", async () => {
  const [who, id] = await own("tries");
  for (let i = 0; i < 5; i++) assert.equal((await put(who, id, BAD)).status, 400);
  const n = seen.length;
  assert.equal((await put(who, id, GOOD)).status, 429);
  assert.equal(seen.length, n);
});

test("trusted hosts: the three large ones over HTTPS and those the server names, never a look-alike", async () => {
  const env = { ARCHTIME_TRUSTED_GIT_HOSTS: "git.school.example, code.example:8443" };
  for (const url of ["https://github.com/a/b.git", "https://GitLab.com/a/b", "https://bitbucket.org/a/b", "https://git.school.example/a/b", "https://code.example:8443/a/b"]) assert.equal(isTrustedGitHost(url, env), true, url);
  for (const url of ["https://github.com.evil.example/a", "https://evil.example/github.com", "https://github.com:444/a", "https://code.example/a", "https://x@github.com/a", "ssh://github.com/a", "file:///a", "no address"]) assert.equal(isTrustedGitHost(url, env), false, url);
  delete process.env.ARCHTIME_ALLOW_LOCAL_REPOS;
  try { assert.equal(isTrustedGitHost("http://github.com/a", env), false); assert.equal(await checkRepositoryToken(repo, GOOD), "unreachable"); } finally { process.env.ARCHTIME_ALLOW_LOCAL_REPOS = "true"; }
});

test("an unreadable token sends the owner to the workspace page only where they may replace it", async t => {
  const { MongoProjectRepository } = await import("../src/infrastructure/repositories/MongoProjectRepository.ts");
  const { ProjectModel } = await import("../src/infrastructure/database/models/ProjectModel.ts");
  const doc = { visibility: "private", repoUrl: "https://github.com/a/b.git", tokenSecret: { ciphertext: "AAAA", iv: "AAAA", tag: "AAAA" } };
  let now = doc;
  t.mock.method(ProjectModel, "findById", () => ({ select: () => ({ lean: async () => now }) }));
  const said = async more => { now = { ...doc, ...more }; return new MongoProjectRepository().resolveToken("66f0000000000000000000f1").then(() => "", e => e.message); };
  assert.match(await said({}), /The owner of this workspace can replace the token on the workspace page\.$/);
  for (const more of [{ organizationId: "o" }, { visibility: "public" }, { repoUrl: "https://git.unknown.example/a/b.git" }]) assert.match(await said(more), /Ask a system administrator for help\.$/);
});
