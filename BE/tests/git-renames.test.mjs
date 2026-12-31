import './setup-env.mjs';
import test, { after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gitRenames, parseRenames, RETRY_AFTER_MS } from '../src/infrastructure/services/gitRenames.ts';
import { ArchitectureService } from '../src/infrastructure/services/ArchitectureService.ts';
import { MiningService } from '../src/infrastructure/services/MiningService.ts';
import { SnapshotModel } from '../src/infrastructure/database/models/SnapshotModel.ts';
import { ArchitectureMappingModel } from '../src/infrastructure/database/models/ArchitectureMappingModel.ts';
import { ALGORITHM_VERSION, graphHash } from '../src/domain/architecture/buildView.ts';
import { detectMoves } from '../src/domain/architecture/matching.ts';
import { packageChanges } from '../src/domain/architecture/packageChanges.ts';

// Git's list of moved files, read from small repositories made here, and what Compare and the lineage do with it. No
// database: the few queries they make are answered by stand-ins.
const root = mkdtempSync(path.join(tmpdir(), 'archtime-renames-'));
after(async () => {
  // On Windows `git` may be a launcher: stopping it (the time limit below) leaves the real Git running for a moment, and
  // its folder cannot be removed before it ends.
  for (let tries = 0; ; tries++) {
    try { return rmSync(root, { recursive: true, force: true }); } catch (error) {
      if (tries === 40) throw error;
      await new Promise(resolve => setTimeout(resolve, 250));
    }
  }
});

const git = (dir, args, input) => {
  const r = spawnSync('git', args, { cwd: dir, input, maxBuffer: 1 << 28 });
  assert.equal(r.status, 0, String(r.stderr));
  return r.stdout.toString().trim();
};

/** A repository with one commit for each { path: text }; gives its folder and the full hashes, oldest first. */
function repository(name, versions) {
  const dir = path.join(root, name);
  git(root, ['init', '-q', dir]);
  const parts = versions.flatMap((files, i) => [
    `commit refs/heads/main\ncommitter Test <test@test.invalid> ${1_700_000_000 + i} +0000\ndata 1\nc\ndeleteall\n`,
    ...Object.entries(files).map(([file, text]) => `M 100644 inline ${file}\ndata ${Buffer.byteLength(text)}\n${text}\n`),
  ]);
  git(dir, ['fast-import', '--quiet'], parts.join(''));
  return { dir, hashes: git(dir, ['log', '--reverse', '--format=%H', 'main']).split('\n') };
}

/** A file whose content no other file has; `changed` replaces that many of its 20 lines. */
const text = (id, changed = 0) => Array.from({ length: 20 }, (_, i) => `${i < changed ? 'changed' : id}Line${i} = "${id} ${i * 7919}";`).join('\n');

const shop = repository('shop', [
  {
    'src/old/Order.ts': text('order'), 'src/old/Price.ts': text('price'), 'src/a/index.ts': text('a'), 'src/b/index.ts': text('b'),
    'src/old/Gone.ts': text('gone'), 'src/Stay.ts': text('stay'), 'src/old/Đơn hàng.ts': text('viet'),
  },
  {
    'src/sales/Sale.ts': text('order', 4), 'src/sales/Price.ts': text('price'), 'lib/a/index.ts': text('a'), 'lib/b/index.ts': text('b'),
    'src/sales/Fresh.ts': text('fresh'), 'src/Stay.ts': text('stay', 10), 'src/sales/Đơn hàng.ts': text('viet'),
  },
]);
const shopMoves = [
  { from: 'src/a/index.ts', to: 'lib/a/index.ts' }, { from: 'src/b/index.ts', to: 'lib/b/index.ts' },
  { from: 'src/old/Order.ts', to: 'src/sales/Sale.ts' }, { from: 'src/old/Price.ts', to: 'src/sales/Price.ts' },
  { from: 'src/old/Đơn hàng.ts', to: 'src/sales/Đơn hàng.ts' },
];
const sorted = moves => [...moves].sort((a, b) => (a.from < b.from ? -1 : 1));

test('Git finds moved files by their content: also with a new name, a common name, or letters outside ASCII', async () => {
  const [first, second] = shop.hashes;
  assert.deepEqual(sorted(await gitRenames(shop.dir, first, second)), shopMoves);
  // What the search by names finds in the same step: the two files that kept a specific name.
  const all = shopMoves.map(m => m.from), now = shopMoves.map(m => m.to);
  assert.deepEqual(detectMoves(all, now).map(m => m.from), ['src/old/Price.ts', 'src/old/Đơn hàng.ts']);
  // The other way round each pair is turned; the same commit twice has none.
  assert.deepEqual(sorted((await gitRenames(shop.dir, second, first)).map(m => ({ from: m.to, to: m.from }))), shopMoves);
  assert.deepEqual(await gitRenames(shop.dir, first, first), []);
});

test('a short hash works when it names one commit, and the clone is only read', async () => {
  const before = readdirSync(shop.dir, { recursive: true }).sort();
  const [first, second] = shop.hashes.map(h => h.slice(0, 7));
  assert.deepEqual(sorted(await gitRenames(shop.dir, first, second.toUpperCase())), shopMoves);
  assert.deepEqual(readdirSync(shop.dir, { recursive: true }).sort(), before);
});

test('no clone, a missing commit and anything that is not a hash give null, so the names are searched instead', async () => {
  const [first, second] = shop.hashes;
  assert.equal(await gitRenames(path.join(root, 'nowhere'), first, second), null);
  assert.equal(await gitRenames(shop.dir, first, 'f'.repeat(40)), null);
  assert.equal(await gitRenames(shop.dir, 'fffffff', second), null);
  const written = path.join(root, 'written.txt');
  for (const bad of [`--output=${written}`, '--stat', 'main', 'HEAD', '', `${first} ${second}`, `${first}^`, undefined]) {
    assert.equal(await gitRenames(shop.dir, bad, second), null, String(bad));
    assert.equal(await gitRenames(shop.dir, first, bad), null, String(bad));
  }
  assert.equal(readdirSync(root).includes('written.txt'), false, 'no value was read as an option');
  // A tag that looks like a short hash is not a commit's hash.
  const name = '0123456';
  assert.ok(!shop.hashes.some(h => h.startsWith(name)));
  git(shop.dir, ['tag', name, first]);
  assert.equal(await gitRenames(shop.dir, name, second), null);
});

test('a comparison that takes too long is stopped, gives null, and is not tried again at once', async () => {
  // 250 files replaced by 250 others: Git must compare 62,500 pairs of 40 KB files, far longer than the limit given here.
  const big = side => Object.fromEntries(Array.from({ length: 250 }, (_, i) => [`${side}/F${side}${i}.txt`, Array.from({ length: 1000 }, (_, l) => `${side} ${i} ${l} ${(i * 7919 + l * 104729) % 1_000_003} some text`).join('\n')]));
  const { dir, hashes } = repository('big', [big('x'), big('y')]);
  assert.equal(await gitRenames(dir, hashes[0], hashes[1], 20), null);
  const started = Date.now();
  assert.equal(await gitRenames(dir, hashes[0], hashes[1], 60_000), null, 'remembered');
  assert.ok(Date.now() - started < 1_000);
});

test('a time limit that passes just as Git is done gives null and no empty list, and after a while Git is asked again', async t => {
  const { dir, hashes: [first, second] } = repository('slow', [{ 'a/One.ts': text('one') }, { 'b/Two.ts': text('one') }]);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  // The limit has to be seen before Git's answer. Timers are looked at first after setImmediate, and nothing Git wrote is
  // read until this process gives way: so Git is started there, without giving way, and ends while the process is busy.
  await new Promise(setImmediate);
  const asked = gitRenames(dir, first, second, 200);
  for (let i = 0; i < 20; i++) await null; // up to the start of Git; these run before anything else does
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1_500);
  assert.equal(await asked, null);
  t.mock.timers.tick(RETRY_AFTER_MS - 1);
  assert.equal(await gitRenames(dir, first, second), null, 'remembered');
  t.mock.timers.tick(1);
  assert.deepEqual(await gitRenames(dir, first, second), [{ from: 'a/One.ts', to: 'b/Two.ts' }]);
});

test('equal requests at the same time share one comparison', async () => {
  const { dir, hashes: [first, second] } = repository('twice', [{ 'a/One.ts': text('one') }, { 'b/Two.ts': text('one') }]);
  const [a, b] = await Promise.all([gitRenames(dir, first, second), gitRenames(dir, first, second)]);
  assert.deepEqual(a, [{ from: 'a/One.ts', to: 'b/Two.ts' }]);
  assert.equal(a, b, 'the same list, so Git was asked once');
});

test('a pair that is known is answered without Git, also when only short hashes are known', async () => {
  const { dir, hashes } = repository('known', [{ 'a/One.ts': text('one') }, { 'b/Two.ts': text('one') }]);
  const [first, second] = hashes.map(h => h.slice(0, 7));
  const moves = [{ from: 'a/One.ts', to: 'b/Two.ts' }];
  assert.deepEqual(await gitRenames(dir, first, second), moves);
  renameSync(path.join(dir, '.git', 'objects'), path.join(dir, '.git', 'gone')); // Git can answer nothing here any more
  assert.deepEqual(await gitRenames(dir, first, second), moves);
  assert.equal(await gitRenames(dir, second, first), null);
});

test('a small file that both an old and a new package have does not make the one the other', async () => {
  const licence = '# Copyright 2024 The Shop Authors.\n# Licensed under the Apache License, Version 2.0.\n';
  for (const [name, init] of [['empty', ''], ['licence', licence]]) {
    const first = { 'app/billing/__init__.py': init, 'app/billing/pay.py': text('pay'), 'app/billing/tax.py': text('tax'), 'app/billing/vat.py': text('vat') };
    const second = { 'app/search/__init__.py': init, 'app/search/query.py': text('query'), 'app/search/rank.py': text('rank'), 'app/search/words.py': text('words') };
    const { dir, hashes } = repository(`init-${name}`, [first, second]);
    const moves = await gitRenames(dir, hashes[0], hashes[1]);
    assert.deepEqual(moves, init ? [{ from: 'app/billing/__init__.py', to: 'app/search/__init__.py' }] : [], name);
    assert.deepEqual(packageChanges(Object.keys(first), Object.keys(second), moves).changes.map(c => c.kind).sort(), ['added', 'removed'], name);
  }
});

test('a Git program that a repository brings along is not run', async () => {
  const { dir, hashes: [first, second] } = repository('own-git', [{ 'a/One.ts': text('one') }, { 'b/Two.ts': text('one') }]);
  // As mining checks it out. Only Windows looks for programs in the current folder first; nowhere may this one be run.
  if (process.platform === 'win32') copyFileSync(path.join(process.env.SystemRoot, 'System32', 'whoami.exe'), path.join(dir, 'git.exe'));
  else writeFileSync(path.join(dir, 'git'), '#!/bin/sh\necho planted\n', { mode: 0o755 });
  const guard = process.env.NoDefaultCurrentDirectoryInExePath; // set in some shells; Windows then never looks there
  delete process.env.NoDefaultCurrentDirectoryInExePath;
  try {
    assert.deepEqual(await gitRenames(dir, first, second), [{ from: 'a/One.ts', to: 'b/Two.ts' }]);
    assert.deepEqual(await gitRenames(dir, first.slice(0, 7), second.slice(0, 7)), [{ from: 'a/One.ts', to: 'b/Two.ts' }]);
  } finally {
    if (guard !== undefined) process.env.NoDefaultCurrentDirectoryInExePath = guard;
  }
});

test('the output of Git is read by its separators, not by lines or spaces', () => {
  assert.deepEqual(parseRenames(''), []);
  assert.deepEqual(parseRenames('R100\0a b.ts\0c\td.ts\0R051\0x\ny.ts\0z.ts\0'), [{ from: 'a b.ts', to: 'c\td.ts' }, { from: 'x\ny.ts', to: 'z.ts' }]);
});

// ---------- Compare and lineage ----------

/** Stored snapshots of a repository whose files all moved and got a new name, with one component on each side. */
function stored(repo, versions, extra = () => ({})) {
  const snapshots = versions.map((files, i) => ({
    _id: `s${i}`, projectId: 'p', hash: repo.hashes[i].slice(0, 7), fullHash: repo.hashes[i], title: `v${i}`, date: new Date(Date.UTC(2026, i, 1)),
    nodes: files.map(id => ({ id, name: id, type: 'module' })), edges: [], ...extra(i),
  }));
  const mappings = snapshots.map((s, i) => ({
    snapshotId: s._id, generator: 'cluster-only', algorithmVersion: ALGORITHM_VERSION, graphHash: graphHash({ nodes: s.nodes, edges: [] }),
    components: [{ id: `c${i}`, name: 'Orders', role: 'service', label: 'INFERENCE', memberIds: versions[i] }],
  }));
  return { snapshots, mappings };
}

const ids = ['cart', 'line', 'total', 'vat'];
const stages = [ids.map(id => `src/orders/${id}Order.ts`), ids.map(id => `src/sales/${id}Sale.ts`), ids.map(id => `src/sales/${id}Sale.ts`)];
const moved = repository('moved', stages.map((files, i) => ({ ...Object.fromEntries(files.map((f, k) => [f, text(ids[k], i * 3)])), 'README.md': `version ${i}` })));
const allMoved = stages[0].map((from, k) => ({ from, to: stages[1][k] }));

/** Runs `body` with the database's answers and the clone folder replaced. */
async function withStored({ snapshots, mappings }, cloneDir, body) {
  const mocks = [
    mock.method(SnapshotModel, 'findOne', ({ _id }) => ({ lean: async () => snapshots.find(s => s._id === _id) ?? null })),
    mock.method(ArchitectureMappingModel, 'find', () => ({ lean: async () => mappings })),
    mock.method(ArchitectureService, 'timelineMappedSnapshots', async () => ({ snapshots, bySnapshot: new Map(mappings.map(m => [m.snapshotId, m])), truncated: false, timeline: null })),
    mock.method(MiningService, 'cloneDir', () => cloneDir),
  ];
  try { return await body(); } finally { for (const m of mocks) m.mock.restore(); }
}
const kinds = changes => changes.map(c => `${c.kind}:${c.before}>${c.after}`);

test('Compare uses the moves Git finds in the clone and says so', async () => {
  // Asked later one first: Git is still asked from the earlier commit to the later one.
  const res = await withStored(stored(moved, stages), moved.dir, () => ArchitectureService.match('p', 's1', 's0'));
  assert.equal(res.matching.moveSource, 'git');
  assert.deepEqual(res.matching.moves, allMoved);
  assert.deepEqual(kinds(res.matching.changes), ['kept:c0>c1']);
  assert.deepEqual(res.matching.files, { common: 0, added: 0, removed: 0, moved: 4 });
});

test('Compare uses Git for snapshots that hold only a short hash, or were read by different extractor versions', async () => {
  // The earlier graph has a file the later extractor did not read: its move is no pair of the two graphs and is left out.
  const old = stored(moved, [stages[0], stages[1].slice(1)], i => ({ fullHash: undefined, extractor: i ? 'current' : 'v1' }));
  const res = await withStored(old, moved.dir, () => ArchitectureService.match('p', 's0', 's1'));
  assert.equal(res.matching.moveSource, 'git');
  assert.deepEqual(res.matching.moves, allMoved.slice(1));
  assert.deepEqual(res.matching.files, { common: 0, added: 0, removed: 1, moved: 3 });
});

test('without a clone, and under ARCHTIME_METHOD=v1, Compare searches by names as before', async () => {
  const noClone = await withStored(stored(moved, stages), path.join(root, 'nowhere'), () => ArchitectureService.match('p', 's0', 's1'));
  assert.equal(noClone.matching.moveSource, 'names');
  assert.deepEqual(kinds(noClone.matching.changes), ['removed:c0>', 'added:>c1']);
  const method = process.env.ARCHTIME_METHOD;
  process.env.ARCHTIME_METHOD = 'v1';
  try {
    const frozen = await withStored(stored(moved, stages), moved.dir, () => ArchitectureService.match('p', 's0', 's1'));
    assert.deepEqual(frozen.matching, noClone.matching);
    assert.deepEqual([noClone.before.stale, frozen.before.stale], [false, true], 'these components were not grouped by the frozen method');
  } finally {
    if (method === undefined) delete process.env.ARCHTIME_METHOD; else process.env.ARCHTIME_METHOD = method;
  }
});

test('the lineage follows a component through the same moves as Compare', async () => {
  const withGit = await withStored(stored(moved, stages), moved.dir, () => ArchitectureService.lineage('p'));
  assert.deepEqual(withGit.steps.map(s => kinds(s.changes)), [['kept:c0>c1'], ['kept:c1>c2']]);
  assert.equal(withGit.byComponent.s2.c2, 's0:c0');
  const byNames = await withStored(stored(moved, stages), path.join(root, 'nowhere'), () => ArchitectureService.lineage('p'));
  assert.deepEqual(byNames.steps.map(s => kinds(s.changes)), [['removed:c0>', 'added:>c1'], ['kept:c1>c2']]);
});

test('the steps the mentor reads carry the same moves', async () => {
  const data = stored(moved, stages);
  const find = mock.method(SnapshotModel, 'find', () => ({ select: () => ({ lean: async () => data.snapshots }) }));
  const mappings = mock.method(ArchitectureMappingModel, 'find', () => ({ select: () => ({ lean: async () => data.mappings }) }));
  const clone = mock.method(MiningService, 'cloneDir', () => moved.dir);
  try {
    const steps = await ArchitectureService.groupingSteps('p', ['s0', 's1', 's2']);
    assert.deepEqual(steps, [{ moves: null, regrouped: false }, { moves: allMoved, regrouped: false }, { moves: [], regrouped: false }]);
  } finally { for (const m of [find, mappings, clone]) m.mock.restore(); }
});
