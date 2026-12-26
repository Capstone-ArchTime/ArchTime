import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { packageChanges } from '../src/domain/architecture/packageChanges.ts';
import { ArchitectureService } from '../src/infrastructure/services/ArchitectureService.ts';
import { SnapshotModel } from '../src/infrastructure/database/models/SnapshotModel.ts';

// Changes between two snapshots in the folders of the repository: one line for each folder that is new, gone, moved, merged or split.

const files = (folder, n, from = 0) => Array.from({ length: n }, (_, i) => `${folder ? `${folder}/` : ''}f${i + from}.ts`);
const REPO = [...files('code/core/server', 6), ...files('code/core/router', 5), ...files('code/lib/blocks', 5), ...files('code/lib/theme', 4), ...files('docs/site/pages', 4)];
const without = (folder, list = REPO) => list.filter(f => !f.startsWith(`${folder}/`));
const told = r => r.changes.map(c => `${c.kind} ${c.before.map(p => `${p.folder}(${p.files})`).join('+')} > ${c.after.map(p => `${p.folder}(${p.files})`).join('+')}${c.reason ? ` ${c.reason}` : ''} moved ${c.moved} added ${c.added} removed ${c.removed}`);
const said = r => r.changes.map(c => `${c.kind} ${c.before.map(p => p.folder).join('+')}>${c.after.map(p => p.folder).join('+')}${c.reason ? ` ${c.reason}` : ''}${c.folderStays ? ' stays' : ''}${c.elsewhere ? ` elsewhere ${c.elsewhere}` : ''} ${c.moved}/${c.added}/${c.removed}`);
/** The files below `from` go below `to`, whatever lies in between. */
const same = (from, to, list) => list.filter(f => !from || f.startsWith(`${from}/`)).map(f => ({ from: f, to: [to, f.slice(from ? from.length + 1 : 0)].filter(Boolean).join('/') }));
/** One step: some files move, some are deleted, some are new. */
const step = (before, moves, { gone = [], fresh = [] } = {}) => { const out = new Set([...moves.map(m => m.from), ...gone]); return packageChanges(before, [...before.filter(f => !out.has(f)), ...moves.map(m => m.to), ...fresh], moves); };

test('nothing changed, nothing told', () => {
  const r = packageChanges(REPO, [...REPO].reverse());
  assert.deepEqual([r.depth, r.packages, r.changes], [3, { before: 5, after: 5 }, []]);
  assert.deepEqual(packageChanges([], []).changes, []);
});

test('a folder that is new or gone is told with its files', () => {
  assert.deepEqual(told(packageChanges(REPO, [...without('code/lib/theme'), ...files('code/lib/csf', 3, 90)])), [
    'removed code/lib/theme(4) >  deleted moved 0 added 0 removed 4', 'added  > code/lib/csf(3) new-files moved 0 added 3 removed 0',
  ]);
});

test('a new or gone folder is one line with everything below it, and names the largest folders in it', () => {
  const java = 'shop/src/main/java/com/acme/shop', module = [...files(`${java}/api`, 4), ...files(`${java}/api/v2`, 2), ...files(`${java}/store`, 3), ...files('shop/src/main/java/com/acme', 0)];
  for (const [r, side] of [[step(REPO, [], { fresh: module }), 'after'], [step([...REPO, ...module], [], { gone: module }), 'before']]) {
    assert.equal(r.changes.length, 1);
    assert.deepEqual(r.changes[0][side], [{ folder: 'shop', files: 9, inside: [{ folder: 'src/main/java/com/acme/shop/api', files: 6 }, { folder: 'src/main/java/com/acme/shop/store', files: 3 }], insideTotal: 2 }]);
  }
  const many = Array.from({ length: 12 }, (_, i) => files(`plugins/p${String(i).padStart(2, '0')}`, 1 + (i === 7))).flat(), [line] = step(REPO, [], { fresh: many }).changes;
  assert.deepEqual([line.after[0].inside.length, line.after[0].inside[0], line.after[0].insideTotal], [8, { folder: 'p07', files: 2 }, 12]);
  assert.equal(step(REPO, [], { fresh: files('one', 4) }).changes[0].after[0].inside, undefined, 'files alone have no folders to name');
});

test('a folder is told however deep it lies', () => {
  const deep = 'packages/core/src/server/http/controller', repo = [...REPO, ...files('packages/core/src', 5), ...files('packages/core/src/server/http', 2)];
  assert.deepEqual(said(step(repo, [], { fresh: [...files(deep, 20), ...files(`${deep}/list`, 9)] })), [`added >${deep} new-files 0/29/0`]);
  assert.deepEqual(said(step([...repo, ...files(deep, 20)], [], { gone: files(deep, 20) })), [`removed ${deep}> deleted 0/0/20`]);
  const m = same(deep, 'packages/core/src/web/pages', files(deep, 6));
  assert.deepEqual(said(step([...repo, ...files(deep, 6)], m)), [`renamed ${deep}>packages/core/src/web/pages 6/0/0`], 'inside one package');
});

test('files that come and go in a folder that stays are no change of folders', () => {
  assert.deepEqual(step(REPO, [], { fresh: files('code/core/server', 9, 50), gone: files('code/core/router', 2) }).changes, []);
  assert.deepEqual(step(REPO, [{ from: 'code/core/server/f0.ts', to: 'code/core/server/main.ts' }]).changes, [], 'another name in the same folder');
  assert.deepEqual(step(REPO, [], { fresh: ['index.ts', 'code/index.ts'] }).changes, [], 'the root folder and code were there before');
  assert.deepEqual(said(packageChanges([], ['index.ts', 'src/a.ts'])), ['added >src new-files 0/1/0']);
});

test('a folder that moved keeps its files and is told once, with the deleted ones counted', () => {
  assert.deepEqual(told(step(REPO, same('code/lib/blocks', 'code/addons/blocks', REPO))), ['renamed code/lib/blocks(5) > code/addons/blocks(5) moved 5 added 0 removed 0']);
  const web = ['orders/api', 'orders/model', 'users'].flatMap(d => files(`apps/web/${d}`, 4)), down = same('apps/web', 'sites/shop/web', web), r = step([...REPO, ...web, ...files('apps/cli', 3)], down.slice(1), { gone: [web[0]] });
  assert.deepEqual(said(r), ['renamed apps/web>sites/shop/web 11/0/1']);
  assert.deepEqual(r.changes[0].after[0].inside, [{ folder: 'orders', files: 7 }, { folder: 'users', files: 4 }]);
  // The names of the folder and of the ones around it may both change, or a level go: the folder is named, not the one around it.
  assert.deepEqual(said(step([...REPO, ...files('apps/web/src', 4), ...files('apps/cli/src', 3)], same('apps/web/src', 'apps/shop/lib', files('apps/web/src', 4)))), ['renamed apps/web>apps/shop/lib 4/0/0']);
  assert.deepEqual(said(step([...REPO, ...files('packages/a/x', 4), ...files('packages/b', 3)], same('packages/a', 'a', files('packages/a/x', 4)))), ['renamed packages/a>a 4/0/0']);
  assert.deepEqual(said(step([...REPO, ...files('old', 4)], same('old', '', files('old', 4)))), ['renamed old>(root) 4/0/0'], 'the root folder is no folder it was merged into');
});

test('a part of a folder that moved with folders in it is one line', () => {
  const app = [...files('src/app', 5), ...files('src/app/list', 2), ...files('src/app/form', 4)], moved = same('src/app', 'src/shop', [...app.slice(0, 3), ...app.slice(5, 7), ...app.slice(8)]);
  assert.deepEqual(said(step([...REPO, ...app], moved, { gone: [app[7]] })), ['renamed src/app>src/shop stays 8/0/1'], 'two files of src/app stay');
  const other = [...app, ...files('src/app', 3, 50)];
  assert.deepEqual(said(step([...REPO, ...other], moved, { gone: [app[7]] })), ['split src/app>src/app+src/shop 8/0/1']);
  // A folder that went another way has its own line, and the root folder, which is around everything, takes none in.
  assert.deepEqual(said(step([...REPO, ...other], [...moved.slice(0, 5), ...same('src/app/form', 'src/pay', app)])), ['split src/app>src/app+src/shop 5/0/0', 'renamed src/app/form>src/pay 4/0/0']);
  const top = [...files('', 5), ...files('lib', 4)];
  assert.deepEqual(said(step([...REPO, ...top], same('', 'web', [...top.slice(0, 3), ...top.slice(5)]))), ['renamed lib>web/lib 4/0/0', 'renamed (root)>web stays 3/0/0'].slice(0, 1).concat(['split (root)>(root)+web 3/0/0']));
});

test('a change inside a package that stays names the package, a change of the package itself does not', () => {
  const repo = [...REPO, ...files('packages/core', 1), ...files('packages/core/src', 5), ...files('packages/core/src/net/http', 4), ...files('packages/web/src', 3)], at = r => r.changes.map(c => c.within);
  assert.deepEqual(at(step(repo, [], { fresh: files('packages/core/src/net/tcp', 3) })), ['packages/core/src']);
  assert.deepEqual(at(step(repo, [], { gone: files('packages/core/src/net/http', 4) })), ['packages/core/src']);
  assert.deepEqual(at(step(repo, same('packages/core/src/net/http', 'packages/core/src/http', repo))), ['packages/core/src']);
  assert.deepEqual(at(step(repo, same('packages/core/src', 'packages/core/src/util', files('packages/core/src', 3)), {})), ['packages/core/src'], 'out of the package folder into a new one in it');
  assert.deepEqual(at(step(repo, same('packages/core/src/net/http', 'packages/web/src/http', repo))), [undefined], 'from one package into another');
  const http = files('packages/core/src/net/http', 4);
  assert.deepEqual(at(step(repo, same('packages/core/src/net/http', 'packages/web/src/http', http.slice(0, 1)), { gone: http.slice(1) })), [undefined, undefined], 'one of its files left the package');
  const gone = [...REPO, ...['r/d', 'r/e', 'r/g', 's'].flatMap(d => files(`p/q/${d}`, 3)), ...files('p/t', 3)];
  assert.deepEqual(at(step(gone, [...same('p/q/r/e', 'x', gone), ...same('p/q/r/g', 'y', gone)], { gone: files('p/q/r/d', 3) })), [undefined, undefined, undefined], 'the package is gone itself');
  assert.deepEqual(at(step(repo, [], { fresh: files('packages/cli/src/run', 3) })), [undefined], 'a new package');
  assert.deepEqual(at(step(repo, [], { gone: files('packages/web/src', 3) })), [undefined], 'a package that is gone');
  assert.deepEqual(at(step(repo, [], { gone: files('code/core/server', 4), fresh: files('code/core/server', 5, 70) })), [undefined], 'a package of which the files were replaced');
});

test('folders that moved side by side are told each', () => {
  const two = [...files('packages/a/src', 4), ...files('packages/b/src', 3)], rest = files('packages/c/src', 3);
  assert.deepEqual(said(step([...two, ...rest], same('packages', 'libs', two))), ['renamed packages/a>libs/a 4/0/0', 'renamed packages/b>libs/b 3/0/0']);
  assert.deepEqual(said(step([...two, 'main.ts'], same('packages', 'libs', two))), ['renamed packages>libs 7/0/0'], 'all of packages went');
});

test('a folder that goes into one that was there is merged, and so are several that go into one place', () => {
  const blocks = files('code/lib/blocks', 5), into = to => from => ({ from, to: `${to}/${from.split('/').slice(-2).join('-')}` });
  assert.deepEqual(told(step(REPO, blocks.map(into('code/core/server')))), ['merged code/lib/blocks(5) > code/core/server(11) moved 5 added 0 removed 0']);
  assert.deepEqual(said(step(REPO, same('code/lib/blocks', 'code/core/server/blocks', REPO))), ['renamed code/lib/blocks>code/core/server/blocks 5/0/0'], 'a folder of its own there');
  const both = [...blocks, ...files('code/core/router', 5)];
  assert.deepEqual(said(step(REPO, both.map(into('code/web')), { gone: files('code/lib/theme', 0) })), ['merged code/core/router+code/lib/blocks>code/web 10/0/0']);
  assert.deepEqual(said(step([...REPO, 'code/x/one.ts'], [{ from: 'code/x/one.ts', to: 'code/lib/theme/one.ts' }])), ['merged code/x>code/lib/theme 1/0/0'], 'one file, but the whole folder');
  // The parts of one folder that now lie in one: that folder moved.
  const flat = [...files('src/orders/api', 4), ...files('src/orders/model', 4, 10)].map(from => ({ from, to: `lib/orders/${from.split('/').pop()}` }));
  assert.deepEqual(said(step([...REPO, ...flat.map(m => m.from), 'src/a.ts'], flat)), ['renamed src/orders>lib/orders 8/0/0']);
});

test('a folder that is gone and went to several places was split', () => {
  const old = files('src/old', 9), lib = files('src/lib', 4, 50), go = (list, to) => list.map(from => ({ from, to: `${to}/${from.split('/').pop()}` }));
  assert.deepEqual(said(step([...old, ...lib], [...go(old.slice(0, 5), 'src/run'), ...go(old.slice(5), 'src/lib')])), ['split src/old>src/lib+src/run 9/0/0']);
  assert.deepEqual(said(step([...old, ...lib], [...go(old.slice(0, 5), 'src/run'), ...go(old.slice(5), 'src/run/deep')])), ['renamed src/old>src/run 9/0/0'], 'one place lies in the other');
  // One or two files that went elsewhere are no part, but not all of the folder is in the later one.
  assert.deepEqual(said(step([...old, ...lib], [...go(old.slice(0, 7), 'src/run'), ...go(old.slice(7), 'src/lib')])), ['renamed src/old>src/run elsewhere 2 7/0/0']);
  // Nothing larger is left to say what became of it.
  assert.deepEqual(said(step([...old.slice(0, 2), ...lib], [...go(old.slice(0, 1), 'src/a'), ...go(old.slice(1, 2), 'src/b')])), ['split src/old>src/a+src/b 2/0/0']);
});

test('a gone folder of folders that went to several places is told by the folders in it', () => {
  const all = [...files('packages/log/src', 4), ...files('packages/types', 3), ...files('packages/cli/src', 6), ...files('packages/cli/bin', 3), ...files('packages/old', 5)];
  const moves = [...same('packages/log', 'core/log', all), ...same('packages/types', 'core/types', all), ...same('packages/cli/src', 'cli/lib', all), ...same('packages/cli/bin', 'bin', all)];
  assert.deepEqual(said(step([...REPO, ...all, 'core/i.ts'], moves, { gone: files('packages/old', 5) })), [
    'renamed packages/cli/src>cli/lib 6/0/0', 'removed packages/old> deleted 0/0/5', 'renamed packages/log>core/log 4/0/0', 'renamed packages/cli/bin>bin 3/0/0', 'renamed packages/types>core/types 3/0/0',
  ]);
  assert.deepEqual(said(step([...REPO, ...all, 'packages/i.ts', 'core/i.ts'], [...moves, ...same('packages/old', 'core/old', all), { from: 'packages/i.ts', to: 'core/packages.ts' }])).length, 1, 'with a file of its own it was split');
});

test('a folder of which more files were deleted than moved is gone, and says where the others went', () => {
  const old = files('src/old', 10), lib = files('src/lib', 4, 50), go = (n, to) => old.slice(0, n).map(from => ({ from, to: `${to}/${from.split('/').pop()}` }));
  assert.deepEqual(said(step([...old, ...lib], go(4, 'src/lib'), { gone: old.slice(4) })), ['removed src/old>src/lib dissolved 4/0/6']);
  assert.deepEqual(said(step([...old, ...lib], go(1, 'src/lib'), { gone: old.slice(1) })), ['removed src/old> dissolved 1/0/9'], 'one file is no part');
  assert.deepEqual(said(step([...old, ...lib], go(5, 'src/lib'), { gone: old.slice(5) })), ['merged src/old>src/lib 5/0/5'], 'as many moved as deleted');
});

test('files that leave a folder that stays: a new folder is split off, one that was there gets files, one or two are nothing', () => {
  const rest = [...files('src/lib', 8, 100), ...files('web/ui', 8, 100)], pay = files('src/pay', 12), go = (list, to) => same('src/pay', to, list);
  const run = (list, to, before = pay) => said(step([...rest, ...before], go(list, to)));
  assert.deepEqual(run(pay, 'src/billing'), ['renamed src/pay>src/billing 12/0/0']);
  for (const stay of [1, 2]) assert.deepEqual(run(pay.slice(stay), 'src/billing'), [`renamed src/pay>src/billing stays ${12 - stay}/0/0`], 'almost whole');
  assert.deepEqual(run(pay.slice(3), 'src/billing'), ['split src/pay>src/pay+src/billing 9/0/0']);
  assert.deepEqual(run(pay.slice(0, 3), 'src/billing'), ['split src/pay>src/pay+src/billing 3/0/0']);
  assert.deepEqual(run(pay.slice(0, 3), 'src/lib'), ['renamed src/pay>src/lib stays 3/0/0']);
  for (const n of [1, 2]) assert.deepEqual(run(pay.slice(0, n), 'src/billing'), [`added >src/billing assembled ${n}/0/0`], 'the new folder is told, src/pay is not split');
  assert.deepEqual(run(pay.slice(0, 2), 'src/lib'), []);
  assert.deepEqual(said(step([...rest, ...pay], [...go(pay.slice(0, 3), 'src/billing'), ...go(pay.slice(3, 6), 'web/pay')])), ['split src/pay>src/pay+src/billing+web/pay 6/0/0']);
  // Mostly new files: a new folder, and the files that came from elsewhere are counted.
  assert.deepEqual(said(step([...rest, ...pay], go(pay.slice(0, 3), 'src/billing'), { fresh: files('src/billing', 4, 70) })), ['added >src/billing assembled 3/4/0']);
});

test('a folder that was gathered from several places is told when nothing else says where its files came from', () => {
  const gather = ['a', 'b', 'c'].flatMap(d => files(`src/${d}`, 2).map(from => ({ from, to: `src/shared/${d}-${from.split('/').pop()}` })));
  const repo = ['a', 'b', 'c'].flatMap(d => files(`src/${d}`, 6));
  assert.deepEqual(said(step(repo, gather)), ['added >src/shared assembled 6/0/0']);
});

test('a folder moved needs a later one that is mostly it, and the later one is not told as new once more', () => {
  const go = (list, to) => list.map(from => ({ from, to: `${to}/${from.split('/').pop()}` })), a = files('src/a', 2), five = files('src/a', 5);
  assert.deepEqual(said(step([...REPO, ...a, 'src/i.ts', 'lib/i.ts'], go(a.slice(0, 1), 'src/b'), { gone: a.slice(1), fresh: files('src/b', 3, 70) })), ['added >src/b assembled 1/3/0', 'merged src/a>src/b 1/0/1']);
  // It grew: the same name, or still mostly the same files.
  assert.deepEqual(said(step([...REPO, ...five, 'src/i.ts', 'lib/i.ts'], go(five, 'lib/a'), { fresh: files('lib/a', 7, 70) })), ['renamed src/a>lib/a 5/7/0']);
  assert.deepEqual(said(step([...REPO, ...five, 'src/i.ts', 'lib/i.ts'], go(five, 'lib/b'), { fresh: files('lib/b', 4, 70) })), ['renamed src/a>lib/b 5/4/0']);
  assert.deepEqual(said(step([...REPO, ...five, 'src/i.ts', 'lib/i.ts'], go(five, 'lib/b'), { fresh: files('lib/b', 7, 70) })), ['added >lib/b assembled 5/7/0', 'merged src/a>lib/b 5/0/0']);
  const [grew] = step([...REPO, ...files('src/a/k', 3), 'src/i.ts', 'lib/i.ts'], same('src/a', 'lib/a', files('src/a/k', 3)), { fresh: files('lib/a/m', 4) }).changes;
  assert.deepEqual(grew.after[0], { folder: 'lib/a', files: 7, isNew: true, inside: [{ folder: 'm', files: 4 }, { folder: 'k', files: 3 }], insideTotal: 2 }, 'with the new files in it');
});

test('a new folder beside a moved one is told, and its files are counted once', () => {
  const a = files('a', 6), moved = same('a', 'w/a', a);
  assert.deepEqual(said(step([...REPO, ...a], moved, { fresh: files('w/b', 3) })), ['renamed a>w/a 6/0/0', 'added >w/b new-files 0/3/0']);
  assert.deepEqual(said(step([...REPO, ...a], moved, { fresh: [...files('w/b', 3), ...files('w/c', 9)] })), ['added >w assembled 6/12/0', 'renamed a>w/a 6/0/0'], 'w is mostly new');
  assert.deepEqual(said(step([...REPO, ...files('c', 3, 30), ...files('c/a', 10)], [...same('c/a', 'c/n', files('c/a', 7)), ...same('c/a', 'c', files('c/a', 10).slice(7))])), ['split c/a>c+c/n 10/0/0'], 'the new folder in the old one is named');
});

test('nothing is split or merged with a folder that holds none of its old files', () => {
  const a = files('a', 4);
  assert.deepEqual(said(step([...REPO, ...a], same('a', 'a/b', a))), ['renamed a>a/b stays 4/0/0']);
  assert.deepEqual(said(step([...REPO, ...a, ...files('b', 5, 20)], [...same('a', 'b', a), ...same('b', 'c', files('b', 5, 20))])), ['renamed b>c stays 5/0/0', 'renamed a>b 4/0/0'], 'b went to c and a took its place');
  assert.deepEqual(said(step([...REPO, ...a, ...files('b', 5, 20)], [...same('a', 'b', a), ...same('b', 'a', files('b', 5, 20))])), ['renamed b>a stays 5/0/0', 'renamed a>b stays 4/0/0'], 'they changed places');
});

test('files that land in the named folder count, however few went that way', () => {
  const a = [...files('a', 3), ...files('a/x', 1, 50)], moves = [...same('a', 'b', files('a', 3)), { from: 'a/x/f50.ts', to: 'b/y/f50.ts' }];
  assert.deepEqual(said(step([...REPO, ...a], moves)), ['renamed a>b 4/0/0']);
});

test('a folder is split only when at least three files each went to two places', () => {
  const go = (list, to) => list.map(from => ({ from, to: `${to}/${from.split('/').pop()}` })), a = files('src/a', 12), rest = [...REPO, 'src/i.ts', 'lib/i.ts'];
  const [line] = step([...rest, ...a], [...go(a.slice(0, 9), 'src/b'), ...go(a.slice(9), 'lib/c')]).changes;
  assert.deepEqual([line.kind, line.after], ['split', [{ folder: 'lib/c', files: 3, isNew: true, part: 3 }, { folder: 'src/b', files: 9, isNew: true, part: 9 }]], 'and how many files went to each');
  assert.deepEqual(said(step([...rest, ...a], [...go(a.slice(0, 7), 'src/b'), ...go(a.slice(7, 11), 'lib/c'), ...go(a.slice(11), 'lib/d')])), ['split src/a>lib/c+src/b elsewhere 1 11/0/0', 'added >lib/d assembled 1/0/0']);
  // A configuration file that Git paired with that of a neighbour.
  const two = ['packages/matcher/index.ts', 'packages/matcher/jest.ts'], moves = [{ from: two[0], to: 'config/matcher/index.ts' }, { from: two[1], to: 'config/yaml/jest.ts' }];
  assert.deepEqual(said(step([...rest, ...two, 'packages/i.ts', 'config/i.ts', 'config/yaml/i.ts'], moves)), ['renamed packages/matcher>config/matcher elsewhere 1 1/0/0'], 'where its name is');
  assert.deepEqual(said(step([...rest, ...a.slice(0, 3)], [...go(a.slice(0, 1), 'lib/a'), ...go(a.slice(1, 2), 'lib/b'), ...go(a.slice(2, 3), 'lib/c')])), ['split src/a>lib/a+lib/b+lib/c 3/0/0'], 'its name alone is not enough');
});

test('a folder that went into another one and into a new folder in it went into that one', () => {
  const p = [...files('src/p', 9), ...files('src/p/header/names/control', 3)], keep = ['lib/p/i.ts', 'src/i.ts'];
  const moves = [...same('src/p/header/names/control', 'lib/p/header/control', p), ...files('src/p', 9).map(from => ({ from, to: from.replace('src', 'lib') }))];
  assert.deepEqual(said(step([...REPO, ...p, ...keep], moves)), ['merged src/p>lib/p 12/0/0']);
});

test('a new file is counted in one line when several name its folder, or one the folder around it', () => {
  const a = files('a', 8), b = files('b', 4, 20);
  assert.deepEqual(said(step([...REPO, ...a, ...b], [...same('a', 'new', a), ...same('b', 'new/x', b)], { fresh: files('new/x', 3, 70) })), ['renamed a>new 8/0/0', 'renamed b>new/x 4/3/0']);
  const c = files('c', 12, 40), d = files('d', 12, 60);
  assert.deepEqual(said(step([...REPO, ...c, ...d], [...same('c', 'n', c.slice(0, 5)), ...same('d', 'n', d.slice(0, 5))], { fresh: files('n', 3, 90) })), ['renamed c>n stays 5/3/0', 'renamed d>n stays 5/0/0'], 'and n came out of neither alone');
});

test('a new folder is split off only from the folder that at least half of it came from', () => {
  const a = files('a', 20), c = files('c', 12, 40), both = [...same('a', 'n', a), ...same('c', 'n', c.slice(0, 3))];
  assert.deepEqual(said(step([...REPO, ...a, ...c], both)), ['renamed a>n 20/0/0', 'renamed c>n stays 3/0/0']);
  assert.deepEqual(said(step([...REPO, ...c], same('c', 'n', c.slice(0, 3)), { fresh: files('n', 3, 90) })), ['split c>c+n 3/3/0'], 'exactly half');
});

test('at exactly half the later folder is the moved one, and one that took others in is marked as new', () => {
  const a = files('src/a', 4), rest = [...REPO, ...a, 'src/i.ts'];
  const half = step(rest, same('src/a', 'src/b', a), { fresh: files('src/b', 4, 70) });
  assert.deepEqual(said(half), ['renamed src/a>src/b 4/4/0']);
  const gather = ['x', 'y'].flatMap(k => files(`src/${k}`, 9, k === 'x' ? 20 : 30)), into = [...same('src/a', 'src/b', a), ...same('src/x', 'src/b', gather.slice(0, 5)), ...same('src/y', 'src/b', gather.slice(9, 14))];
  const r = step([...rest, ...gather], into);
  assert.deepEqual(said(r), ['renamed src/x>src/b stays 5/0/0', 'renamed src/y>src/b stays 5/0/0', 'merged src/a>src/b 4/0/0']);
  assert.ok(r.changes.every(c => c.after[0].isNew));
});

test('a new folder with a file of its own that no line tells is told, also when its folders were moved there', () => {
  const src = [...files('packages/exp/src/ast', 5), ...files('packages/exp/src/scope', 5)], keep = ['packages/exp/src/i.ts', 'packages/z/i.ts'];
  const moves = ['ast', 'scope'].flatMap(k => same(`packages/exp/src/${k}`, `packages/utils/src/${k}`, src));
  assert.deepEqual(said(step([...REPO, ...src, ...keep], moves)), ['renamed packages/exp/src/ast>packages/utils/src/ast 5/0/0', 'renamed packages/exp/src/scope>packages/utils/src/scope 5/0/0']);
  assert.deepEqual(said(step([...REPO, ...src, ...keep], moves, { fresh: ['packages/utils/src/index.ts'] }))[0], 'added >packages/utils assembled 10/1/0', 'the topmost new folder');
  // Files from many places, without a new one.
  const three = ['x', 'y', 'z'].flatMap(k => files(k, 6)), gather = ['x', 'y', 'z'].flatMap(k => files(k, 2).map(from => ({ from, to: `n/s/${k}-${from.slice(2)}` }))), a = files('a', 10);
  assert.deepEqual(said(step([...REPO, ...three, ...a], [...same('a', 'n/a', a), ...gather])), ['renamed a>n/a 10/0/0', 'added >n/s assembled 6/0/0']);
});

test('files that moved to the root folder are only those, and those of a folder that stays are told when they went into a moved one', () => {
  const old = files('old', 6), pages = ['docs/site/pages/x/f4.ts', 'docs/site/pages/x/f5.ts'];
  assert.deepEqual(said(step([...REPO, 'docs/site/pages/x/i.ts', ...old], [...same('old', '', old.slice(0, 4)), ...old.slice(4).map((from, i) => ({ from, to: pages[i] }))])), ['renamed old>(root) elsewhere 2 4/0/0']);
  const x = files('a/x', 3), c = files('c', 12, 50);
  assert.deepEqual(said(step([...REPO, ...x, 'a/i.ts', 'w/i.ts', ...c], [...same('a/x', 'w/x', x), ...same('c', 'w/x', c.slice(0, 5))], { fresh: files('w/x', 10, 70) })), ['renamed a/x>w/x 3/10/0', 'renamed c>w/x stays 5/0/0']);
});

test('replaced is not told of a package when the lines above tell most of it', () => {
  const x = files('x/a', 5, 30), p = files('src/core/p', 6), rest = [...files('src/core/q', 9, 50), ...files('src/lib/r', 9, 50), 'x/i.ts'];
  assert.deepEqual(said(step([...rest, ...p, ...x], same('x/a', 'src/core/p/a', x), { gone: p.slice(3), fresh: files('src/core/p/a', 5, 70) })), ['renamed x/a>src/core/p/a 5/5/0']);
});

test('the changes inside one package are added up with every file counted once', () => {
  const inner = files('code/core/p/a', 5), stay = files('code/core/p', 3, 70);
  const r = step([...REPO, ...stay, ...inner], same('code/core/p/a', 'code/core/p/b', inner), { fresh: files('code/core/p/b', 7, 90) });
  assert.deepEqual(said(r), ['added >code/core/p/b assembled 5/7/0', 'merged code/core/p/a>code/core/p/b 5/0/0']);
  assert.deepEqual(r.inPackages, [{ folder: 'code/core/p', moved: 5, added: 7, removed: 0 }]);
  assert.deepEqual(step([...REPO, ...stay, ...inner], same('code/core/p/a', 'code/core/p/b', inner)).inPackages, [], 'one line needs no sum');
  // One file of the folder left the package: no line says that all of it stayed in it.
  const left = step([...REPO, ...stay, ...inner], [...same('code/core/p/a', 'code/core/p/b', inner.slice(1)), { from: inner[0], to: 'code/core/server/x.ts' }]);
  assert.deepEqual([said(left), left.changes[0].within], [['renamed code/core/p/a>code/core/p/b elsewhere 1 4/0/0'], undefined]);
});

test('ten thousand folders that each got a new name are told in a few seconds', () => {
  const old = Array.from({ length: 10_000 }, (_, i) => `a/p${i}/F${i}.ts`), started = Date.now();
  const r = packageChanges(['a/i.ts', ...old], ['a/i.ts', ...old.map((_, i) => `a/q${i}/F${i}.ts`)], old.map((from, i) => ({ from, to: `a/q${i}/F${i}.ts` })));
  assert.equal(r.changes.length, 10_000);
  assert.ok(Date.now() - started < 4_000, `${Date.now() - started} ms`);
});

test('a folder of which the files were replaced is told once', () => {
  const p = files('src/core/p', 12), rest = [...files('src/core/q', 10, 50), ...files('src/lib/r', 10, 50), ...files('web/x', 3)];
  assert.deepEqual(told(step([...p, ...rest], [], { gone: p.slice(4), fresh: files('src/core/p', 6, 90) })), ['restructured src/core/p(12) > src/core/p(10) replaced moved 0 added 6 removed 8']);
  assert.deepEqual(step([...p, ...rest], [], { gone: p.slice(4) }).changes, [], 'smaller is not replaced');
  assert.deepEqual(step([...p, ...rest], [], { gone: p.slice(8), fresh: files('src/core/p', 6, 90) }).changes, [], 'most of it is the same');
  assert.deepEqual(step(['src/core/p/a.ts', ...rest], [], { gone: ['src/core/p/a.ts'], fresh: ['src/core/p/b.ts'] }).changes, [], 'one file for another');
  // The files directly in a folder of packages: the size is theirs, not that of everything below.
  const top = step([...files('p', 2), ...files('p/x', 5), ...files('p/y', 5), ...rest], [], { gone: files('p', 2), fresh: files('p', 2, 70) }).changes;
  assert.deepEqual(top.map(c => [c.kind, c.direct, c.before[0], c.after[0], c.added, c.removed]), [['restructured', true, { folder: 'p', files: 2 }, { folder: 'p', files: 2 }, 2, 2]]);
  // The deeper folder says it already.
  assert.deepEqual(said(step([...files('src/core/p/old', 5), ...rest, 'src/core/p/i.ts'], [], { gone: files('src/core/p/old', 5), fresh: files('src/core/p/new', 6, 90) })), ['added >src/core/p/new new-files 0/6/0', 'removed src/core/p/old> deleted 0/0/5']);
});

test('without a list of moves the files are paired by their unique names', () => {
  const after = [...without('code/lib/blocks'), ...['x', 'y', 'z'].map(n => `code/addons/only-${n}.ts`)], before = [...without('code/lib/blocks'), ...['x', 'y', 'z'].map(n => `code/lib/blocks/only-${n}.ts`)];
  assert.deepEqual(said(packageChanges(before, after)), ['renamed code/lib/blocks>code/addons 3/0/0']);
  assert.deepEqual(packageChanges(before, after).files, { common: 22, added: 0, removed: 0, moved: 3 });
  assert.deepEqual(said(packageChanges(before, after, [])), ['added >code/addons new-files 0/3/0', 'removed code/lib/blocks> deleted 0/0/3'], 'an empty list says that nothing moved');
  assert.deepEqual(packageChanges(REPO, REPO, [{ from: REPO[0], to: 'x/y.ts' }]).changes, [], 'a move that does not fit the snapshots');
});

test('whatever moves, every line holds for the two lists of files, and one folder is told as new or gone once', () => {
  let seed = 7;
  const pick = n => (seed = (seed * 48271) % 2147483647) % n, dir = () => Array.from({ length: 1 + pick(4) }, () => 'abc'[pick(3)]).join('/');
  const below = (folder, list) => (folder === '(root)' ? list : list.filter(f => f.startsWith(`${folder}/`)));
  const kinds = new Set();
  for (let round = 0; round < 600; round++) {
    const old = [...new Set(Array.from({ length: 6 }, dir).flatMap((d, i) => files(d, 1 + pick(5), i * 10)))];
    const moves = new Map(), taken = new Set(old);
    for (let k = 0; k < 1 + pick(3); k++) {
      const some = old[pick(old.length)].split('/').slice(0, -1), from = some.slice(0, 1 + pick(some.length)).join('/'), to = pick(5) ? dir() : '';
      for (const m of same(from, to, old)) if (!moves.has(m.from) && !taken.has(m.to) && pick(8)) { moves.set(m.from, m); taken.add(m.to); }
    }
    const list = [...moves.values()], now = [...new Set([...old.filter(f => !moves.has(f) && pick(9)), ...list.map(m => m.to), ...files(dir(), pick(4), 100)])];
    const r = packageChanges(old, now, list), why = c => `round ${round}: ${JSON.stringify(c)}`;
    assert.deepEqual(packageChanges([...old].reverse(), [...now].reverse(), [...list].reverse()), r, 'the order of the files does not matter');
    assert.equal(new Set(r.changes.map(c => JSON.stringify([c.kind, c.before, c.after]))).size, r.changes.length);
    const gone = folder => below(folder, old).length > 0 && !below(folder, now).length, fresh = folder => !below(folder, old).length && below(folder, now).length > 0;
    for (const c of r.changes) {
      kinds.add(c.kind + (c.reason ?? '') + (c.folderStays ? ' stays' : '') + (c.elsewhere ? ' elsewhere' : ''));
      if (c.kind !== 'restructured') for (const [list, all] of [[c.before, old], [c.after, now]]) for (const p of list) {
        assert.equal(p.files, below(p.folder, all).length, why(c));
        if (p.inside) for (const q of p.inside) assert.equal(q.files, below(`${p.folder}/${q.folder}`, all).length, why(c));
      }
      if (c.within) assert.ok(below(c.within, old).length && below(c.within, now).length, why(c));
      assert.ok(c.after.every(p => p.files > 0) && c.before.every(p => p.files > 0) && c.moved + c.added + c.removed > 0, why(c));
      if (c.kind === 'added') assert.ok(fresh(c.after[0].folder), why(c));
      if (c.kind === 'removed') assert.ok(gone(c.before[0].folder) && c.removed > c.moved, why(c));
      if (c.kind === 'renamed' && !c.folderStays) assert.ok(gone(c.before[0].folder) && (c.after[0].folder === '(root)' || !below(c.after[0].folder, old).some(f => now.includes(f))), why(c));
      if (c.kind === 'merged') assert.ok(c.before.every(p => gone(p.folder)), why(c));
      // Every file of a gone folder is accounted for: in the named folders, elsewhere, or deleted.
      if (['renamed', 'merged', 'split'].includes(c.kind) && c.before.every(p => gone(p.folder))) assert.equal(c.moved + (c.elsewhere ?? 0) + c.removed, new Set(c.before.flatMap(p => below(p.folder, old))).size, why(c));
      if (c.kind === 'split') assert.equal(c.after.reduce((n, p) => n + (p.part ?? 0), 0), c.moved, why(c));
      if (['renamed', 'merged', 'split'].includes(c.kind)) for (const p of c.after) assert.equal(!!p.isNew, fresh(p.folder), why(c));
      if (c.kind !== 'restructured') assert.ok(c.moved <= list.length && c.moved <= Math.max(c.before.reduce((n, p) => n + p.files, 0), c.after[0]?.files ?? 0), why(c));
    }
    // A new file is counted in one line, and a folder is not told as moved to and as new.
    const lines = r.changes.filter(c => c.kind !== 'restructured'), moveTargets = new Set(list.map(m => m.to)), oldFiles = new Set(old);
    const isNew = now.filter(f => !oldFiles.has(f) && !moveTargets.has(f)), oldFolders = new Set(old.flatMap(f => { const parts = f.split('/').slice(0, -1); return parts.map((_, i) => parts.slice(0, i + 1).join('/')); }));
    assert.equal(lines.reduce((n, c) => n + c.added, 0), isNew.filter(f => f.includes('/') && !oldFolders.has(f.slice(0, f.lastIndexOf('/')))).length, `round ${round}: every new file in a new folder is counted once`);
    for (const q of r.inPackages) {
      const list = lines.filter(c => c.within === q.folder), sum = key => list.reduce((n, c) => n + c[key], 0);
      assert.ok(list.length > 1 && q.added === sum('added') && q.removed === sum('removed') && q.moved <= sum('moved') && q.moved >= Math.max(...list.map(c => c.moved)), `round ${round}: ${JSON.stringify(q)}`);
    }
    assert.equal(r.inPackages.length, [...new Set(lines.map(c => c.within).filter(Boolean))].filter(p => lines.filter(c => c.within === p).length > 1).length);
    const isMoved = new Set(lines.filter(c => c.kind === 'renamed' && !c.folderStays).map(c => c.after[0].folder));
    assert.ok(lines.every(c => c.kind !== 'added' || !isMoved.has(c.after[0].folder)), `round ${round}: told as moved to and as new`);
    // Every folder that is gone or new is told, by its own line or, when its files came from or went elsewhere, by that of the other side.
    const tops = (from, other) => [...new Set(from.flatMap(f => { const parts = f.split('/').slice(0, -1), i = parts.findIndex((_, k) => !below(parts.slice(0, k + 1).join('/'), other).length); return i < 0 ? [] : [parts.slice(0, i + 1).join('/')]; }))];
    for (const top of tops(old, now)) {
      const own = r.changes.filter(c => c.kind !== 'restructured' && c.before.some(p => p.folder === top)).length, part = r.changes.some(c => c.before.some(p => p.folder.startsWith(`${top}/`) || (top.startsWith(`${p.folder}/`) && c.moved >= 3 && c.kind !== 'removed')));
      assert.ok(own === 1 || (own === 0 && part), `round ${round}: ${top} is gone, told ${own} times`);
    }
    for (const top of tops(now, old)) assert.ok(r.changes.some(c => c.after.some(p => `${p.folder}/`.startsWith(`${top}/`) || (c.moved && (p.folder === '(root)' || top.startsWith(`${p.folder}/`))))), `round ${round}: ${top} is new`);
  }
  assert.deepEqual([...kinds].sort(), ['addedassembled', 'addednew-files', 'merged', 'merged elsewhere', 'removeddeleted', 'renamed', 'renamed elsewhere', 'renamed stays', 'restructuredreplaced', 'split']);
});

test('the largest change comes first and the result does not depend on the order of the files', () => {
  const later = [...without('code/lib/theme'), ...files('apps/web/new', 9), ...files('tools/cli/new', 3)];
  const r = packageChanges(REPO, later, []);
  assert.deepEqual(r.changes.map(c => c.added + c.removed + c.moved), [9, 4, 3]);
  assert.deepEqual(packageChanges([...REPO].reverse(), [...later].reverse(), []), r);
});

test('a very large folder is compared in linear time', () => {
  const levels = ['x.ts', 'a/x.ts', 'a/b/x.ts', 'a/b/c/x.ts'], pages = folder => Array.from({ length: 40_000 }, (_, i) => `${folder}/p${i}/Page.ts`), before = [...levels, ...pages('a/b/c')];
  const started = Date.now();
  assert.deepEqual(told(packageChanges(before, [...before, 'a/b/c/New.ts'])), []);
  const apart = said(packageChanges(before, [...levels, ...pages('a/b/d')])); // a/b/c keeps a file, so each folder in it is gone by itself
  assert.deepEqual([apart.length, apart[0], apart[1]], [40_001, 'added >a/b/d new-files 0/40000/0', 'removed a/b/c/p0> deleted 0/0/1']);
  const partly = ['k', 'l', 'm'].map(n => `a/b/c/${n}.ts`), some = [...before, ...partly], went = same('a/b/c', 'a/b/d', [...partly, ...pages('a/b/c')]);
  const whole = said(packageChanges(some, [...levels, ...went.map(m => m.to)], went));
  assert.deepEqual([whole.length, whole[0]], [1, 'renamed a/b/c>a/b/d stays 40003/0/0']);
  assert.ok(Date.now() - started < 8_000, `${Date.now() - started} ms`);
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
