import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { startWorkflowApp } from "./workflow-harness.mjs";
import { ProjectMemberRole } from "../src/domain/entities/ProjectMember.ts";
import { RepoVisibility } from "../src/domain/entities/Project.ts";
import { SnapshotModel } from "../src/infrastructure/database/models/SnapshotModel.ts";

// WF-08 Check architecture conformance of new commits (BM04 §6.8) and WF-09 Give AI coding agents the architecture
// context (BM04 §6.9), end to end against the whole back end (real routes, middleware, use cases, Mongo repositories):
//   WF-08 end to end (DS-08a), DS-08b, WF-09 end to end (DS-09a), DS-09b.
// Mining itself needs a Git host, so the mined commits are written as snapshots, the way MiningService stores them.
// Actors: the workspace owner (a maintainer), a member (newcomer) and an AI coding agent holding a project token.

let h, unavailable = null, ownerToken, newcomerToken, projectId;

const day = (n) => new Date(Date.UTC(2026, 10, n));
const FILES = ["src/orders/cart.ts", "src/orders/order.ts", "src/billing/invoice.ts", "src/db/client.ts"];
// As MiningService stores a commit: the short hash, the full hash, the commit date and the file graph.
let tip = ""; // the commit mined before: each is built on it, all on the default branch
const mined = (hash, n, title, imports) => {
  const [fullHash, baseHash] = [hash.padEnd(40, "0"), tip];
  tip = fullHash;
  return SnapshotModel.create({
    projectId, hash, fullHash, baseHash, timelineIndex: n, title, author: "Dev", date: day(n),
    nodes: FILES.map((id) => ({ id, name: id, type: "file" })),
    edges: imports.map(([source, target]) => ({ source, target, type: "import" })),
  });
};
const P = () => `/projects/${projectId}`;
const findings = async (token = ownerToken) => (await h.call(token, "GET", `${P()}/conformance/findings`)).body.data.findings;
const unread = async (token) => (await h.call(token, "GET", "/conformance/unread")).body.data.total;

before(async () => {
  h = await startWorkflowApp("wf08");
  if (h.unavailable) { unavailable = h.unavailable; return; }
  const owner = await h.user("owner");
  const newcomer = await h.user("newcomer");
  projectId = await h.project(owner, { visibility: RepoVisibility.PRIVATE, members: [[newcomer, ProjectMemberRole.MEMBER]] });
  [ownerToken, newcomerToken] = await Promise.all([h.tokenOf(owner), h.tokenOf(newcomer)]);

  // The history mined before the diagram is confirmed: its last commit becomes the baseline (BR-32).
  await mined("a000000", 2, "feat(orders): cart and orders", [["src/orders/cart.ts", "src/orders/order.ts"]]);

  // The maintainer curates the diagram (WF-04): components with path prefixes (BR-27), a forbidden rule, an ADR.
  const ws = (await h.call(ownerToken, "GET", `${P()}/workspace`)).body.data.workspace;
  const saved = await h.call(ownerToken, "PUT", `${P()}/workspace`, {
    expectedRevision: ws.revision,
    diagram: {
      revision: ws.revision, confirmedAt: null,
      components: [
        { id: "orders", name: "Orders", kind: "Service", description: "Carts and orders", pathPrefixes: ["src/orders/"] },
        { id: "billing", name: "Billing", kind: "Service", description: "Invoices", pathPrefixes: ["src/billing/"] },
        { id: "db", name: "Database", kind: "Database", description: "Data access", pathPrefixes: ["src/db/"] },
      ],
      dependencies: [{ id: "d1", source: "billing", target: "db", label: "SQL" }],
    },
    rules: [{ id: "r1", name: "Orders never reach the database directly", source: "orders", target: "db", constraint: "forbidden", severity: "error", rationale: "Orders go through Billing", enabled: true }],
    decisions: [{ id: "adr1", number: 1, title: "Orders go through Billing", status: "Accepted", context: "", decision: "Orders call Billing, not the database.", alternatives: "", consequences: "", componentIds: ["orders"] }],
  });
  assert.equal(saved.status, 200, saved.text);
});
after(async () => { if (!unavailable) await h.stop(); });

// ── WF-08 ────────────────────────────────────────────────────────────────────

test("DS-09b: before the diagram is confirmed, an agent asking for context is told to wait (409), and the conformance check refuses (MSG23)", async (t) => {
  if (unavailable) return t.skip(unavailable);
  const created = await h.call(ownerToken, "POST", `${P()}/agent-tokens`, { name: "early agent", expiresInDays: 1 });
  assert.equal(created.status, 200, created.text);
  const early = await h.call(created.body.data.token, "GET", "/agent/context?file=src/orders/cart.ts");
  assert.equal(early.status, 409);
  assert.match(early.text, /not confirmed/i);
  const check = await h.call(ownerToken, "POST", `${P()}/conformance?wait=1`);
  assert.equal(check.status, 409, check.text);
  await h.call(ownerToken, "DELETE", `${P()}/agent-tokens/${created.body.data.record.id}`);
});

test("WF-08 end to end (DS-08a): a commit after the baseline that breaks a rule gives one finding with its files; a member cannot decide it; Accept carries to the later commit; a re-check adds nothing", async (t) => {
  if (unavailable) return t.skip(unavailable);
  const confirmed = await h.call(ownerToken, "POST", `${P()}/diagram/confirm`);
  assert.equal(confirmed.status, 200, confirmed.text);
  const ws = (await h.call(ownerToken, "GET", `${P()}/workspace`)).body.data.workspace;
  assert.equal(ws.diagram.baselineCommit, "a000000", "the baseline is the newest mined commit");

  // Two new commits: the first makes Orders import the database, the second keeps it.
  await mined("b000000", 4, "feat(orders): save the cart", [["src/orders/cart.ts", "src/orders/order.ts"], ["src/orders/order.ts", "src/db/client.ts"]]);
  await mined("c000000", 5, "fix(orders): retry the save", [["src/orders/cart.ts", "src/orders/order.ts"], ["src/orders/order.ts", "src/db/client.ts"], ["src/orders/cart.ts", "src/db/client.ts"]]);

  // Only maintainers run the check; only commits after the baseline are checked (BR-32).
  assert.equal((await h.call(newcomerToken, "POST", `${P()}/conformance?wait=1`)).status, 403);
  const run = await h.call(ownerToken, "POST", `${P()}/conformance?wait=1`);
  assert.equal(run.status, 200, run.text);
  assert.deepEqual(run.body.data.checked.map((c) => c.hash).sort(), ["b000000", "c000000"]);

  // One forbidden-dependency finding per commit, naming the rule and the files behind it (BR-28); a member can read them.
  const forbidden = (await findings(newcomerToken)).filter((f) => f.type === "forbidden-dependency").sort((a, b) => a.snapshotHash.localeCompare(b.snapshotHash));
  assert.deepEqual(forbidden.map((f) => [f.snapshotHash[0], f.sourceName, f.targetName, f.ruleName]), [
    ["b", "Orders", "Database", "Orders never reach the database directly"],
    ["c", "Orders", "Database", "Orders never reach the database directly"],
  ]);
  assert.deepEqual(forbidden[0].files, ["src/orders/order.ts"]);
  assert.deepEqual([...forbidden[1].files].sort(), ["src/orders/cart.ts", "src/orders/order.ts"]);
  assert.ok(!(await findings()).some((f) => f.snapshotHash.startsWith("a")), "nothing before the baseline");

  // Only maintainers decide (BR-29); Accept needs a note and settles the same finding in the later commit.
  const [first, second] = forbidden;
  assert.equal((await h.call(newcomerToken, "PUT", `${P()}/conformance/findings/${first.id}/decision`, { decision: "accept", note: "ok" })).status, 403);
  assert.equal((await h.call(ownerToken, "PUT", `${P()}/conformance/findings/${first.id}/decision`, { decision: "accept" })).status, 400, "accept without a note");
  const accepted = await h.call(ownerToken, "PUT", `${P()}/conformance/findings/${first.id}/decision`, { decision: "accept", note: "Billing is too slow for the cart; ADR-2 follows" });
  assert.equal(accepted.status, 200, accepted.text);
  assert.equal(accepted.body.data.finding.decision.kind, "accept");
  const later = (await findings()).find((f) => f.id === second.id);
  assert.equal(later.decision?.kind, "accept", "the same finding in the later commit is settled too");

  // Checking again without force changes nothing (N-07): no new finding, no duplicate.
  const before = (await findings()).length;
  const again = await h.call(ownerToken, "POST", `${P()}/conformance?wait=1`);
  assert.equal(again.status, 200);
  assert.deepEqual(again.body.data.checked, []);
  assert.equal((await findings()).length, before);
});

test("DS-08b: new findings count as unread (MSG26) for the maintainer only, and opening the findings page clears them", async (t) => {
  if (unavailable) return t.skip(unavailable);
  await h.call(ownerToken, "POST", `${P()}/conformance/seen`);
  assert.equal(await unread(ownerToken), 0);
  // A new commit makes Orders depend on Billing, which the diagram does not declare.
  await mined("d000000", 6, "feat(orders): bill the order", [["src/orders/cart.ts", "src/orders/order.ts"], ["src/orders/order.ts", "src/db/client.ts"], ["src/orders/order.ts", "src/billing/invoice.ts"]]);
  const run = await h.call(ownerToken, "POST", `${P()}/conformance?wait=1`);
  assert.equal(run.status, 200, run.text);
  const undeclared = (await findings()).filter((f) => f.type === "undeclared-dependency" && f.snapshotHash.startsWith("d"));
  assert.deepEqual(undeclared.map((f) => [f.sourceName, f.targetName]), [["Orders", "Billing"]]);

  assert.ok((await unread(ownerToken)) >= 1, "the maintainer sees new findings");
  assert.equal(await unread(newcomerToken), 0, "a member, who cannot decide them, is not told");
  assert.equal((await h.call(ownerToken, "POST", `${P()}/conformance/seen`)).status, 200);
  assert.equal(await unread(ownerToken), 0, "opening the findings page clears the count");
});

// ── WF-09 ────────────────────────────────────────────────────────────────────

test("WF-09 end to end (DS-09a): the maintainer creates a token (and can see it again), the agent reads the context of a file and of the workspace, never source code, and stops when the token is revoked", async (t) => {
  if (unavailable) return t.skip(unavailable);
  // What a member makes is a token of their own, never one of the workspace (BR-30).
  const mine = await h.call(newcomerToken, "POST", `${P()}/agent-tokens`, { name: "mine", personal: false });
  assert.equal(mine.status, 200, mine.text);
  assert.equal(mine.body.data.record.personal, true);
  assert.equal((await h.call(newcomerToken, "DELETE", `${P()}/agent-tokens/${mine.body.data.record.id}`)).status, 200);
  assert.equal((await h.call(newcomerToken, "DELETE", `${P()}/agent-tokens/${mine.body.data.record.id}/record`)).status, 200);

  const created = await h.call(ownerToken, "POST", `${P()}/agent-tokens`, { name: "Claude Code on Duc's laptop", expiresInDays: 30 });
  assert.equal(created.status, 200, created.text);
  const { token, record } = created.body.data;
  assert.match(token, /^atk_/);
  // Afterwards only the prefix is listed; the token and its hash are never in the list.
  const listed = await h.call(ownerToken, "GET", `${P()}/agent-tokens`);
  assert.equal(listed.status, 200);
  assert.ok(!listed.text.includes(token) && !/tokenHash|ciphertext/.test(listed.text));
  assert.ok(listed.body.data.tokens.some((x) => x.id === record.id && token.startsWith(x.prefix) && x.revealable === true));
  // A maintainer can see it again (audited) to connect another agent; a member cannot.
  const revealed = await h.call(ownerToken, "POST", `${P()}/agent-tokens/${record.id}/reveal`);
  assert.equal(revealed.status, 200, revealed.text);
  assert.equal(revealed.body.data.token, token);
  assert.equal((await h.call(newcomerToken, "POST", `${P()}/agent-tokens/${record.id}/reveal`)).status, 404);

  // Before changing a file the agent asks which component it is in and what it may use (UC-42, BR-31).
  const ctx = await h.call(token, "GET", "/agent/context?file=src/orders/cart.ts");
  assert.equal(ctx.status, 200, ctx.text);
  const context = ctx.body.data;
  assert.equal(context.component.name, "Orders");
  assert.match(JSON.stringify(context), /Orders never reach the database directly/, "the forbidden rule comes with the context");
  assert.match(JSON.stringify(context), /Orders go through Billing/, "and the ADR about the component");
  assert.ok(!/import |export |function /.test(ctx.text), "no source code");

  // The whole workspace as AGENTS.md, for the agent's instructions file.
  const md = await h.call(token, "GET", "/agent/agents-md");
  assert.equal(md.status, 200);
  assert.match(md.text, /Orders/);
  assert.match(md.text, /\| Orders \| Service \| `src\/orders` \|/, "with its path prefix");

  // The same answers through MCP: an agent connects once with the token and calls the tools itself.
  const mcp = (body, token_ = token) => h.call(token_, "POST", "/agent/mcp", body);
  const init = await mcp({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } } });
  assert.equal(init.status, 200, init.text);
  assert.equal(init.body.result.serverInfo.name, "archtime");
  assert.equal((await mcp({ jsonrpc: "2.0", method: "notifications/initialized" })).status, 202);
  const viaMcp = await mcp({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "get_file_context", arguments: { file: "src/orders/cart.ts" } } });
  assert.deepEqual(JSON.parse(viaMcp.body.result.content[0].text), context, "the same context as the REST call");
  assert.equal((await mcp({ jsonrpc: "2.0", id: 3, method: "ping" }, "atk_not-a-real-token")).status, 401);
  assert.equal((await h.call(token, "GET", "/agent/mcp")).status, 405);

  // The agent's token opens nothing else.
  assert.equal((await h.call(token, "GET", `${P()}/workspace`)).status, 401);

  // Revoked: refused from the next request (SM-12 Active -> Revoked, MSG25).
  assert.equal((await h.call(ownerToken, "DELETE", `${P()}/agent-tokens/${record.id}`)).status, 200);
  const refused = await h.call(token, "GET", "/agent/context?file=src/orders/cart.ts");
  assert.equal(refused.status, 401);
  assert.match(refused.text, /revoked/i);
  assert.equal((await h.call(ownerToken, "POST", `${P()}/agent-tokens/${record.id}/reveal`)).status, 409, "a revoked token is not shown again");

  // Then the maintainer clears it from the list (UC-44 delete); a token that still works must be revoked first.
  const spare = (await h.call(ownerToken, "POST", `${P()}/agent-tokens`, { name: "spare" })).body.data.record;
  assert.equal((await h.call(ownerToken, "DELETE", `${P()}/agent-tokens/${spare.id}/record`)).status, 409);
  assert.equal((await h.call(newcomerToken, "DELETE", `${P()}/agent-tokens/${record.id}/record`)).status, 404);
  assert.equal((await h.call(ownerToken, "DELETE", `${P()}/agent-tokens`)).status, 400, "the bulk delete says which tokens");
  const removed = await h.call(ownerToken, "DELETE", `${P()}/agent-tokens/${record.id}/record`);
  assert.equal(removed.status, 200, removed.text);
  const after = (await h.call(ownerToken, "GET", `${P()}/agent-tokens`)).body.data.tokens;
  assert.ok(!after.some((x) => x.id === record.id) && after.some((x) => x.id === spare.id));
  assert.equal((await h.call(ownerToken, "DELETE", `${P()}/agent-tokens?status=inactive`)).status, 200);
  assert.deepEqual((await h.call(ownerToken, "GET", `${P()}/agent-tokens`)).body.data.tokens.map((x) => x.status), ["active"], "only the spare, which still works, is left");
});
