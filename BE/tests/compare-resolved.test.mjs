import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// BIZ-03: Compare gives the resolved file dependencies the views read, next to the raw edge diff it always gave (kept as it was).

const src = (p) => pathToFileURL(path.resolve(import.meta.dirname, '../src', p)).href;
const { extractDependencies } = await import(src('infrastructure/services/DependencyExtractor.ts'));
const { CompareSnapshotsUseCase, RESOLVED_PAIR_CAP } = await import(src('application/use-cases/projects/CompareSnapshotsUseCase.ts'));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'compare-resolved-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
let n = 0;
/** The graph the extractor reads from these files, as a snapshot stores it. */
function snapshot(files, options = {}) {
  const dir = path.join(tmp, `s${++n}`);
  for (const [file, body] of Object.entries(files)) {
    fs.mkdirSync(path.join(dir, path.dirname(file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), body);
  }
  return { ...extractDependencies(dir, options), files: Object.keys(files).length };
}
const BASE = '64b0000000000000000000a1', TARGET = '64b0000000000000000000a2';
const compare = (before, after) => new CompareSnapshotsUseCase({ findInProject: async (id) => ({ [BASE]: before, [TARGET]: after })[id] ?? null }).execute(BASE, TARGET, 'p1');
const pair = (source, target) => ({ source, target });

test('S1: an import written differently is a raw change but the same dependency', async () => {
  const out = await compare(snapshot({ 'a.ts': "import x from './b';", 'b.ts': '1' }), snapshot({ 'a.ts': "import x from './b.js';", 'b.ts': '1' }));
  assert.deepEqual([out.diff.edgesAdded.length, out.diff.edgesRemoved.length], [1, 1], 'the raw diff is kept as it was');
  assert.deepEqual(out.resolved.totals, { pairsAdded: 0, pairsRemoved: 0, filesAdded: 0, filesRemoved: 0 });
});

test('S2 and S3: an import that starts to resolve is one added dependency, whatever the raw edges did', async () => {
  const s2 = await compare(snapshot({ 'a.ts': "import x from './b';" }), snapshot({ 'a.ts': "import x from './b';", 'b.ts': '1' }));
  assert.deepEqual([s2.diff.edgesAdded.length, s2.diff.edgesRemoved.length], [1, 1]);
  assert.deepEqual([s2.resolved.totals, s2.resolved.pairsAdded], [{ pairsAdded: 1, pairsRemoved: 0, filesAdded: 1, filesRemoved: 0 }, [pair('a.ts', 'b.ts')]]);
  const s3 = await compare(snapshot({ 'a.ts': "import x from './b.js';" }), snapshot({ 'a.ts': "import x from './b.js';", 'b.ts': '1' }));
  assert.deepEqual([s3.diff.edgesAdded.length, s3.diff.edgesRemoved.length], [0, 0], 'no raw edge changed');
  assert.deepEqual(s3.resolved.pairsAdded, [pair('a.ts', 'b.ts')]);
});

test('S4: a moved file is a removed and an added dependency, as the raw diff says too', async () => {
  const out = await compare(snapshot({ 'a.ts': "import x from './b';", 'b.ts': '1' }), snapshot({ 'a.ts': "import x from './b';", 'b/index.ts': '1' }));
  assert.deepEqual(out.resolved.totals, { pairsAdded: 1, pairsRemoved: 1, filesAdded: 1, filesRemoved: 1 });
  assert.deepEqual([out.resolved.pairsAdded, out.resolved.pairsRemoved], [[pair('a.ts', 'b/index.ts')], [pair('a.ts', 'b.ts')]]);
});

test('packages and test files are raw changes only', async () => {
  const out = await compare(snapshot({ 'a.ts': "export const a = 1;", 'b.ts': '1' }),
    snapshot({ 'a.ts': "import React from 'react';\nimport x from './b';", 'b.ts': '1', 'a.test.ts': "import a from './a';" }));
  assert.ok(out.diff.edgesAdded.length >= 2, 'react and the test import are raw edges');
  assert.deepEqual(out.resolved.pairsAdded, [pair('a.ts', 'b.ts')]);
});

test('the resolved lists are capped, the totals are not', async () => {
  const many = Object.fromEntries(Array.from({ length: RESOLVED_PAIR_CAP + 20 }, (_, i) => [`m${i}.ts`, "import x from './hub';"]));
  const out = await compare(snapshot({ 'hub.ts': '1' }), snapshot({ 'hub.ts': '1', ...many }));
  assert.equal(out.resolved.totals.pairsAdded, RESOLVED_PAIR_CAP + 20);
  assert.equal(out.resolved.pairsAdded.length, RESOLVED_PAIR_CAP);
  assert.equal(out.resolved.cap, RESOLVED_PAIR_CAP);
});

test('BIZ-03A: graphs read by different extractor versions show their file changes, never a dependency diff', async () => {
  const before = { ...snapshot({ 'go.mod': 'module example.com/shop\n', 'domain/order.go': 'package domain\n', 'order/service.go': 'package order\n\nimport "example.com/shop/domain"\n' }), edges: [], extractor: 'v1' };
  const after = { ...snapshot({ 'go.mod': 'module example.com/shop\n', 'domain/order.go': 'package domain\n', 'order/service.go': 'package order\n\nimport "example.com/shop/domain"\n', 'rest/h.go': 'package rest\n' }, { goModules: true }), extractor: 'current' };
  assert.ok(after.edges.length > 0, 'the current extractor reads the Go import that v1 missed');
  const out = await compare(before, after);
  assert.deepEqual(out.extraction, { comparable: false, base: 'v1', target: 'current' });
  assert.equal(out.resolved.comparable, false);
  assert.equal(out.resolved.reason, 'extractor-version');
  assert.deepEqual(out.resolved.totals, { pairsAdded: null, pairsRemoved: null, filesAdded: 1, filesRemoved: 0 }, 'the added file is real; no dependency count is given');
  assert.deepEqual([out.resolved.pairsAdded, out.resolved.pairsRemoved], [[], []]);
  const ts = await compare({ ...snapshot({ 'a.ts': '1' }), extractor: 'v1' }, { ...snapshot({ 'a.ts': '1' }), extractor: 'current' });
  assert.deepEqual([ts.extraction.comparable, ts.resolved.comparable], [true, true], 'both versions read TypeScript alike');
});
