// The Hybrid look (src/hybrid/ds): readable in both tones, whole, and not a second design system.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { contrast, pairsOf, parse } from '../src/hybrid/ds/contrast.ts';
import { EXTRA, HYBRID, hybridVars } from '../src/hybrid/ds/theme.ts';
import { BASE_THEME, THEMES } from '../src/theme/registry.ts';

const root = new URL('../src/hybrid/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const walk = dir => readdirSync(dir).flatMap(f => { const p = join(dir, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const code = walk(decodeURIComponent(root)).filter(f => /\.(tsx?|css)$/.test(f)).map(f => [f.replaceAll('\\', '/'), readFileSync(f, 'utf8')]);

test('contrast is measured as WCAG does, also through a tint', () => {
  assert.equal(contrast('#000', '#ffffff').toFixed(2), '21.00');
  assert.equal(contrast('#ffffff', '#d94f35').toFixed(2), '4.10', 'the old light button, which was too low');
  assert.deepEqual(parse('rgb(1 2 3 / 0.5)'), [1, 2, 3, 0.5]);
  assert.equal(contrast('#000000', 'rgb(0 0 0 / 0.5)', '#ffffff') < 21, true);
});

for (const tone of ['dark', 'light']) test(`${tone}: every pair of colours reads, hover and tints included`, () => {
  const low = pairsOf(tone).filter(p => p.ratio < p.least).map(p => `${p.what}: ${p.ratio.toFixed(2)} of ${p.least}`);
  assert.deepEqual(low, []);
});

test('the two tones give every token the app has, and the same extra ones', () => {
  for (const tone of ['dark', 'light']) assert.deepEqual(Object.keys(HYBRID[tone].tokens).sort(), Object.keys(BASE_THEME.tokens).sort());
  assert.deepEqual(Object.keys(EXTRA.dark).sort(), Object.keys(EXTRA.light).sort());
  assert.deepEqual(Object.keys(hybridVars('dark')), Object.keys(hybridVars('light')));
});

test('the look is not offered to the pages in use yet', () => {
  assert.ok(!THEMES.some(t => t.id.startsWith('hybrid')));
});

test('no page or piece writes a colour of its own, or uses a variable no token gives', () => {
  const given = new Set(Object.keys(hybridVars('dark')));
  for (const [file, text] of code) {
    if (/\/ds\/(theme|contrast)\.ts$/.test(file)) continue;
    assert.doesNotMatch(text.replace(/&#\d+;/g, ''), /#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b(?=['";\s)])/, file);
    for (const [, name] of text.matchAll(/var\((--(?:at|hy)-[\w-]+)/g)) assert.ok(given.has(name), `${name} in ${file}`);
  }
});

test('motion stops, and focus shows, by rule and not page by page', () => {
  const css = code.find(([f]) => f.endsWith('hybrid.css'))[1];
  assert.match(css, /prefers-reduced-motion: reduce/); assert.match(css, /:focus-visible/);
});
