import './register-tsx.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { mockGlobal } from './mock-global.mjs';
import { ApiError, apiDownload, apiRequest } from '../src/api/client.ts';
import { isAiUnavailable, localizeServerMessage, setLanguage } from '../src/i18n/index.ts';
import { attention, parseServices } from '../src/features/admin-system.ts';
import { aiReadingModelFor } from '../src/features/architecture/ai-reading.ts';
import { aiAccess, refineOutlook } from '../src/features/architecture/refine-mode.ts';
import { createMentorStore } from '../src/features/mentor-store.ts';
import { revisionsWithoutComponents } from '../src/features/component-matching.ts';
import { healthDetail, healthProblem, isOldCheck } from '../src/features/model-health.ts';
Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, writable: true, value: undefined });
Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: undefined });
const { cannotPreview, documentMentorProblem } = await import('../src/features/reader-files.ts');
const { costTotal, formatCost, formatCostTotal, formatRunCost, priceStateOf } = await import('../src/features/llm-api.ts');
const storage = () => { const v = new Map(); return { getItem: k => v.get(k) ?? null, setItem: (k, x) => v.set(k, x) }; };
const answer = (t, status, error) => {
  mockGlobal(t, 'sessionStorage', storage()); mockGlobal(t, 'localStorage', storage());
  t.mock.method(globalThis, 'fetch', async () => Response.json({ success: false, error }, { status }));
};
const failed = promise => promise.then(() => assert.fail('it must fail'), error => error);

// What the server said on production when it could not open the stored key.
const KEY = 'The stored API key could not be decrypted (LLM_SECRET_KEY changed?). Enter the key again.';
const OLD = `The model "Gemini Flash" is misconfigured: ${KEY}`;
const SETTING = /[A-Z]+_[A-Z]+|decrypt|misconfigured/;

test('an AI that is not set up is explained in both languages without naming a setting of the server', async t => {
  t.after(() => setLanguage('en'));
  const cases = [[OLD, 'BAD_REQUEST'], ['anything', 'AI_UNAVAILABLE'], ['LLM_PROVIDER is gemini but GEMINI_API_KEY is not set.', 'BAD_REQUEST'], ['LLM_BASE_URL and LLM_MODEL are required for an openai-compatible provider.', undefined]];
  for (const [language, says] of [['en', /system administrator/], ['vi', /quản trị viên hệ thống/]]) {
    await setLanguage(language);
    for (const [text, code] of cases) {
      const shown = localizeServerMessage(text, code);
      assert.match(shown, says, text);
      assert.doesNotMatch(shown, SETTING, text);
    }
    const job = localizeServerMessage(`Failed: ${OLD}`);
    assert.match(job, language === 'en' ? /^Failed: AI is not/ : /^Thất bại: AI hiện/);
    assert.doesNotMatch(job, SETTING);
    // The same secret seals Jira and repository tokens: those are not an AI problem.
    assert.doesNotMatch(localizeServerMessage(KEY), SETTING);
    assert.doesNotMatch(localizeServerMessage(KEY), /\bAI\b/);
  }
  await setLanguage('en');
  for (const text of ['The model "X" is turned off.', 'Workspace not found.', 'Failed: clone refused']) assert.equal(localizeServerMessage(text), text, 'other sentences stay as sent');
});

test('the mentor does not offer to ask again when its AI is not set up, and still does when the server is only busy', async t => {
  mockGlobal(t, 'sessionStorage', storage()); mockGlobal(t, 'localStorage', storage());
  const ask = async error => {
    const store = createMentorStore({ ask: async () => { throw error; }, load: async () => [] });
    store.setAccount('u');
    store.setRoute('p1', '/a');
    await store.send('p1', 'why?');
    return store.get('p1').messages.at(-1);
  };
  const off = await ask(new ApiError('safe words', 503, 'AI_UNAVAILABLE'));
  assert.equal(off.isError, true);
  assert.equal(off.retryAt, undefined);
  assert.equal((await ask(new ApiError('busy', 503, 'SERVICE_UNAVAILABLE'))).retryAt, 0);
  assert.equal(isAiUnavailable(new ApiError('safe', 400, 'BAD_REQUEST', undefined, OLD)), true, 'a server that sends no code yet');
});

test('a question about a document names the local model it needs, in the language of the page', async t => {
  t.after(() => setLanguage('en'));
  const sent = 'Tài liệu học chỉ dùng với mô hình cục bộ được cho phép. Hãy chọn mô hình nội bộ hoặc mở cuộc trò chuyện mới không kèm tài liệu.';
  answer(t, 403, { code: 'FORBIDDEN', message: sent });
  const en = await failed(apiRequest('/projects/p/chat'));
  assert.match(en.message, /never sent to an outside AI service/);
  assert.equal(en.status, 403);
  await setLanguage('vi');
  assert.match((await failed(apiRequest('/projects/p/chat'))).message, /không bị gửi tới dịch vụ AI bên ngoài/);
});

test('a preview the server cannot make is told apart from one that is only busy or late', async t => {
  t.after(() => setLanguage('en'));
  const none = 'Document preview is not available on this server. You can still download the document.';
  for (const language of ['en', 'vi']) {
    await setLanguage(language);
    answer(t, 503, { code: 'SERVICE_UNAVAILABLE', message: none });
    const error = await failed(apiDownload('/preview'));
    assert.equal(cannotPreview(error), true, language);
    assert.match(error.message, language === 'en' ? /download/ : /tải tài liệu về/);
  }
  for (const [error, expected] of [
    [{ code: 'SERVICE_UNAVAILABLE', message: 'x', reason: 'no_converter' }, true], [{ code: 'SERVICE_UNAVAILABLE', message: none, reason: 'busy' }, false],
    [{ code: 'SERVICE_UNAVAILABLE', message: 'Too many documents are being prepared. Try again in a minute.' }, false],
    [{ code: 'SERVICE_UNAVAILABLE', message: 'Converting this document took too long. You can still download it.' }, false],
  ]) { answer(t, 503, error); assert.equal(cannotPreview(await failed(apiDownload('/preview'))), expected, JSON.stringify(error)); }
  assert.equal(cannotPreview(new Error('lost')), false);
});

test('Compare finds which revisions have no components: one, the other or both, and none for another problem', async () => {
  const error = new ApiError('localised', 400, 'BAD_REQUEST', undefined, 'Snapshot aaa has no components yet. Generate its architecture first.');
  const find = (statuses, cause = error) => {
    const asked = [];
    return revisionsWithoutComponents('p', ['base', 'target'], cause, async (_p, id) => { asked.push(id); if (statuses[id] === 'lost') throw new Error('lost'); return { status: statuses[id] }; }).then(missing => ({ missing, asked }));
  };
  assert.deepEqual((await find({ base: 'missing', target: 'ready' })).missing, ['base'], 'the page used to open the target here');
  assert.deepEqual((await find({ base: 'ready', target: 'missing' })).missing, ['target']);
  assert.deepEqual((await find({ base: 'missing', target: 'missing' })).missing, ['base', 'target']);
  assert.deepEqual((await find({ base: 'lost', target: 'missing' })).missing, ['target'], 'nothing is said about one that could not be asked');
  const other = await find({ base: 'missing', target: 'missing' }, new ApiError('no', 403, 'FORBIDDEN'));
  assert.deepEqual(other, { missing: [], asked: [] });
});

test('only those who may group get links to the revisions to group; others are told whom to ask', async () => {
  const { default: Panel } = await import('../src/components/compare/ComponentMatchPanel.tsx');
  const show = props => renderToStaticMarkup(createElement(MemoryRouter, null, createElement(Panel, { projectId: 'p', baseId: 'b', targetId: 't', result: null, error: 'the sentence', loading: false, ...props })));
  const base = { id: 'b', name: 'v1' }, target = { id: 't', name: 'v2' };
  const one = show({ missing: [base], canReview: true });
  assert.match(one, /Open v1 to group/);
  assert.match(one, /snapshot=b/);
  assert.doesNotMatch(one, /snapshot=t|v2/);
  const both = show({ missing: [base, target], canReview: true });
  assert.match(both, /v1 and v2/);
  assert.match(both, /snapshot=b[\s\S]*snapshot=t/);
  const member = show({ missing: [base, target], canReview: false });
  assert.match(member, /v1 and v2/);
  assert.match(member, /Ask a project manager/);
  assert.doesNotMatch(member, /<a /);
  assert.match(show({}), /the sentence[\s\S]*Open base revision/, 'another problem keeps its own words');
});

test('the last check of a model: what went wrong, without the words that name a setting', () => {
  const down = { status: 'down', error: KEY };
  assert.equal(healthProblem(down), 'key');
  assert.equal(healthDetail(down), undefined);
  assert.equal(healthProblem({ status: 'down', error: 'x', errorKind: 'key_unreadable' }), 'key');
  assert.equal(healthProblem({ status: 'down', errorKind: 'key_missing' }), 'no_key');
  assert.equal(healthProblem({ status: 'down', errorKind: 'configuration' }), 'config');
  assert.equal(healthProblem({ status: 'degraded', errorKind: 'rate_limit' }), 'rate_limit');
  assert.equal(healthProblem({ status: 'down', errorKind: 'something new' }), 'other');
  assert.equal(healthDetail({ status: 'down', errorKind: 'auth', error: ' 401 ' }), '401');
  for (const status of ['up', 'unknown']) assert.equal(healthProblem({ status, error: KEY }), null);
  const now = Date.parse('2027-01-02T12:00:00Z');
  assert.equal(isOldCheck('2027-01-01T11:00:00Z', now), true);
  assert.equal(isOldCheck('2027-01-02T11:00:00Z', now), false);
  assert.equal(isOldCheck(undefined, now), false);
});

test('the dashboard warns about saved keys nobody can read, and not about a missing price as if the AI were silent', () => {
  const at = services => attention(parseServices({ services }), null);
  assert.deepEqual(at({ secrets: { status: 'degraded', errorCode: 'secrets_unreadable' }, aiProviders: { status: 'down' } }), ['secrets', 'ai']);
  assert.deepEqual(at({ aiProviders: { status: 'degraded', errorCode: 'price_unset' }, documentPreview: { status: 'degraded', configured: false } }), []);
});

test('the reason the server gives decides what is said, in both languages', () => {
  const said = (code, reason, language) => localizeServerMessage('Some new sentence.', code, language, reason);
  assert.match(said('FORBIDDEN', 'local_model_required', 'en'), /never sent to an outside AI service/);
  assert.match(said('FORBIDDEN', 'local_model_required', 'vi'), /không bị gửi/);
  assert.match(said('SERVICE_UNAVAILABLE', 'model_unavailable', 'en'), /AI is not available/);
  assert.equal(said('FORBIDDEN', 'something_else', 'en'), 'Some new sentence.');
  assert.equal(documentMentorProblem({ available: false, reason: 'local_model_required' }), 'mentorLocal');
  assert.equal(documentMentorProblem({ available: false, reason: 'model_unavailable' }), 'mentorDown');
  assert.equal(documentMentorProblem({ available: true, reason: null }), null);
  assert.equal(documentMentorProblem(undefined), null, 'an older server does not say');
});

test('a document the server failed to read is not called a damaged one, in both languages', () => {
  const said = (text, language, reason) => localizeServerMessage(text, 'X', language, reason);
  assert.match(said('New.', 'en', 'document_reader_failed'), /stopped while it was reading.*does not mean the file is damaged/);
  assert.match(said('New.', 'vi', 'document_reader_failed'), /bị gián đoạn.*không có nghĩa là tệp bị hỏng/);
  assert.match(said('New.', 'en', 'document_unreadable'), /No text could be read/);
  // The sentences the server words in Vietnamese read in the language of the page.
  for (const [text, en, vi] of [
    ['Không đọc được nội dung. Kiểm tra tệp, mật khẩu và số trang cần đọc.', /No text could be read/, /Không đọc được chữ nào/],
    ['Đang nhận dạng bản scan dài trên máy. Vui lòng hỏi lại sau ít phút.', /still recognizing/, /vẫn đang nhận dạng/],
    ['Máy chủ đang đọc nhiều tài liệu. Vui lòng hỏi lại sau ít giây.', /reading several documents/, /đang đọc nhiều tài liệu/],
    ['Câu hỏi này cần mô hình thị giác cục bộ. Hãy chọn mô hình hỗ trợ hình ảnh.', /cannot read pictures/, /không đọc được hình/],
  ]) { assert.match(said(text, 'en'), en); assert.match(said(text, 'vi'), vi); }
});

test('a model the server cannot use is never run', () => {
  const broken = { id: 'x', displayName: 'X', external: true, available: false }, local = { id: 'l', displayName: 'L', external: false, available: false }, good = { id: 'g', displayName: 'G', external: true };
  assert.deepEqual([refineOutlook(null, broken).blocked, refineOutlook(null, broken).unavailable], [true, true]);
  assert.equal(refineOutlook(null, good).blocked, false);
  const all = models => ({ models, defaultModelId: 'x', allowUserModelChoice: true });
  assert.equal(aiReadingModelFor(all([broken, local, good]), undefined, null).name, 'G');
  assert.equal(aiReadingModelFor(all([broken, local]), undefined, null), null);
});

test('the dashboard tells lost keys from old ones and from a count that failed', () => {
  const services = s => parseServices({ services: { secrets: s } }), at = s => attention(services(s), null);
  const kinds = [{ kind: 'aiModels', unreadable: 1 }, { kind: 'jiraTokens', unreadable: 0 }, { kind: 'agentTokens', unreadable: 4 }];
  assert.deepEqual(services({ status: 'degraded', errorCode: 'secrets_unreadable', details: { kinds } })[0].unreadable, [{ kind: 'aiModels', count: 1 }]);
  assert.deepEqual(at({ status: 'healthy', errorCode: 'secrets_old_key' }), ['oldKeys']);
  assert.deepEqual(at({ status: 'degraded', errorCode: 'unreadable' }), [], 'not counted is not lost');
});

test('a total with runs of unknown price is not shown as nothing', async () => {
  assert.deepEqual(costTotal({ cost: 0 }), { value: '$0' }, 'an older server, or a free model');
  assert.deepEqual(costTotal({ cost: 0, unpricedRuns: 0 }), { value: '$0' });
  assert.deepEqual(costTotal({ cost: 0, unpricedRuns: 3 }), { value: 'no price set', note: '3 runs have no price' });
  assert.equal(formatCostTotal({ runs: 3, cost: 0, unpricedRuns: 3 }), 'no price set (3 runs have no price)');
  assert.equal(formatCostTotal({ runs: 5, cost: 0, unpricedRuns: 2 }), '$0 (2 runs have no price)', 'the other three ran on a free model');
  assert.equal(formatCostTotal({ cost: 2, unpricedRuns: 1 }), '$2.00 (1 run has no price)');
  await setLanguage('vi');
  try { assert.equal(formatCostTotal({ cost: 0, unpricedRuns: 3 }), 'chưa nhập giá (3 lần chạy chưa có giá)'); } finally { await setLanguage('en'); }
});

test('another model can be picked when the default one is broken', () => {
  const broken = { id: 'x', available: false }, good = { id: 'g', available: true }, list = (models, allowUserModelChoice = true) => ({ models, allowUserModelChoice });
  assert.deepEqual(aiAccess(list([broken, good]), broken, false), { ready: false, mustChoose: true });
  assert.deepEqual(aiAccess(list([broken, good]), good, false), { ready: true, mustChoose: false }, 'the picked one works without the default');
  assert.deepEqual(aiAccess(list([good]), undefined, false), { ready: false, mustChoose: true }, 'no default at all, or one that is not offered');
  assert.deepEqual(aiAccess(list([broken, good], false), broken, false), { ready: false, mustChoose: false }, 'the administrator turned the choice off');
  assert.deepEqual(aiAccess(list([broken]), broken, false), { ready: false, mustChoose: false });
  assert.deepEqual(aiAccess(list([{ id: 'x' }, { id: 'g' }]), { id: 'x' }, false), { ready: false, mustChoose: false }, 'an older server does not say');
  assert.deepEqual(aiAccess(null, undefined, true), { ready: true, mustChoose: false });
});

test('every AI feature says the same safe thing when the provider gives no answer', async () => {
  const cases = [['AI_UNAVAILABLE', 'auth'], ['AI_UNAVAILABLE', 'billing'], ['AI_UNAVAILABLE', 'model_unavailable'], ['AI_UNAVAILABLE', 'model_not_configured']];
  for (const [code, reason] of cases) assert.equal(localizeServerMessage('Key sk-123 of account 42 was refused', code, 'en', reason), localizeServerMessage('x', 'AI_UNAVAILABLE', 'en'), 'nothing the provider said');
  const sent = ['The AI service is busy. Try again in a moment.', 'The AI service took too long to answer. Try again.', 'The AI service could not finish its answer. Try again or choose another model.',
    'The AI service could not answer. Try again.', 'This workspace has more data than the model can take in one request.'];
  await setLanguage('vi');
  try { for (const text of sent) assert.match(localizeServerMessage(text), /[ạảãàáâậầấẩẫăắằặẳẵóòọõỏôộổỗồốơờớợởỡéèẻẹẽêếềệểễúùụủũưựữửừứíìịỉĩýỳỷỵỹđ]/, text); } finally { await setLanguage('en'); }
});

test('a server without a default model is not called silent', () => {
  const at = errorCode => attention(parseServices({ services: { aiProviders: { status: 'degraded', errorCode } } }), null);
  assert.deepEqual([at('no_default_model'), at('model_down')], [['noDefault'], ['ai']]);
});

test('a price of zero is not called free', () => {
  assert.equal(formatCost(0), '$0');
  assert.equal(formatCost(0, 'VND'), 'VND 0');
  assert.equal(formatCost(undefined), '–');
  assert.equal(formatCost(0.5), '$0.500');
  const zero = { inputPerMTok: 0, outputPerMTok: 0 };
  assert.equal(priceStateOf({ external: true, pricing: zero }), 'unset');
  assert.equal(priceStateOf({ external: true }), 'unset');
  assert.equal(priceStateOf({ external: false, pricing: zero }), 'free');
  assert.equal(priceStateOf({ external: true, pricing: { ...zero, free: true } }), 'free', 'only when an administrator said so');
  assert.equal(priceStateOf({ external: true, pricing: { ...zero, outputPerMTok: 2 } }), 'set');
  assert.equal(priceStateOf({ external: false, pricing: zero, priceState: 'unset' }), 'unset', 'the server knows better');
  assert.equal(formatRunCost({ amount: 0, currency: 'USD', priced: false }), null);
  assert.equal(formatRunCost({ amount: 0, currency: 'USD' }), '$0');
});

test('the model list has a row of its own where the top bar is too narrow for it', async () => {
  const { default: ModelBar, PICKER_IN_HEADER } = await import('../src/components/architecture/ModelBar.tsx');
  const model = (id, available) => ({ id, key: id, displayName: id, provider: 'gemini', model: id, host: 'h', external: false, pricing: { inputPerMTok: 1, outputPerMTok: 1, currency: 'USD' }, health: 'up', isDefault: false, recommended: false, score: null, estimate: null, available });
  const html = (models, mustChoose, allowUserModelChoice = true, value = undefined) => renderToStaticMarkup(createElement(ModelBar, { models: { models, defaultModelId: 'x', allowUserModelChoice }, value, onChange() {}, mustChoose, hint: 'Choose another one.' }));
  const classes = text => /class="([^"]*)"/.exec(text)[1].split(' ');
  const forced = html([model('x', false), model('g', true)], true), usual = html([model('x', true), model('g', true)], false);
  // One of the two is shown at every width: the top bar from xl, the row below it.
  assert.deepEqual(PICKER_IN_HEADER.split(' '), ['hidden', 'xl:inline-flex']);
  for (const text of [forced, usual]) assert.ok(classes(text).includes('xl:hidden'));
  assert.ok(classes(forced).includes('flex') && !classes(forced).includes('hidden'), 'on a phone too, as nothing works without choosing');
  assert.match(forced, /role="status"[^>]*>Choose another one\./);
  assert.ok(classes(usual).includes('hidden') && classes(usual).includes('lg:flex'), 'below lg the default is used, as before');
  assert.doesNotMatch(usual, /role="status"/);
  assert.ok(!classes(html([model('x', false), model('g', true)], false, true, 'g')).includes('hidden'), 'a choice stays visible and can be changed');
  assert.notEqual(html([model('g', true)], true), '', 'a single other model is offered');
  for (const nothing of [html([model('x', true)], false), html([model('x', false), model('g', true)], true, false)]) assert.equal(nothing, '', 'no empty row');
});
