import test from 'node:test';
import assert from 'node:assert/strict';
import {
  askBody, componentFocus, dependencyFocus, fileFocus, focusLabel, focusPayload, isDockShortcut, suggestedQuestions, FOCUS_FILE_LIMIT,
} from '../src/features/ask-ai.ts';

const view = {
  components: [{ id: 'api', name: 'HTTP API' }, { id: 'core', name: 'Domain' }],
  classes: [
    { componentId: 'api', path: 'api/routes.ts' }, { componentId: 'api', path: 'api/routes.ts' }, { componentId: 'api', path: 'api/auth.ts' },
    { componentId: 'core', path: 'core/order.ts' },
  ],
};

test('a component, an arrow or a file of the map becomes a focus with its files, once each', () => {
  assert.deepEqual(componentFocus(view, 'api'), { kind: 'component', id: 'api', name: 'HTTP API', files: ['api/routes.ts', 'api/auth.ts'] });
  assert.equal(componentFocus(view, 'nowhere'), null);
  const dep = dependencyFocus(view, 'api', 'core');
  assert.equal(dep.kind, 'dependency');
  assert.deepEqual(dep.to, { id: 'core', name: 'Domain', files: ['core/order.ts'] });
  assert.equal(dependencyFocus(view, 'api', 'nowhere'), null);
  assert.deepEqual(fileFocus('src/a/b.ts'), { kind: 'file', id: 'src/a/b.ts', name: 'src/a/b.ts' });
});

test('the chip names the element shortly: a file by its name, an arrow as A → B', () => {
  assert.equal(focusLabel(fileFocus('src/a/b.ts')), 'b.ts');
  assert.equal(focusLabel(componentFocus(view, 'api')), 'HTTP API');
  assert.equal(focusLabel(dependencyFocus(view, 'api', 'core')), 'HTTP API → Domain');
});

test('the suggested questions fit the element, in the page language', () => {
  assert.match(suggestedQuestions(null, 'en')[0], /someone new to the project/);
  assert.ok(suggestedQuestions(componentFocus(view, 'api'), 'en').includes('What does HTTP API do?'));
  assert.ok(suggestedQuestions(fileFocus('src/a/b.ts'), 'vi').includes('Giải thích b.ts.'));
  assert.ok(suggestedQuestions(dependencyFocus(view, 'api', 'core'), 'en').includes('Why does HTTP API depend on Domain?'));
  for (const q of suggestedQuestions(dependencyFocus(view, 'api', 'core'), 'vi')) assert.doesNotMatch(q, /\{/);
});

test('the request carries the conversation, where it is saved and the focus, files capped as the server accepts', () => {
  const turns = [{ role: 'user', content: 'Why?' }];
  assert.deepEqual(askBody(turns, null, null), { messages: turns });
  const many = Array.from({ length: 900 }, (_, i) => `f${i}.ts`);
  const body = askBody(turns, 'c1', { kind: 'component', id: 'api', name: 'HTTP API', files: many, snapshotId: 's1' });
  assert.equal(body.conversationId, 'c1');
  assert.equal(body.focus.files.length, FOCUS_FILE_LIMIT);
  assert.equal(body.focus.snapshotId, 's1');
  assert.equal(body.focus.to, undefined);
  assert.deepEqual(focusPayload(dependencyFocus(view, 'api', 'core')).to, { id: 'core', name: 'Domain', files: ['core/order.ts'] });
  assert.deepEqual(focusPayload(fileFocus('a.ts')), { kind: 'file', id: 'a.ts', name: 'a.ts' });
});

test('Ctrl+J or Cmd+J toggles the dock; other keys do not', () => {
  const key = (k, mods = {}) => ({ key: k, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods });
  assert.equal(isDockShortcut(key('j', { ctrlKey: true })), true);
  assert.equal(isDockShortcut(key('J', { metaKey: true })), true);
  assert.equal(isDockShortcut(key('j')), false);
  assert.equal(isDockShortcut(key('j', { ctrlKey: true, shiftKey: true })), false);
  assert.equal(isDockShortcut(key('k', { ctrlKey: true })), false);
});

test('"Quick explain" asks briefly about the element in focus, or else the tab being looked at', async () => {
  const { quickExplain, quickExplainLabel } = await import('../src/features/ask-ai.ts');
  const focus = { kind: 'component', id: 'api', name: 'Backend API' };
  assert.match(quickExplain('components', focus, 'en'), /^Quickly explain Backend API: .* at most 4 short bullet points/);
  assert.match(quickExplain('flows', null, 'vi'), /^Giải thích nhanh góc nhìn Luồng chức năng: .*tối đa 4 gạch đầu dòng/);
  assert.equal(quickExplainLabel('containers', null, 'en'), 'the Containers (C2) view');
  assert.equal(quickExplainLabel('containers', focus, 'en'), 'Backend API');
  const arrow = { kind: 'dependency', id: 'a', name: 'A', to: { id: 'b', name: 'B' } };
  assert.match(quickExplain('dependencies', arrow, 'en'), /why A → B exists/);
});
