// What a plan allows and what AI credit pays for, over HTTP on a throwaway local MongoDB: the administrator's list of
// payments, an organization whose Team plan ran out, and who may spend a workspace's credit. No gateway and no AI service
// is called: the orders are written as stored ones, and every AI request here is refused before a model is chosen.
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { startWorkflowApp } from "./workflow-harness.mjs";
import { NodemailerEmailService } from "../src/infrastructure/services/NodemailerEmailService.ts";
import { BillingOrderModel, SpaceAccountModel } from "../src/infrastructure/database/models/BillingModels.ts";
import { ConformanceFindingModel } from "../src/infrastructure/database/models/ConformanceModels.ts";
import { LlmRunModel } from "../src/infrastructure/database/models/LlmRunModel.ts";
import { OrganizationMemberModel } from "../src/infrastructure/database/models/OrganizationMemberModel.ts";
import { ProjectMemberModel } from "../src/infrastructure/database/models/ProjectMemberModel.ts";
import { UserRole } from "../src/domain/entities/User.ts";

for (const method of Object.getOwnPropertyNames(NodemailerEmailService.prototype).filter(m => m.startsWith("send"))) NodemailerEmailService.prototype[method] = async () => {};
const MEMBER = "developer-analyst", DAY = 86_400_000;

let h, n = 0;
before(async () => { h = await startWorkflowApp("plans"); });
after(async () => { if (!h.unavailable) await h.stop(); });
const person = async (key, options) => { const user = await h.user(`${key}${++n}`, options); return { ...user, token: await h.tokenOf(user) }; };
const ok = (res, status = 200) => { assert.equal(res.status, status, res.text); return res.body.data; };

test("the administrator's payments: payOS among other gateways, with status, pages and totals of the filtered list only", async t => {
  if (h.unavailable) return t.skip(h.unavailable);
  const admin = await person("admin", { role: UserRole.SYSTEM_ADMINISTRATOR }), buyer = await person("buyer");
  const order = (orderId, gateway, status, amountVnd, minutes) => ({
    orderId, gateway, status, amountVnd, space: { kind: "personal", userId: buyer.id }, spaceKey: `user:${buyer.id}`, buyerId: buyer.id, kind: "topup", credits: 1000,
    createdAt: new Date(Date.now() - minutes * 60_000), expiresAt: new Date(Date.now() + DAY), ...(status === "paid" ? { paidAt: new Date(), appliedAt: new Date() } : {}),
  });
  await BillingOrderModel.create([
    order("P1", "payos", "paid", 49_000, 5), order("M1", "momo", "paid", 98_000, 4), order("P2", "payos", "pending", 49_000, 3),
    order("V1", "vnpay", "failed", 79_000, 2), order("P3", "payos", "paid", 147_000, 1),
  ]);
  const list = async query => { const d = ok(await h.call(admin.token, "GET", `/admin/billing/orders${query}`)); return [d.orders.map(o => o.orderId), d.meta.total, d.pagePaidVnd]; };
  assert.deepEqual(await list("?gateway=payos"), [["P3", "P2", "P1"], 3, 196_000]);
  assert.deepEqual(await list("?gateway=payos&status=paid"), [["P3", "P1"], 2, 196_000]);
  assert.deepEqual(await list("?gateway=payos&limit=2&page=2"), [["P1"], 3, 49_000]);
  assert.deepEqual(await list("?gateway=momo"), [["M1"], 1, 98_000]);
  assert.deepEqual(await list("?gateway=simulator"), [[], 0, 0]);
  assert.deepEqual(await list(""), [["P3", "V1", "P2", "M1", "P1"], 5, 294_000]);
  assert.equal((await h.call(buyer.token, "GET", "/admin/billing/orders?gateway=payos")).status, 403);
});

test("a Team plan that ran out: nobody is removed, no seat is given out until the organization fits the Free plan or pays again", async t => {
  if (h.unavailable) return t.skip(h.unavailable);
  const boss = await person("boss"), staff = [], late = await person("late");
  for (let i = 0; i < 4; i++) staff.push(await person("staff"));
  const org = await h.organization(boss, "Lapsed", staff), O = `/organizations/${org}`;
  const id = await h.project(boss, { organizationId: org, visibility: "private", members: staff.map(s => [s, MEMBER]) });
  const plan = validUntil => SpaceAccountModel.findOneAndUpdate({ spaceKey: `org:${org}` }, { $set: { plan: "team", seats: 6, validUntil } }, { upsert: true });
  const memberId = async who => String((await OrganizationMemberModel.findOne({ organizationId: org, userId: who.id }).lean())._id);
  const invite = who => h.call(boss.token, "POST", `${O}/members`, { email: who.email });
  const act = async (who, action) => h.call(boss.token, "POST", `${O}/members/${await memberId(who)}/${action}`);

  await plan(new Date(Date.now() + DAY));
  ok(await act(staff[3], "suspend"));
  ok(await act(staff[3], "reactivate"));
  ok(await act(staff[3], "suspend"));

  await plan(new Date(Date.now() - DAY));
  for (const refused of [await invite(late), await act(staff[3], "reactivate")]) assert.deepEqual([refused.status, refused.body.error.code], [402, "PLAN_LIMIT_REACHED"]);
  assert.equal((await OrganizationMemberModel.findById(await memberId(staff[3])).lean()).status, "suspended", "a refused reactivation changes nothing");
  assert.equal(await OrganizationMemberModel.countDocuments({ organizationId: org }), 5);
  assert.equal(await ProjectMemberModel.countDocuments({ projectId: id }), 4);
  for (const who of staff.slice(0, 3)) assert.equal((await h.call(who.token, "GET", `/projects/${id}/tasks`)).status, 200, "still working");
  const seen = ok(await h.call(boss.token, "GET", `/billing/overview?space=organization&organizationId=${org}`));
  assert.deepEqual([seen.limits.members, seen.usage.members], [3, 4], "what the page explains the limit with");

  // Down to two members one seat is free again; and paying again lifts the limit.
  for (const who of staff.slice(1, 3)) ok(await act(who, "suspend"));
  ok(await invite(late), 201);
  assert.equal((await act(staff[1], "reactivate")).status, 402);
  await plan(new Date(Date.now() + DAY));
  ok(await act(staff[1], "reactivate"));
});

test("AI credit: a visitor never starts an explanation and asks the mentor only when allowed; nobody goes past the credit", async t => {
  if (h.unavailable) return t.skip(h.unavailable);
  const owner = await person("owner"), dev = await person("dev"), visitor = await person("visitor");
  const id = await h.project(owner, { members: [[dev, MEMBER]] }), P = `/projects/${id}`;
  const finding = async extra => String((await ConformanceFindingModel.create({
    projectId: id, snapshotId: "64b000000000000000000001", snapshotHash: "aaaaaaa", commitDate: new Date(), key: `k${++n}`, type: "forbidden-dependency", severity: "error",
    source: "a", target: "b", sourceName: "A", targetName: "B", message: "A uses B", imports: [], importCount: 0, files: [], ...extra,
  }))._id);
  const fresh = await finding(), explained = await finding({ explanation: { text: "Because.", model: "m", at: new Date() } });
  const explain = (who, f, body = {}) => h.call(who.token, "POST", `${P}/conformance/findings/${f}/explanation`, body);
  const ask = who => h.call(who.token, "POST", `${P}/chat`, { messages: [{ role: "user", content: "What are the main components?" }] });

  assert.equal((await explain(visitor, fresh)).status, 403);
  assert.equal(ok(await explain(visitor, explained)).finding.explanation.text, "Because.");
  assert.equal((await explain(visitor, explained, { refresh: true })).status, 403);
  assert.equal((await ask(visitor)).status, 403, "the mentor is closed to visitors by default");

  // The Free month is spent (200 credits, 0.002 USD each).
  await LlmRunModel.collection.insertOne({ projectId: id, organizationId: null, userId: owner.id, purpose: "user", mode: "chat", cost: { amount: 1, currency: "USD" }, createdAt: new Date() });
  ok(await h.call(owner.token, "PATCH", `${P}/viewer-access`, { allowChat: true, dailyLimit: 5 }));
  for (const [what, res] of [["member explains", await explain(dev, fresh)], ["member asks", await ask(dev)], ["owner asks", await ask(owner)], ["visitor asks", await ask(visitor)]]) {
    assert.deepEqual([res.status, res.body.error.code], [402, "AI_CREDIT_EXHAUSTED"], what);
  }
  assert.equal(ok(await explain(dev, explained)).finding.explanation.text, "Because.", "what is stored costs nothing");
  assert.equal((await explain(visitor, fresh)).status, 403);
  assert.equal(await LlmRunModel.countDocuments({ projectId: id }), 1, "nothing was charged");
});
