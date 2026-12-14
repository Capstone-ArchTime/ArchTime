import './register-tsx.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { aiScopeModel, aiReadingModelFor, parseAiReading } from '../src/features/architecture/ai-reading.ts';
import { resultLabel, runKindNote } from '../src/features/llm-run-view.ts';
const { default: ModelView, AiReadingSystem } = await import('../src/components/architecture/ModelView.tsx');

const services = {
  root: '', style: 'microservices', confidence: 'low', summary: 'Two services share one library.',
  evidence: [{ folder: 'svc/orders', reason: 'Its own entry point.' }],
  shape: 'tiers',
  regions: [
    { id: 'services:svc/orders', part: 'services', label: 'orders', rank: 1, tier: 1, files: 2, folders: ['svc/orders'] },
    { id: 'services:svc/billing', part: 'services', label: 'billing', rank: 1, tier: 1, files: 1, folders: ['svc/billing'] },
    { id: 'shared', part: 'shared', rank: 2, tier: 2, files: 1, folders: ['libs/shared'] },
  ],
  arrows: [
    { from: 'services:svc/billing', to: 'shared', count: 1, status: 'ok' },
    { from: 'services:svc/orders', to: 'services:svc/billing', count: 1, status: 'against' },
  ],
  placed: 4, files: 4,
  rule: { scope: '', style: 'layered', agrees: false },
  flags: [{ code: 'against-imports', count: 1, total: 2, examples: ['orders → billing'] }],
};
const raw = { snapshotId: 's1', language: 'en', model: { modelId: null, provider: 'test', model: 'qwen', host: 'gpu.local', external: false, displayName: 'Local Qwen' },
  systems: [services, { style: 'banana', regions: [], arrows: [] }], attempts: 1, usage: null, latencyMs: 10, createdAt: '2026-12-01T10:00:00Z' };

test('a reading is parsed and systems the client cannot describe are dropped', () => {
  const reading = parseAiReading(raw);
  assert.equal(reading.systems.length, 1);
  assert.equal(reading.model.displayName, 'Local Qwen');
  assert.equal(parseAiReading(null), null);
  assert.equal(parseAiReading({ systems: [] }), null, 'no model, no reading');
});

test('a local model is preferred; without one the chosen external model is used and marked external', () => {
  const models = { defaultModelId: 'ext', allowUserModelChoice: true, models: [
    { id: 'ext', displayName: 'Cloud', external: true, host: 'api.example.com' }, { id: 'loc', displayName: 'Ollama', external: false, host: 'gpu.local' },
  ] };
  assert.deepEqual(aiReadingModelFor(models, undefined, null), { id: 'loc', name: 'Ollama', external: false, host: 'gpu.local' });
  assert.deepEqual(aiReadingModelFor(models, 'loc', null), { id: 'loc', name: 'Ollama', external: false, host: 'gpu.local' });
  assert.deepEqual(aiReadingModelFor({ ...models, allowUserModelChoice: false }, undefined, null),
    { name: 'Cloud', external: true, host: 'api.example.com' }, 'the user may not switch: the external default is used');
  assert.deepEqual(aiReadingModelFor({ ...models, defaultModelId: 'loc' }, undefined, null), { name: 'Ollama', external: false, host: 'gpu.local' }, 'the default needs no id');
  assert.deepEqual(aiReadingModelFor(null, undefined, { enabled: true, external: false, name: 'env-model' }), { name: 'env-model', external: false });
  assert.deepEqual(aiReadingModelFor(null, undefined, { enabled: true, external: true, name: 'cloud', host: 'api.example.com' }), { name: 'cloud', external: true, host: 'api.example.com' });
  assert.equal(aiReadingModelFor(null, undefined, { enabled: false, external: false, name: 'off' }), null);
});

test('a microservice reading is drawn as rows of boxes, with the import between services called out', () => {
  const model = aiScopeModel(services);
  assert.equal(model.shape, 'tiers');
  const html = renderToStaticMarkup(createElement(AiReadingSystem, { system: services }));
  assert.match(html, /Microservices/);
  assert.match(html, /Differs from the rules \(Layered architecture\)/);
  assert.match(html, />orders</);
  assert.match(html, />billing</);
  assert.match(html, /Imports between boxes of the same row: orders → billing \(1, against the pattern\)/);
  assert.match(html, /1 of 2 imports between the parts go against this pattern, e\.g\. orders → billing/);
  assert.match(html, /svc\/orders/);
});

test('the model view shows the AI panel as an inference, with the button only for maintainers', () => {
  const overview = { snapshot: { id: 's1', hash: 'abc', title: '', date: '' }, identification: { coverage: { connected: 1, files: 1, ratio: 1 }, scopes: [], thresholds: { weakBelowCoverage: 0.4, strongCoverage: 0.6 } }, suitability: null, folder: { depth: 1, view: null, validation: null } };
  const ai = { projectId: 'p1', snapshotId: 's1', canRun: true, model: { name: 'Ollama' } };
  const html = renderToStaticMarkup(createElement(ModelView, { overview, ai }));
  assert.match(html, /AI reading/);
  assert.match(html, /INFERENCE/);
  assert.match(html, /Identify with AI/);
  assert.match(html, /never the source code/);
  const reader = renderToStaticMarkup(createElement(ModelView, { overview, ai: { ...ai, canRun: false } }));
  assert.doesNotMatch(reader, /Identify with AI/);
  assert.doesNotMatch(renderToStaticMarkup(createElement(ModelView, { overview })), /INFERENCE/);
});

test('an AI reading in the usage ledger says what it was', () => {
  assert.equal(runKindNote('identify'), 'AI reading of the architecture');
  assert.equal(resultLabel({ mode: 'identify', status: 'accepted' }, { accepted: 'Accepted' }), 'Answered');
});
