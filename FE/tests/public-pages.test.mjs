// The first download: the public pages open without antd's messages and dialogs, so none of them may need them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { needsShell, PUBLIC_PAGES } from '../src/features/public-pages.ts';

const root = path.resolve(import.meta.dirname, '..');
const find = (from, spec) => {
  const base = spec.startsWith('@/') ? path.join(root, 'src', spec.slice(2)) : spec.startsWith('.') ? path.join(path.dirname(from), spec) : null;
  return base && [base, `${base}.tsx`, `${base}.ts`, path.join(base, 'index.ts'), path.join(base, 'index.tsx')].find(f => existsSync(f) && statSync(f).isFile());
};
/** Every file of ours a page brings, its lazy parts too. */
function reached(entry) {
  const seen = new Set([entry]), queue = [entry];
  while (queue.length) { const f = queue.pop(); for (const m of readFileSync(f, 'utf8').matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)) { const to = find(f, m[1]); if (to && !seen.has(to)) { seen.add(to); queue.push(to); } } }
  return [...seen];
}
const uses = files => files.filter(f => /\buseApp\(\)/.test(readFileSync(f, 'utf8'))).map(f => path.relative(root, f));

test('no public page, nor anything it imports, asks for the shell it is opened without', () => {
  for (const page of new Set(Object.values(PUBLIC_PAGES))) assert.deepEqual(uses(reached(path.join(root, 'src/pages', `${page}.tsx`))), [], page);
  assert.ok(uses(reached(path.join(root, 'src/pages/Login.tsx'))).length, 'the check finds a page that does');
});

test('each public path opens the page it is listed with; every other address gets the shell', () => {
  const app = readFileSync(path.join(root, 'src/App.tsx'), 'utf8');
  for (const [at, page] of Object.entries(PUBLIC_PAGES)) assert.ok(app.includes(`<Route path="${at}" element={<${page} />} />`), at);
  for (const p of ['/', '/activate', '/activate/', '/reset-password']) assert.equal(needsShell(p), false, p);
  for (const p of ['/login', '/verify-email', '/dashboard', '/p/x/compare', '/no-such-page', '/constructor', '/toString']) assert.equal(needsShell(p), true, p);
});

test('the guard and the messages are not in the first download', () => {
  const app = readFileSync(path.join(root, 'src/App.tsx'), 'utf8');
  assert.doesNotMatch(app, /import RouteGuard|App as AntApp/); assert.match(app, /if \(needsShell\(window\.location\.pathname\)\) loadShell\(\)/, 'asked for before the page renders, not after it');
  assert.match(app, /<PageErrorBoundary><Shell>/, 'a shell that cannot be fetched is said, not left to the router');
});
