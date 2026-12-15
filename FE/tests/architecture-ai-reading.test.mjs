import './register-tsx.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { aiConfidence, aiScopeModel, aiReadingModelFor, drawnAiSystem, parseAiReading } from '../src/features/architecture/ai-reading.ts';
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

// The AI named no driving adapters: the server keeps only the parts that hold a folder.
const hexagon = {
  root: 'src', style: 'hexagonal', confidence: 'high', summary: 'Ports and adapters.', evidence: [], shape: 'hexagon',
  regions: [
    { id: 'driven', part: 'driven', rank: 0, tier: 0, files: 2, folders: ['src/db'] },
    { id: 'ports', part: 'ports', rank: 1, tier: 1, files: 1, folders: ['src/ports'] },
    { id: 'core', part: 'core', rank: 2, tier: 2, files: 2, folders: ['src/core'] },
  ],
  arrows: [{ from: 'driven', to: 'ports', count: 1, status: 'ok' }], placed: 5, files: 5,
  rule: { scope: 'src', style: null, agrees: null }, flags: [],
};

test('a reading that names only some parts of a hexagon is drawn, the missing part empty instead of breaking the page', () => {
  assert.deepEqual(aiScopeModel(hexagon).regions.map(r => [r.id, r.files]), [['driving', 0], ['driven', 2], ['ports', 1], ['core', 2]]);
  const html = renderToStaticMarkup(createElement(AiReadingSystem, { system: hexagon }));
  assert.match(html, /Drawn as the AI reads it/);
  assert.match(html, /Driving adapters/);
  assert.match(html, /none found/);
  const nothing = renderToStaticMarkup(createElement(AiReadingSystem, { system: { ...hexagon, regions: [], arrows: [], placed: 0 } }));
  assert.doesNotMatch(nothing, /Drawn as the AI reads it/, 'a reading that placed no folder has no drawing');
});

test('a layered reading stored before the layers were reordered is drawn and flagged as the rules judge it', () => {
  // Stored with the domain above infrastructure, so infrastructure -> domain was called "against the pattern".
  const old = {
    root: 'BE', style: 'layered', confidence: 'medium', summary: '', evidence: [], shape: 'stack',
    regions: [
      { id: 'presentation', part: 'presentation', rank: 0, tier: 0, files: 2, folders: ['BE/routes'] },
      { id: 'domain', part: 'domain', rank: 2, tier: 2, files: 3, folders: ['BE/domain'] },
      { id: 'infrastructure', part: 'infrastructure', rank: 3, tier: 3, files: 4, folders: ['BE/db'] },
    ],
    arrows: [
      { from: 'infrastructure', to: 'domain', count: 5, status: 'against' },
      { from: 'presentation', to: 'domain', count: 2, status: 'ok' },
      { from: 'domain', to: 'infrastructure', count: 1, status: 'ok' },
    ],
    placed: 9, files: 20, rule: { scope: 'BE', style: 'layered', agrees: true },
    flags: [{ code: 'dropped-folders', count: 1, examples: ['BE/x'] }, { code: 'against-imports', count: 5, total: 8, examples: ['infrastructure → domain'] }, { code: 'low-placement', count: 9, total: 20 }],
  };
  const drawn = drawnAiSystem(old);
  assert.deepEqual(drawn.regions.map(r => [r.id, r.rank, r.files]), [['presentation', 0, 2], ['application', 1, 0], ['infrastructure', 2, 4], ['domain', 3, 3]]);
  assert.deepEqual(drawn.arrows.map(a => [a.from, a.to, a.status]), [['infrastructure', 'domain', 'ok'], ['presentation', 'domain', 'ok'], ['domain', 'infrastructure', 'against']]);
  assert.deepEqual(drawn.flags, [
    { code: 'dropped-folders', count: 1, examples: ['BE/x'] },
    { code: 'against-imports', count: 1, total: 8, examples: ['domain → infrastructure'] },
    { code: 'low-placement', count: 9, total: 20 },
  ]);
  assert.deepEqual(drawnAiSystem(drawn), drawn, 'drawing it again changes nothing');
  assert.equal(drawnAiSystem(services), services, 'rows of boxes are kept as the server sent them');
  const html = renderToStaticMarkup(createElement(AiReadingSystem, { system: old }));
  assert.match(html, /1 of 8 imports between the parts go against this pattern, e\.g\. domain → infrastructure/);
});

test('V-12: arrows a drawing has no room for are named under it', () => {
  const regions = ['presentation', 'application', 'infrastructure', 'domain'].map((id, rank) => ({ id, part: id, rank, tier: rank, files: 1, folders: [`src/${id}`] }));
  const pairs = [['presentation', 'application', 9], ['presentation', 'infrastructure', 8], ['presentation', 'domain', 7], ['application', 'infrastructure', 6],
    ['application', 'domain', 5], ['infrastructure', 'domain', 4], ['domain', 'presentation', 1]];
  const system = { root: 'src', style: 'layered', confidence: 'medium', summary: '', evidence: [{ folder: 'src/domain', reason: '' }], shape: 'stack', regions,
    arrows: pairs.map(([from, to, count]) => ({ from, to, count, status: 'ok' })), placed: 4, files: 4, rule: { scope: 'src', style: 'layered', agrees: true }, flags: [] };
  const html = renderToStaticMarkup(createElement(AiReadingSystem, { system }));
  assert.match(html, /1 more arrow is not drawn: Infrastructure → Domain: 4 imports \(allowed direction\)\./);
  assert.doesNotMatch(html, /Domain → Presentation[^<]*not drawn/, 'the import against the pattern is drawn');
});

test('V-07: a reading of the whole repository the rules split in parts says so instead of "no pattern"', () => {
  const html = renderToStaticMarkup(createElement(AiReadingSystem, { system: { ...services, rule: { scope: '', style: null, agrees: null, parts: 2 } } }));
  assert.match(html, /The rules read this as 2 parts: compare each one below/);
  assert.doesNotMatch(html, /The rules found no pattern here/);
});

test('V-06: a confident reading the code does not back is shown as low, with what the AI said and why', () => {
  // Stored before the server checked the confidence: "high" with no evidence left.
  const drawn = drawnAiSystem(hexagon);
  assert.equal(drawn.confidence, 'low');
  assert.deepEqual(drawn.confidenceLowered, { claimed: 'high', reasons: ['no-evidence'] });
  assert.deepEqual(drawnAiSystem(drawn), drawn, 'checking it again changes nothing');
  const html = renderToStaticMarkup(createElement(AiReadingSystem, { system: hexagon }));
  assert.match(html, /Confidence: low \(checked by ArchTime\)/);
  assert.match(html, /The AI said &quot;high&quot;, but none of the folders it gave as evidence is in the code\./);
  assert.doesNotMatch(html, /AI confidence: high/);
  const backed = { ...hexagon, evidence: [{ folder: 'src/ports', reason: 'Ports.' }] };
  assert.equal(drawnAiSystem(backed).confidence, 'high', 'backed by evidence, every file placed, no import against');
  // Judged by the drawing's ranks: most imports go against the pattern.
  assert.deepEqual(aiConfidence('medium', 1, [{ code: 'against-imports', count: 5, total: 8 }]), { confidence: 'low', confidenceLowered: { claimed: 'medium', reasons: ['against-imports'] } });
  assert.deepEqual(aiConfidence('medium', 1, [{ code: 'against-imports', count: 4, total: 8 }]), { confidence: 'medium' });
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
