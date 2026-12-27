import './register-tsx.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { changeRows, getComponentMatch, hasStructuralChange, linkStrength } from '../src/features/component-matching.ts';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { mockGlobal } from './mock-global.mjs';
import { setLanguage } from '../src/i18n/index.ts';
Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, writable: true, value: undefined });
Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: undefined });
function storage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
}

const side = (hash, components) => ({ snapshot: { id: `id-${hash}`, hash, title: hash, date: '2026-01-01' }, stale: false, components });
const c = (id, name, files) => ({ id, name, role: 'service', files });
const result = {
  before: side('aaa', [c('shop', 'Shop', 6), c('users', 'Users', 3), c('old', 'Legacy', 2)]),
  after: side('bbb', [c('cart', 'Cart', 2), c('catalog', 'Catalog', 4), c('accounts', 'Users', 3), c('api', 'API', 5)]),
  matching: {
    links: [
      { before: 'shop', after: 'cart', shared: ['a', 'b'], forward: 0.3333, backward: 1 },
      { before: 'shop', after: 'catalog', shared: ['c', 'd', 'e', 'f'], forward: 0.6667, backward: 1 },
      { before: 'users', after: 'accounts', shared: ['u', 'v', 'w'], forward: 1, backward: 1 },
    ],
    changes: [
      { kind: 'removed', before: ['old'], after: [], reason: 'deleted' },
      { kind: 'split', before: ['shop'], after: ['cart', 'catalog'] },
      { kind: 'kept', before: ['users'], after: ['accounts'] },
      { kind: 'added', before: [], after: ['api'], reason: 'new-files' },
    ],
    successor: { shop: 'catalog', users: 'accounts', old: null },
    moves: [],
    files: { common: 9, added: 5, removed: 2, moved: 0 },
    summary: { kept: 1, renamed: 0, split: 1, merged: 0, restructured: 0, removed: 1, added: 1 },
  },
};

test('rows put structural changes first, with names and the links behind them', () => {
  const rows = changeRows(result);
  assert.deepEqual(rows.map(r => r.kind), ['split', 'added', 'removed', 'kept']);
  const split = rows[0];
  assert.deepEqual(split.after.map(a => a.name), ['Cart', 'Catalog']);
  assert.deepEqual(split.links.map(l => `${l.beforeName}>${l.afterName}`), ['Shop>Catalog', 'Shop>Cart']);
  assert.equal(split.explanation, 'Shop was split into Cart, Catalog.');
  assert.equal(rows[1].explanation, 'Made of files that did not exist before.');
  assert.equal(rows[2].explanation, 'Its files were deleted.');
  assert.equal(rows[3].structural, false);
  assert.equal(rows[3].explanation, 'Same component: 3 shared files.');
});

test('a component that was mostly deleted is not told as spread, nor a mostly new one as gathered', async t => {
  // Three of the four files of billing were deleted; Git paired the last one with a file of the new search, whose other files are new.
  const step = { ...result, before: side('aaa', [c('billing', 'Billing', 4)]), after: side('bbb', [c('search', 'Search', 4)]), matching: { ...result.matching, links: [], changes: [
    { kind: 'removed', before: ['billing'], after: [], reason: 'dissolved' }, { kind: 'added', before: [], after: ['search'], reason: 'assembled' },
  ] } };
  const said = () => changeRows(step).map(r => r.explanation);
  t.after(() => setLanguage('en'));
  assert.deepEqual(said(), ['Its files are new or came from earlier components; none of these gave most of them.', 'No component took most of its files: they were deleted or went to other components.']);
  await setLanguage('vi');
  assert.deepEqual(said(), ['Các tệp của nó là tệp mới hoặc đến từ các thành phần trước đó; không thành phần nào góp phần lớn.', 'Không thành phần nào nhận phần lớn các tệp của nó: chúng đã bị xoá hoặc chuyển sang các thành phần khác.']);
});

test('link strength reads from both ends', () => {
  assert.equal(linkStrength({ forward: 0.6667, backward: 1, beforeName: 'Shop', afterName: 'Catalog' }), '67% of the remaining files of Shop · 100% of the files of Catalog');
});

test('only kept components is no structural change', () => {
  assert.equal(hasStructuralChange(result.matching.summary), true);
  assert.equal(hasStructuralChange({ kept: 4, renamed: 0, split: 0, merged: 0, restructured: 0, removed: 0, added: 0 }), false);
});

test('the request passes both revisions and surfaces the server reason', async t => {
  mockGlobal(t, 'sessionStorage', storage({ accessToken: 'token' }));
  mockGlobal(t, 'localStorage', storage());
  let url;
  t.mock.method(globalThis, 'fetch', async u => { url = u; return Response.json({ success: true, data: result }); });
  const got = await getComponentMatch('p1', 'b1', 't1');
  assert.match(url, /\/projects\/p1\/architecture\/match\?baseId=b1&targetId=t1$/);
  assert.equal(got.after.components.length, 4);

  t.mock.method(globalThis, 'fetch', async () => Response.json({ success: false, error: { code: 'BAD_REQUEST', message: 'Snapshot bbb has no components yet. Generate its architecture first.' } }, { status: 400 }));
  await assert.rejects(getComponentMatch('p1', 'b1', 't1'), /has no components yet/);
});

test('two revisions that ArchTime grouped in different ways: the page says so and offers no confirm or reject', async () => {
  const { default: Panel } = await import('../src/components/compare/ComponentMatchPanel.tsx');
  const show = over => renderToStaticMarkup(createElement(MemoryRouter, null, createElement(Panel, { projectId: 'p', baseId: 'id-aaa', targetId: 'id-bbb', result: { ...result, ...over }, error: null, loading: false, canReview: true })));
  const older = { ...result.before, stale: true, staleReasons: ['algorithm-changed'] };
  const same = show({ regrouped: false, before: older });
  assert.match(same, />Confirm</);
  assert.match(same, />Reject</);
  assert.doesNotMatch(same, /older analysis|in different ways/, 'both sides came from the same version, so they compare');
  const regrouped = show({ regrouped: true, regenerate: ['before'], before: older });
  assert.match(regrouped, /grouped these two revisions in different ways/);
  assert.match(regrouped, /regenerate the components of aaa in the workspace/, 'bbb keeps its names and its confirmation');
  assert.match(show({ regrouped: true, regenerate: ['before', 'after'] }), /regenerate the components of aaa and bbb in the workspace/);
  assert.doesNotMatch(regrouped, />Confirm<|>Reject<|A manager confirms or rejects them here/);
  assert.match(regrouped, /Shop/, 'the comparison is still shown');
  assert.match(show({ regrouped: true, extraction: { comparable: false, before: 'current', after: 'package-links' } }), /mine both revisions again/);
  assert.match(show({ before: { ...result.before, stale: true, staleReasons: ['graph-changed'] } }), /components of aaa were grouped from an older analysis/);
});
