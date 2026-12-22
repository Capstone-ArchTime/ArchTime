import test from 'node:test';
import assert from 'node:assert/strict';
import { bridgedPath, bridgedPaths, crossings, BRIDGE } from '../src/features/architecture/bridges.ts';
import { orthogonalPath } from '../src/features/architecture/layout.ts';

const arcs = d => (d.match(/A/g) ?? []).length;

test('a horizontal line bridges over a vertical one it crosses', () => {
  const paths = bridgedPaths([
    { id: 'h', points: [{ x: 0, y: 50 }, { x: 200, y: 50 }] },
    { id: 'v', points: [{ x: 100, y: 0 }, { x: 100, y: 120 }] },
  ]);
  assert.equal(arcs(paths.get('h')), 1);
  assert.equal(arcs(paths.get('v')), 0);
  assert.match(paths.get('h'), new RegExp(`L${100 - BRIDGE},50A${BRIDGE} ${BRIDGE} 0 0 1 ${100 + BRIDGE},50`));
});

test('going left, the bridge still goes over the top', () => {
  const d = bridgedPaths([
    { id: 'h', points: [{ x: 200, y: 50 }, { x: 0, y: 50 }] },
    { id: 'v', points: [{ x: 100, y: 0 }, { x: 100, y: 120 }] },
  ]).get('h');
  assert.match(d, new RegExp(`L${100 + BRIDGE},50A${BRIDGE} ${BRIDGE} 0 0 0 ${100 - BRIDGE},50`));
});

test('lines that meet at an end, run side by side or cross near a bend do not bridge', () => {
  const hops = crossings([
    { id: 'a', points: [{ x: 0, y: 50 }, { x: 100, y: 50 }] },
    { id: 'b', points: [{ x: 100, y: 0 }, { x: 100, y: 120 }] },
    { id: 'c', points: [{ x: 0, y: 60 }, { x: 200, y: 60 }] },
    { id: 'd', points: [{ x: 0, y: 70 }, { x: 200, y: 70 }] },
    { id: 'e', points: [{ x: 196, y: 0 }, { x: 196, y: 120 }] },
  ]);
  assert.equal(hops.has('a'), false);
  // c and d cross b, never each other, and e is too close to their ends to bridge.
  assert.deepEqual([...hops.get('c').values()], [[100]]);
  assert.deepEqual([...hops.get('d').values()], [[100]]);
});

test('a line does not bridge over itself, and close crossings share one bridge', () => {
  const d = bridgedPaths([
    { id: 'h', points: [{ x: 0, y: 50 }, { x: 200, y: 50 }, { x: 200, y: 0 }] },
    { id: 'v1', points: [{ x: 100, y: 0 }, { x: 100, y: 120 }] },
    { id: 'v2', points: [{ x: 106, y: 0 }, { x: 106, y: 120 }] },
  ]).get('h');
  assert.equal(arcs(d), 1);
  assert.match(d, new RegExp(`L${100 - BRIDGE},50A${(6 + 2 * BRIDGE) / 2} ${BRIDGE} 0 0 1 ${106 + BRIDGE},50`));
});

test('moving a drawing (every x,y pair shifted) moves its bridges, never their size', () => {
  const d = bridgedPath([{ x: 0, y: 50 }, { x: 200, y: 50 }], new Map([[0, [100]]]));
  const moved = d.replace(/(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/g, (_, x, y) => `${(Number(x) + 40).toFixed(1)},${(Number(y) + 40).toFixed(1)}`);
  assert.match(moved, new RegExp(`A${BRIDGE} ${BRIDGE} 0 0 1 145.0,90.0`));
});

test('without crossings the path is the plain rounded one', () => {
  const pts = [{ x: 0, y: 0 }, { x: 0, y: 40 }, { x: 80, y: 40 }, { x: 80, y: 90 }];
  assert.equal(bridgedPath(pts), orthogonalPath(pts));
});
