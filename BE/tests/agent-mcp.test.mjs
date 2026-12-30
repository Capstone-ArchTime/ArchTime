import test from 'node:test';
import assert from 'node:assert/strict';
import { handleMcp, MCP_PROTOCOL_VERSIONS } from '../src/presentation/mcp/agentMcp.ts';
import { ConflictError, NotFoundError } from '../src/shared/errors/AppError.ts';

const asked = [];
const contexts = {
  async context(projectId, file) { asked.push(['context', projectId, file]); return { file, component: { name: 'Billing' } }; },
  async taskContext(projectId, task) { if (task === 'NOPE-1') throw new NotFoundError('Task NOPE-1 not found in this workspace.'); return { task: { key: task } }; },
  async agentsMd() { throw new ConflictError('The component diagram of this workspace is not confirmed yet.'); },
};
const rpc = (method, params, id = 1) => ({ jsonrpc: '2.0', id, method, ...(params ? { params } : {}) });

test('initialize answers the version the client asked for when it is supported, else the newest, with tools and instructions', async () => {
  const a = await handleMcp(rpc('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 't', version: '1' } }), 'p1', contexts);
  assert.equal(a.result.protocolVersion, '2025-03-26');
  assert.deepEqual(a.result.capabilities, { tools: { listChanged: false } });
  assert.equal(a.result.serverInfo.name, 'archtime');
  assert.match(a.result.instructions, /get_file_context/);
  assert.equal((await handleMcp(rpc('initialize', { protocolVersion: '1999-01-01' }), 'p1', contexts)).result.protocolVersion, MCP_PROTOCOL_VERSIONS[0]);
});

test('notifications get no answer; ping answers empty; unknown methods are -32601; non JSON-RPC is -32600', async () => {
  assert.equal(await handleMcp({ jsonrpc: '2.0', method: 'notifications/initialized' }, 'p1', contexts), null);
  assert.deepEqual(await handleMcp(rpc('ping', undefined, 'a'), 'p1', contexts), { jsonrpc: '2.0', id: 'a', result: {} });
  assert.equal((await handleMcp(rpc('resources/list'), 'p1', contexts)).error.code, -32601);
  for (const bad of [null, 'x', { id: 1, method: 'ping' }, { jsonrpc: '2.0', id: 1 }]) assert.equal((await handleMcp(bad, 'p1', contexts)).error.code, -32600);
});

test('tools/list offers the three read-only tools with input schemas', async () => {
  const { tools } = (await handleMcp(rpc('tools/list'), 'p1', contexts)).result;
  assert.deepEqual(tools.map(t => t.name), ['get_file_context', 'get_task_context', 'get_architecture_overview']);
  assert.deepEqual(tools[0].inputSchema.required, ['file']);
  assert.ok(tools.every(t => t.annotations.readOnlyHint));
});

test('tools/call answers for the token\'s project only; refusals are tool errors the agent can read, unknown tools are -32602', async () => {
  const file = await handleMcp(rpc('tools/call', { name: 'get_file_context', arguments: { file: 'src/billing/invoice.ts' } }), 'p1', contexts);
  assert.deepEqual(JSON.parse(file.result.content[0].text), { file: 'src/billing/invoice.ts', component: { name: 'Billing' } });
  assert.deepEqual(asked.at(-1), ['context', 'p1', 'src/billing/invoice.ts']);
  const missing = await handleMcp(rpc('tools/call', { name: 'get_task_context', arguments: { task: 'NOPE-1' } }), 'p1', contexts);
  assert.equal(missing.result.isError, true);
  assert.match(missing.result.content[0].text, /not found/);
  const draft = await handleMcp(rpc('tools/call', { name: 'get_architecture_overview' }), 'p1', contexts);
  assert.match(draft.result.content[0].text, /not confirmed/);
  assert.equal((await handleMcp(rpc('tools/call', { name: 'rm_rf' }), 'p1', contexts)).error.code, -32602);
});

test('a batch answers every request in order and leaves out notifications', async () => {
  const out = await handleMcp([rpc('ping', undefined, 1), { jsonrpc: '2.0', method: 'notifications/initialized' }, rpc('tools/list', undefined, 2)], 'p1', contexts);
  assert.deepEqual(out.map(a => a.id), [1, 2]);
  assert.equal(await handleMcp([{ jsonrpc: '2.0', method: 'notifications/initialized' }], 'p1', contexts), null);
});

test('a token limited to a task is offered one tool, answers for that task only, and never reaches the rest', async () => {
  const only = ['T47'], call = (name, args) => handleMcp(rpc('tools/call', { name, arguments: args }), 'p1', contexts, only);
  const { tools } = (await handleMcp(rpc('tools/list'), 'p1', contexts, only)).result;
  assert.deepEqual(tools.map(t => t.name), ['get_task_context']);
  assert.doesNotMatch((await handleMcp(rpc('initialize', {}), 'p1', contexts, only)).result.instructions, /get_file_context/);
  assert.deepEqual(JSON.parse((await call('get_task_context', { task: ' t47 ' })).result.content[0].text).task, { key: ' t47 ' });
  const before = asked.length;
  for (const task of ['T46', '', undefined, ['T47'], { $ne: '' }]) {
    const refused = await call('get_task_context', { task });
    assert.equal(refused.result.isError, true);
    assert.equal(refused.result.content[0].text, 'This token is not for that task.');
  }
  assert.equal((await call('get_file_context', { file: 'src/a.ts' })).error.code, -32602);
  assert.equal((await call('get_architecture_overview', {})).error.code, -32602);
  assert.equal(asked.length, before, 'nothing was read for a refused call');
});
