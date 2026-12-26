import test from 'node:test';
import assert from 'node:assert/strict';
import { packageEvidence, packageSentence, parsePackageChanges } from '../src/features/package-changes.ts';
import { readBy } from '../src/features/extractor.ts';
import { setLanguage } from '../src/i18n/index.ts';

const p = (folder, files = 3) => ({ folder, files });
const change = (kind, before, after, extra = {}) => ({ kind, before, after, moved: 0, added: 0, removed: 0, ...extra });

test('every kind of package change is told in one sentence with the files behind it', async () => {
  await setLanguage('en');
  const told = c => packageSentence(c);
  assert.equal(told(change('added', [], [p('code/lib/csf')], { reason: 'new-files' })), 'code/lib/csf is new.');
  assert.equal(told(change('removed', [p('code/lib/ui')], [], { reason: 'deleted' })), 'code/lib/ui is gone: its files were deleted.');
  assert.equal(told(change('removed', [p('code/lib/ui')], [], { reason: 'dissolved' })), 'code/lib/ui is gone: its files went to several other places.');
  assert.equal(told(change('renamed', [p('lib/ui')], [p('code/lib/ui')])), 'lib/ui moved to code/lib/ui.');
  assert.equal(told(change('merged', [p('a'), p('b')], [p('c')])), 'a and b were merged into c.');
  assert.equal(told(change('split', [p('(root)')], ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map(x => p(x)))), 'the root folder was split into a, b, c, d and 3 more.');
  assert.equal(packageEvidence(change('merged', [], [], { moved: 4, added: 2 })), '4 moved · 2 new');
  await setLanguage('vi');
  assert.equal(told(change('renamed', [p('lib/ui')], [p('code/lib/ui')])), 'lib/ui chuyển thành code/lib/ui.');
  assert.equal(packageEvidence(change('removed', [], [], { removed: 7 })), '7 tệp bị xoá');
  await setLanguage('en');
});

test('only well-formed changes of the answer are shown, and an answer without a list is an error', () => {
  const r = parsePackageChanges({ depth: 3, packages: { before: 5, after: 6 }, moveSource: 'git', changes: [change('added', [], [p('a')]), change('kept', [p('a')], [p('a')]), null, { kind: 'removed', before: [{ folder: 1 }, p('b')], after: 'x', moved: -1 }] });
  assert.deepEqual(r.changes.map(c => [c.kind, c.before.length, c.after.length, c.moved]), [['added', 0, 1, 0], ['removed', 1, 0, 0]]);
  assert.equal(r.moveSource, 'git');
  assert.equal(parsePackageChanges({ changes: [] }).moveSource, 'names');
  assert.throws(() => parsePackageChanges(null), /invalid list/);
});

test('two names of the same extractor version are not told as different ones', () => {
  assert.equal(readBy('no-package-links'), readBy('package-links'));
  assert.notEqual(readBy(undefined), readBy('package-links'));
  assert.notEqual(readBy('java-types'), readBy('no-package-links'));
});
