// C4-BE-08A: a relationship's evidence is served by pages, filtered by status and searched by text on the server, so the
// Inspector never loads the whole list; counts per status and the most reached files cover every stored item.
import test from "node:test";
import assert from "node:assert/strict";
import { EVIDENCE_PAGE_DEFAULT, pageEvidence } from "../src/domain/c4/evidencePage.ts";

const item = (i, status, file = `web/src/f${i % 3}.ts`, target = `api/src/r${i % 2}.ts`) => ({
  id: `rel-a:${i + 1}`, kind: "http-call", source: { file, line: i + 1 }, target: { file: target, line: 1, handler: `h${i}` },
  method: "GET", endpoint: `/items/${i}`, status, detection: "d", snapshot: "s", analysisVersion: "v",
});
const items = Array.from({ length: 450 }, (_, i) => item(i, i % 10 === 0 ? "ambiguous" : i % 15 === 0 ? "weak" : "unique"));

test("C4-BE-08A: no limit named gives the first 200 items; counts and top files cover all of them", () => {
  const { data, page } = pageEvidence(items, {}, 500);
  assert.equal(EVIDENCE_PAGE_DEFAULT, 200);
  assert.equal(data.length, 200);
  assert.equal(data[0].id, "rel-a:1");
  assert.deepEqual({ offset: page.offset, limit: page.limit, stored: page.stored, total: page.total, matched: page.matched }, { offset: 0, limit: 200, stored: 450, total: 500, matched: 450 });
  assert.equal(Object.values(page.counts).reduce((a, b) => a + b, 0), 450);
  assert.equal(page.counts.ambiguous, 45);
  assert.deepEqual(page.topTargets, [{ file: "api/src/r0.ts", items: 225 }, { file: "api/src/r1.ts", items: 225 }]);
});

test("PATH-02: the items of a step, those reaching the files named, apart from the rest of the relationship", () => {
  const step = pageEvidence(items, { targets: ["api/src/r1.ts"], limit: 5 });
  assert.equal(step.page.matched, 225);
  assert.ok(step.data.every((e) => e.target.file === "api/src/r1.ts"));
  assert.equal(step.page.counts.unique + step.page.counts.ambiguous + step.page.counts.weak, 450, "counts still cover the whole relationship");
  assert.equal(pageEvidence(items, { targets: ["api/src/none.ts"] }).page.matched, 0);
});

test("C4-BE-08A: the status filter and the search reach items beyond the first page", () => {
  const ambiguous = pageEvidence(items, { status: ["ambiguous"], offset: 40, limit: 10 });
  assert.equal(ambiguous.page.matched, 45);
  assert.deepEqual(ambiguous.data.map((e) => e.id), ["rel-a:401", "rel-a:411", "rel-a:421", "rel-a:431", "rel-a:441"]);
  const found = pageEvidence(items, { q: "/ITEMS/449" });
  assert.deepEqual(found.data.map((e) => e.id), ["rel-a:450"], "found past the default page, case ignored");
  assert.equal(pageEvidence(items, { q: "h448" }).page.matched, 1, "a handler name is searched");
  assert.equal(pageEvidence(items, { q: "web/src/f2.ts", status: ["weak"] }).page.matched, items.filter((e, i) => e.status === "weak" && i % 3 === 2).length);
  assert.equal(pageEvidence(items, { q: "nowhere" }).page.counts.unique, items.filter((e) => e.status === "unique").length, "counts ignore the filter");
});
