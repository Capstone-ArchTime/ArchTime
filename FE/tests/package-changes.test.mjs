import test from 'node:test';
import assert from 'node:assert/strict';
import { packageEvidence, packageSentence, parsePackageChanges } from '../src/features/package-changes.ts';
import { readBy } from '../src/features/extractor.ts';
import { setLanguage } from '../src/i18n/index.ts';
import { readFileSync } from 'node:fs';

const p = (folder, files = 3) => ({ folder, files });
const change = (kind, before, after, extra = {}) => ({ kind, before, after, moved: 0, added: 0, removed: 0, ...extra });

test('every kind of package change is told in one sentence with the files behind it', async () => {
  await setLanguage('en');
  const told = c => packageSentence(c);
  assert.equal(told(change('added', [], [p('code/lib/csf')], { reason: 'new-files' })), 'code/lib/csf is new.');
  assert.equal(told(change('removed', [p('code/lib/ui')], [], { reason: 'deleted' })), 'code/lib/ui is gone: its files were deleted.');
  assert.equal(told(change('removed', [p('code/lib/ui')], [], { reason: 'dissolved', moved: 3 })), 'code/lib/ui is gone: its files went to several other places.');
  assert.equal(told(change('renamed', [p('lib/ui')], [p('code/lib/ui')])), 'lib/ui moved to code/lib/ui.');
  assert.equal(told(change('merged', [p('a'), p('b')], [p('c')])), 'a and b were merged into c.');
  assert.equal(told(change('split', [p('(root)')], ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map(x => p(x)))), 'the root folder was split into a, b, c, d and 3 more.');
  assert.equal(packageEvidence(change('merged', [], [], { moved: 4, added: 2 })), '4 moved · 2 new');
  await setLanguage('vi');
  assert.equal(told(change('renamed', [p('lib/ui')], [p('code/lib/ui')])), 'lib/ui chuyển thành code/lib/ui.');
  assert.equal(packageEvidence(change('removed', [], [], { removed: 7 })), '7 tệp bị xoá');
  await setLanguage('en');
});

test('a folder that both revisions have is not told as new or gone', async () => {
  const stays = { folderStays: true };
  const added = change('added', [], [p('src', 1)], { reason: 'new-files', added: 1, ...stays }), gone = change('removed', [p('(root)', 1)], [], { reason: 'deleted', removed: 1, ...stays });
  const away = change('renamed', [p('src', 2)], [p('src/run', 2)], { moved: 2, ...stays }), other = change('restructured', [p('a', 12)], [p('a', 9)], { reason: 'replaced', moved: 9, added: 6 });
  await setLanguage('en');
  assert.deepEqual([added, gone, away, other].map(packageSentence), [
    'src now has source files directly in it.', 'the root folder no longer has source files directly in it.', 'Files of src moved to src/run.', 'At least half of the files in a were replaced.',
  ]);
  await setLanguage('vi');
  assert.deepEqual([added, gone, away, other].map(packageSentence), [
    'src nay có tệp mã nguồn nằm ngay trong đó.', 'thư mục gốc không còn tệp mã nguồn nào nằm ngay trong đó.', 'Các tệp của src chuyển sang src/run.', 'Ít nhất một nửa số tệp trong a đã được thay bằng tệp khác.',
  ]);
  await setLanguage('en');
  // The answer keeps the flags; anything but true is none.
  assert.deepEqual(parsePackageChanges({ changes: [added, { ...added, folderStays: 'x' }, { ...away, mostDeleted: true }, { ...away, mostDeleted: 1 }] }).changes.map(packageSentence),
    ['src now has source files directly in it.', 'src is new.', 'Files of src are now in src/run; more of them were deleted than moved there.', 'Files of src moved to src/run.']);
});

test('a folder that is still there is not told as merged or split away', async () => {
  const stays = { folderStays: true, moved: 6 };
  const list = [
    change('merged', [p('(root)', 3), p('scripts', 3)], [p('scripts', 6)], stays), change('split', [p('src', 6)], [p('src/cli'), p('src/run')], stays),
    change('split', [p('src/pay', 12)], [p('src/billing', 9), p('src/pay')], { moved: 9 }), change('renamed', [p('cart', 4), p('shop', 4)], [p('services/x/src', 8)], { moved: 8 }),
    change('restructured', [p('a', 12), p('b', 1)], [p('a', 7), p('b', 6)], { moved: 5 }), change('restructured', [p('a', 12), p('b', 1)], [p('a', 7), p('c', 6)], { moved: 5 }),
  ];
  await setLanguage('en');
  assert.deepEqual(list.map(packageSentence), [
    'Files of the root folder are now in scripts.', 'Files of src are now in src/cli and src/run.', 'src/pay was split into src/billing and src/pay.', 'Files of cart and shop moved to services/x/src.',
    'Files were moved between a and b.', 'Files of a and b were spread over a and c.',
  ]);
  await setLanguage('vi');
  assert.deepEqual(list.map(packageSentence), [
    'Các tệp của thư mục gốc nay nằm trong scripts.', 'Các tệp của src nay nằm trong src/cli và src/run.', 'src/pay được tách thành src/billing và src/pay.', 'Các tệp của cart và shop chuyển sang services/x/src.',
    'Có tệp được chuyển giữa a và b.', 'Các tệp của a và b được chia lại cho a và c.',
  ]);
  await setLanguage('en');
});

test('files that are mostly new or deleted are not told as moved', async () => {
  const from = change('added', [], [p('n/w', 10)], { reason: 'assembled', moved: 1, added: 9 }), to = change('removed', [p('old/p', 10)], [], { reason: 'dissolved', moved: 2, removed: 8 });
  const into = change('merged', [p('a/x', 10), p('old/p', 10)], [p('a/x', 11)], { moved: 1, removed: 9, mostDeleted: true }), away = change('renamed', [p('old/p', 10)], [p('new/q', 1)], { moved: 1, removed: 9, mostDeleted: true });
  await setLanguage('en');
  assert.deepEqual([from, to, into, away].map(packageSentence), [
    'n/w is new; 1 of its files came from elsewhere.', 'old/p is gone: at least half of its files were deleted, 2 moved elsewhere.',
    'Files of old/p are now in a/x; more of them were deleted than moved there.', 'Files of old/p are now in new/q; more of them were deleted than moved there.',
  ]);
  await setLanguage('vi');
  assert.deepEqual([from, to, into, away].map(packageSentence), [
    'n/w là package mới; 1 tệp trong đó chuyển từ nơi khác đến.', 'old/p không còn: ít nhất một nửa số tệp của nó đã bị xoá, 2 tệp chuyển sang nơi khác.',
    'Các tệp của old/p nay nằm trong a/x; trong đó số tệp bị xoá nhiều hơn số tệp chuyển đến đó.', 'Các tệp của old/p nay nằm trong new/q; trong đó số tệp bị xoá nhiều hơn số tệp chuyển đến đó.',
  ]);
  await setLanguage('en');
  assert.equal(packageSentence({ ...from, moved: 9, added: 1 }), 'n/w was put together from files that were elsewhere.');
  assert.equal(packageSentence({ ...to, moved: 8, removed: 2 }), 'old/p is gone: its files went to several other places.');
  // Half of a package of two files: one went to one place, and one of the files there is new.
  assert.equal(packageSentence({ ...to, moved: 1, removed: 1 }), 'old/p is gone: at least half of its files were deleted, 1 moved elsewhere.');
  assert.equal(packageSentence({ ...from, moved: 1, added: 1 }), 'n/w is new; 1 of its files came from elsewhere.');
  // The large package that took everything lost files of its own.
  assert.equal(packageSentence(change('merged', [p('src/api', 60), p('src/old', 5)], [p('src/api', 59)], { moved: 5, removed: 6 })), 'src/api and src/old were merged into src/api.');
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
