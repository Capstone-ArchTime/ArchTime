import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { packageChanges } from '../src/domain/architecture/packageChanges.ts';
import { ArchitectureService } from '../src/infrastructure/services/ArchitectureService.ts';
import { SnapshotModel } from '../src/infrastructure/database/models/SnapshotModel.ts';

// Changes between two snapshots at the level of packages: the folders of the repository, three levels deep.

const files = (folder, n, from = 0) => Array.from({ length: n }, (_, i) => `${folder}/f${i + from}.ts`);
const REPO = [...files('code/core/server', 6), ...files('code/core/router', 5), ...files('code/lib/blocks', 5), ...files('code/lib/theme', 4), ...files('docs/site/pages', 4)];
const without = folder => REPO.filter(f => !f.startsWith(`${folder}/`));
const told = r => r.changes.map(c => `${c.kind} ${c.before.map(p => `${p.folder}(${p.files})`).join('+')} > ${c.after.map(p => `${p.folder}(${p.files})`).join('+')}${c.reason ? ` ${c.reason}` : ''} moved ${c.moved} added ${c.added} removed ${c.removed}`);
const same = (from, to, list) => list.map(f => ({ from: f, to: f.replace(`${from}/`, `${to}/`) }));

test('nothing changed, nothing told', () => {
  const r = packageChanges(REPO, [...REPO].reverse());
  assert.deepEqual([r.depth, r.packages, r.changes], [3, { before: 5, after: 5 }, []]);
});

test('a package that is added or deleted is told with its files', () => {
  assert.deepEqual(told(packageChanges(REPO, [...without('code/lib/theme'), ...files('code/lib/csf', 3, 90)])), [
    'removed code/lib/theme(4) >  deleted moved 0 added 0 removed 4', 'added  > code/lib/csf(3) new-files moved 0 added 3 removed 0',
  ]);
});

test('a package that moved keeps its name and is still a change, one merged into another names both', () => {
  const blocks = files('code/lib/blocks', 5), moved = same('code/lib/blocks', 'code/addons/blocks', blocks);
  assert.deepEqual(told(packageChanges(REPO, [...without('code/lib/blocks'), ...moved.map(m => m.to)], moved)), ['renamed code/lib/blocks(5) > code/addons/blocks(5) moved 5 added 0 removed 0']);
  const into = blocks.map((f, i) => ({ from: f, to: `code/core/server/blocks/b${i}.ts` }));
  assert.deepEqual(told(packageChanges(REPO, [...without('code/lib/blocks'), ...into.map(m => m.to)], into)), ['merged code/core/server(6)+code/lib/blocks(5) > code/core/server(11) moved 5 added 0 removed 0']);
});

test('without a list of moves the files are paired by their unique names', () => {
  const after = [...without('code/lib/blocks'), ...['x', 'y', 'z'].map(n => `code/addons/${n}/only-${n}.ts`)];
  const before = [...without('code/lib/blocks'), ...['x', 'y', 'z'].map(n => `code/lib/blocks/only-${n}.ts`)];
  assert.equal(packageChanges(before, after).files.moved, 3);
  assert.equal(packageChanges(before, after, []).files.moved, 0, 'an empty list says that nothing moved');
});

test('a folder that only gets another name because a sibling appeared is no change', () => {
  // code/lib holds nothing but blocks, so both count as one level; with a second folder in code/lib they are two.
  const before = [...files('code/core/server', 5), ...files('code/lib/blocks/src/ui', 5)];
  const r = packageChanges(before, [...before, ...files('code/lib/csf/src/x', 3)]);
  assert.deepEqual(r.changes.map(c => [c.kind, c.after.map(p => p.files)]), [['added', [3]]]);
});

test('a file added high in the tree does not cut the packages below it anew', () => {
  // Alone, the later tree has a level more: with a file at the root, src counts, and api, model and view fall together.
  const before = ['orders/api', 'orders/model', 'orders/view', 'users'].flatMap(d => files(`src/app/${d}`, 4)).concat(files('src/lib/net', 4));
  const after = [...before, 'vite.config.ts', 'src/app/orders/api/new.ts'];
  assert.deepEqual(told(packageChanges(before, after, [])), ['added  > (root)(1) new-files moved 0 added 1 removed 0']);
  assert.deepEqual(told(packageChanges(after, before, [])), ['removed (root)(1) >  deleted moved 0 added 0 removed 1']);
});

test('a folder that both snapshots have is told neither as new nor as gone', () => {
  const said = r => r.changes.map(c => `${c.kind} ${c.before.map(p => p.folder).join('+')}>${c.after.map(p => p.folder).join('+')}${c.reason ? ` ${c.reason}` : ''}${c.folderStays ? ' stays' : ''} ${c.moved}/${c.added}/${c.removed}`);
  const deep = [...files('src/app/a', 4), ...files('src/lib/b', 4), ...files('web/x', 3)];
  assert.deepEqual(said(packageChanges(deep, [...deep, 'src/index.ts'], [])), ['added >src new-files stays 0/1/0']);
  assert.deepEqual(said(packageChanges([...deep, 'src/main.ts'], deep, [])), ['removed src> deleted stays 0/0/1']);
  assert.deepEqual(said(packageChanges(deep, [...deep, 'vite.config.ts'], [])), ['added >(root) new-files stays 0/1/0']);
  assert.deepEqual(said(packageChanges([...deep, 'src/main.ts'], [...deep, 'src/run/main.ts'], [{ from: 'src/main.ts', to: 'src/run/main.ts' }])), ['renamed src>src/run stays 1/0/0']);
  assert.deepEqual(said(packageChanges([], ['src/index.ts'], [])), ['added >src new-files 0/1/0'], 'nothing was there before');
  // Nine of the twelve files of src/core/p went to two packages, three stayed, and six are new.
  const p = files('src/core/p', 12), rest = [...files('src/core/q', 10, 50), ...files('src/lib/r', 10, 50), ...deep];
  const moved = [...same('src/core/p', 'src/core/q', p.slice(0, 5)), ...same('src/core/p', 'src/lib/r', p.slice(5, 9))];
  const later = [...rest, ...p.slice(9), ...moved.map(m => m.to), ...files('src/core/p', 6, 90)];
  assert.deepEqual(said(packageChanges([...p, ...rest], later, moved)), ['restructured src/core/p>src/core/p replaced 9/6/0']);
});

test('the largest change comes first and the result does not depend on the order of the files', () => {
  const later = [...without('code/lib/theme'), ...files('apps/web/new', 9), ...files('apps/cli/new', 3)];
  const r = packageChanges(REPO, later, []);
  assert.deepEqual(r.changes.map(c => c.added + c.removed + c.moved), [9, 4, 3]);
  assert.deepEqual(packageChanges([...REPO].reverse(), [...later].reverse(), []), r);
});

test('a very large folder is compared in linear time', () => {
  // Every level holds a file, so all pages are below the third one and in one package. All have the same file name.
  const levels = ['x.ts', 'a/x.ts', 'a/b/x.ts', 'a/b/c/x.ts'], pages = folder => Array.from({ length: 40_000 }, (_, i) => `${folder}/p${i}/Page.ts`);
  const started = Date.now();
  assert.deepEqual(told(packageChanges([...levels, ...pages('a/b/c')], [...levels, ...pages('a/b/c'), 'a/b/c/New.ts'])), []);
  assert.deepEqual(told(packageChanges([...levels, ...pages('a/b/c')], [...levels, ...pages('a/b/d')])), ['added  > a/b/d(40000) new-files moved 0 added 40000 removed 0']);
  assert.ok(Date.now() - started < 5_000, `${Date.now() - started} ms`); // about half a second; with a list copied for every file it is over 20
});

const uri = process.env.MONGODB_TEST_URI ?? 'mongodb://127.0.0.1:27017';
const dbName = `archtime_test_packages_${randomUUID().slice(0, 8)}`;
let unavailable = null;
before(async () => {
  try { await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 1500 }); } catch (err) { unavailable = `MongoDB is not usable: ${err.message}`; }
});
after(async () => {
  if (!unavailable) await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

test('two snapshots without components are compared, the earlier one first, test files left out', async t => {
  if (unavailable) return t.skip(unavailable);
  const projectId = `p-${randomUUID().slice(0, 8)}`;
  const add = async (hash, date, list) => String((await SnapshotModel.create({ projectId, hash, title: hash, author: 'dev', date: new Date(date), nodes: list.map(id => ({ id, name: id, type: 'file' })), edges: [] }))._id);
  const a = await add('aaa0001', '2026-01-01', [...REPO, 'code/core/server/x.test.ts']), b = await add('bbb0002', '2026-02-01', without('code/lib/theme'));
  const r = await ArchitectureService.packageChanges(projectId, b, a);
  assert.deepEqual([r.before.hash, r.after.hash, r.moveSource], ['aaa0001', 'bbb0002', 'names']);
  assert.deepEqual(told(r), ['removed code/lib/theme(4) >  deleted moved 0 added 0 removed 4']);
  await assert.rejects(ArchitectureService.packageChanges('other', a, b), err => err.statusCode === 404);
});

test('the answer says when only one of the two extractor versions read Kotlin files', async t => {
  if (unavailable) return t.skip(unavailable);
  const projectId = `p-${randomUUID().slice(0, 8)}`;
  const java = files('app/java/shop', 4).map(f => f.replace('.ts', '.java')), kotlin = files('app/kotlin/shop', 3).map(f => f.replace('.ts', '.kt'));
  let day = 0;
  const add = async (extractor, list) => String((await SnapshotModel.create({ projectId, hash: `aaa000${++day}`, title: 't', author: 'dev', date: new Date(Date.UTC(2026, 0, day)), extractor, nodes: list.map(id => ({ id, name: id, type: 'file' })), edges: [] }))._id);
  const read = async (first, second) => (await ArchitectureService.packageChanges(projectId, first, second)).extraction;
  const none = await add(undefined, java), old = await add('current', java), now = await add('java-types', [...java, ...kotlin]), later = await add('java-types', java);
  assert.deepEqual(await read(old, now), { comparable: false, before: 'current', after: 'java-types', sameFiles: false });
  assert.deepEqual(await read(none, now), { comparable: false, before: 'v1', after: 'java-types', sameFiles: false });
  assert.deepEqual(await read(now, later), { comparable: true, before: 'java-types', after: 'java-types', sameFiles: true });
  assert.deepEqual(await read(old, later), { comparable: false, before: 'current', after: 'java-types', sameFiles: true }, 'Java imports are read differently, the files are the same');
});
