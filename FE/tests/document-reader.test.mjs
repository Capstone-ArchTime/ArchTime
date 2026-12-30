import test from 'node:test';
import assert from 'node:assert/strict';
import { readDocumentSources } from '../src/features/document-sources.ts';
import { findQuote, indexText, locateQuote, prepareQuote, searchText } from '../src/features/document-text.ts';
import { rememberPage, rememberedPage } from '../src/features/reader-memory.ts';
import { onceMoreIfLost } from '../src/features/lost-connection.ts';
import { createReaderStore, pathDocuments } from '../src/features/reader-store.ts';
import { fromStored } from '../src/features/chat-history.ts';
import { createMentorStore } from '../src/features/mentor-store.ts';

const source = { fileId: 'f1', name: 'Slides.pdf', type: 'pdf', ref: 'trang 14', page: 14, quote: '90.9%' };
const lines = (...rows) => rows.map(str => ({ str, hasEOL: true }));
/** What a match covers, as the page has it. */
const words = (pieces, ranges) => ranges.map(r => pieces[r.item].str.slice(r.start, r.end)).join('|');
const quoteIn = (pieces, quote, run) => { const m = findQuote(indexText(pieces), prepareQuote(quote), run); return m && { share: m.share, words: words(pieces, m.ranges) }; };
const book = pages => { const read = []; return { read, pages: pages.length, textOf: async n => { read.push(n); return indexText(lines(...pages[n - 1])); } }; };

test('sources are read as the server sends them; what cannot be opened is left out', () => {
  assert.deepEqual(readDocumentSources([source]), [source]);
  assert.deepEqual(readDocumentSources([null, 3, {}, { ...source, fileId: '' }, { ...source, type: 'exe' }]), []);
  for (const none of [undefined, null, 'x', {}]) assert.deepEqual(readDocumentSources(none), []);
  assert.equal(readDocumentSources([source, { ...source }]).length, 1, 'the same place twice is one source');
});
test('a page is a whole number from 1; a Word paragraph never becomes one', () => {
  for (const page of [0, -1, 1.5, '14', null]) assert.equal('page' in readDocumentSources([{ ...source, page }])[0], false);
  const [word] = readDocumentSources([{ fileId: 'r', name: 'Report7.docx', type: 'docx', ref: 'đoạn 3169', quote: '7 days' }]);
  assert.equal(word.page, undefined);
  assert.equal(word.ref, 'đoạn 3169');
});
test('an OCR area is kept only when it lies on the page', () => {
  const rect = r => readDocumentSources([{ ...source, rect: r }])[0].rect;
  assert.deepEqual(rect({ x: .1, y: .2, width: .3, height: .4 }), { x: .1, y: .2, width: .3, height: .4 });
  assert.equal(rect({ x: .75, y: 0, width: .5, height: 1 }).width, .25);
  for (const bad of [{ x: 10, y: 20, width: 300, height: 40 }, { x: 0, y: 0, width: 0, height: 1 }, { x: 0, y: 0 }, 'all', { x: NaN, y: 0, width: 1, height: 1 }]) assert.equal(rect(bad), undefined);
});

test('a quote is found over line breaks, many spaces and pieces of words', () => {
  const pieces = lines('Keep source  code for', 'seven', 'days, then delete it.');
  assert.deepEqual(quoteIn(pieces, 'source code   for seven\ndays'), { share: 1, words: 'source  code for|seven|days' });
  assert.equal(quoteIn([{ str: 'Order' }, { str: 'Ready' }, { str: 'T47 is sent' }], 'OrderReadyT47').share, 1);
  assert.equal(quoteIn(lines('an event-dri-', 'ven service'), 'event-driven service').share, 1, 'a word cut at the end of a line');
});
test('ligatures, soft hyphens and curly quotes match plain letters', () => {
  assert.deepEqual(quoteIn(lines('The ﬁrst work\u00adﬂow “runs”'), 'first workflow "runs"'), { share: 1, words: 'ﬁrst work\u00adﬂow “runs”' });
  assert.deepEqual(quoteIn(lines('eﬃcient'), 'fici'), { share: 1, words: 'ﬃci' }, 'part of a ligature marks the whole sign');
});
test('Vietnamese matches however its accents are stored', () => {
  const composed = 'Dữ liệu được giữ bảy ngày', apart = composed.normalize('NFD');
  assert.equal(quoteIn(lines(apart), composed).words, apart);
  assert.equal(quoteIn(lines(composed), apart).words, composed);
  assert.equal(quoteIn([{ str: 'bảy nga' }, { str: '\u0300' }, { str: 'y' }], 'bảy ngày').share, 1, 'an accent as a piece of its own');
  assert.equal(quoteIn(lines('Du lieu duoc giu bay ngay'), composed).share, 1, 'a PDF that lost its accents');
});
test('list signs and table bars around the text do not matter', () => {
  assert.equal(quoteIn(lines('• Precision', '90.9%', 'Recall', '27.3%'), 'Precision | 90.9% | Recall | 27.3%').share, 1);
});
test('letters outside the basic plane keep every place right', () => {
  const pieces = lines('😀 𝐀bc target word');
  assert.equal(quoteIn(pieces, 'target word').words, 'target word');
});

test('what is not on the page is not found', () => {
  const page = lines('Source code is kept for 30 days and then removed.');
  assert.equal(quoteIn(page, 'Source code is kept for 7 days and then removed.', 24), null);
  assert.equal(quoteIn(page, 'Payments are retried three times by the billing service'), null);
  assert.equal(prepareQuote(' … | – '), null);
});
test('a slide read in another order still matches line by line', () => {
  const got = quoteIn(lines('Results', '27.3% recall', '90.9% precision'), '90.9% precision\n27.3% recall', 14);
  assert.equal(got.share, 1);
  assert.equal(got.words, '27.3% recall|90.9% precision');
});

test('with a page, only that page is read', async () => {
  const b = book([['90.9% of findings'], ['other'], ['90.9% of findings']]);
  const got = await locateQuote({ quote: '90.9% of findings', page: 3, ...b });
  assert.deepEqual([got.places.map(p => p.page), got.whole, b.read], [[3], true, [3]]);
});
test('a quote that is not on the named page is not looked up elsewhere, nor made up', async () => {
  const b = book([['90.9% of findings'], ['nothing of the kind']]);
  assert.equal(await locateQuote({ quote: '90.9% of findings', page: 2, ...b }), null);
  assert.equal(await locateQuote({ quote: 'x y z', page: 9, ...b }), null);
});
test('without a page (Word), every page is searched until the passage is whole', async () => {
  const text = 'Temporary source code is deleted after 7 days by a scheduled job.';
  const b = book([['Contents'], ['Temporary source code is deleted when asked.'], ['Intro', text.slice(0, 30), text.slice(30)], ['never read']]);
  const got = await locateQuote({ quote: text, ...b });
  assert.deepEqual([got.places.map(p => p.page), got.whole, b.read], [[3], true, [1, 2, 3]]);
  assert.equal(await locateQuote({ quote: 'Nothing in this report says anything like it at all', ...book([['a'], ['b']]) }), null);
});
test('a passage that goes on over the page is marked on both', async () => {
  const b = book([['x'], ['Header', 'Temporary source code of a workspace is deleted', 'Footer 2'], ['Header', 'after 7 days by a job.', 'More'], ['y']]);
  const got = await locateQuote({ quote: 'Temporary source code of a workspace is deleted after 7 days by a job.', ...b });
  assert.deepEqual([got.places.map(p => p.page), got.whole], [[2, 3], true]);
});
test('part of a passage is shown as such, in whole words, and never with another number', async () => {
  const at = (quote, ...rows) => locateQuote({ quote, page: 1, ...book([rows]) });
  const page = 'Source code is kept for 30 days and then removed by a job.';
  assert.equal(await at('Source code is kept for 7 days and then removed by a job.', page), null);
  assert.equal(await at('Project data doubles unsupported claims', 'Project data cuts unsupported claims from 90.9% to 27.3%.'), null);
  const got = await at('Temporary source code is kept for 30 days and then removed by a job.', page);
  assert.equal(got.whole, false);
  assert.equal(words(lines(page), got.places[0].match.ranges), page);
});
test('a search that is stopped gives nothing', async () => {
  assert.equal(await locateQuote({ quote: 'a passage', ...book([['a passage']]), stopped: () => true }), null);
});

test('search ignores case and accents, but keeps words apart', () => {
  const pieces = lines('Dữ liệu và DỮ LIỆU', 'to day', 'today'), index = indexText(pieces);
  const found = q => searchText(index, q).map(r => words(pieces, r));
  assert.deepEqual(found('du lieu'), ['Dữ liệu', 'DỮ LIỆU']);
  assert.deepEqual(found('dữ liệu'), ['Dữ liệu', 'DỮ LIỆU']);
  assert.deepEqual(found('dư liệu'), []);
  assert.deepEqual(found('today'), ['today']);
  assert.deepEqual(found('to day'), ['to day']);
  assert.deepEqual(found('  '), []);
});

test('the page is remembered by person, workspace and file', () => {
  const kept = new Map(), before = globalThis.localStorage;
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: k => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) } });
  try {
    rememberPage('u1', 'p1', 'f1', 14);
    assert.equal(rememberedPage('u1', 'p1', 'f1'), 14);
    for (const other of [['u2', 'p1', 'f1'], ['u1', 'p2', 'f1'], ['u1', 'p1', 'f2'], ['u1|p1', 'f1', '']]) assert.equal(rememberedPage(...other), 1);
    for (let i = 0; i < 250; i++) rememberPage('u1', 'p1', `n${i}`, 2, 1e15 + i);
    assert.equal(rememberedPage('u1', 'p1', 'f1'), 1, 'the oldest are dropped');
    assert.equal(rememberedPage('u1', 'p1', 'n249'), 2);
    for (const key of kept.keys()) kept.set(key, '[broken');
    assert.equal(rememberedPage('u1', 'p1', 'n249'), 1);
  } finally { Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: before }); }
});

test('a path gives its uploaded documents once each, in order, without links', () => {
  const up = (fileId, type = 'pdf') => ({ material: { source: 'upload', fileId, name: fileId, type } });
  assert.deepEqual(pathDocuments([up('b', 'docx'), {}, { material: { source: 'link', url: 'https://x.test', name: 'x', type: 'pdf' } }, up('a'), up('b', 'docx')]).map(d => d.fileId), ['b', 'a']);
});
test('asking for the same source again shows it again; the path stays known between sources', () => {
  const store = createReaderStore(), siblings = [{ fileId: 'f1', name: 'a', type: 'pdf' }];
  let told = 0; store.subscribe(() => told++);
  store.open({ projectId: 'p', document: siblings[0], siblings, pathId: 'path' });
  store.openSource('p', source); const first = store.get().turn;
  store.openSource('p', source);
  assert.ok(store.get().turn > first);
  assert.equal(store.get().siblings, siblings);
  store.openSource('q', source);
  assert.equal(store.get().siblings, undefined, 'another workspace, another path');
  store.close(); store.close();
  assert.equal(told, 5);
});

test('saved answers bring their sources back; older ones and questions have none', () => {
  const at = '2026-12-29T08:00:00.000Z', id = p => p;
  const [answer, old, question] = fromStored([
    { role: 'assistant', content: 'a', documentSources: [source, { type: 'pdf' }], createdAt: at },
    { role: 'assistant', content: '📄 Slides.pdf, trang 14', createdAt: at },
    { role: 'user', content: 'q', documentSources: [source], createdAt: at }], id);
  assert.deepEqual(answer.documentSources, [source]);
  assert.equal('documentSources' in old, false);
  assert.equal('documentSources' in question, false);
});
test('a new answer carries its sources', async () => {
  const reply = documentSources => ({ answer: 'a', evidence: null, model: { name: 'm', host: 'h', external: false }, conversation: { id: 'c', title: 't' }, documentSources });
  for (const [sent, want] of [[[source], [source]], [undefined, undefined], ['x', undefined]]) {
    const store = createMentorStore({ ask: async () => reply(sent), load: async () => [] });
    store.setAccount('u'); store.setRoute('p', '/x');
    await store.send('p', 'q');
    assert.deepEqual(store.get('p').messages.at(-1).documentSources, want);
  }
});

test('a lost connection is tried once more, a refusal is not', async () => {
  const lost = () => new Error('unreachable', { cause: new TypeError('Failed to fetch') });
  const run = async (failures, signal = new AbortController().signal) => {
    let calls = 0;
    const load = async () => { const error = failures[calls++]; if (error) throw error; return 'opened'; };
    const result = await onceMoreIfLost(load, signal, 1).catch(error => error);
    return { calls, result };
  };
  assert.deepEqual(await run([lost()]), { calls: 2, result: 'opened' });
  const twice = await run([lost(), lost()]);
  assert.equal(twice.calls, 2);
  assert.equal(twice.result.message, 'unreachable');
  assert.equal((await run([new Error('refused')])).calls, 1);
  const closed = new AbortController(); closed.abort();
  assert.equal((await run([lost()], closed.signal)).calls, 1);
});
