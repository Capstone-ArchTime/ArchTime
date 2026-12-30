import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_MATERIAL_BYTES, checkFile, fileSize, linkType, materialHost, materialPayload, safeMaterialUrl, taskKeys, tasksOfStep } from '../src/features/learning-materials.ts';

test('only plain https links are opened, and the page can name the site', () => {
  assert.equal(safeMaterialUrl(' https://docs.example.com/a.pdf '), 'https://docs.example.com/a.pdf');
  assert.equal(materialHost('https://docs.example.com/a.pdf?x=1'), 'docs.example.com');
  for (const bad of ['http://example.com/a.pdf', 'javascript:alert(1)', 'data:text/html,x', 'https://u:p@example.com/', 'https://localhost/a', '//example.com/a', 'a.pdf', '', null, `https://example.com/${'a'.repeat(2000)}`]) {
    assert.equal(safeMaterialUrl(bad), null, String(bad).slice(0, 40));
  }
});

test('the type of a link comes from its path, never from its query', () => {
  assert.equal(linkType('https://example.com/Slides.PPTX'), 'pptx');
  assert.equal(linkType('https://example.com/view?file=a.pdf'), 'link');
  assert.equal(linkType('https://example.com/constructor.constructor'), 'link');
});

test('a file is refused by type, when empty and when too large', () => {
  assert.match(checkFile({ name: 'a.docx', size: 10 }).mime, /wordprocessingml/);
  assert.deepEqual(checkFile({ name: 'a.exe', size: 10 }), { problem: 'type' });
  assert.deepEqual(checkFile({ name: 'pdf', size: 10 }), { problem: 'type' });
  assert.deepEqual(checkFile({ name: 'a.pdf', size: 0 }), { problem: 'empty' });
  assert.equal('mime' in checkFile({ name: 'a.pdf', size: MAX_MATERIAL_BYTES }), true);
  assert.deepEqual(checkFile({ name: 'a.pdf', size: MAX_MATERIAL_BYTES + 1 }), { problem: 'size' });
});

test('a step sends only what its source uses; a link without a name is named after its site', () => {
  assert.deepEqual(materialPayload({ source: 'link', url: 'https://example.com/a.pdf', name: ' ', type: 'link', fileId: 'x' }), { source: 'link', url: 'https://example.com/a.pdf', name: 'example.com', type: 'pdf' });
  assert.deepEqual(materialPayload({ source: 'upload', fileId: 'f1', name: 'a.pdf', type: 'pdf', size: 5, url: 'x' }), { source: 'upload', fileId: 'f1', name: 'a.pdf', type: 'pdf', size: 5 });
});

test('Jira keys are read from a commit message, each once', () => {
  assert.deepEqual(taskKeys('feat(KAN-12): split billing, KAN-12 and SHOP-3; utf-8, UTF-0'), ['KAN-12', 'SHOP-3']);
  assert.deepEqual(taskKeys(undefined), []);
});

test('sizes read in KB and MB', () => { assert.deepEqual([undefined, 200, 45_300, 2_340_000].map(fileSize), ['', '1 KB', '45 KB', '2.3 MB']); });

test('a step links to the tasks of the workspace it names or whose commit it is about, and to no other', () => {
  const task = (key, commits = [], removed = false) => ({ key, removed, commits });
  const board = [task('T47', [{ hash: '141d377', fullHash: '141d377' + 'a'.repeat(33) }]), task('T4'), task('KAN-1'), task('KAN-12'), task('T48', [], true)];
  assert.deepEqual(tasksOfStep(board, ['Before task T47.', 'and KAN-12, not T48']), ['T47', 'KAN-12']);
  assert.deepEqual(tasksOfStep(board, ['XT47 T470 KAN-123'], 'feat: nothing'), []);
  assert.deepEqual(tasksOfStep(board, ['The commit'], 'feat: bill', '141d377' + 'a'.repeat(33)), ['T47']);
  assert.deepEqual(tasksOfStep(board, ['x'], 'feat: bill', '1'), [], 'too short a hash proves nothing');
  assert.deepEqual(tasksOfStep(null, ['KAN-9'], 'KAN-12: split'), ['KAN-12'], 'without the board, only what the commit message names');
});
