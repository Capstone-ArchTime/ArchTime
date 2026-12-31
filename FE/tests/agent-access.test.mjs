import test from 'node:test';
import assert from 'node:assert/strict';
import { AGENT_CLIENTS, EXPIRY_CHOICES, MCP_SERVER_NAME, TOKEN_PLACEHOLDER, isInactive, mayReveal, mcpSetup, mcpUrl, sortTokens } from '../src/features/agent-access.ts';

const url = 'https://archtime.example/api/agent/mcp';

test('the MCP address is the agent API of this server, absolute even when the API base is a path', () => {
  assert.equal(mcpUrl('http://localhost:4000/api', 'http://localhost:5173'), 'http://localhost:4000/api/agent/mcp');
  assert.equal(mcpUrl('https://archtime.example/api/', 'http://x'), url);
  assert.equal(mcpUrl('/api', 'https://archtime.example'), url);
});

test('Claude Code gets one command, with the token in the header', () => {
  assert.equal(mcpSetup('claude-code', { url, token: 'atk_abc' }).command,
    `claude mcp add --transport http archtime "${url}" --header "Authorization: Bearer atk_abc"`);
  assert.match(mcpSetup('claude-code', { url }).command, /Bearer atk_\.\.\."$/, 'no token: the placeholder');
});

test('Cursor gets an install link carrying the server and token, and the same in its config file', () => {
  const setup = mcpSetup('cursor', { url, token: 'atk_abc' });
  const link = new URL(setup.installLink);
  assert.equal(link.protocol, 'cursor:');
  assert.equal(link.searchParams.get('name'), MCP_SERVER_NAME);
  const server = { url, headers: { Authorization: 'Bearer atk_abc' } };
  assert.deepEqual(JSON.parse(atob(link.searchParams.get('config'))), server);
  assert.equal(setup.config.file, '~/.cursor/mcp.json');
  assert.deepEqual(JSON.parse(setup.config.json), { mcpServers: { archtime: server } });
});

test('VS Code gets an install link with the token, and a config file that asks for the token instead of holding it', () => {
  const setup = mcpSetup('vscode', { url, token: 'atk_abc' });
  assert.ok(setup.installLink.startsWith('vscode:mcp/install?'));
  assert.deepEqual(JSON.parse(decodeURIComponent(setup.installLink.slice('vscode:mcp/install?'.length))),
    { name: 'archtime', type: 'http', url, headers: { Authorization: 'Bearer atk_abc' } });
  const file = JSON.parse(setup.config.json);
  assert.equal(setup.config.file, '.vscode/mcp.json');
  assert.deepEqual(file.inputs.map(i => [i.type, i.password]), [['promptString', true]]);
  assert.equal(file.servers.archtime.headers.Authorization, `Bearer \${input:${file.inputs[0].id}}`);
  assert.ok(!setup.config.json.includes('atk_abc'), 'the file can be committed');
});

test('without a token there is no install link, and the placeholder stands in', () => {
  for (const client of AGENT_CLIENTS) {
    const setup = mcpSetup(client, { url, token: '  ' });
    assert.equal(setup.installLink, undefined, client);
    if (client !== 'vscode') assert.ok(JSON.stringify(setup).includes(TOKEN_PLACEHOLDER), client);
  }
  assert.deepEqual(JSON.parse(mcpSetup('other', { url }).config.json),
    { mcpServers: { archtime: { type: 'http', url, headers: { Authorization: `Bearer ${TOKEN_PLACEHOLDER}` } } } });
});

test('expiry choices never pass the 90-day limit', () => {
  assert.ok(EXPIRY_CHOICES.every(d => d >= 1 && d <= 90));
});

test('only tokens that no longer work can be deleted', () => {
  assert.deepEqual(['active', 'expired', 'revoked'].map(status => isInactive({ status })), [false, true, true]);
});

test('a personal token is shown again to its owner only, a workspace token to any manager', () => {
  assert.deepEqual([{ personal: true, mine: true }, { personal: true, mine: false }, { personal: false, mine: false }, {}].map(mayReveal), [true, false, true, true]);
});

test('active tokens come first, then the newest', () => {
  const t = (id, status, createdAt) => ({ id, status, createdAt });
  assert.deepEqual(sortTokens([t('a', 'revoked', '2026-11-03'), t('b', 'active', '2026-11-01'), t('c', 'expired', '2026-11-04'), t('d', 'active', '2026-11-02')]).map(x => x.id), ['d', 'b', 'c', 'a']);
});
