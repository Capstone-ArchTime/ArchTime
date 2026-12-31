import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import {
  allowArrow, arrowKey, arrowsInCode, circleArrows, clearArrow, codeDiagram, componentOf, coverage, forbidArrow, forbiddenAhead, giveFolders, isClose, layered,
  matchTemplate, matchTemplates, mergeComponents, nameNewRules, parseCode, reverseArrow, reviewArrows, startFromCode,
} from '../src/features/diagram-setup.ts';

// The server's own check is read from its source, where a sibling .ts file is named .js, as TypeScript wants it.
registerHooks({ resolve: (name, context, next) => next(context.parentURL?.includes('/BE/src/') && name.startsWith('.') ? name.replace(/\.js$/, '.ts') : name, context) });
const { checkConformance } = await import('../../BE/src/domain/architecture/conformance.ts');

// Setting up the component diagram without forms: from the code, from a template, then arrow by arrow.

const ids = () => { let n = 0; return () => `id${++n}`; };
const many = (folder, n) => Array.from({ length: n }, (_, i) => `${folder}/f${i}.ts`);
const box = (id, pathPrefixes = [], extra = {}) => ({ id, name: id, kind: 'Service', description: '', pathPrefixes, ...extra });
/** `imports` as pairs of paths. */
const codeOf = (files, pairs = []) => ({ hash: 'abc1234', files, imports: pairs.map(([a, b]) => [files.indexOf(a), files.indexOf(b)]) });
// A back end in four layers and a front end; the presentation also reaches into the infrastructure, against the style.
const files = [
  ...many('BE/src/domain', 30), ...many('BE/src/application/use-cases', 20), ...many('BE/src/infrastructure', 25), ...many('BE/src/presentation/controllers', 12),
  'BE/src/server.ts', ...many('FE/src/pages', 20), ...many('FE/src/components', 15), 'FE/vite.config.ts',
];
const code = codeOf(files, [
  ['BE/src/application/use-cases/f0.ts', 'BE/src/domain/f0.ts'], ['BE/src/application/use-cases/f1.ts', 'BE/src/domain/f0.ts'],
  ['BE/src/infrastructure/f0.ts', 'BE/src/domain/f1.ts'], ['BE/src/presentation/controllers/f0.ts', 'BE/src/application/use-cases/f0.ts'],
  ['BE/src/presentation/controllers/f1.ts', 'BE/src/infrastructure/f2.ts'], ['BE/src/domain/f3.ts', 'BE/src/application/use-cases/f4.ts'],
  ['FE/src/pages/f0.ts', 'FE/src/components/f0.ts'],
]);
const named = (diagram, id) => diagram.components.find(c => c.id === id)?.name;
const pairs = (diagram, list = diagram.dependencies) => list.map(e => `${named(diagram, e.source)} > ${named(diagram, e.target)}`).sort();

test('the answer of the server is read, and imports of unknown files are dropped', () => {
  assert.deepEqual(parseCode({ hash: 'h', files: ['a.ts', 'b.ts'], imports: [[0, 1], [0, 9], 'x', [1]] }), { hash: 'h', files: ['a.ts', 'b.ts'], imports: [[0, 1]] });
  assert.equal(parseCode(null), null);
  assert.equal(parseCode({ files: 'no' }), null);
});

test('files and arrows are those of the conformance check on the server, nested and tied prefixes included', () => {
  const components = [box('src', ['BE/src']), box('domain', ['BE/src/domain']), box('app', ['BE/src/application']), box('web', ['BE/src/presentation', 'FE/src']), box('twin', ['BE/src/domain'])];
  const server = checkConformance({ files, imports: code.imports.map(([a, b]) => ({ source: files[a], target: files[b] })), components, dependencies: [], rules: [] });
  assert.deepEqual(files.filter(f => componentOf(f, components)).sort(), server.assigned.map(a => a.file).sort());
  for (const a of server.assigned) assert.equal(componentOf(a.file, components), a.componentId, a.file);
  const key = a => `${a.source}>${a.target}:${a.count ?? a.imports.length}`;
  assert.ok(server.dependencies.length >= 3);
  assert.deepEqual(arrowsInCode(code, components).map(key).sort(), server.dependencies.map(key).sort());
});

test('from the code: a large folder is opened into its layers, small ones are not, and the leftovers keep a box', () => {
  const boxes = codeDiagram(files, 12, ids());
  const paths = boxes.map(b => b.pathPrefixes[0]);
  for (const p of ['BE/src/domain', 'BE/src/infrastructure', 'FE/src/pages', 'FE/src/components']) assert.ok(paths.includes(p), p);
  assert.ok(!paths.includes('BE/src'), 'the layers are not hidden in one box');
  assert.equal(new Set(boxes.map(b => b.name)).size, boxes.length, 'names are unique');
  assert.ok(boxes.every(b => b.pathPrefixes.length === 1 && b.name));
  const withRest = codeDiagram([...many('src/a', 40), ...many('src/b', 40), ...many('src', 20)], 6, ids(), 'còn lại');
  assert.deepEqual(withRest.map(b => [b.name, b.pathPrefixes[0]]), [['a', 'src/a'], ['b', 'src/b'], ['src (còn lại)', 'src']]);
});

test('from the code: never more boxes than asked, and the same answer whatever the order of the files', () => {
  const wide = Array.from({ length: 40 }, (_, i) => many(`src/m${i}`, 10 + (i % 7))).flat();
  for (const n of [6, 12, 20]) {
    const a = codeDiagram(wide, n, ids());
    assert.ok(a.length <= n && a.length >= 2, `${n}: ${a.length}`);
    assert.deepEqual(codeDiagram([...wide].reverse(), n, ids()), a);
  }
  assert.deepEqual(codeDiagram([], 12, ids()), []);
  assert.equal(codeDiagram(['src/only.ts'], 12, ids()).length, 1);
  assert.deepEqual(codeDiagram(['root.ts'], 12, ids()), [], 'files at the root have no folder');
});

test('names say something: src and dotted package folders are left out, equal names get their parents', () => {
  const names = codeDiagram([...many('services/com.acme.shop.auth/src/main', 10), ...many('services/com.acme.shop.web/src/main', 10), ...many('tools/web', 10)], 12, ids()).map(b => b.name).sort();
  assert.deepEqual(names, ['auth', 'services/web', 'tools/web']);
});

test('a template finds its layers by folder name; the closest one comes first', () => {
  const clean = matchTemplate('clean', files, ids());
  const paths = Object.fromEntries(clean.diagram.components.map(c => [c.name, c.pathPrefixes]));
  assert.deepEqual(paths, { Presentation: ['BE/src/presentation', 'FE/src/components', 'FE/src/pages'], Application: ['BE/src/application'], Domain: ['BE/src/domain'], Infrastructure: ['BE/src/infrastructure'] });
  assert.deepEqual([clean.found, clean.layers, clean.mapped, clean.total], [4, 4, files.length - 2, files.length]);
  assert.equal(matchTemplates(files, ids())[0].key, 'clean');
  assert.ok(isClose(clean));
  assert.ok(!isClose(matchTemplate('layered', [...many('app/web', 3), ...many('app/data', 3), ...many('app/misc', 60)], ids())), 'two layers but a small part of the files');
  const none = matchTemplate('mvc', ['x/y.ts'], ids());
  assert.deepEqual([none.found, none.mapped], [0, 0]);
  assert.equal(matchTemplates([], ids()).length, 5, 'every template can be used before anything is mined');
});

test('a template: ports are found inside the core, a folder of projects is not a layer, modules become boxes', () => {
  const hexagonal = matchTemplate('hexagonal', [...many('app/application/port', 3), ...many('app/application/service', 3), ...many('app/adapter/in/web', 3), ...many('app/adapter/out', 3)], ids());
  assert.deepEqual(hexagonal.diagram.components.map(c => c.pathPrefixes), [['app/adapter/in'], ['app/application'], ['app/application/port'], ['app/adapter/out'], []]);
  const projects = [...many('services/auth/src', 5), ...many('services/web/src', 5), ...many('common', 4)];
  // `services` holds two projects, so it is not the business layer; the project called web still is a presentation.
  assert.deepEqual(matchTemplate('layered', projects, ids()).diagram.components.map(c => c.pathPrefixes), [['services/web'], [], [], []]);
  const modules = matchTemplate('modular-monolith', projects, ids());
  assert.deepEqual(modules.diagram.components.map(c => [c.name, c.pathPrefixes[0]]), [['auth', 'services/auth'], ['web', 'services/web'], ['Shared kernel', 'common']]);
  assert.deepEqual(pairs(modules.diagram), ['auth > Shared kernel', 'web > Shared kernel']);
});

test('coverage: what no box covers is offered as folders, a very large one as its subfolders', () => {
  const { total, mapped, loose } = coverage(files, [box('domain', ['BE/src/domain']), box('pages', ['FE/src/pages'])]);
  assert.deepEqual([total, mapped], [files.length, 50]);
  assert.deepEqual(loose.map(l => [l.path, l.files]), [['BE/src/infrastructure', 25], ['BE/src/application', 20], ['FE/src/components', 15], ['BE/src/presentation', 12], ['BE/src', 1], ['FE', 1]]);
  assert.equal(loose.reduce((n, l) => n + l.files, 0) + mapped, total, 'every file is counted once');
  assert.deepEqual(coverage(['a.ts', 'b.ts'], []).loose, [{ path: '', files: 2, prefixes: ['a.ts', 'b.ts'] }], 'files at the root are given one by one');
});

test('an arrow that closes a circle is the weakest of it, and only as many as it takes', () => {
  const arrow = (source, target, count) => ({ source, target, count });
  assert.deepEqual([...circleArrows([arrow('app', 'domain', 9), arrow('domain', 'app', 1), arrow('web', 'app', 4)])], [arrowKey('domain', 'app')]);
  assert.deepEqual([...circleArrows([arrow('a', 'b', 5), arrow('b', 'c', 2), arrow('c', 'a', 7)])], [arrowKey('b', 'c')]);
  assert.equal(circleArrows([arrow('a', 'b', 1), arrow('a', 'c', 1), arrow('b', 'c', 1)]).size, 0);
});

test('starting from the code allows its arrows but leaves the one against the flow to be decided', () => {
  const draft = startFromCode(code, 'medium', ids());
  const review = reviewArrows(code, draft, []);
  assert.deepEqual(pairs(draft, review.filter(a => a.state === 'undecided')), ['domain > use-cases']);
  assert.ok(review[0].circle && review[0].state === 'undecided', 'what needs a decision comes first');
  assert.ok(review.slice(1).every(a => a.state === 'allowed'));
  assert.ok(draft.components.every(c => Number.isInteger(c.x) && Number.isInteger(c.y)));
});

test('starting from a template shows where the code departs from it, as the server would report it', () => {
  const { diagram } = matchTemplate('clean', files, ids());
  const undecided = reviewArrows(code, diagram, []).filter(a => a.state === 'undecided');
  assert.deepEqual(pairs(diagram, undecided), ['Domain > Application', 'Presentation > Infrastructure']);
  const server = checkConformance({ files, imports: code.imports.map(([a, b]) => ({ source: files[a], target: files[b] })), components: diagram.components, dependencies: diagram.dependencies, rules: [] });
  assert.deepEqual(server.findings.map(f => `${f.type} ${named(diagram, f.source)} > ${named(diagram, f.target)}`).sort(), ['undeclared-dependency Domain > Application', 'undeclared-dependency Presentation > Infrastructure']);
});

test('not allowed makes a rule the server enforces; allowed again takes it away', () => {
  const newId = ids(), { diagram } = matchTemplate('clean', files, newId);
  const id = name => diagram.components.find(c => c.name === name).id;
  const [web, infra] = [id('Presentation'), id('Infrastructure')];
  const forbidden = forbidArrow(diagram, [], web, infra, newId, 'why');
  const rules = nameNewRules(forbidden.rules, new Set(), diagram.components, (s, t) => `${s} must not depend on ${t}`);
  assert.deepEqual(rules, [{ id: rules[0].id, name: 'Presentation must not depend on Infrastructure', source: web, target: infra, constraint: 'forbidden', severity: 'error', rationale: 'why', enabled: true }]);
  assert.equal(reviewArrows(code, forbidden.draft, rules).find(a => a.source === web && a.target === infra).state, 'forbidden');
  const server = checkConformance({ files, imports: code.imports.map(([a, b]) => ({ source: files[a], target: files[b] })), components: diagram.components, dependencies: forbidden.draft.dependencies, rules });
  assert.deepEqual(server.findings.filter(f => f.severity === 'error').map(f => [f.type, f.source, f.target]), [['forbidden-dependency', web, infra]]);

  const again = allowArrow(forbidden.draft, forbidden.rules, new Set(), web, infra, newId);
  assert.deepEqual(again.rules, []);
  assert.ok(again.draft.dependencies.some(d => d.source === web && d.target === infra));
  assert.equal(allowArrow(again.draft, [], new Set(), web, infra, newId).draft, again.draft, 'an arrow is drawn once');
});

test('a saved rule is never dropped: allowing switches it off, forbidding again switches it on', () => {
  const draft = { components: [box('a'), box('b', [], { name: 'Billing' })], dependencies: [{ id: 'd', source: 'a', target: 'b', label: 'uses' }] };
  // The rules page stores ids, older rules may hold names.
  const rule = { id: 'r', name: 'Mine', source: 'a', target: ' billing ', constraint: 'forbidden', severity: 'warning', rationale: 'long story', enabled: true };
  const allowed = allowArrow(draft, [rule], new Set(['r']), 'a', 'b', ids());
  assert.deepEqual(allowed.rules, [{ ...rule, enabled: false }]);
  const forbidden = forbidArrow(allowed.draft, allowed.rules, 'a', 'b', ids(), 'x');
  assert.deepEqual(forbidden.rules, [rule]);
  assert.deepEqual(forbidden.draft.dependencies, []);
});

test('new rules get unique names, and go with a component that was removed', () => {
  const rule = (id, source, target, name = '') => ({ id, name, source, target, constraint: 'forbidden', severity: 'error', rationale: '', enabled: true });
  const saved = rule('old', 'gone', 'b', 'a not b');
  const out = nameNewRules([saved, rule('n1', 'a', 'b'), rule('n2', 'gone', 'b')], new Set(['old']), [box('a'), box('b')], (s, t) => `${s} not ${t}`);
  assert.deepEqual(out.map(r => [r.id, r.name]), [['old', 'a not b'], ['n1', 'a not b (2)']]);
});

test('merging a box takes its folders, arrows and rules along, without loops, doubles or a forbidden arrow', () => {
  const draft = {
    components: [box('a', ['src/a']), box('b', ['src/b']), box('c', ['src/c']), box('d', ['src/d'])],
    dependencies: [['a', 'b'], ['a', 'c'], ['b', 'c'], ['d', 'a'], ['b', 'd']].map(([source, target], i) => ({ id: `e${i}`, source, target, label: 'uses' })),
  };
  const rules = [{ id: 'r', name: 'r', source: 'a', target: 'd', constraint: 'forbidden', severity: 'error', rationale: '', enabled: true }];
  const merged = mergeComponents(draft, rules, 'a', 'b');
  assert.deepEqual(merged.draft.components.map(c => [c.id, c.pathPrefixes]), [['b', ['src/b', 'src/a']], ['c', ['src/c']], ['d', ['src/d']]]);
  assert.deepEqual(merged.draft.dependencies.map(d => `${d.source}>${d.target}`), ['b>c', 'd>b'], 'b > d is forbidden for what is now part of b');
  assert.deepEqual([merged.rules[0].source, merged.rules[0].target], ['b', 'd']);
});

test('a folder given to a box leaves the box that had it', () => {
  assert.deepEqual(giveFolders([box('a', ['x', 'y']), box('b', ['z'])], 'b', ['x']).map(c => c.pathPrefixes), [['y'], ['z', 'x']]);
});

test('layout: callers above what they call, circles do not hang it, nothing overlaps', () => {
  const list = ['a', 'b', 'c', 'd', 'e', 'f'].map(id => box(id));
  const placed = layered(list, [{ source: 'a', target: 'b', count: 3 }, { source: 'b', target: 'c', count: 3 }, { source: 'c', target: 'a', count: 1 }]);
  const y = Object.fromEntries(placed.map(c => [c.id, c.y]));
  assert.ok(y.a < y.b && y.b < y.c && y.c < y.d);
  assert.equal(new Set(placed.map(c => `${c.x},${c.y}`)).size, 6);
});

test('layout: a long chain shares rows instead of growing tall, callers still first', () => {
  const chain = Array.from({ length: 9 }, (_, i) => box(`c${i}`));
  const placed = layered(chain, chain.slice(1).map((c, i) => ({ source: `c${i}`, target: c.id, count: 1 })));
  assert.ok(new Set(placed.map(c => c.y)).size <= 4);
  placed.slice(1).forEach((c, i) => assert.ok(c.y > placed[i].y || (c.y === placed[i].y && c.x > placed[i].x), c.id));
  assert.equal(new Set(placed.map(c => `${c.x},${c.y}`)).size, 9);
});

test('an arrow pulled by mistake can be taken back or turned round, and what forbids it goes with it', () => {
  const none = { components: [box('a'), box('b')], dependencies: [] }, newId = ids();
  const drawn = allowArrow(none, [], new Set(), 'a', 'b', newId);
  assert.deepEqual(clearArrow(drawn.draft, drawn.rules, new Set(), 'a', 'b'), { draft: none, rules: [] });

  const labelled = { ...drawn.draft, dependencies: drawn.draft.dependencies.map(d => ({ ...d, label: 'events' })) };
  const turned = reverseArrow(labelled, [], new Set(), 'a', 'b', newId);
  assert.deepEqual(turned.draft.dependencies.map(d => [d.source, d.target, d.label]), [['b', 'a', 'events']]);
  // The arrow already there the other way is not doubled and keeps its own label.
  const both = { ...labelled, dependencies: [...labelled.dependencies, { id: 'back', source: 'b', target: 'a', label: 'calls' }] };
  assert.deepEqual(reverseArrow(both, [], new Set(), 'a', 'b', newId).draft.dependencies, [{ id: 'back', source: 'b', target: 'a', label: 'calls' }]);

  // A rule made here disappears; a saved one is switched off, since others may have written it.
  const forbidden = forbidArrow(none, [], 'a', 'b', newId, 'why');
  assert.deepEqual(clearArrow(none, forbidden.rules, new Set(), 'a', 'b').rules, []);
  assert.equal(clearArrow(none, forbidden.rules, new Set([forbidden.rules[0].id]), 'a', 'b').rules[0].enabled, false);
});

test('an arrow forbidden before the code has it is still shown, once, and only while its rule counts', () => {
  const draft = { components: [box('a'), box('b'), box('c')], dependencies: [] };
  const { rules } = forbidArrow(draft, [], 'a', 'b', ids(), 'why');
  assert.deepEqual(forbiddenAhead(draft, [...rules, { ...rules[0], id: 'twice' }], []), [{ source: 'a', target: 'b' }]);
  assert.deepEqual(forbiddenAhead(draft, rules, [{ source: 'a', target: 'b' }]), [], 'the code has it: drawn with the arrows of the code');
  assert.deepEqual(forbiddenAhead(draft, [{ ...rules[0], enabled: false }, { ...rules[0], target: 'gone' }, { ...rules[0], constraint: 'required' }], []), []);
});
