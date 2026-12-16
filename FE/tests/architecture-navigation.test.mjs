import test from 'node:test';
import assert from 'node:assert/strict';
const { CLASS_NODE_LIMIT, detailScene, folderGroups, searchOptions, matchesSearch, sourceUrl } = await import('../src/features/architecture/navigation.ts');

function bigView(n) {
  const classes = Array.from({ length: n }, (_, i) => ({ id: `k${i}`, name: `K${i}`, componentId: 'c', path: `src/app/${i % 2 ? 'web' : 'core'}/f${i}.ts` }));
  return {
    schemaVersion: 1, projectId: 'p', snapshotId: 's', title: '', generator: 'folder', unit: 'file',
    components: [{ id: 'c', name: 'app', role: 'service', label: 'FACT', description: '', memberIds: classes.map(c => c.id) }],
    edges: [], classes,
    classEdges: [{ source: 'k1', target: 'k0', kind: 'imports', path: 'src/app/web/f1.ts' }, { source: 'k3', target: 'k2', kind: 'imports', path: 'src/app/web/f3.ts' }],
  };
}

test('design 07 §3: up to the limit every class can be drawn as it is ("Show all files", Q-26)', () => {
  const scene = detailScene(bigView(CLASS_NODE_LIMIT), 'c', null, { allFiles: true });
  assert.equal(scene.folded, false);
  assert.equal(scene.nodes.length, CLASS_NODE_LIMIT);
  const opened = detailScene(bigView(CLASS_NODE_LIMIT), 'c', null);
  assert.equal(opened.folded, true, 'it opens folded');
  assert.equal(opened.canUnfold, true);
});

test('design 07 §3: above the limit the files fold into folders, edges add up, and one folder opens', () => {
  const view = bigView(CLASS_NODE_LIMIT + 2);
  const folded = detailScene(view, 'c', null);
  assert.equal(folded.folded, true);
  assert.deepEqual(folded.nodes.map(n => [n.id, n.kind]), [['folder:src/app/core', 'folder'], ['folder:src/app/web', 'folder']]);
  assert.deepEqual(folded.edges.map(e => [e.id, e.weight]), [['folder:src/app/web->folder:src/app/core', 2]]);
  const open = detailScene(view, 'c', 'src/app/web');
  assert.equal(open.nodes.filter(n => n.kind === 'class').length, (CLASS_NODE_LIMIT + 2) / 2);
  assert.ok(open.nodes.some(n => n.id === 'folder:src/app/core' && n.kind === 'neighbour'));
  assert.ok(open.edges.some(e => e.source === 'k1' && e.target === 'folder:src/app/core'));
});

test('folderGroups goes one level deeper until the files split', () => {
  const g = folderGroups(['a/b/x/1.ts', 'a/b/y/2.ts', 'a/b/y/z/3.ts']);
  assert.deepEqual([...g.values()], ['a/b/x', 'a/b/y', 'a/b/y']);
});

test('search finds a node by a file path inside it, not only by its name', () => {
  const view = bigView(4);
  const options = searchOptions({ mode: 'components', nodes: [{ id: 'c', title: 'app' }], edges: [] }, view);
  assert.ok(matchesSearch('web/f1', options[0]));
  assert.ok(matchesSearch('APP', options[0]));
  assert.ok(!matchesSearch('billing', options[0]));
});

test('sourceUrl links GitHub, GitLab and Bitbucket files at a commit, and nothing else', () => {
  const hash = 'abcdef1234567';
  assert.equal(sourceUrl('https://github.com/org/repo.git', hash, 'src/a b.ts', 12), 'https://github.com/org/repo/blob/abcdef1234567/src/a%20b.ts#L12');
  assert.equal(sourceUrl('git@gitlab.com:group/sub/repo.git', hash, 'x.ts'), 'https://gitlab.com/group/sub/repo/-/blob/abcdef1234567/x.ts');
  assert.equal(sourceUrl('https://bitbucket.org/t/r', hash, 'x.ts', 3), 'https://bitbucket.org/t/r/src/abcdef1234567/x.ts#lines-3');
  assert.equal(sourceUrl('https://git.example.com/t/r', hash, 'x.ts'), null);
  assert.equal(sourceUrl('https://github.com/org/repo', 'main;rm', 'x.ts'), null);
  assert.equal(sourceUrl('https://github.com/org', hash, 'x.ts'), null);
});
