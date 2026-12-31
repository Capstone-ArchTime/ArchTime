import test from 'node:test';
import assert from 'node:assert/strict';
import { attention, parseMetrics, parseServices } from '../src/features/admin-system.ts';

test('the services come as an object by name; hosts, names and raw errors are not taken over', () => {
  const rows = parseServices({ services: { database: { status: 'healthy', latencyMs: 3, details: { host: 'db.internal', name: 'archtime' } }, git: { status: 'unhealthy', error: 'spawn git ENOENT', errorCode: 'not_found' }, email: { status: 'degraded', configured: false } } });
  assert.deepEqual(rows, [{ name: 'database', status: 'healthy', latencyMs: 3 }, { name: 'git', status: 'down', errorCode: 'not_found' }, { name: 'email', status: 'degraded', configured: false }]);
  assert.ok(!JSON.stringify(rows).includes('internal'));
  for (const odd of [undefined, null, {}, { services: 'x' }]) assert.deepEqual(parseServices(odd), []);
});

test('metrics: what the server measured, and nothing for what it did not', () => {
  const m = parseMetrics({ system: { nodeVersion: 'v22', uptimeSeconds: 90, memory: { totalBytes: 100, freeBytes: 25, usedBytes: 75 } }, stats: { jobs: { queued: 0, running: 1, failed: 2 } }, disk: { totalBytes: 200, freeBytes: 10 }, build: { version: '1.2', commit: null } });
  assert.deepEqual([m.memory, m.disk, m.uptimeSeconds, m.jobs, m.version, 'commit' in m], [{ used: 75, total: 100 }, { used: 190, total: 200 }, 90, { queued: 0, running: 1, failed: 2 }, '1.2', false]);
  assert.deepEqual(parseMetrics(null), { jobIssues: [], quota: [] });
  assert.equal(parseMetrics({ disk: { totalBytes: null, freeBytes: null } }).disk, undefined);
});

test('what needs attention, most urgent first; a service nobody set up is no alarm', () => {
  const metrics = parseMetrics({ disk: { totalBytes: 100, freeBytes: 5 }, jobIssues: [{ kind: 'stalled', count: 1 }], quota: [{ kind: 'ai-credit', used: 95, limit: 100 }, { kind: 'mail', used: 9, limit: null }] });
  const services = parseServices({ services: { database: { status: 'unhealthy' }, email: { status: 'unhealthy', configured: false }, aiProviders: { status: 'degraded' } } });
  assert.deepEqual(attention(services, metrics), ['database', 'disk', 'stalled', 'ai', 'quota']);
  assert.deepEqual(attention([], null), []);
  const disk = (total, free) => attention([], parseMetrics({ disk: { totalBytes: total * 1024 ** 3, freeBytes: free * 1024 ** 3 } }));
  assert.deepEqual([disk(363, 30), disk(363, 8), disk(20, 8)], [[], ['disk'], []]);
});

test('AI models nobody has tried are not shown as healthy', () => {
  const ai = (status, unchecked) => parseServices({ services: { aiProviders: { status, details: { enabledModels: 2, unchecked } } } })[0].status;
  assert.deepEqual([ai('healthy', 2), ai('healthy', 1), ai('healthy', 0), ai('unhealthy', 2)], ['unknown', 'healthy', 'healthy', 'down']);
});
