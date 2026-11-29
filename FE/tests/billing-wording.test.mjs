import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// messages.ts imports through the "@/" alias, which node cannot resolve in tests, so its texts are read from the file.
// The `_one` lookup itself is covered by i18n.test.mjs ("1 commit" / "3 commits").
const src = readFileSync(new URL('../src/pages/billing/messages.ts', import.meta.url), 'utf8');
const [enPart, viPart] = src.split(/\r?\n\}, \{\r?\n/);
const text = (part, key) => part.match(new RegExp(`\\b${key}: '([^']*)'`))?.[1];

test('billing: Team items say "seat", with an English singular for one', () => {
  assert.equal(text(enPart, 'itemAdd'), '{count} more Team seats');
  assert.equal(text(enPart, 'itemAdd_one'), '1 more Team seat');
  assert.equal(text(enPart, 'itemTeam'), 'Team plan, {count} seats, {length}');
  assert.equal(text(enPart, 'itemTeam_one'), 'Team plan, 1 seat, {length}');
  assert.equal(text(enPart, 'brTeam'), '{count} seats × {unit}');
  assert.equal(text(enPart, 'brTeam_one'), '1 seat × {unit}');
  assert.equal(text(viPart, 'itemAdd'), 'Thêm {count} seat gói Team');
  assert.equal(text(viPart, 'itemTeam'), 'Gói Team, {count} seat, {length}');
});