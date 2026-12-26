import test from 'node:test';
import assert from 'node:assert/strict';
import { packageEvidence, packageHolds, packageRows, packageRowSentence, packageSentence, parsePackageChanges } from '../src/features/package-changes.ts';
import { readBy } from '../src/features/extractor.ts';
import { setLanguage } from '../src/i18n/index.ts';
import { readFileSync } from 'node:fs';

const p = (folder, files = 3) => ({ folder, files });
const change = (kind, before, after, extra = {}) => ({ kind, before, after, moved: 0, added: 0, removed: 0, ...extra });

test('every kind of change is told in one sentence with the files behind it', async () => {
  const list = [
    change('added', [], [p('code/lib/csf')], { reason: 'new-files', added: 3 }), change('added', [], [p('n/w', 10)], { reason: 'assembled', moved: 1, added: 9 }), change('added', [], [p('n/w', 10)], { reason: 'assembled', moved: 9, added: 1 }), change('added', [], [p('n/w', 10)], { reason: 'assembled', moved: 10 }),
    change('removed', [p('code/lib/ui')], [], { reason: 'deleted', removed: 3 }), change('removed', [p('old/p', 10)], [], { reason: 'dissolved', moved: 2, removed: 8 }), change('removed', [p('old/p', 10)], [p('a/x'), p('b')], { reason: 'dissolved', moved: 4, removed: 6 }),
    change('renamed', [p('lib/ui')], [p('code/lib/ui')], { moved: 3 }), change('renamed', [p('src', 9)], [p('src/run', 2)], { moved: 4, folderStays: true }),
    change('merged', [p('a'), p('b')], [p('c')], { moved: 6 }), change('merged', [p('a')], [p('c', 9)], { moved: 3 }), change('merged', [p('a'), p('b')], [{ ...p('c'), isNew: true }], { moved: 5, elsewhere: 2 }), change('renamed', [p('a')], [{ ...p('c'), isNew: true }], { moved: 5, elsewhere: 1 }), change('renamed', [p('a')], [{ ...p('c'), isNew: true }], { moved: 5, folderStays: true }),
    change('split', [p('(root)')], ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map(x => p(x)), { moved: 21 }), change('split', [p('src/pay', 12)], [p('src/pay'), p('src/billing', 9)], { moved: 9 }), change('split', [p('src', 2)], [{ ...p('src/cli'), part: 1 }, { ...p('src/run'), part: 2, isNew: true }], { moved: 3, elsewhere: 1 }), change('split', [p('old', 52)], [{ ...p('src/cli', 9), part: 3 }, { ...p('src/run', 49), part: 49, isNew: true }], { moved: 52 }), change('split', [p('a', 20)], [p('a', 9), { ...p('b'), part: 7, isNew: true }, { ...p('c'), part: 4, isNew: true }], { moved: 11 }),
    change('restructured', [p('a', 12)], [p('a', 9)], { reason: 'replaced', moved: 9, added: 6 }), change('restructured', [p('(root)', 4)], [p('(root)', 4)], { reason: 'replaced', added: 3, removed: 3, direct: true }),
  ];
  await setLanguage('en');
  assert.deepEqual(list.map(packageSentence), [
    'code/lib/csf is new.', 'n/w is new; 1 of its files came from elsewhere.', 'n/w is new; 9 of its files came from elsewhere.', 'n/w was put together from files that were elsewhere.',
    'code/lib/ui is gone: its files were deleted.', 'old/p is gone: most of its files were deleted, 2 moved elsewhere.', 'old/p is gone: most of its files were deleted, others moved to a/x and b.',
    'lib/ui moved to code/lib/ui.', 'Files of src moved to src/run.', 'a and b were merged into c.', 'a was merged into c.', 'a and b were merged into c (new). Files that went elsewhere: 2.', 'a moved to c. Files that went elsewhere: 1.', 'Files of a moved to c (new).',
    'the root folder was split into a, b, c, d and 3 more.', 'src/billing was split off from src/pay.', 'The files of src are now in src/cli (1 file) and src/run (2 files). Files that went elsewhere: 1.', 'old was split into src/cli (3 files) and src/run (49 files).', 'b (7 files) and c (4 files) were split off from a.', 'At least half of the files in a were replaced.', 'At least half of the files directly in the root folder were replaced.',
  ]);
  assert.equal(packageEvidence(change('merged', [], [], { moved: 4, added: 2 })), '4 moved · 2 new');
  await setLanguage('vi');
  assert.deepEqual(list.map(packageSentence), [
    'code/lib/csf là thư mục mới.', 'n/w là thư mục mới; 1 tệp trong đó chuyển từ nơi khác đến.', 'n/w là thư mục mới; 9 tệp trong đó chuyển từ nơi khác đến.', 'n/w được gom từ các tệp vốn nằm ở nơi khác.',
    'code/lib/ui không còn: các tệp của nó đã bị xoá.', 'old/p không còn: phần lớn tệp của nó đã bị xoá, 2 tệp chuyển sang nơi khác.', 'old/p không còn: phần lớn tệp của nó đã bị xoá, số khác chuyển sang a/x và b.',
    'lib/ui chuyển thành code/lib/ui.', 'Có tệp của src chuyển sang src/run.', 'a và b được gộp vào c.', 'a được gộp vào c.', 'a và b được gộp vào c (mới). Số tệp chuyển sang nơi khác: 2.', 'a chuyển thành c. Số tệp chuyển sang nơi khác: 1.', 'Có tệp của a chuyển sang c (mới).',
    'thư mục gốc được tách thành a, b, c, d và 3 thư mục khác.', 'src/billing được tách ra từ src/pay.', 'Các tệp của src nay nằm trong src/cli (1 tệp) và src/run (2 tệp). Số tệp chuyển sang nơi khác: 1.', 'old được tách thành src/cli (3 tệp) và src/run (49 tệp).', 'b (7 tệp) và c (4 tệp) được tách ra từ a.', 'Ít nhất một nửa số tệp trong a đã được thay bằng tệp khác.', 'Ít nhất một nửa số tệp nằm ngay trong thư mục gốc đã được thay bằng tệp khác.',
  ]);
  assert.equal(packageEvidence(change('removed', [], [], { removed: 7 })), '7 tệp bị xoá');
  await setLanguage('en');
});

test('a folder told in one line names the largest folders in it', async () => {
  const side = { ...p('shop', 40), inside: [p('src/api', 20), p('src/web', 12)], insideTotal: 5 };
  await setLanguage('en');
  assert.equal(packageHolds(change('added', [], [side])), 'Folders in it: src/api (20), src/web (12), 3 more');
  assert.equal(packageHolds(change('removed', [{ ...side, insideTotal: 2 }], [])), 'Folders in it: src/api (20), src/web (12)');
  assert.equal(packageHolds(change('added', [], [p('shop')])), null);
  await setLanguage('vi');
  assert.equal(packageHolds(change('renamed', [p('a')], [side])), 'Các thư mục bên trong: src/api (20), src/web (12), 3 thư mục khác');
  await setLanguage('en');
  const read = parsePackageChanges({ changes: [change('added', [], [side]), change('added', [], [{ ...p('a'), inside: 'x' }]), change('added', [], [{ ...p('a'), inside: [p('b'), null, p('c')], insideTotal: 1 }])] }).changes.map(c => c.after[0]);
  assert.deepEqual(read, [side, p('a'), { ...p('a'), inside: [p('b'), p('c')], insideTotal: 2 }], 'never fewer than are named');
});

test('several changes inside one package are one row, and rows about one or two files come last', async () => {
  const web = 'packages/web/src', added = (folder, n, within) => change('added', [], [p(folder, n)], { reason: 'new-files', added: n, ...(within ? { within } : {}) });
  const list = [added('packages/cli', 9), added(`${web}/a`, 6, web), change('renamed', [p(`${web}/b`)], [p(`${web}/c`)], { moved: 5, within: web }), added(`${web}/d`, 1, web), added('lib/x', 4, 'lib'), added('docs', 2)];
  const rows = packageRows(list);
  assert.deepEqual(rows.map(r => [r.within, r.changes.length, r.moved, r.added, r.removed, r.small]), [[web, 3, 5, 7, 0, false], [undefined, 1, 0, 9, 0, false], ['lib', 1, 0, 4, 0, false], [undefined, 1, 0, 2, 0, true]]);
  await setLanguage('en');
  assert.deepEqual([packageRowSentence(rows[0]), packageEvidence(rows[0])], ['Inside packages/web/src: 2 added, 1 moved.', '5 moved · 7 new']);
  await setLanguage('vi');
  assert.equal(packageRowSentence(rows[0]), 'Bên trong packages/web/src: 2 thư mục mới, 1 lần chuyển chỗ.');
  await setLanguage('en');
  assert.deepEqual(packageRows([]), []);
  // The server counts a file that two lines tell once.
  const once = packageRows(list, [{ folder: web, moved: 3, added: 7, removed: 0 }, { folder: 'lib', moved: 9, added: 9, removed: 9 }]);
  assert.deepEqual(once.map(r => [r.within, r.moved, r.added]).slice(0, 3), [[web, 3, 7], [undefined, 0, 9], ['lib', 0, 4]], 'a row of one change keeps its own');
  assert.deepEqual(parsePackageChanges({ changes: [], inPackages: [{ folder: web, moved: 3, added: -7 }, null, { folder: 1 }] }).inPackages, [{ folder: web, moved: 3, added: 0, removed: 0 }]);
  assert.deepEqual(parsePackageChanges({ changes: [] }).inPackages, []);
  // The package comes from the answer of the server; anything but a name is none.
  assert.deepEqual(parsePackageChanges({ changes: [list[1], { ...list[1], within: 7 }, { ...list[1], within: '' }] }).changes.map(c => c.within), [web, undefined, undefined]);
});

test('only well-formed changes of the answer are shown, and an answer without a list is an error', () => {
  const r = parsePackageChanges({ depth: 3, packages: { before: 5, after: 6 }, moveSource: 'git', changes: [change('added', [], [p('a')]), change('kept', [p('a')], [p('a')]), null, { kind: 'removed', before: [{ folder: 1 }, p('b')], after: 'x', moved: -1 }] });
  assert.deepEqual(r.changes.map(c => [c.kind, c.before.length, c.after.length, c.moved]), [['added', 0, 1, 0], ['removed', 1, 0, 0]]);
  assert.equal(r.moveSource, 'git');
  assert.equal(parsePackageChanges({ changes: [] }).moveSource, 'names');
  assert.deepEqual([{ sameFiles: false }, { sameFiles: true, comparable: false }, undefined, null].map(extraction => parsePackageChanges({ changes: [], extraction }).sameFiles), [false, true, true, true]);
  assert.throws(() => parsePackageChanges(null), /invalid list/);
});

test('the warning about Kotlin files gives the older version as a possibility, not as the reason', () => {
  // The server sends sameFiles: false also when one version mined both revisions, and mining them again does not change that.
  const texts = [...readFileSync(new URL('../src/components/compare/PackageChangesPanel.tsx', import.meta.url), 'utf8').matchAll(/otherFiles: '([^']+)'/g)].map(m => m[1]);
  assert.equal(texts.length, 2);
  assert.match(texts[0], /may be in both revisions.* If one of the two was mined by an older version, mine it again\.$/);
  assert.match(texts[1], /có thể vốn có ở cả hai phiên bản.* Nếu một trong hai được mine bằng bản cũ, hãy mine lại phiên bản đó\.$/);
  for (const text of texts) assert.doesNotMatch(text, /because|different versions|vì |khác nhau/);
});

test('two names of the same extractor version are not told as different ones', () => {
  assert.equal(readBy('no-package-links'), readBy('package-links'));
  assert.notEqual(readBy(undefined), readBy('package-links'));
  assert.notEqual(readBy('java-types'), readBy('no-package-links'));
});
