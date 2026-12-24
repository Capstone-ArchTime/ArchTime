// Terms, Privacy, FAQ and Support: reachable signed in or not, linked from the landing page, sign-in and both account
// menus, the FAQ search, and the problem report of the Support page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { INFO_PAGES, LEGAL_UPDATED, supportEmail } from '../src/features/info-pages.ts';
import { PUBLIC_PAGES, needsShell } from '../src/features/public-pages.ts';
import { filterFaq, fold } from '../src/features/faq-search.ts';
import { buildReport, mailtoLink, REPORT_TOPICS } from '../src/features/support-report.ts';
import { en } from '../src/i18n/messages/en.ts';
import { vi } from '../src/i18n/messages/vi.ts';

const root = path.resolve(import.meta.dirname, '..');
const read = file => readFileSync(path.join(root, file), 'utf8');

test('each page is a public route outside the sign-in guard, opened without the shell', () => {
  const app = read('src/App.tsx');
  const guard = app.indexOf('<Route element={<Guarded />}>');
  for (const p of INFO_PAGES) {
    assert.equal(PUBLIC_PAGES[p.path], p.page, p.path);
    assert.equal(needsShell(p.path), false, p.path);
    const at = app.indexOf(`<Route path="${p.path}" element={<${p.page} />} />`);
    assert.ok(at > 0 && at < guard, `${p.path} is declared before the guarded routes`);
  }
});

test('each page has a name in both languages', () => {
  for (const p of INFO_PAGES) { assert.ok(en[p.label], p.label); assert.ok(vi[p.label], p.label); }
});

test('linked from the landing page, sign-in, and both account menus', () => {
  assert.match(read('src/pages/HomePage.tsx'), /INFO_PAGES\.map/);
  const login = read('src/pages/Login.tsx');
  for (const to of ['/terms', '/privacy', '/faq', '/support']) assert.ok(login.includes(`to="${to}"`), `sign-in links ${to}`);
  assert.match(login, /\{isRegister && \(\s*<p[^>]*>\s*\{t\.rich\('auth\.agree'/, 'the agreement is said on the register form only');
  assert.match(read('src/components/AccountMenu.tsx'), /to="\/support"/);
  assert.match(read('src/components/layout/DashboardLayout.tsx'), /to="\/support"/);
});

test('the legal date is the same day in every time zone', () => {
  assert.doesNotMatch(LEGAL_UPDATED, /Z$|[+-]\d\d:\d\d$/);
  const d = new Date(LEGAL_UPDATED);
  assert.deepEqual([d.getFullYear(), d.getMonth(), d.getDate()], [2026, 11, 24]);
});

test('a support address is used only when it is one', () => {
  assert.equal(supportEmail(' help@example.com '), 'help@example.com');
  for (const bad of [undefined, '', 'nobody', 'a@b', 'a b@c.d', 'x@y@z.com', 42]) assert.equal(supportEmail(bad), undefined, String(bad));
});

const GROUPS = [
  { id: 'a', title: 'A', items: [{ id: '1', q: 'Tôi quên mật khẩu.', a: 'Chọn “Quên mật khẩu?”.' }, { id: '2', q: 'AI credit là gì?', a: 'Credit hằng tháng.' }] },
  { id: 'b', title: 'B', items: [{ id: '3', q: 'Đổi ngôn ngữ', a: 'Dùng nút ở đầu trang.' }] },
];

test('FAQ search ignores case and Vietnamese marks, and needs every word', () => {
  assert.equal(fold('Đổi MẬT khẩu'), 'doi mat khau');
  assert.deepEqual(filterFaq(GROUPS, 'mat khau').flatMap(g => g.items.map(i => i.id)), ['1']);
  assert.deepEqual(filterFaq(GROUPS, 'doi ngon ngu').map(g => g.id), ['b'], 'groups without a match are left out');
  assert.deepEqual(filterFaq(GROUPS, 'credit thang').flatMap(g => g.items.map(i => i.id)), ['2'], 'a word may be in the answer');
  assert.deepEqual(filterFaq(GROUPS, 'credit khau'), [], 'every word must match');
  assert.equal(filterFaq(GROUPS, '   ').length, 2, 'an empty query shows everything');
});

test('the report says what helps and never a token; a mailto keeps line breaks and "&"', () => {
  assert.ok(REPORT_TOPICS.includes('data') && REPORT_TOPICS.includes('billing'));
  const now = new Date('2026-12-24T03:00:00Z');
  const text = buildReport({ topic: 'Payment', where: '  ', what: ' Paid, plan not active. Order 123 ', language: 'en', account: { email: 'a@b.co', role: 'developer-analyst' }, browser: 'UA', now });
  assert.equal(text, 'Topic: Payment\n\nWhat happened:\nPaid, plan not active. Order 123\n\n---\nAccount: a@b.co (developer-analyst)\nBrowser: UA\nLanguage: en\nTime: 2026-12-24T03:00:00.000Z');
  const signedOut = buildReport({ topic: 'Khác', where: '/p/1/compare', what: 'x', language: 'vi', browser: 'UA', now });
  assert.match(signedOut, /^Chủ đề: Khác\nỞ đâu: \/p\/1\/compare\n/);
  assert.match(signedOut, /Tài khoản: \(chưa đăng nhập\)/);
  const link = mailtoLink('help@example.com', '[ArchTime] A & B', 'one\ntwo&three');
  assert.equal(link, 'mailto:help@example.com?subject=%5BArchTime%5D%20A%20%26%20B&body=one%0Atwo%26three');
});
