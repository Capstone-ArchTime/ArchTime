import "./setup-env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { reachOf, waysCut } from "../src/domain/architecture/indirectReach.ts";

const components = [["billing", "src/billing"], ["orders", "src/orders"], ["events", "src/events"]].map(([id, p]) => ({ id, name: id, pathPrefixes: [p] }));
const B = "src/billing/b.ts", O = "src/orders/o.ts", E = "src/events/e.ts", H = "src/shared/h.ts", K = "src/shared/k.ts", T = "src/billing/tests/b.ts";
const graph = (edges, computed = {}) => ({
  nodes: [B, O, E, H, K, T].map(id => ({ id, ...(computed[id] ? { computed: computed[id] } : {}) })),
  edges: edges.map(([source, target]) => ({ source, target })),
});
const reach = (edges, computed, seen = new Map()) => reachOf(graph(edges, computed), components, "billing", "orders", seen);

test("through files no component owns, never through a component of the diagram", () => {
  assert.deepEqual(reach([[B, H], [H, K], [K, O], [H, E]]).ways.map(w => `${w.from}>${w.to}`).sort(), [`${B}>${H}`, `${H}>${K}`, `${K}>${O}`]);
  assert.equal(reach([[B, E], [E, O]]).reaches, false);
  assert.equal(reach([[B, H], [H, E], [E, O]]).reaches, false);
  assert.equal(reach([[H, O]]).reaches, false, "Billing does not use the helper");
  assert.equal(reach([[B, H], [H, K], [K, H]]).reaches, false, "a circle ends");
  assert.equal(reach([[T, O]]).reaches, false, "a test of Billing is not Billing");
  assert.equal(reach([[B, T], [T, O]]).reaches, true, "unless Billing itself goes through it");
});

test("a path that leads into the target without a file there still names it, an npm package does not", () => {
  assert.equal(reach([[B, "src/orders/gone"]]).reaches, true);
  assert.equal(reach([[B, "orders"], [B, "express"], [B, "src/shared/gone"]]).reaches, false);
});

test("a file on the way that hides more than it did counts, one that always did does not", () => {
  assert.deepEqual([...reach([[B, H]], { [H]: 1 }).blind], [[H, 1]]);
  assert.equal(reach([[B, H]], { [H]: 1 }, new Map([[H, 1]])).blind.size, 0);
  assert.equal(reach([], { [H]: 1 }).blind.size, 0, "Billing does not get to it");
  assert.equal(reachOf(graph([[B, H]], { [H]: 1 }), components, "billing", "orders").blind.size, 0, "nothing to compare with");
});

test("the way is cut when every import that went has a changed end", () => {
  const before = reach([[B, H], [H, O]]), now = reach([[B, H]]);
  assert.equal(waysCut(before, now, new Set([H])), true);
  assert.equal(waysCut(before, now, new Set(["README.md"])), false);
  assert.equal(waysCut(before, now, null), false);
  assert.equal(waysCut(before, before, new Set([H])), false, "still there");
  assert.equal(waysCut(now, now, new Set([H])), false, "there was no way to cut");
  assert.equal(waysCut(reach([[B, H]], { [H]: 1 }), now, new Set([H])), true, "it no longer hides anything");
  assert.equal(waysCut(reach([[B, H]], { [H]: 1 }), now, new Set([B])), false);
});
