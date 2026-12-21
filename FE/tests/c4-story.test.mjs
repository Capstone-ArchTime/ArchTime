// Feature Journey told as a story: scenes made only of the journey's own steps (grouped, never invented, uncertainty
// kept at the scene it bears on), and a feature catalog named from the evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildScenes, codeTitle, conditionNote, featureCatalog, featureMatches, featureSuffixes, humanize, lanesOf, outlineOf, resourceOf, rowsShown, sceneBranches, sceneOfStep, searchFeatures, stepRole, suggestFeatures, verbOf } from '../src/features/c4/story.ts';
import { conclusionFor, noteFor, sectionFeature } from '../src/features/c4/journey-notes.ts';
import { backWalk, branchWalk, startWalk, stepWalk } from '../src/features/c4/journey-walk.ts';

const N = (id, kind, extra = {}) => ({ id, kind, name: id, basis: 'FACT', ...extra });
const E = (source, target, kind = 'METHOD_CALL', extra = {}) => ({ id: `${source}>${target}`, source, target, kind, basis: 'FACT', count: 1, timing: 'await', ...extra });
/** A journey's steps from a list of [node, edge kind, edge extra]. */
const walk = (...items) => items.map(([node, kind, extra], i) => ({ node, via: i ? E(items[i - 1][0].id, node.id, kind, extra) : undefined, branches: [] }));

// The "open Architecture workspace" way, as the analysis of ArchTime returns it (names shortened).
const startHere = walk(
  [N('ui-0', 'screen', { name: 'ArchitectureWorkspace' })],
  [N('ui-1', 'action', { name: 'ArchitectureWorkspace · useEffect', basis: 'INFERENCE' }), 'UI_EVENT', { basis: 'INFERENCE' }],
  [N('ui-2', 'function', { name: 'useEffect' }), 'FUNCTION_CALL'],
  [N('ui-3', 'function', { name: 'getOnboardingGuide' }), 'FUNCTION_CALL'],
  [N('ui-4', 'function', { name: 'apiRequest' }), 'FUNCTION_CALL'],
  [N('entry', 'endpoint'), 'HTTP_MATCH', { basis: 'INFERENCE' }],
  [N('h', 'handler', { name: '(inline handler)', file: 'BE/src/presentation/OnboardingController.ts' }), 'ROUTE_HANDLER', { timing: 'sync' }],
  [N('uc', 'method', { name: 'OnboardingGuideUseCase.get', role: 'use-case' }), 'METHOD_CALL'],
  [N('anon', 'function', { name: '(anonymous)', role: 'controller', basis: 'INFERENCE', file: 'BE/src/presentation/OnboardingController.ts' }), 'METHOD_CALL', { basis: 'INFERENCE', timing: 'sync' }],
  [N('svc', 'method', { name: 'OnboardingGuideService.get', role: 'service' }), 'METHOD_CALL'],
  [N('AM', 'model', { name: 'ArchitectureMapping', basis: 'INFERENCE' }), 'DATABASE_READ', { basis: 'INFERENCE' }],
);

test('Story: the Start here way is nine scenes, each made of the steps it shows, in the journey order', () => {
  const scenes = buildScenes(startHere);
  assert.deepEqual(scenes.map(s => s.role), ['screen', 'trigger', 'client', 'request', 'handler', 'use-case', 'callback', 'service', 'data']);
  // Every step is in exactly one scene, in order: nothing dropped, nothing added.
  assert.deepEqual(scenes.flatMap(s => s.steps.map(x => x.node.id)), startHere.map(x => x.node.id));
  assert.deepEqual(scenes.map(s => [s.first, s.last]), [[0, 0], [1, 1], [2, 4], [5, 5], [6, 6], [7, 7], [8, 8], [9, 9], [10, 10]]);
  assert.deepEqual(lanesOf(scenes), ['web', 'server', 'data']);
  assert.deepEqual(scenes.map(s => s.lane), ['web', 'web', 'web', 'server', 'server', 'server', 'server', 'server', 'data']);
});

test('Story: the uncertainty stays at the scene it bears on', () => {
  const scenes = buildScenes(startHere);
  const at = role => scenes.find(s => s.role === role);
  assert.deepEqual(at('request').doubts, ['http-unverified']);
  assert.equal(at('request').basis, 'INFERENCE');
  assert.deepEqual(at('callback').doubts, ['call-inferred', 'node-inferred']);
  assert.deepEqual(at('data').doubts, ['call-inferred', 'node-inferred']);
  assert.deepEqual(at('handler').doubts, []);
  assert.equal(at('handler').basis, 'FACT');
  assert.deepEqual(at('use-case').doubts, []);
  // A UI event the screen analysis inferred is said once, as the box's basis, not as a doubtful call.
  assert.deepEqual(at('trigger').doubts, ['node-inferred']);
});

test('Story: a manual choice among candidates, an unresolved call, a fire-and-forget and a cut are each said', () => {
  const s = buildScenes(walk(
    [N('ui-4', 'function')],
    [N('entry', 'endpoint'), 'HTTP_MATCH', { basis: 'AMBIGUOUS' }],
    [N('h', 'handler'), 'ROUTE_HANDLER'],
    [N('x', 'unresolved', { basis: 'UNKNOWN' }), 'METHOD_CALL', { basis: 'UNKNOWN' }],
  ));
  assert.deepEqual(s[1].doubts, ['http-candidate']);
  assert.deepEqual(s[3].doubts, ['node-ambiguous', 'call-unknown']);
  const t = buildScenes(walk([N('a', 'method', { role: 'service' })], [N('job', 'method', { role: 'service', truncated: true }), 'METHOD_CALL', { timing: 'fire-and-forget' }]));
  assert.equal(t.length, 1, 'two service calls in a row are one scene');
  assert.deepEqual(t[0].doubts, ['cut', 'async']);
});

test('Story: grouping keeps at most three steps of one kind, and never groups a request, a read or a callback', () => {
  const many = walk(...['a', 'b', 'c', 'd', 'e'].map((id, i) => [N(id, 'method', { role: 'service' }), i ? 'METHOD_CALL' : undefined]));
  assert.deepEqual(buildScenes(many).map(s => s.steps.length), [3, 2]);
  const reads = walk([N('m1', 'model')], [N('m2', 'model'), 'DATABASE_READ'], [N('cb1', 'function', { name: '(anonymous)' }), 'FUNCTION_CALL'], [N('cb2', 'function', { name: '(anonymous)' }), 'FUNCTION_CALL']);
  assert.deepEqual(buildScenes(reads).map(s => s.steps.length), [1, 1, 1, 1]);
});

test('Story: a step finds its scene, and a role comes from the kind before the folder', () => {
  const scenes = buildScenes(startHere);
  assert.equal(sceneOfStep(scenes, 3), 2);
  assert.equal(sceneOfStep(scenes, 10), 8);
  assert.equal(sceneOfStep(scenes, 99), 0, 'out of range falls back to the start');
  assert.equal(stepRole({ node: N('x', 'method', { role: 'repository' }) }), 'service');
  assert.equal(stepRole({ node: N('x', 'method', { role: 'util' }) }), 'code');
  assert.equal(stepRole({ node: N('x', 'function', { basis: 'AMBIGUOUS' }) }), 'unresolved');
  assert.equal(stepRole({ node: N('x', 'function'), via: E('a', 'x', 'FUNCTION_CALL', { timing: 'callback' }) }), 'callback');
  assert.equal(stepRole({ node: N('x', 'datastore') }), 'data');
  assert.equal(stepRole({ node: N('x', 'boundary') }), 'async');
});

test('Story: names are shown from the code, never rewritten', () => {
  assert.deepEqual(codeTitle('OnboardingGuideUseCase.get'), { title: 'OnboardingGuideUseCase', member: 'get' });
  assert.deepEqual(codeTitle('(anonymous)', 'BE/src/presentation/OnboardingController.ts'), { title: 'OnboardingController' });
  assert.deepEqual(codeTitle('projectRoleMiddleware("read")'), { title: 'projectRoleMiddleware("read")' });
  assert.equal(humanize('ArchitectureWorkspace'), 'Architecture workspace');
  assert.equal(humanize('AIUsage'), 'Ai usage');
  assert.equal(resourceOf('/api/projects/:id/onboarding/guide'), 'onboarding guide');
  assert.equal(resourceOf('/api/v1/users/{id}'), 'users');
  assert.deepEqual(['GET', 'post', 'PATCH', 'DELETE', 'OPTIONS'].map(verbOf), ['load', 'send', 'update', 'delete', 'call']);
});

// Two screens: the workspace with its own effect and a layout bell every page holds; a page with only the bell.
const action = (id, name, kind, file, line, calls, labelSource = 'symbol') => ({ id, name, event: name, kind, labelSource, file, line, calls });
const call = (id, status, entry, agreement = 'unverified') => ({ id, status, method: 'GET', endpoint: '/x', target: entry && { container: 'api', entry }, agreement, choices: [], steps: [] });
const bell = n => action(`bell${n}`, 'onClick', 'action', 'FE/src/layout/Bell.tsx', 12, [call(`b${n}`, 'unique', 'notifications')]);
const views = [{
  containerId: 'web', screens: [
    { id: 's1', name: 'ArchitectureWorkspace', path: '/workspace/:id', actions: [
      action('a1', 'useEffect', 'effect', 'FE/src/components/onboarding/WhereToStart.tsx', 53, [call('c1', 'unique', 'guide'), call('c2', 'ambiguous', undefined)]),
      action('a2', 'Mine', 'action', 'FE/src/pages/Workspace.tsx', 80, [call('c3', 'order', 'mine', 'agrees')], 'text'),
      bell(1)] },
    ...[2, 3, 4, 5].map(n => ({ id: `s${n}`, name: `Page${n}`, path: `/p${n}`, actions: [bell(n)] })),
  ],
}];
const apis = [{ container: 'api', entries: [
  { id: 'guide', method: 'GET', path: '/api/projects/:id/onboarding/guide', componentName: 'Onboarding' },
  { id: 'mine', method: 'POST', path: '/api/projects/:id/mine' },
  { id: 'notifications', method: 'GET', path: '/api/notifications' },
  { id: 'health', method: 'GET', path: '/health' },
] }];

test('Catalog: only matched calls are offered from a screen; every other endpoint stays on its own', () => {
  const all = featureCatalog(views, apis);
  assert.deepEqual(all.filter(f => f.from === 'screen').map(f => f.id).slice(0, 2), ['s:s1:a1:c1', 's:s1:a2:c3']);
  assert.ok(!all.some(f => f.call?.id === 'c2'), 'an ambiguous call is not offered as a feature');
  assert.deepEqual(all.filter(f => f.from === 'endpoint').map(f => f.entry.id), ['health']);
  const guide = all[0];
  assert.equal(guide.trigger, 'open');
  assert.equal(guide.resource, 'onboarding guide');
  assert.equal(guide.entry.path, '/api/projects/:id/onboarding/guide');
  assert.equal(guide.site, 'WhereToStart');
  assert.equal(all.find(f => f.action?.id === 'bell1').shared, 5, 'the bell is the same site on five screens');
});

test('Catalog: suggestions are each page’s own requests, the opening first; the shared layout is left out', () => {
  const picks = suggestFeatures(featureCatalog(views, apis), 6);
  assert.deepEqual(picks.map(f => f.id), ['s:s1:a1:c1', 'e:api:health']);
  // Without screens, endpoints by their path.
  assert.deepEqual(suggestFeatures(featureCatalog([], apis), 2).map(f => f.entry.path), ['/health', '/api/notifications']);
});

test('Catalog: a search matches the screen, the file of the action, the request and the words of the question', () => {
  const guide = featureCatalog(views, apis)[0];
  assert.ok(featureMatches(guide, 'where to start', ''));
  assert.ok(featureMatches(guide, 'onboarding GET', ''));
  assert.ok(featureMatches(guide, 'workspace', ''));
  assert.ok(featureMatches(guide, 'mở', 'Điều gì xảy ra khi bạn mở Architecture workspace'));
  assert.ok(!featureMatches(guide, 'billing', ''));
});

test('Story: a call the reader chose starts a scene of its own, named after it', () => {
  const way = walk([N('h', 'handler')], [N('uc.get', 'method', { name: 'UseCase.get', role: 'use-case' }), 'METHOD_CALL'], [N('uc.parse', 'method', { name: 'UseCase.parse', role: 'use-case' }), 'METHOD_CALL']);
  assert.deepEqual(buildScenes(way).map(s => s.steps.length), [1, 2], 'without a choice, two use-case calls are one scene');
  const chosen = buildScenes(way, [2]);
  assert.deepEqual(chosen.map(s => s.steps.map(x => x.node.name)), [['h'], ['UseCase.get'], ['UseCase.parse']]);
  assert.equal(sceneOfStep(chosen, 2), 2);
});

test('Outline: the calls of the last box that makes several, by line, the one on the way marked (a general example)', () => {
  const svc = N('svc', 'method', { name: 'Svc.run', role: 'service', file: 'src/Svc.ts' });
  const at = line => ({ at: { file: 'src/Svc.ts', line } });
  const flow = {
    nodes: [N('entry', 'endpoint'), svc, N('load', 'method', { name: 'Svc.load' }), N('Item', 'model'), N('sum', 'function'), N('store', 'datastore'), N('auth', 'middleware')],
    edges: [E('entry', 'auth', 'MIDDLEWARE'), E('entry', 'svc', 'ROUTE_HANDLER'),
      E('svc', 'sum', 'FUNCTION_CALL', at(30)), E('svc', 'Item', 'DATABASE_READ', at(20)), E('svc', 'load', 'METHOD_CALL', at(10)), E('Item', 'store', 'DATABASE_ACCESS')],
  };
  const steps = walk([flow.nodes[0]], [svc, 'ROUTE_HANDLER'], [flow.nodes[3], 'DATABASE_READ', at(20)]);
  const o = outlineOf(flow, steps);
  assert.equal(o.at, 1, 'the model makes one access only; the service is the box that does the work');
  assert.deepEqual(o.calls.map(c => [c.node.id, c.edge.at.line, c.onWay]), [['load', 10, false], ['Item', 20, true], ['sum', 30, false]]);
  // The calls are the flow's own edges: nothing added, middleware left out.
  assert.ok(o.calls.every(c => flow.edges.includes(c.edge)));
  assert.equal(outlineOf({ nodes: flow.nodes, edges: [E('entry', 'svc', 'ROUTE_HANDLER')] }, steps.slice(0, 2)), undefined);
});

// OnboardingGuideService.get at snapshot 7d3619a: lines 181–183 are `mapped.length ? mapped : folderMapping(files,
// folderDepthFor(files))`, so folderMapping and folderDepthFor sit after the colon (they run when nothing is mapped).
const guideFlow = (version, elseSide) => {
  const at = line => ({ at: { file: 'BE/src/infrastructure/services/OnboardingGuideService.ts', line } });
  const svc = N('svc', 'method', { name: 'OnboardingGuideService.get', role: 'service' });
  return {
    flowVersion: version, entry: { method: 'GET', path: '/api/projects/:id/onboarding/guide' },
    nodes: [N('entry', 'endpoint'), svc, N('files', 'method', { name: 'OnboardingGuideService.snapshotFiles' }), N('AM', 'model', { name: 'ArchitectureMapping' }),
      N('fm', 'function', { name: 'folderMapping' }), N('fd', 'function', { name: 'folderDepthFor' }), N('deps', 'function', { name: 'componentDependencies' }),
      N('hot', 'method', { name: 'OnboardingGuideService.hotspotsFor' }), N('order', 'function', { name: 'readingOrder' })],
    edges: [E('entry', 'svc', 'ROUTE_HANDLER'), E('svc', 'files', 'METHOD_CALL', at(173)), E('svc', 'AM', 'DATABASE_READ', at(175)),
      E('svc', 'fm', 'FUNCTION_CALL', { ...at(183), condition: elseSide }), E('svc', 'fd', 'FUNCTION_CALL', { ...at(183), condition: elseSide }),
      E('svc', 'deps', 'FUNCTION_CALL', at(185)), E('svc', 'hot', 'METHOD_CALL', at(188)), E('svc', 'order', 'FUNCTION_CALL', at(195))],
  };
};

test('Outline: the real case at line 183 keeps the side of the ?: it is on, and never guesses it', () => {
  const now = guideFlow('flow-v0.4', 'mapped.length ? … :');
  const steps = walk([now.nodes[0]], [now.nodes[1], 'ROUTE_HANDLER'], [now.nodes[3], 'DATABASE_READ', { at: { line: 175 } }]);
  const o = outlineOf(now, steps);
  assert.deepEqual(o.calls.map(c => c.edge.at.line), [173, 175, 183, 183, 185, 188, 195]);
  const sides = o.calls.filter(c => c.edge.condition).map(c => conditionNote(c.edge.condition, now.flowVersion));
  assert.deepEqual(sides.map(x => [x.kind, x.test]), [['unless', 'mapped.length'], ['unless', 'mapped.length']], 'after the colon: when the test does not hold');
  // An older analysis wrote both sides as "c ?": the side is unknown there, whatever the functions are called.
  assert.equal(conditionNote('mapped.length ?', 'flow-v0.3').kind, 'unknown');
  assert.equal(conditionNote('mapped.length ?').kind, 'unknown');
});

test('Conditions: both sides of ?:, if/else, && and || say when the call runs; anything else is "conditional"', () => {
  assert.deepEqual(conditionNote('found.length ?', 'flow-v0.4'), { kind: 'when', test: 'found.length', raw: 'found.length ?' });
  assert.deepEqual(conditionNote('found.length ? … :', 'flow-v0.4'), { kind: 'unless', test: 'found.length', raw: 'found.length ? … :' });
  assert.equal(conditionNote('found.length ? … :').kind, 'unless', 'the colon is enough to know the side');
  assert.equal(conditionNote('if (user)').kind, 'when');
  assert.equal(conditionNote('if (user) else').kind, 'unless');
  assert.equal(conditionNote('ok &&').kind, 'when');
  assert.equal(conditionNote('cached ||').kind, 'unless');
  assert.equal(conditionNote('given ??').kind, 'nullish');
  assert.deepEqual([conditionNote('case "a"').kind, conditionNote('default').kind, conditionNote('catch').kind], ['case', 'default', 'catch']);
  assert.equal(conditionNote('something else').kind, 'unknown');
});

test('Notes: a checked conclusion is used only while the flow shows every call it cites, at its line', () => {
  const flow = guideFlow('flow-v0.4', 'mapped.length ? … :');
  const fn = flow.nodes[1];
  const c = conclusionFor(flow, fn);
  assert.ok(c);
  assert.deepEqual(c.cites.map(e => [flow.nodes.find(n => n.id === e.target).name, e.at.line]), [['componentDependencies', 185], ['readingOrder', 195]]);
  // The code moved on (readingOrder now at another line): the journey says only what the analysis found.
  const moved = { ...flow, edges: flow.edges.map(e => e.target === 'order' ? { ...e, at: { ...e.at, line: 201 } } : e) };
  assert.equal(conclusionFor(moved, fn), undefined);
  // Another request, another function: no note.
  assert.equal(conclusionFor({ ...flow, entry: { method: 'GET', path: '/api/other' } }, fn), undefined);
  assert.equal(conclusionFor(flow, flow.nodes[2]), undefined);
  assert.equal(noteFor('get', '/api/projects/:p/onboarding/guide')?.label.vi, 'Tính thứ tự đọc mã', 'parameters are alike');
});

// A screen that sends two requests whose names would read alike, and many to search.
const twin = (id, path) => ({ id, method: 'GET', path });
const twinViews = [{ containerId: 'web', screens: [{ id: 'ws', name: 'ArchitectureWorkspace', path: '/workspace/:projectId', actions: [
  action('open', 'useEffect', 'effect', 'FE/src/components/onboarding/WhereToStart.tsx', 53, [call('g1', 'unique', 'me'), call('g2', 'unique', 'guide'), call('g3', 'unique', 'guide2')]),
] }] }];
const twinApis = [{ container: 'api', entries: [twin('me', '/api/onboarding/me'), twin('guide', '/api/projects/:id/onboarding/guide'), twin('guide2', '/api/v2/onboarding/guide')] }];

test('Labels: two requests of one page that would read the same get the method and enough of the path to tell them apart', () => {
  const all = featureCatalog(twinViews, twinApis).filter(f => f.from === 'screen');
  const key = f => `${f.trigger}|${f.verb}|${f.resource}`;
  assert.deepEqual(all.map(f => f.resource), ['onboarding me', 'onboarding guide', 'onboarding guide']);
  const said = featureSuffixes(all, key);
  assert.equal(said.get(all[0].id), undefined, '"onboarding me" already reads apart');
  assert.deepEqual([said.get(all[1].id), said.get(all[2].id)], ['GET …/:id/onboarding/guide', 'GET …/v2/onboarding/guide']);
  // The same features give the same words wherever they are shown (Start here, search, the journey's title).
  assert.deepEqual(featureSuffixes([...all].reverse(), key), said);
  // The page's own section: the checked note names the request and the screen, and the analysis found both.
  assert.equal(sectionFeature(all, 'reading-order')?.entry.id, 'guide');
  assert.equal(sectionFeature(all.filter(f => f.entry.id !== 'guide'), 'reading-order'), undefined);
});

test('Search: counted before any cut (41 found, 40 shown first), in the words the card shows, accents or not', () => {
  const many = Array.from({ length: 45 }, (_, i) => ({ id: `e${i}`, from: 'endpoint', trigger: 'request', shared: 0, verb: 'load', resource: `report ${i}`,
    entry: { container: 'api', id: `e${i}`, method: 'GET', path: i < 41 ? `/api/reports/${i}` : `/api/other/${i}` } }));
  const r = searchFeatures(many, 'reports', () => '');
  assert.equal(r.total, 41);
  assert.equal(r.found.length, 41, 'nothing is cut here: the picker shows 40 and offers the rest');
  assert.equal(searchFeatures(many, '', () => '').total, 0);
  const guide = featureCatalog(twinViews, twinApis).find(f => f.entry.id === 'guide');
  assert.ok(searchFeatures([guide], 'thu tu doc', () => 'Tính thứ tự đọc mã khi mở trang').total === 1, 'the visible label, without accents');
  assert.ok(featureMatches(guide, 'architecture workspace', ''), 'the page as the card names it');
});

test('Branches: every call off the way from a scene, the inner boxes of a grouped scene too (the fifth is there)', () => {
  const way = walk([N('h', 'handler')], [N('u1', 'method', { name: 'Uc.a', role: 'use-case' }), 'METHOD_CALL'], [N('u2', 'method', { name: 'Uc.b', role: 'use-case' }), 'METHOD_CALL']);
  way[1].branches = ['x1', 'x2', 'x3'].map(t => E('u1', t));
  way[2].branches = ['x4', 'x5', 'u1'].map(t => E('u2', t));
  const scene = buildScenes(way)[1];
  assert.equal(scene.steps.length, 2);
  const b = sceneBranches(scene, way);
  assert.deepEqual(b.map(x => [x.edge.target, x.from]), [['x4', 2], ['x5', 2], ['x1', 1], ['x2', 1], ['x3', 1]], 'the last box first; a call back onto the way is not a branch');
  assert.equal(b.length, 5);
  assert.deepEqual(sceneBranches(scene, way, e => e.target === 'x5').map(x => x.edge.target), ['x4', 'x1', 'x2', 'x3']);
});

test('Lists: cut to nine rows, the twelfth row kept when it is the one chosen', () => {
  const rows = Array.from({ length: 14 }, (_, i) => ({ n: i + 1 }));
  assert.deepEqual(rowsShown(rows, 9, r => r.n === 3).shown.map(r => r.n), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  const twelfth = rowsShown(rows, 9, r => r.n === 12);
  assert.deepEqual(twelfth.shown.map(r => r.n), [1, 2, 3, 4, 5, 6, 7, 8, 12]);
  assert.equal(twelfth.hidden, 5);
  assert.deepEqual(rowsShown(rows.slice(0, 4), 9, () => false), { shown: rows.slice(0, 4), hidden: 0 });
});

test('Walk: following a call and coming back, twice, restores each place as it was and the call to focus', () => {
  const start = { ...startWalk(['e1', 'e2', 'e3', 'e4']), at: 4, outline: true, list: true };
  const one = branchWalk(start, { id: 'x' }, 3);
  assert.deepEqual([one.path, one.at, one.outline, one.list, one.breaks, one.chosen], [['e1', 'e2', 'e3', 'x'], 4, false, false, [4], 'x']);
  const two = branchWalk(stepWalk(one, 4), { id: 'y' }, 1);
  assert.deepEqual([two.path, two.at, two.breaks, two.chosen, two.back.length], [['e1', 'y'], 2, [2], 'y', 2]);
  const back1 = backWalk(two);
  assert.deepEqual([back1.walk.path, back1.walk.at, back1.walk.chosen, back1.focus], [['e1', 'e2', 'e3', 'x'], 4, 'x', 'y']);
  const back2 = backWalk(back1.walk);
  assert.deepEqual([back2.walk.path, back2.walk.at, back2.walk.outline, back2.walk.list, back2.walk.chosen, back2.focus], [start.path, 4, true, true, undefined, 'x'],
    'back on the review with its list open, the focus on the call chosen there');
  assert.equal(back2.walk.back.length, 0);
  assert.equal(backWalk(back2.walk).focus, undefined, 'nothing left to go back to');
  // Seeing the whole flow and coming back to the story keeps the places to go back to.
  assert.equal({ ...two, whole: true }.back.length, 2);
});
