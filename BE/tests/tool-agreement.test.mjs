import test from "node:test";
import assert from "node:assert/strict";
import { cruiserPairs, pairsBetween, toolAgreement } from "../src/domain/evaluation/toolAgreement.ts";

const p = (source, target) => ({ source, target });

test("agreement counts each pair once, lists what only one tool found, and is not a number when nothing was found", () => {
  const a = [p("a.ts", "b.ts"), p("a.ts", "b.ts"), p("c.ts", "d.ts"), p("a.ts", "z.ts")], b = [p("a.ts", "b.ts"), p("e.ts", "f.ts")];
  assert.deepEqual(toolAgreement(a, b), { both: 1, onlyA: [p("a.ts", "z.ts"), p("c.ts", "d.ts")], onlyB: [p("e.ts", "f.ts")], agreement: 1 / 4 });
  assert.deepEqual(toolAgreement(b, b).agreement, 1);
  assert.equal(toolAgreement([], []).agreement, null);
  assert.equal(toolAgreement([], b).agreement, 0);
});

test("a rule between two folders looks at whole folder names", () => {
  const pairs = [p("app/x.ts", "server/y.ts"), p("app2/x.ts", "server/y.ts"), p("app/x.ts", "server-old/y.ts"), p("server/y.ts", "app/x.ts")];
  assert.deepEqual(pairsBetween(pairs, "app", "server"), [pairs[0]]);
  assert.deepEqual(pairsBetween(pairs, "app/", "server/"), [pairs[0]]);
});

test("the report of dependency-cruiser is read for the sampled files only, and what it could not resolve or read is kept", () => {
  const modules = [
    { source: "a.ts", dependencies: [{ module: "./b", resolved: "b.ts" }, { module: "./b.js", resolved: "b.ts" }, { module: "./a", resolved: "a.ts" }, { module: "fs", resolved: "fs" }, { module: "@x/core", resolved: "@x/core", couldNotResolve: true }] },
    { source: "b.ts", dependencies: [{ module: "./a", resolved: "a.ts" }] },
  ];
  assert.deepEqual(cruiserPairs(modules, new Set(["a.ts", "gone.ts"]), new Set(["a.ts", "b.ts"])), {
    pairs: [p("a.ts", "b.ts")], unresolved: [{ source: "a.ts", specifier: "@x/core" }], unread: ["gone.ts"],
  });
});
