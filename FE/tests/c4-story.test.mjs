// Feature Journey told as a story: scenes made only of the journey's own steps (grouped, never invented, uncertainty
// kept at the scene it bears on), and a feature catalog named from the evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildScenes, codeTitle, featureCatalog, featureMatches, humanize, lanesOf, outlineOf, resourceOf, sceneOfStep, stepRole, suggestFeatures, verbOf } from '../src/features/c4/story.ts';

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

test('Outline: the calls of the last box that makes several, by line, the one on the way marked; conditions kept', () => {
  const svc = N('svc', 'method', { name: 'Svc.get', role: 'service', file: 'BE/Svc.ts' });
  const at = line => ({ at: { file: 'BE/Svc.ts', line } });
  const flow = {
    nodes: [N('entry', 'endpoint'), svc, N('files', 'method', { name: 'Svc.files' }), N('Map', 'model'), N('deps', 'function'), N('order', 'function'), N('store', 'datastore'), N('auth', 'middleware')],
    edges: [E('entry', 'auth', 'MIDDLEWARE'), E('entry', 'svc', 'ROUTE_HANDLER'),
      E('svc', 'order', 'FUNCTION_CALL', at(195)), E('svc', 'Map', 'DATABASE_READ', at(175)), E('svc', 'deps', 'FUNCTION_CALL', { ...at(185), condition: 'mapped.length ?' }),
      E('svc', 'files', 'METHOD_CALL', at(173)), E('Map', 'store', 'DATABASE_ACCESS')],
  };
  const steps = walk([flow.nodes[0]], [svc, 'ROUTE_HANDLER'], [flow.nodes[3], 'DATABASE_READ', at(175)]);
  const o = outlineOf(flow, steps);
  assert.equal(o.at, 1, 'the model makes one access only; the service is the box that does the work');
  assert.deepEqual(o.calls.map(c => [c.node.id, c.edge.at.line, c.onWay]), [['files', 173, false], ['Map', 175, true], ['deps', 185, false], ['order', 195, false]]);
  assert.equal(o.calls[2].edge.condition, 'mapped.length ?');
  // The calls are the flow's own edges: nothing added, middleware left out.
  assert.ok(o.calls.every(c => flow.edges.includes(c.edge)));
  assert.equal(outlineOf({ nodes: flow.nodes, edges: [E('entry', 'svc', 'ROUTE_HANDLER')] }, steps.slice(0, 2)), undefined);
});
