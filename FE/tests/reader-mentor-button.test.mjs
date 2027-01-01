import './register-tsx.mjs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// The reader brings its style sheet, and PDF.js, which wants a browser; neither is used before a page is drawn.
// The conversation is read as the browser does: rendering to text asks for the same snapshot under another name.
registerHooks({ load(url, context, next) {
  if (/\.css$|\/components\/reader\/pdf\.ts$/.test(url)) return { format: 'module', source: 'export const openPdf = null, drawPage = null, drawText = null;', shortCircuit: true };
  const loaded = next(url, context);
  if (!url.endsWith('/features/ask-ai-context.ts')) return loaded;
  const source = String(loaded.source).replace('() => mentorStore.get(projectId))', '() => mentorStore.get(projectId), () => mentorStore.get(projectId))');
  assert.notEqual(source, String(loaded.source));
  return { ...loaded, source };
} });
Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, writable: true, value: undefined });
Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: undefined });
const { AskAiContext, MentorPanelContext } = await import('../src/features/ask-ai-context.ts');
const { default: DocumentReader } = await import('../src/components/reader/DocumentReader.tsx');

const document = { fileId: 'fa', name: 'Policy.pdf', type: 'pdf' };
/** The mentor's button in the open document, as markup; undefined when there is none. */
const button = ({ open = false, split = false, ask = { ask() {}, toggle() {}, open } } = {}) => renderToStaticMarkup(
  createElement(MentorPanelContext.Provider, { value: { open, setMode() {} } }, createElement(AskAiContext.Provider, { value: ask },
    createElement(DocumentReader, { request: { projectId: 'p1', document, pathId: 'path', turn: 1 }, userId: 'u', split, place: { siblings: [], state: 'finding' } }))),
).match(/<button[^>]*aria-label="AI Mentor"[^>]*>/)?.[0];
const classes = markup => /class="([^"]*)"/.exec(markup)[1].trim().split(/\s+/);

test('the mentor can be asked from an open document on a phone too, by a button that has a name without its words', () => {
  const markup = button();
  assert.ok(markup);
  assert.ok(!classes(markup).includes('hidden') && classes(markup).includes('flex'));
});
test('beside the open conversation only a phone keeps the button: there the document lies over the conversation', () => {
  const shown = classes(button({ open: true }));
  assert.ok(shown.includes('md:hidden') && !shown.includes('hidden'));
});
test('until the learning path of the document is known the button does nothing; who may not ask, and the full-screen conversation, have none', () => {
  assert.match(button(), /\sdisabled=""/);
  assert.equal(button({ ask: null }), undefined);
  assert.equal(button({ split: true }), undefined);
});
