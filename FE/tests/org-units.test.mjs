import test from 'node:test';
import assert from 'node:assert/strict';
Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, writable: true, value: undefined });
Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: undefined });
const { flatten, parentChoices, toMembership, toUnit, unitTree } = await import('../src/features/org-units.ts');

const u = (id, type, name, parentId = null) => ({ id, type, name, parentId, description: '' });

test('A4: units read as a tree, departments before teams, by name; leads first among members', () => {
  const units = [u('t1', 'team', 'API', 'd1'), u('d2', 'department', 'Sales'), u('d1', 'department', 'Engineering'), u('d3', 'department', 'Backend', 'd1')];
  const memberships = [
    { id: 'm1', orgUnitId: 'd1', userId: 'b', name: 'Bob', isPrimary: true, roleInUnit: 'member' },
    { id: 'm2', orgUnitId: 'd1', userId: 'a', name: 'Zed', isPrimary: true, roleInUnit: 'lead' },
  ];
  const rows = flatten(unitTree({ units, memberships }));
  assert.deepEqual(rows.map(r => [r.name, r.depth]), [['Engineering', 0], ['Backend', 1], ['API', 1], ['Sales', 0]]);
  assert.deepEqual(rows[0].members.map(m => m.name), ['Zed', 'Bob']);
});

test('A4: a unit whose parent is gone, or in a cycle, still shows once', () => {
  const rows = flatten(unitTree({ units: [u('a', 'department', 'A', 'b'), u('b', 'department', 'B', 'a'), u('c', 'team', 'C', 'gone')], memberships: [] }));
  assert.deepEqual(rows.map(r => r.id).sort(), ['a', 'b', 'c']);
});

test('A4: a unit can be placed in a department, never in itself, a unit inside it, or a team', () => {
  const units = [u('d1', 'department', 'Eng'), u('d2', 'department', 'Backend', 'd1'), u('d3', 'department', 'Core', 'd2'), u('t', 'team', 'API', 'd1'), u('s', 'department', 'Sales')];
  assert.deepEqual(parentChoices(units, 'd2').map(x => x.id), ['d1', 's']);
  assert.deepEqual(parentChoices(units, null).map(x => x.id), ['d2', 'd3', 'd1', 's'].sort((a, b) => units.find(x => x.id === a).name.localeCompare(units.find(x => x.id === b).name)));
});

test('A4: server rows are read defensively', () => {
  assert.deepEqual(toUnit({ id: 'x', type: 'weird', name: 'N', parentId: '' }), { id: 'x', type: 'department', name: 'N', parentId: null, description: '' });
  assert.deepEqual(toMembership({ id: 'm', orgUnitId: 'u', userId: 'p', roleInUnit: 'boss' }), { id: 'm', orgUnitId: 'u', userId: 'p', name: 'p', isPrimary: false, roleInUnit: 'member' });
});
