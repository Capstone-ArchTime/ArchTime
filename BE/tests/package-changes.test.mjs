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

const said = r => r.changes.map(c => `${c.kind} ${c.before.map(p => p.folder).join('+')}>${c.after.map(p => p.folder).join('+')}${c.reason ? ` ${c.reason}` : ''}${c.folderStays ? ' stays' : ''}${c.mostDeleted ? ' mostDeleted' : ''} ${c.moved}/${c.added}/${c.removed}`);

test('a folder that both snapshots have is told neither as new nor as gone', () => {
  const deep = [...files('src/app/a', 4), ...files('src/lib/b', 4), ...files('web/x', 3)];
  assert.deepEqual(said(packageChanges(deep, [...deep, 'src/index.ts'], [])), ['added >src new-files stays 0/1/0']);
  assert.deepEqual(said(packageChanges([...deep, 'src/main.ts'], deep, [])), ['removed src> deleted stays 0/0/1']);
  assert.deepEqual(said(packageChanges(deep, [...deep, 'vite.config.ts'], [])), ['added >(root) new-files stays 0/1/0']);
  assert.deepEqual(said(packageChanges([...deep, 'src/main.ts'], [...deep, 'src/run/main.ts'], [{ from: 'src/main.ts', to: 'src/run/main.ts' }])), ['renamed src>src/run stays 1/0/0']);
  assert.deepEqual(said(packageChanges([], ['src/index.ts'], [])), ['added >src new-files 0/1/0'], 'nothing was there before');
  assert.deepEqual(said(packageChanges([], ['index.ts'], [])), ['added >(root) new-files stays 0/1/0'], 'the root folder is there without a source file too');
  assert.deepEqual(said(packageChanges(['index.ts'], [], [])), ['removed (root)> deleted stays 0/0/1']);
  // Nine of the twelve files of src/core/p went to two packages, three stayed, and six are new.
  const p = files('src/core/p', 12), rest = [...files('src/core/q', 10, 50), ...files('src/lib/r', 10, 50), ...deep];
  const moved = [...same('src/core/p', 'src/core/q', p.slice(0, 5)), ...same('src/core/p', 'src/lib/r', p.slice(5, 9))];
  const later = [...rest, ...p.slice(9), ...moved.map(m => m.to), ...files('src/core/p', 6, 90)];
  assert.deepEqual(said(packageChanges([...p, ...rest], later, moved)), ['restructured src/core/p>src/core/p replaced 9/6/0']);
});

test('a folder moved as it is to another level is one folder that moved, no packages that were merged or split', () => {
  const inner = ['orders', 'users'].flatMap(a => [...files(`src/${a}/api`, 5), ...files(`src/${a}/model`, 2), ...files(`src/${a}/view`, 1)]), api = files('packages/api/src', 6);
  const moved = same('src', 'packages/web/src', inner), later = [...moved.map(m => m.to), ...api];
  assert.deepEqual(told(packageChanges(inner, later, moved)), [
    'renamed src/orders(8) > packages/web/src/orders(8) moved 8 added 0 removed 0', 'renamed src/users(8) > packages/web/src/users(8) moved 8 added 0 removed 0', 'added  > packages/api/src(6) new-files moved 0 added 6 removed 0',
  ]);
  assert.deepEqual(said(packageChanges(later, inner, moved.map(m => ({ from: m.to, to: m.from })))), ['renamed packages/web/src/orders>src/orders 8/0/0', 'renamed packages/web/src/users>src/users 8/0/0', 'removed packages/api/src> deleted 0/0/6']);
  // A few files that got another name or place on the way change nothing; the part that stayed is said.
  const stayed = inner[0], rest = moved.slice(1).map((m, i) => (i ? m : { ...m, to: 'packages/web/src/orders/model/other.ts' }));
  assert.deepEqual(said(packageChanges(inner, [...rest.map(m => m.to), stayed, ...api], rest))[0], 'renamed src/users>packages/web/src/users 8/0/0');
  assert.equal(said(packageChanges(inner, [...rest.map(m => m.to), stayed, ...api], rest))[1], 'renamed src/orders>packages/web/src/orders stays 7/0/0');
  // Folders of the root have no other folder in common, so they are named.
  const top = [...files('cart', 4), ...files('shop', 4)], down = top.map(from => ({ from, to: `services/x/src/${from}` })), others = [...files('services/y/a', 3), ...files('services/x/b', 3)];
  assert.deepEqual(said(packageChanges([...top, ...others], [...down.map(m => m.to), ...others], down)), ['renamed cart+shop>services/x/src 8/0/0']);
  // Files of two folders that now lie side by side in one were merged.
  const flat = [...files('src/orders/api', 4), ...files('src/orders/model', 4, 10)].map(from => ({ from, to: `lib/orders/${from.split('/').pop()}` }));
  assert.deepEqual(said(packageChanges([...flat.map(m => m.from), ...api], [...flat.map(m => m.to), ...api], flat)), ['merged src/orders/api+src/orders/model>lib/orders 8/0/0']);
});

test('a folder is never told with files that lie outside it', () => {
  // Storybook 7: a folder of two packages went into a new package that holds much more. Only 8 of its files are in modules/store.
  const store = [...files('lib/store/src', 5), ...files('lib/store/src/csf', 3)], moved = same('lib/store/src', 'code/lib/api/src/modules/store', store), more = [...files('code/lib/api/src/modules/addons', 9), ...files('code/lib/api/src', 6), 'code/lib/api/index.ts'];
  const others = ['x', 'y'].flatMap(n => [...files(`code/lib/${n}/src/a`, 3), ...files(`code/lib/${n}/src/b`, 3), ...files(`lib/${n}/src`, 3)]);
  assert.deepEqual(told(packageChanges([...store, ...others], [...moved.map(m => m.to), ...more, ...others], moved)), [
    'renamed lib/store/src(8) > code/lib/api/src(23) moved 8 added 15 removed 0', 'added  > code/lib/api(1) new-files moved 0 added 1 removed 0',
  ]);
  // Folders moved to random places, some of their files deleted and others added beside them.
  let seed = 7, asOne = 0;
  const pick = n => (seed = (seed * 48271) % 2147483647) % n, dir = () => Array.from({ length: 1 + pick(4) }, () => 'abc'[pick(3)]).join('/');
  const holds = (folder, list) => (folder === '(root)' ? list : list.filter(f => f.startsWith(`${folder}/`))).length;
  for (let round = 0; round < 400; round++) {
    const old = [...new Set(Array.from({ length: 6 }, dir).flatMap((d, i) => files(d, 1 + pick(5), i * 10)))], some = old[pick(old.length)].split('/').slice(0, -1);
    const from = some.slice(0, 1 + pick(some.length)).join('/'), to = `${dir()}/${'xyz'[pick(3)]}`;
    const moves = old.filter(f => f.startsWith(`${from}/`) && pick(8)).map(f => ({ from: f, to: `${to}${f.slice(from.length)}` })), gone = new Set(moves.map(m => m.from));
    const now = [...old.filter(f => !gone.has(f) && pick(9)), ...moves.map(m => m.to), ...files(dir(), pick(4), 100)];
    for (const c of packageChanges(old, now, moves).changes) {
      if (c.kind === 'renamed' && new Set(moves.map(m => m.from.slice(0, m.from.lastIndexOf('/')))).size > 1) asOne++;
      for (const [sides, list] of [[c.before, old], [c.after, now]]) for (const p of sides) assert.ok(p.files <= holds(p.folder, list), `round ${round}: ${JSON.stringify(c)}`);
    }
  }
  assert.ok(asOne > 50, `only ${asOne} times a folder with folders below it moved`);
});

test('small packages count, but one or two files that leave a larger package or stay behind do not split it', () => {
  const rest = [...files('src/lib', 8, 100), ...files('web/ui', 8, 100)], pay = files('src/pay', 12);
  const step = (list, to, before = pay) => { const m = same('src/pay', to, list), gone = new Set(list); return said(packageChanges([...rest, ...before], [...rest, ...before.filter(f => !gone.has(f)), ...m.map(x => x.to)], m)); };
  assert.deepEqual(step(pay, 'src/billing'), ['renamed src/pay>src/billing 12/0/0']);
  for (const stay of [1, 2]) assert.deepEqual(step(pay.slice(stay), 'src/billing'), [`renamed src/pay>src/billing stays ${12 - stay}/0/0`], 'almost whole');
  assert.deepEqual(step(pay.slice(3), 'src/billing'), ['split src/pay>src/billing+src/pay 9/0/0']);
  for (const go of [1, 2]) assert.deepEqual(step(pay.slice(0, go), 'src/billing'), [`added >src/billing assembled ${go}/0/0`], 'the new package is told, src/pay is not split');
  assert.deepEqual(step(pay.slice(0, 2), 'src/billing', pay.slice(0, 4)), ['added >src/billing assembled 2/0/0'], 'half of a small package');
  for (const n of [1, 2]) assert.deepEqual(step(pay.slice(0, n), 'src/lib', pay.slice(0, n)), [`merged src/lib+src/pay>src/lib ${n}/0/0`], 'whole into another');
  assert.deepEqual(step(pay.slice(0, 2), 'src/lib'), [], 'a few files that go to another package change no package');
  // Nothing larger is left to say what became of it.
  const two = [{ from: pay[0], to: 'src/a/x.ts' }, { from: pay[1], to: 'src/b/y.ts' }];
  assert.deepEqual(said(packageChanges([...rest, ...pay.slice(0, 2)], [...rest, ...two.map(m => m.to)], two)), ['split src/pay>src/a+src/b 2/0/0']);
});

test('a folder that is still there is not told as merged or split away, and only its own deleted files count', () => {
  const lib = files('src/lib', 4, 50), app = files('src/app', 4, 60), top = files('src', 6), into = folder => from => ({ from, to: `${folder}/${from.split('/').pop()}` });
  const step = (before, moves, after = []) => { const gone = new Set(moves.map(m => m.from)); return said(packageChanges(before, [...before.filter(f => !gone.has(f)), ...moves.map(m => m.to), ...after], moves)); };
  assert.deepEqual(step([...top, ...app, ...lib], top.map(into('src/app'))), ['merged src+src/app>src/app stays 6/0/0']);
  assert.deepEqual(step([...top, ...lib], [...top.slice(0, 3).map(into('src/run')), ...top.slice(3).map(into('src/cli'))]), ['split src>src/cli+src/run stays 6/0/0']);
  assert.deepEqual(step(['a.ts', ...files('scripts', 3), ...lib], [{ from: 'a.ts', to: 'scripts/a.ts' }]), ['merged (root)+scripts>scripts stays 1/0/0']);
  // Three went to src/run, two to src/lib and one to the web: src/old is gone, but not all of it is in the later one.
  const old = files('src/old', 6), far = [...old.slice(0, 3).map(into('src/run')), ...old.slice(3, 5).map(into('src/lib')), into('web')(old[5])];
  assert.deepEqual(step([...old, ...lib, ...files('web', 5, 70)], far), ['renamed src/old>src/run stays 3/0/0']);
  // A package that goes whole into a large one that lost files of its own is merged; one that was mostly deleted is said to be.
  const api = files('src/api', 60, 100), all = old.map(into('src/api'));
  assert.deepEqual(said(packageChanges([...old, ...api, ...lib], [...all.map(m => m.to), ...api.slice(9), ...lib], all)), ['merged src/api+src/old>src/api 6/0/9']);
  assert.deepEqual(said(packageChanges([...old, ...lib], ['src/new/f0.ts', ...lib], [{ from: old[0], to: 'src/new/f0.ts' }])), ['renamed src/old>src/new mostDeleted 1/0/5']);
  // One of two merged packages was mostly deleted, though more files moved than were deleted in all.
  const m = [...old.slice(0, 4).map(into('src/new')), ...lib.slice(0, 3).map(into('src/new'))];
  assert.deepEqual(said(packageChanges([...old, ...files('src/old', 4, 90), ...lib.slice(0, 3), ...app], [...m.map(x => x.to), ...app], m)), ['merged src/lib+src/old>src/new stays 7/0/6']);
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
