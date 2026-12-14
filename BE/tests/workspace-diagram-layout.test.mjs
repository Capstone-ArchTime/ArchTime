import test from "node:test";
import assert from "node:assert/strict";
import { layoutOnly } from "../src/application/use-cases/workspace/SaveProjectWorkspaceUseCase.ts";
import { diagramContentKey, editsLockedDiagram } from "../src/domain/architecture/canonical.ts";

const component = { id: "a", name: "Web", kind: "UI", description: "", pathPrefixes: [] };

test("CF-10: a box position is kept as rounded numbers on the canvas, anything else is dropped", () => {
  assert.deepEqual(layoutOnly({ ...component, x: 10.6, y: -4 }), { ...component, x: 11, y: 0 });
  assert.deepEqual(layoutOnly({ ...component, x: 99999, y: 1 }), { ...component, x: 5000, y: 1 });
  assert.deepEqual(layoutOnly({ ...component, x: "10", y: 1 }), component);
  assert.deepEqual(layoutOnly({ ...component, x: 5 }), component);
  assert.deepEqual(layoutOnly({ ...component, x: Number.NaN, y: 1 }), component);
});

test("CF-10: moving boxes is layout, so a confirmed diagram is not edited by it", () => {
  const stored = { components: [component], dependencies: [], confirmedAt: new Date() };
  const moved = { components: [{ ...component, x: 300, y: 120 }], dependencies: [] };
  assert.equal(diagramContentKey(stored), diagramContentKey(moved));
  assert.equal(editsLockedDiagram(stored, moved), false);
});
