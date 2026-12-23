// The new look on every other page (src/hybrid/skin.ts): only for whoever has it, only over the two looks it was drawn
// from, and nothing of it in a build without the trial.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { contrast } from '../src/hybrid/ds/contrast.ts';
import { HYBRID } from '../src/hybrid/ds/theme.ts';

const read = f => readFileSync(new URL(f, import.meta.url), 'utf8');
const skin = read('../src/hybrid/skin.ts'), use = read('../src/hybrid/useSkin.ts'), app = read('../src/App.tsx'), main = read('../src/main.tsx');

test('a build without the trial has no skin to fetch, and nobody imports it past the loader', () => {
  assert.match(read('../src/hybrid/load.ts'), /loadSkin = [^;]*__HYBRID_START__ \? \(\) => import\('\.\/skin'\) : null/);
  for (const text of [app, main, read('../src/components/LookSetting.tsx')]) assert.doesNotMatch(text, /hybrid\/skin'/);
  assert.match(use, /import\('\.\/skin'\);/, 'a type only'); assert.match(use, /type Skin = typeof import/);
  assert.match(use, /if \(!loadSkin \|\| lookNow\(\) !== 'new'\) return Promise\.resolve\(\)/, 'not fetched for whoever has the usual look');
});

test('every rule waits for the choice and for Ember: any other theme, and the landing page, stay as they are', () => {
  for (const [rule] of skin.matchAll(/`html\[[^`]*\{/g)) assert.match(rule, /^`html\[data-look="new"\]/);
  assert.match(skin, /OVER = \{ ember: 'dark', 'ember-light': 'light' \}/);
  assert.match(app, /useSkin\(\) && pathname !== '\/'/);
  assert.match(app, /else delete document\.documentElement\.dataset\.look/);
});

test('a file that does not come, or comes late, leaves the usual look and never a blank page', () => {
  assert.match(use, /\(\) => \{ asked = undefined; \}/, 'asked for again next time');
  assert.match(main, /Promise\.allSettled/); assert.match(main, /Promise\.race\(\[prepareSkin\(\), new Promise\(late => setTimeout\(late, 2500\)\)\]\)/);
});

test('what is chosen and what is warned of read on their tint', () => {
  for (const tone of ['dark', 'light']) {
    const { extra } = HYBRID[tone].antd, seg = extra.components.Segmented;
    assert.ok(contrast(seg.itemSelectedColor, seg.itemSelectedBg) >= 4.5, tone);
    assert.notEqual(seg.itemSelectedBg, seg.trackBg);
  }
  const light = HYBRID.light, { colorWarningBg, colorInfoBg } = light.antd.extra.token;
  for (const bg of [colorWarningBg, colorInfoBg]) for (const ink of [light.tokens.text, light.tokens.link, light.tokens.warn]) assert.ok(contrast(ink, bg) >= 4.5, `${ink} on ${bg}: ${contrast(ink, bg)}`);
});

test('a name cut with an ellipsis stays on one line: the wrapping rules leave it alone', () => {
  const css = read('../src/index.css'), rules = [...css.matchAll(/^[^\n{]*\{[^}]*text-wrap:[^}]*\}/gm)].map(m => m[0]);
  assert.equal(rules.length, 2);
  for (const rule of rules) assert.match(rule, /:not\(\.truncate, \[class\*="whitespace-"\]\)/);
});

test('a refusal is said in the reader’s language, with a title', () => {
  const denied = read('../src/components/AccessDenied.tsx'), guard = read('../src/auth/RouteGuard.tsx');
  assert.match(denied, /<h1/); assert.match(denied, /Bạn không có quyền/); assert.match(guard, /Chưa kiểm tra được phiên đăng nhập/);
  assert.doesNotMatch(guard, />[A-Z][a-z]+[a-z ]*</);
});

test('a tooltip reads on its own background, whatever the ink of the filled buttons', async () => {
  const { theme } = await import('antd'), { antdThemeFor } = await import('../src/theme/antd.ts');
  for (const tone of ['dark', 'light']) {
    const config = antdThemeFor(HYBRID[tone]), token = theme.getDesignToken(config), ink = config.components.Tooltip?.colorTextLightSolid ?? token.colorTextLightSolid;
    const under = token.colorBgSpotlight.startsWith('#') ? token.colorBgSpotlight : '#262626';
    assert.ok(contrast(ink, under) >= 4.5, `${tone}: ${ink} on ${under}`);
  }
});

test('Simple says in words what a step rests on, Expert keeps the name', () => {
  const stage = read('../src/components/c4/JourneyStage.tsx');
  assert.match(stage, /simple \? m\(`say\$\{basis\}`\) : basis/);
  assert.match(stage, /sayFACT: 'đọc từ mã', sayINFERENCE: 'suy luận'/);
});
