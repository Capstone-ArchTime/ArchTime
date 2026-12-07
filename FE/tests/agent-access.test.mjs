import test from 'node:test';
import assert from 'node:assert/strict';
import { EXPIRY_CHOICES, TOKEN_PLACEHOLDER, commandGuide, contextCommand, guideScript, isInactive, sortTokens, suggestFiles, suggestTasks, taskContextCommand } from '../src/features/agent-access.ts';

test('the PowerShell guide keeps the token in an environment variable, calls curl.exe and re-indents the JSON', () => {
  const steps = commandGuide({ apiBase: 'http://localhost:4000/api/', shell: 'powershell', token: 'atk_abc', file: 'src/billing/bill.ts', task: 'arch-13' });
  assert.deepEqual(steps.map(s => s.id), ['token', 'file', 'task', 'agentsMd']);
  assert.equal(steps[0].command, '$env:ARCHTIME_AGENT_TOKEN = "atk_abc"');
  assert.equal(steps[1].command, 'curl.exe -s -H "Authorization: Bearer $env:ARCHTIME_AGENT_TOKEN" "http://localhost:4000/api/agent/context?file=src/billing/bill.ts" | ConvertFrom-Json | ConvertTo-Json -Depth 8');
  assert.match(steps[2].command, /task-context\?task=arch-13" \| ConvertFrom-Json/);
  assert.equal(steps[3].command, 'curl.exe -s -H "Authorization: Bearer $env:ARCHTIME_AGENT_TOKEN" "http://localhost:4000/api/agent/agents-md" -o AGENTS.md');
});

test('the Bash guide exports the variable; without a token or choices it shows placeholders, and odd paths are encoded', () => {
  const steps = commandGuide({ apiBase: 'https://x.example/api', shell: 'bash' });
  assert.equal(steps[0].command, `export ARCHTIME_AGENT_TOKEN="${TOKEN_PLACEHOLDER}"`);
  assert.equal(steps[1].command, 'curl -s -H "Authorization: Bearer $ARCHTIME_AGENT_TOKEN" "https://x.example/api/agent/context?file=path/in/repo.ts"');
  assert.match(steps[2].command, /task=TASK-KEY"$/);
  assert.match(commandGuide({ apiBase: 'http://x', shell: 'bash', file: 'a b/c&d.ts', task: 'A B' })[1].command, /file=a%20b\/c%26d\.ts"$/);
});

test('the guide is one block to paste: a comment over each command, and steps without a comment left out', () => {
  const steps = commandGuide({ apiBase: 'http://x/api', shell: 'bash', token: 'atk_t', file: 'src/a.ts' });
  const script = guideScript(steps, { token: 'The token', file: f => `Ask about ${f}`, agentsMd: 'Save AGENTS.md' });
  assert.equal(script, [
    '# The token', 'export ARCHTIME_AGENT_TOKEN="atk_t"', '',
    '# Ask about src/a.ts', 'curl -s -H "Authorization: Bearer $ARCHTIME_AGENT_TOKEN" "http://x/api/agent/context?file=src/a.ts"', '',
    '# Save AGENTS.md', 'curl -s -H "Authorization: Bearer $ARCHTIME_AGENT_TOKEN" "http://x/api/agent/agents-md" -o AGENTS.md',
  ].join('\n'));
  assert.ok(!script.includes('task-context'), 'no task, no task command');
});

test('several files give one command each, in the order picked, each once', () => {
  const steps = commandGuide({ apiBase: 'http://x/api', shell: 'powershell', files: ['src/b.ts', ' src/a.ts ', 'src/b.ts', ''] });
  assert.deepEqual(steps.filter(s => s.id === 'file').map(s => s.file), ['src/b.ts', 'src/a.ts']);
  const script = guideScript(steps, { file: f => `Ask about ${f}` });
  assert.equal(script.split('\n').filter(line => line.startsWith('# ')).join('|'), '# Ask about src/b.ts|# Ask about src/a.ts');
  assert.deepEqual(commandGuide({ shell: 'bash', files: [] }).filter(s => s.id === 'file').map(s => s.file), ['path/in/repo.ts'], 'none picked: the placeholder');
});

test('files are suggested per component by the longest path prefix, a few each; uncovered files are left out', () => {
  const components = [
    { id: 'app', name: 'Application', pathPrefixes: ['BE/src/application'] },
    { id: 'agent', name: 'Agent', pathPrefixes: ['BE/src/application/agent'] },
    { id: 'empty', name: 'Docs', pathPrefixes: ['docs'] },
    { id: 'none', name: 'Unmapped', pathPrefixes: [] },
  ];
  const files = ['README.md', 'BE/src/application/a.ts', 'BE/src/application/b.ts', 'BE/src/application/agent/x.ts', 'BE/src/applicationx/y.ts', 'BE/src/application/c.ts', 'BE/src/application/d.ts'];
  assert.deepEqual(suggestFiles(files, components).map(s => [s.componentName, s.file]), [
    ['Agent', 'BE/src/application/agent/x.ts'],
    ['Application', 'BE/src/application/a.ts'], ['Application', 'BE/src/application/b.ts'], ['Application', 'BE/src/application/c.ts'],
    ['Docs', 'docs'],
  ]);
  assert.deepEqual(suggestFiles(files, []), [], 'no paths, nothing to suggest');
});

test('tasks with linked commits are suggested first; removed tasks never', () => {
  const t = (key, commits, removed = false) => ({ key, summary: `do ${key}`, removed, commits: Array(commits).fill({}) });
  assert.deepEqual(suggestTasks([t('A-10', 0), t('A-2', 0), t('A-3', 2), t('A-4', 5, true), t('A-1', 1)]).map(s => [s.key, s.commits]),
    [['A-3', 2], ['A-1', 1], ['A-2', 0], ['A-10', 0]]);
});

test('the example command reads the token from an environment variable and encodes the file', () => {
  assert.equal(contextCommand('https://archtime.example/api/', 'BE/src/a b.ts'),
    'curl -H "Authorization: Bearer $ARCHTIME_AGENT_TOKEN" "https://archtime.example/api/agent/context?file=BE/src/a%20b.ts"');
});

test('the task context command (UC-43) reads the token from an environment variable and encodes the key', () => {
  assert.equal(taskContextCommand('https://archtime.example/api/', 'SHOP-47'),
    'curl -H "Authorization: Bearer $ARCHTIME_AGENT_TOKEN" "https://archtime.example/api/agent/task-context?task=SHOP-47"');
  assert.match(taskContextCommand('http://x', 'A B'), /task=A%20B"$/);
});

test('expiry choices never pass the 90-day limit', () => {
  assert.ok(EXPIRY_CHOICES.every(d => d >= 1 && d <= 90));
});

test('only tokens that no longer work can be deleted', () => {
  assert.deepEqual(['active', 'expired', 'revoked'].map(status => isInactive({ status })), [false, true, true]);
});

test('active tokens come first, then the newest', () => {
  const t = (id, status, createdAt) => ({ id, status, createdAt });
  assert.deepEqual(sortTokens([t('a', 'revoked', '2026-11-03'), t('b', 'active', '2026-11-01'), t('c', 'expired', '2026-11-04'), t('d', 'active', '2026-11-02')]).map(x => x.id), ['d', 'b', 'c', 'a']);
});
