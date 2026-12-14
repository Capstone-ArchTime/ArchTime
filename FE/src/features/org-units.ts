import { apiRequest } from '../api/client.ts';

// A4: departments and teams of an organization (design 03 §OrgUnit). Every member sees them; owners and admins
// change them (org:units). A unit groups people only: it gives no access to any workspace (Q-13).
// Server: BE/src/application/use-cases/organizations/OrgUnitUseCases.ts.

export type UnitType = 'department' | 'team';
export type UnitRole = 'member' | 'lead';
export interface OrgUnit { id: string; type: UnitType; name: string; parentId: string | null; description: string }
export interface UnitMembership { id: string; orgUnitId: string; userId: string; name: string; isPrimary: boolean; roleInUnit: UnitRole }
export interface UnitStructure { units: OrgUnit[]; memberships: UnitMembership[] }
export interface UnitNode extends OrgUnit { depth: number; children: UnitNode[]; members: UnitMembership[] }

export const UNIT_NAME_MAX = 80;
export const UNIT_DESCRIPTION_MAX = 500;

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const json = (method: string, body?: unknown): RequestInit => ({ method, headers: { 'Content-Type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const base = (orgId: string) => `/organizations/${encodeURIComponent(orgId)}`;

export const toUnit = (u: any): OrgUnit => ({
  id: str(u?.id), type: u?.type === 'team' ? 'team' : 'department', name: str(u?.name),
  parentId: typeof u?.parentId === 'string' && u.parentId ? u.parentId : null, description: str(u?.description),
});
export const toMembership = (m: any): UnitMembership => ({
  id: str(m?.id), orgUnitId: str(m?.orgUnitId), userId: str(m?.userId), name: str(m?.name) || str(m?.userId),
  isPrimary: m?.isPrimary === true, roleInUnit: m?.roleInUnit === 'lead' ? 'lead' : 'member',
});

/**
 * The units as a tree, departments before teams and by name at each level. A unit whose parent is missing (deleted
 * meanwhile) is shown at the root rather than lost; a cycle cannot hang the page (each unit is placed once).
 */
export function unitTree(structure: UnitStructure): UnitNode[] {
  const byParent = new Map<string | null, OrgUnit[]>();
  const ids = new Set(structure.units.map(u => u.id));
  for (const u of structure.units) {
    const parent = u.parentId && ids.has(u.parentId) ? u.parentId : null;
    byParent.set(parent, [...(byParent.get(parent) ?? []), u]);
  }
  const order = (a: OrgUnit, b: OrgUnit) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'department' ? -1 : 1);
  const placed = new Set<string>();
  const build = (parent: string | null, depth: number): UnitNode[] => (byParent.get(parent) ?? []).sort(order)
    .filter(u => !placed.has(u.id) && placed.add(u.id))
    .map(u => ({
      ...u, depth, children: build(u.id, depth + 1),
      members: structure.memberships.filter(m => m.orgUnitId === u.id).sort((a, b) => Number(b.roleInUnit === 'lead') - Number(a.roleInUnit === 'lead') || a.name.localeCompare(b.name)),
    }));
  const roots = build(null, 0);
  // Units only reachable through a cycle are added at the root.
  for (const u of structure.units) if (!placed.has(u.id)) { placed.add(u.id); roots.push({ ...u, depth: 0, children: [], members: structure.memberships.filter(m => m.orgUnitId === u.id) }); }
  return roots;
}

/** The tree in reading order, for a flat list with indentation. */
export const flatten = (nodes: UnitNode[]): UnitNode[] => nodes.flatMap(n => [n, ...flatten(n.children)]);

/** Where a unit may be placed: a department (never the unit itself or one inside it), or the root. */
export function parentChoices(units: OrgUnit[], unitId: string | null): OrgUnit[] {
  const inside = new Set<string>(unitId ? [unitId] : []);
  let grew = true;
  while (grew) {
    grew = false;
    for (const u of units) if (u.parentId && inside.has(u.parentId) && !inside.has(u.id)) { inside.add(u.id); grew = true; }
  }
  return units.filter(u => u.type === 'department' && !inside.has(u.id)).sort((a, b) => a.name.localeCompare(b.name));
}

export async function listUnits(orgId: string, signal?: AbortSignal): Promise<UnitStructure> {
  const body = await apiRequest<{ data?: { units?: unknown[]; memberships?: unknown[] } }>(`${base(orgId)}/units`, { signal });
  return {
    units: (Array.isArray(body?.data?.units) ? body.data.units : []).map(toUnit),
    memberships: (Array.isArray(body?.data?.memberships) ? body.data.memberships : []).map(toMembership),
  };
}

export async function createUnit(orgId: string, input: { type: UnitType; name: string; parentId: string | null; description: string }): Promise<OrgUnit> {
  return toUnit((await apiRequest<{ data?: { unit?: unknown } }>(`${base(orgId)}/units`, json('POST', input)))?.data?.unit);
}

export async function updateUnit(orgId: string, unitId: string, patch: { name?: string; parentId?: string | null; description?: string }): Promise<OrgUnit> {
  return toUnit((await apiRequest<{ data?: { unit?: unknown } }>(`${base(orgId)}/units/${encodeURIComponent(unitId)}`, json('PATCH', patch)))?.data?.unit);
}

export async function deleteUnit(orgId: string, unitId: string): Promise<{ movedUnits: number; removedMemberships: number }> {
  const body = await apiRequest<{ data?: { movedUnits?: number; removedMemberships?: number } }>(`${base(orgId)}/units/${encodeURIComponent(unitId)}`, json('DELETE'));
  return { movedUnits: Number(body?.data?.movedUnits ?? 0), removedMemberships: Number(body?.data?.removedMemberships ?? 0) };
}

export async function addUnitMember(orgId: string, unitId: string, input: { userId: string; roleInUnit: UnitRole }): Promise<void> {
  await apiRequest(`${base(orgId)}/units/${encodeURIComponent(unitId)}/members`, json('POST', input));
}

export async function updateUnitMembership(orgId: string, membershipId: string, patch: { isPrimary?: boolean; roleInUnit?: UnitRole }): Promise<void> {
  await apiRequest(`${base(orgId)}/unit-memberships/${encodeURIComponent(membershipId)}`, json('PATCH', patch));
}

export async function removeUnitMembership(orgId: string, membershipId: string): Promise<void> {
  await apiRequest(`${base(orgId)}/unit-memberships/${encodeURIComponent(membershipId)}`, json('DELETE'));
}

export async function transferUnitMembership(orgId: string, membershipId: string, toUnitId: string): Promise<void> {
  await apiRequest(`${base(orgId)}/unit-memberships/${encodeURIComponent(membershipId)}/transfer`, json('POST', { toUnitId }));
}
